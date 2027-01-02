import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_APP_STATE } from './data/seedData';
import type {
  AnalyzingTask,
  AppState,
  AsmrPersona,
  AsmrSettings,
  AsmrStory,
  ImportedDocument,
  PlaybackProgress,
  ReviewRating,
  StudyCard,
  StudyDeck,
  StudioDeckPrefs,
  SubjectSpace,
} from './types';
import { callLlmChat, fetchAvailableModels } from './services/llmService';
import {
  buildBackupPayload,
  loadDocumentsFromIdb,
  parseBackupJson,
  saveDocumentsToIdb,
} from './services/docStorage';
import { saveOrShareTextFile } from './services/exportService';
import {
  applyPassivePractice,
  applyReviewRating,
  computeNextStreak,
  getLocalDateStr,
  resolveCardIntervals,
} from './services/studyTracker';
import {
  subscribeMediaState,
  triggerMediaAction,
  type MediaSessionMeta,
} from './services/ttsService';
import { distributeClozeTermsForSplit } from './services/cardSplitter';
import { BookshelfView } from './components/BookshelfView';
import { ANALYZING_SUBCAT_KEY, ExtractView } from './components/ExtractView';
import { StudioView, type CardSplitPayload } from './components/StudioView';
import { PlayerView } from './components/PlayerView';
import { MaterialSwitch, SWITCH_MATERIALS } from './components/MaterialSwitch';
import { LiquidBottomNav, type NavTabKey } from './components/LiquidBottomNav';
import { IconNext, IconPause, IconPlus, IconRefresh, IconSliders } from './components/Icons';

// Lazy-load on-demand modal chunks so cold start stays lean and Vite emits zero >500KB chunk warnings
const ManageCenterModal = lazy(() =>
  import('./components/ManageCenterModal').then((m) => ({ default: m.ManageCenterModal }))
);
const EbbinghausModal = lazy(() =>
  import('./components/EbbinghausModal').then((m) => ({ default: m.EbbinghausModal }))
);
const TtsConfigModal = lazy(() =>
  import('./components/TtsConfigModal').then((m) => ({ default: m.TtsConfigModal }))
);

const STORAGE_KEY = 'shiju_app_state_v2';

type TabKey = NavTabKey;

function mergeUpgradedPersonas(saved?: AsmrPersona[]): AsmrPersona[] {
  const defaults = INITIAL_APP_STATE.asmrPersonas || [];
  if (!Array.isArray(saved) || saved.length === 0) return defaults;
  const defaultById = new Map(defaults.map((p) => [p.id, p]));
  const upgraded = saved.map((p) => {
    const def = defaultById.get(p.id);
    // Upgrade legacy built-in personas (which lacked voiceStyle) while keeping user-edited/custom personas intact
    if (def && !p.isCustom && !p.voiceStyle) {
      return { ...def };
    }
    return p;
  });
  // Append any newly added built-in personas not yet present
  const existingIds = new Set(upgraded.map((p) => p.id));
  const missingBuiltIns = defaults.filter((d) => !existingIds.has(d.id));
  return [...upgraded, ...missingBuiltIns];
}

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_APP_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const parsedTts = { ...INITIAL_APP_STATE.tts, ...(parsed.tts || {}) };
    if ((!parsedTts.apiProtocol || parsedTts.apiProtocol === 'breeze') && !parsedTts.apiUrl?.trim()) {
      parsedTts.apiUrl = 'https://api.breeze.blue/v1';
    }
    if (
      (!parsedTts.apiProtocol || parsedTts.apiProtocol === 'breeze') &&
      (!parsedTts.model?.trim() || parsedTts.model === 'breeze-tts-1')
    ) {
      parsedTts.model = 'breeze-tts-2';
    }
    return {
      ...INITIAL_APP_STATE,
      ...parsed,
      tts: parsedTts,
      aiExtract: { ...INITIAL_APP_STATE.aiExtract, ...(parsed.aiExtract || {}) },
      ebbinghausIntervals:
        Array.isArray(parsed.ebbinghausIntervals) && parsed.ebbinghausIntervals.length > 0
          ? parsed.ebbinghausIntervals
          : INITIAL_APP_STATE.ebbinghausIntervals,
      ebbinghausByScope: parsed.ebbinghausByScope || {},
      asmrPersonas: mergeUpgradedPersonas(parsed.asmrPersonas),
      activeAsmrPersonaId:
        parsed.activeAsmrPersonaId || INITIAL_APP_STATE.activeAsmrPersonaId,
      asmrStories: Array.isArray(parsed.asmrStories) ? parsed.asmrStories : [],
      asmrSettings: {
        ...INITIAL_APP_STATE.asmrSettings!,
        ...(parsed.asmrSettings || {}),
      },
      playbackProgress: parsed.playbackProgress || {},
      studioPrefsByDeck: parsed.studioPrefsByDeck || {},
      stats: { ...INITIAL_APP_STATE.stats, ...(parsed.stats || {}) },
    };
  } catch {
    return INITIAL_APP_STATE;
  }
}

export const App: React.FC = () => {
  const [state, setState] = useState<AppState>(loadInitialState);
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [analyzingTasks, setAnalyzingTasks] = useState<AnalyzingTask[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [kbOpen, setKbOpen] = useState(false);

  // Player queue override when playing filtered cards or a specific card
  const [playerCardIds, setPlayerCardIds] = useState<string[] | null>(null);
  const [playerStartCardId, setPlayerStartCardId] = useState<string | null>(null);
  const [playerAutoPlayNonce, setPlayerAutoPlayNonce] = useState(0);

  // Global modal sheets
  const [sheet, setSheet] = useState<
    | null
    | 'all-cats'
    | 'add-subcat'
    | 'add-subject'
    | 'materials'
    | 'stats'
    | 'ai-config'
    | 'tts-config'
    | 'manage'
  >(null);
  const [newNameInput, setNewNameInput] = useState('');
  const [aiTestStatus, setAiTestStatus] = useState<string | null>(null);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [modelSearch, setModelSearch] = useState('');
  const [isDetectingModels, setIsDetectingModels] = useState(false);
  const [modelDetectMsg, setModelDetectMsg] = useState<string | null>(null);
  const lastDetectSigRef = useRef('');
  const prevSubcatBeforeAnalyzeRef = useRef('全部');

  // IndexedDB document storage flags (avoids localStorage 5MB quota crash on large PDFs/Word docs)
  const idbHydratedRef = useRef(false);
  const idbAvailableRef = useRef(false);
  const latestDocumentsRef = useRef(state.documents);
  latestDocumentsRef.current = state.documents;

  // 5-second Undo Toast for destructive card operations (delete / merge / split)
  const [undoToast, setUndoToast] = useState<{ label: string; cards: StudyCard[] } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Global background audio state for the Floating Mini Player when browsing other tabs
  const [bgMedia, setBgMedia] = useState<MediaSessionMeta | null>(null);
  useEffect(() => subscribeMediaState(setBgMedia), []);

  // Double-back exit hint on Android Home screen
  const [exitToast, setExitToast] = useState(false);
  const lastBackPressRef = useRef(0);
  const exitToastTimerRef = useRef<number | null>(null);
  const backStateRef = useRef({ sheet, activeTab, isPlaying: Boolean(bgMedia?.isPlaying) });
  backStateRef.current = { sheet, activeTab, isPlaying: Boolean(bgMedia?.isPlaying) };

  // Handle Android system back gesture / hardware back button cleanly across modals, child sheets & tabs
  useEffect(() => {
    const onSystemBack = () => {
      const cur = backStateRef.current;
      // 1. Close any open global sheet first
      if (cur.sheet !== null) {
        setSheet(null);
        return;
      }
      // 2. Ask child screens (Studio Focus Mode / Split Sheet / Extract / ASMR modals) if they want to consume Back
      const childEv = new CustomEvent('shiju-back-child', { cancelable: true });
      const notCancelled = window.dispatchEvent(childEv);
      if (!notCancelled) return;

      // 3. Navigate back to Bookshelf Home if on another tab
      if (cur.activeTab !== 'home') {
        setActiveTab('home');
        return;
      }

      // 4. Already on Home with no modals: minimize to background if audio is playing, else double-back to exit
      const nativeBridge = (window as unknown as {
        ShijuNative?: { moveAppToBackground?: () => void; finishApp?: () => void };
      }).ShijuNative;

      if (cur.isPlaying && nativeBridge?.moveAppToBackground) {
        nativeBridge.moveAppToBackground();
        return;
      }

      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        setExitToast(false);
        if (nativeBridge?.finishApp) nativeBridge.finishApp();
        else nativeBridge?.moveAppToBackground?.();
      } else {
        lastBackPressRef.current = now;
        setExitToast(true);
        if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
        exitToastTimerRef.current = window.setTimeout(() => setExitToast(false), 2000);
      }
    };
    window.addEventListener('shiju-back', onSystemBack);
    return () => {
      window.removeEventListener('shiju-back', onSystemBack);
      if (exitToastTimerRef.current) window.clearTimeout(exitToastTimerRef.current);
    };
  }, []);

  const pushCardUndo = (label: string, snapshotCards: StudyCard[]) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoToast({ label, cards: snapshotCards });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 5200);
  };

  const handleUndoCards = () => {
    if (!undoToast) return;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const restored = undoToast.cards;
    setState((prev) => ({
      ...prev,
      cards: restored,
      stats: {
        ...prev.stats,
        totalMastered: restored.filter((c) => c.mastered).length,
      },
    }));
    setUndoToast(null);
  };

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Hydrate imported documents from IndexedDB on mount (and migrate legacy localStorage docs)
  useEffect(() => {
    let active = true;
    (async () => {
      const idbDocs = await loadDocumentsFromIdb();
      if (!active) return;
      if (idbDocs !== null) {
        idbAvailableRef.current = true;
        idbHydratedRef.current = true;
        if (idbDocs.length > 0) {
          setState((prev) => {
            // Merge any docs still in state (e.g. if user just imported before IDB resolved)
            const seen = new Set(idbDocs.map((d) => d.id));
            const extra = prev.documents.filter((d) => !seen.has(d.id));
            const merged = [...extra, ...idbDocs];
            if (extra.length > 0) {
              void saveDocumentsToIdb(merged);
            }
            return { ...prev, documents: merged };
          });
        }
      } else {
        // First run or legacy migration: push latest documents ref into IDB (never stale mount closure)
        const latestDocs = latestDocumentsRef.current;
        const saved = await saveDocumentsToIdb(latestDocs);
        if (!active) return;
        idbAvailableRef.current = saved;
        idbHydratedRef.current = true;
        if (saved && latestDocs.length > 0) {
          // Immediately free bulky documents from localStorage once migrated to IDB
          setState((prev) => ({ ...prev }));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Persist imported documents into IndexedDB whenever they change
  useEffect(() => {
    if (!idbHydratedRef.current) return;
    void saveDocumentsToIdb(state.documents).then((ok) => {
      if (ok) idbAvailableRef.current = true;
    });
  }, [state.documents]);

  useEffect(() => {
    try {
      const toStore: AppState = idbAvailableRef.current
        ? { ...state, documents: [] }
        : state;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // Quota fallback: persist core decks/cards/settings without bulky documents
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, documents: [] }));
      } catch {
        // ignore quota errors
      }
    }
  }, [state]);

  // Sync Android native status bar icon contrast, PWA <meta name="theme-color">, & native safe-area insets
  useEffect(() => {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', state.theme === 'dark' ? '#0D1013' : '#F4F2ED');
    }
    const nativeBridge = (window as unknown as {
      ShijuNative?: { setDarkMode?: (d: boolean) => void; getSafeAreaDp?: () => string };
    }).ShijuNative;
    if (nativeBridge?.setDarkMode) {
      nativeBridge.setDarkMode(state.theme === 'dark');
    }
    if (nativeBridge?.getSafeAreaDp) {
      const [top, bottom] = nativeBridge.getSafeAreaDp().split(',');
      if (top && Number(top) > 0) {
        document.documentElement.style.setProperty('--safe-top', `${top}px`);
      }
      if (bottom && Number(bottom) >= 0) {
        document.documentElement.style.setProperty('--safe-bottom', `${bottom}px`);
      }
    }
  }, [state.theme]);

  // Track Android native IME + visualViewport keyboard state & auto-scroll focused inputs into view
  useEffect(() => {
    const onNativeKb = (ev: Event) => {
      const detail = (ev as CustomEvent<{ open?: boolean; heightDp?: number }>).detail;
      setKbOpen(Boolean(detail?.open));
    };
    window.addEventListener('shiju-kb', onNativeKb);

    const vv = window.visualViewport;
    const onVvResize = () => {
      if (!vv) return;
      const diff = window.innerHeight - vv.height;
      setKbOpen(diff > 130);
    };
    vv?.addEventListener('resize', onVvResize);

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        window.setTimeout(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 200);
        window.setTimeout(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 420);
      }
    };
    document.addEventListener('focusin', onFocusIn);

    return () => {
      window.removeEventListener('shiju-kb', onNativeKb);
      vv?.removeEventListener('resize', onVvResize);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  // Auto-detect available LLM models when user fills/pastes API Key inside AI config sheet
  const runModelDetection = async (urlOverride?: string, keyOverride?: string, silent = false) => {
    const url = (urlOverride ?? state.aiExtract.apiUrl).trim();
    const key = (keyOverride ?? state.aiExtract.apiKey).trim();
    if (!url || !key) {
      if (!silent) setModelDetectMsg('请先填写接口地址和 API Key');
      return;
    }
    setIsDetectingModels(true);
    setModelDetectMsg('正在自动检测可用模型...');
    const { models, error } = await fetchAvailableModels(url, key);
    setIsDetectingModels(false);
    if (models.length > 0) {
      setDetectedModels(models);
      setState((prev) => {
        const curModel = prev.aiExtract.model.trim();
        const shouldAutoSelect = !curModel || !models.includes(curModel);
        const chosen = shouldAutoSelect ? models[0] : curModel;
        setModelDetectMsg(
          shouldAutoSelect
            ? `已自动检测到 ${models.length} 个可用模型，已为你选用 ${chosen}`
            : `已检测到 ${models.length} 个可用模型（当前：${chosen}）`
        );
        return shouldAutoSelect
          ? { ...prev, aiExtract: { ...prev.aiExtract, model: chosen } }
          : prev;
      });
    } else {
      setDetectedModels([]);
      setModelDetectMsg(error || '未检测到模型列表，可手动输入模型名称');
    }
  };

  useEffect(() => {
    if (sheet !== 'ai-config') return;
    const url = state.aiExtract.apiUrl.trim();
    const key = state.aiExtract.apiKey.trim();
    if (!url || key.length < 10) return;
    const sig = `${url}|${key}`;
    if (lastDetectSigRef.current === sig && detectedModels.length > 0) return;

    const timer = window.setTimeout(() => {
      lastDetectSigRef.current = sig;
      runModelDetection(url, key, true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [sheet, state.aiExtract.apiUrl, state.aiExtract.apiKey]);

  const activeSubject: SubjectSpace =
    state.subjects.find((s) => s.id === state.activeSubjectId) || state.subjects[0];

  const subjectDecks = useMemo(
    () => state.decks.filter((d) => d.subjectId === activeSubject.id),
    [state.decks, activeSubject.id]
  );

  const activeDeck: StudyDeck | null =
    subjectDecks.find((d) => d.id === state.activeDeckId) || subjectDecks[0] || null;

  const activeDeckCards = useMemo(() => {
    if (!activeDeck) return [];
    return state.cards
      .filter((c) => c.deckId === activeDeck.id)
      .sort((a, b) => a.order - b.order);
  }, [state.cards, activeDeck]);

  const playerCards = useMemo(() => {
    if (playerCardIds && playerCardIds.length > 0) {
      const idSet = new Set(playerCardIds);
      const matched = state.cards.filter((c) => idSet.has(c.id)).sort((a, b) => a.order - b.order);
      if (matched.length > 0) return matched;
    }
    return activeDeckCards;
  }, [playerCardIds, state.cards, activeDeckCards]);

  const dueCount = useMemo(() => {
    const now = Date.now();
    return state.cards.filter((c) => !c.mastered || c.nextReviewAt <= now).length;
  }, [state.cards]);

  // Subject switcher (strictly isolates Bookshelf & Extract)
  const handleSelectSubject = (subjectId: string) => {
    const firstDeck = state.decks.find((d) => d.subjectId === subjectId);
    setPlayerCardIds(null);
    setPlayerStartCardId(null);
    setState((prev) => ({
      ...prev,
      activeSubjectId: subjectId,
      activeSubcategory: '全部',
      activeDeckId: firstDeck?.id || prev.activeDeckId,
    }));
  };

  const handleUploadFile = async (file: File) => {
    const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const targetSubjectId = activeSubject.id;
    const prevSubcat =
      state.activeSubcategory === ANALYZING_SUBCAT_KEY ? '全部' : state.activeSubcategory;
    prevSubcatBeforeAnalyzeRef.current = prevSubcat;

    const newTask: AnalyzingTask = {
      id: taskId,
      subjectId: targetSubjectId,
      fileName: file.name,
      fileSize: file.size,
      startedAt: Date.now(),
      stage: '已接收文件，正在准备解析...',
      progress: 6,
      status: 'analyzing',
    };

    setParseError(null);
    setParseNotice(null);
    setAnalyzingTasks((prev) => [newTask, ...prev]);
    // Immediately switch to the dedicated "正在分析" category so user sees instant confirmation!
    setState((prev) => ({ ...prev, activeSubcategory: ANALYZING_SUBCAT_KEY }));

    const updateTask = (patch: Partial<AnalyzingTask>) => {
      setAnalyzingTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
    };

    try {
      const { parseUploadedDocument } = await import('./services/docParser');
      const { doc, aiNotice } = await parseUploadedDocument(
        file,
        targetSubjectId,
        prevSubcat,
        state.aiExtract,
        (stage, progress) => updateTask({ stage, progress })
      );

      const sentTotal = doc.chapters.reduce((sum, ch) => sum + ch.sentences.length, 0);
      setAnalyzingTasks((prev) => prev.filter((t) => t.id !== taskId));
      setState((prev) => ({
        ...prev,
        activeSubcategory:
          prev.activeSubcategory === ANALYZING_SUBCAT_KEY ? prevSubcat : prev.activeSubcategory,
        documents: [doc, ...prev.documents],
      }));
      setParseNotice(
        aiNotice
          ? `已完成《${file.name}》拆句（${doc.chapters.length} 章 · ${sentTotal} 句）。${aiNotice}`
          : `已完成《${file.name}》拆句：共识别 ${doc.chapters.length} 章 · ${sentTotal} 张小卡片（已自动过滤图解与公式）`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '文档解析失败，请检查文件格式';
      updateTask({ status: 'error', errorMessage: msg, stage: '解析未完成', progress: 100 });
    }
  };

  const handleDismissTask = (taskId: string) => {
    setAnalyzingTasks((prev) => {
      const next = prev.filter((t) => t.id !== taskId);
      const hasRemainingInSubject = next.some((t) => t.subjectId === activeSubject.id);
      if (!hasRemainingInSubject && state.activeSubcategory === ANALYZING_SUBCAT_KEY) {
        setState((s) => ({
          ...s,
          activeSubcategory: prevSubcatBeforeAnalyzeRef.current || '全部',
        }));
      }
      return next;
    });
  };

  const handleUpdateSentence = (
    docId: string,
    chapterId: string,
    sentenceId: string,
    text: string,
    tag: string
  ) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((doc) =>
        doc.id !== docId
          ? doc
          : {
              ...doc,
              chapters: doc.chapters.map((ch) =>
                ch.id !== chapterId
                  ? ch
                  : {
                      ...ch,
                      sentences: ch.sentences.map((s) =>
                        s.id === sentenceId ? { ...s, text, tag } : s
                      ),
                    }
              ),
            }
      ),
    }));
  };

  const handleSplitSentence = (
    docId: string,
    chapterId: string,
    sentenceId: string,
    parts: [string, string],
    tag: string
  ) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((doc) =>
        doc.id !== docId
          ? doc
          : {
              ...doc,
              chapters: doc.chapters.map((ch) => {
                if (ch.id !== chapterId) return ch;
                const nextSentences = [];
                for (const s of ch.sentences) {
                  if (s.id === sentenceId) {
                    const alloc = distributeClozeTermsForSplit(
                      s.clozeTerms || [],
                      parts[0],
                      parts[1],
                      { autoFillMissing: true }
                    );
                    nextSentences.push({
                      ...s,
                      text: parts[0],
                      tag,
                      clozeTerms: alloc.part1Terms,
                    });
                    nextSentences.push({
                      ...s,
                      id: `s_split_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      text: parts[1],
                      tag,
                      clozeTerms: alloc.part2Terms,
                    });
                  } else {
                    nextSentences.push(s);
                  }
                }
                return { ...ch, sentences: nextSentences };
              }),
            }
      ),
    }));
  };

  const handleDeleteSentence = (docId: string, chapterId: string, sentenceId: string) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((doc) =>
        doc.id !== docId
          ? doc
          : {
              ...doc,
              chapters: doc.chapters.map((ch) =>
                ch.id !== chapterId
                  ? ch
                  : {
                      ...ch,
                      sentences: ch.sentences.filter((s) => s.id !== sentenceId),
                    }
              ),
            }
      ),
    }));
  };

  const handleDeleteChapter = (docId: string, chapterId: string) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((doc) =>
        doc.id !== docId
          ? doc
          : {
              ...doc,
              chapters: doc.chapters.filter((ch) => ch.id !== chapterId),
            }
      ),
    }));
  };

  const handlePasteText = async (title: string, text: string) => {
    setParseError(null);
    const { parsePastedTextDocument } = await import('./services/docParser');
    const doc = parsePastedTextDocument(title, text, activeSubject.id, state.activeSubcategory);
    const sentCount = doc.chapters.reduce((sum, ch) => sum + ch.sentences.length, 0);
    if (sentCount === 0) {
      setParseError('未识别到可背诵的有效文字，请粘贴至少一句完整知识点。');
      return;
    }
    setState((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents],
    }));
    setParseNotice(`已从粘贴笔记拆解出 ${doc.chapters.length} 章 · ${sentCount} 张小卡片`);
  };

  const handleToggleSentence = (docId: string, chapterId: string, sentenceId: string) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((doc) =>
        doc.id !== docId
          ? doc
          : {
              ...doc,
              chapters: doc.chapters.map((ch) =>
                ch.id !== chapterId
                  ? ch
                  : {
                      ...ch,
                      sentences: ch.sentences.map((s) =>
                        s.id === sentenceId ? { ...s, selected: !s.selected } : s
                      ),
                    }
              ),
            }
      ),
    }));
  };

  const handleSelectAllInChapter = (docId: string, chapterId: string, selected: boolean) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.map((doc) =>
        doc.id !== docId
          ? doc
          : {
              ...doc,
              chapters: doc.chapters.map((ch) =>
                ch.id !== chapterId
                  ? ch
                  : {
                      ...ch,
                      sentences: ch.sentences.map((s) => ({ ...s, selected })),
                    }
              ),
            }
      ),
    }));
  };

  const handleCommitToDeck = (doc: ImportedDocument) => {
    const selectedSentences = doc.chapters.flatMap((ch) =>
      ch.sentences.filter((s) => s.selected).map((s) => ({ ...s, chapterTitle: ch.fullTitle }))
    );
    if (selectedSentences.length === 0) return;

    const cleanTitle = doc.fileName.replace(/\.[^.]+$/, '');
    const targetSubcat =
      state.activeSubcategory !== '全部' && state.activeSubcategory !== ANALYZING_SUBCAT_KEY
        ? state.activeSubcategory
        : activeSubject.subcategories[1] || '默认';

    const existingDeck = state.decks.find(
      (d) => d.subjectId === activeSubject.id && d.title === cleanTitle
    );

    const deckId = existingDeck?.id || `deck_${Date.now()}`;
    const existingDeckCards = state.cards.filter((c) => c.deckId === deckId);
    const existingTexts = new Set(existingDeckCards.map((c) => c.text.trim()));
    const dedupedSentences = selectedSentences.filter((s) => !existingTexts.has(s.text.trim()));
    const skippedCount = selectedSentences.length - dedupedSentences.length;
    const existingCount = existingDeckCards.length;
    const now = Date.now();

    const newCards: StudyCard[] = dedupedSentences.map((s, idx) => ({
      id: `card_${now}_${idx}`,
      deckId,
      subjectId: activeSubject.id,
      subcategory: targetSubcat,
      chapterTitle: s.chapterTitle,
      text: s.text,
      clozeTerms: Array.isArray(s.clozeTerms) ? s.clozeTerms : [],
      note: '',
      mastered: false,
      reviewStage: 0,
      nextReviewAt: now,
      order: existingCount + idx,
    }));

    setState((prev) => ({
      ...prev,
      activeDeckId: deckId,
      decks: existingDeck
        ? prev.decks.map((d) =>
            d.id === deckId ? { ...d, updatedAt: now } : d
          )
        : [
            {
              id: deckId,
              subjectId: activeSubject.id,
              subcategory: targetSubcat,
              title: cleanTitle,
              sourceFiles: [doc.fileName],
              createdAt: now,
              updatedAt: now,
            },
            ...prev.decks,
          ],
      cards: newCards.length > 0 ? [...prev.cards, ...newCards] : prev.cards,
    }));

    if (skippedCount > 0) {
      setParseNotice(
        newCards.length > 0
          ? `已新增 ${newCards.length} 张卡片到《${cleanTitle}》（自动跳过 ${skippedCount} 张已存在句卡）`
          : `选中的 ${skippedCount} 句均已在《${cleanTitle}》中，已为你直接打开该卡组`
      );
    }

    setPlayerCardIds(null);
    setPlayerStartCardId(null);
    setActiveTab('studio');
  };

  // Studio card operations (stamps accurate firstStudiedAt & reviewHistory per card for true per-scope tracking)
  const handleUpdateCard = (updated: StudyCard) => {
    const nowTs = Date.now();
    setState((prev) => {
      const old = prev.cards.find((c) => c.id === updated.id);
      const masteryChanged = old && old.mastered !== updated.mastered;
      const stamped: StudyCard = masteryChanged
        ? {
            ...updated,
            firstStudiedAt: old?.firstStudiedAt || updated.firstStudiedAt || nowTs,
            lastReviewedAt: nowTs,
            reviewHistory: [...(old?.reviewHistory || []), nowTs].slice(-60),
            practiceCount: (old?.practiceCount || old?.reviewHistory?.length || 0) + 1,
          }
        : updated;

      const nextCards = prev.cards.map((c) => (c.id === updated.id ? stamped : c));
      const nextStats = masteryChanged ? computeNextStreak(prev.stats, nowTs) : prev.stats;

      return {
        ...prev,
        cards: nextCards,
        stats: {
          ...nextStats,
          totalMastered: nextCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  // Explicit 3-level recall rating (忘了 / 模糊 / 记牢) from Studio or Focus mode
  const handleRateCard = (cardId: string, rating: ReviewRating) => {
    const nowTs = Date.now();
    setState((prev) => {
      let changed = false;
      const nextCards = prev.cards.map((c) => {
        if (c.id !== cardId) return c;
        changed = true;
        const intervals = resolveCardIntervals(
          c,
          prev.ebbinghausByScope,
          prev.ebbinghausIntervals
        );
        return applyReviewRating(c, rating, intervals, nowTs);
      });
      if (!changed) return prev;
      const nextStats = computeNextStreak(prev.stats, nowTs);
      return {
        ...prev,
        cards: nextCards,
        stats: {
          ...nextStats,
          totalMastered: nextCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  // Passive practice tracking (cloze blank peek in Studio, or completing audio playback in Player/ASMR)
  const handleRecordPractice = (cardIds: string[], _source: 'cloze' | 'audio') => {
    if (cardIds.length === 0) return;
    const idSet = new Set(cardIds);
    const nowTs = Date.now();
    setState((prev) => {
      let anyRecorded = false;
      const nextCards = prev.cards.map((c) => {
        if (!idSet.has(c.id)) return c;
        const res = applyPassivePractice(c, nowTs);
        if (res.recorded) anyRecorded = true;
        return res.card;
      });
      if (!anyRecorded) return prev;
      return {
        ...prev,
        cards: nextCards,
        stats: computeNextStreak(prev.stats, nowTs),
      };
    });
  };

  const handleUpdateDeckPrefs = (deckId: string, prefs: StudioDeckPrefs) => {
    setState((prev) => ({
      ...prev,
      studioPrefsByDeck: {
        ...(prev.studioPrefsByDeck || {}),
        [deckId]: prefs,
      },
    }));
  };

  const handleUpdatePlaybackProgress = (patch: Partial<PlaybackProgress>) => {
    setState((prev) => ({
      ...prev,
      playbackProgress: {
        ...(prev.playbackProgress || {}),
        ...patch,
      },
    }));
  };

  const handleBatchUpdateCloze = (updates: Record<string, string[]>) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) =>
        updates[c.id] && updates[c.id].length > 0 ? { ...c, clozeTerms: updates[c.id] } : c
      ),
    }));
  };

  const handleAddCard = (text: string, chapterTitle: string, note: string) => {
    if (!activeDeck) return;
    const now = Date.now();
    const newCard: StudyCard = {
      id: `card_${now}`,
      deckId: activeDeck.id,
      subjectId: activeSubject.id,
      subcategory: activeDeck.subcategory,
      chapterTitle: chapterTitle || '自定义章节',
      text,
      clozeTerms: [],
      note,
      mastered: false,
      reviewStage: 0,
      nextReviewAt: now,
      order: activeDeckCards.length,
    };
    setState((prev) => ({ ...prev, cards: [...prev.cards, newCard] }));
  };

  const handleBatchRateCards = (cardIds: string[], rating: ReviewRating) => {
    if (cardIds.length === 0) return;
    const idSet = new Set(cardIds);
    const nowTs = Date.now();
    setState((prev) => {
      const nextCards = prev.cards.map((c) => {
        if (!idSet.has(c.id)) return c;
        const intervals = resolveCardIntervals(
          c,
          prev.ebbinghausByScope,
          prev.ebbinghausIntervals
        );
        return applyReviewRating(c, rating, intervals, nowTs);
      });
      return {
        ...prev,
        cards: nextCards,
        stats: {
          ...computeNextStreak(prev.stats, nowTs),
          totalMastered: nextCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  const handleBatchDeleteCards = (cardIds: string[]) => {
    if (cardIds.length === 0) return;
    const idSet = new Set(cardIds);
    setState((prev) => {
      const count = prev.cards.filter((c) => idSet.has(c.id)).length;
      if (count === 0) return prev;
      pushCardUndo(`已批量删除 ${count} 张卡片`, prev.cards);
      const nextCards = prev.cards.filter((c) => !idSet.has(c.id));
      return {
        ...prev,
        cards: nextCards,
        stats: {
          ...prev.stats,
          totalMastered: nextCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  const handleUpdateDeckMeta = (
    deckId: string,
    patch: { title: string; subjectId: string; subcategory: string }
  ) => {
    const now = Date.now();
    setState((prev) => {
      const target = prev.decks.find((d) => d.id === deckId);
      if (!target) return prev;
      const nextSubjId = patch.subjectId || target.subjectId;
      const nextSubcat = patch.subcategory || '默认';
      const nextTitle = patch.title.trim() || target.title;
      return {
        ...prev,
        activeSubjectId: prev.activeDeckId === deckId ? nextSubjId : prev.activeSubjectId,
        activeSubcategory:
          prev.activeDeckId === deckId && nextSubjId !== prev.activeSubjectId
            ? '全部'
            : prev.activeSubcategory,
        subjects: prev.subjects.map((s) =>
          s.id === nextSubjId && nextSubcat !== '全部' && !s.subcategories.includes(nextSubcat)
            ? { ...s, subcategories: [...s.subcategories, nextSubcat] }
            : s
        ),
        decks: prev.decks.map((d) =>
          d.id === deckId
            ? { ...d, title: nextTitle, subjectId: nextSubjId, subcategory: nextSubcat, updatedAt: now }
            : d
        ),
        cards: prev.cards.map((c) =>
          c.deckId === deckId ? { ...c, subjectId: nextSubjId, subcategory: nextSubcat } : c
        ),
      };
    });
  };

  const handleDeleteCard = (cardId: string) => {
    setState((prev) => {
      if (!prev.cards.some((c) => c.id === cardId)) return prev;
      pushCardUndo('已删除 1 张卡片', prev.cards);
      const nextCards = prev.cards.filter((c) => c.id !== cardId);
      return {
        ...prev,
        cards: nextCards,
        stats: {
          ...prev.stats,
          totalMastered: nextCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  const handleMoveCard = (cardId: string, dir: -1 | 1) => {
    const idx = activeDeckCards.findIndex((c) => c.id === cardId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= activeDeckCards.length) return;
    const reordered = [...activeDeckCards];
    [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
    const orderMap = new Map(reordered.map((c, i) => [c.id, i]));
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => (orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c)),
    }));
  };

  const handleMergeCards = (firstId: string, secondId: string) => {
    setState((prev) => {
      const first = prev.cards.find((c) => c.id === firstId);
      const second = prev.cards.find((c) => c.id === secondId);
      if (!first || !second) return prev;
      pushCardUndo('已合并为 1 张卡片', prev.cards);
      const merged: StudyCard = {
        ...first,
        text: `${first.text} ${second.text}`.trim(),
        clozeTerms: Array.from(new Set([...first.clozeTerms, ...second.clozeTerms])),
        note: [first.note, second.note].filter(Boolean).join('；'),
      };
      const nextCards = prev.cards
        .filter((c) => c.id !== secondId)
        .map((c) => (c.id === firstId ? merged : c));
      return {
        ...prev,
        cards: nextCards,
        stats: {
          ...prev.stats,
          totalMastered: nextCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  const handleSplitCard = (cardId: string, payload: CardSplitPayload) => {
    const part1 = payload.part1Text.trim();
    const part2 = payload.part2Text.trim();
    if (!part1 || !part2) return;

    setState((prev) => {
      const card = prev.cards.find((c) => c.id === cardId);
      if (!card) return prev;
      pushCardUndo('已按自选位置拆分为两张卡', prev.cards);

      const secondCard: StudyCard = {
        ...card,
        id: `card_split_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        text: part2,
        clozeTerms: payload.part2ClozeTerms.filter((t) => t && part2.includes(t)),
        note: '',
        order: card.order + 0.5,
      };

      const nextDeckCards = prev.cards
        .filter((c) => c.deckId === card.deckId)
        .map((c) =>
          c.id === card.id
            ? {
                ...c,
                text: part1,
                clozeTerms: payload.part1ClozeTerms.filter((t) => t && part1.includes(t)),
              }
            : c
        )
        .concat(secondCard)
        .sort((a, b) => a.order - b.order)
        .map((c, i) => ({ ...c, order: i }));

      const allCards = [...prev.cards.filter((c) => c.deckId !== card.deckId), ...nextDeckCards];
      return {
        ...prev,
        cards: allCards,
        stats: {
          ...prev.stats,
          totalMastered: allCards.filter((c) => c.mastered).length,
        },
      };
    });
  };

  const handleAddSubcategory = () => {
    const name = newNameInput.trim();
    if (!name) return;
    setState((prev) => ({
      ...prev,
      activeSubcategory: name,
      subjects: prev.subjects.map((s) =>
        s.id === activeSubject.id && !s.subcategories.includes(name)
          ? { ...s, subcategories: [...s.subcategories, name] }
          : s
      ),
    }));
    setNewNameInput('');
    setSheet(null);
  };

  const handleAddSubject = () => {
    const name = newNameInput.trim();
    if (!name) return;
    const newSubj: SubjectSpace = {
      id: `subj_${Date.now()}`,
      name,
      subcategories: ['全部', '默认'],
    };
    setState((prev) => ({
      ...prev,
      subjects: [...prev.subjects, newSubj],
      activeSubjectId: newSubj.id,
      activeSubcategory: '全部',
    }));
    setNewNameInput('');
    setSheet(null);
  };

  const handleDeleteDeck = (deckId: string) => {
    setState((prev) => {
      const nextDecks = prev.decks.filter((d) => d.id !== deckId);
      const nextCards = prev.cards.filter((c) => c.deckId !== deckId);
      const nextActiveDeck =
        prev.activeDeckId === deckId
          ? nextDecks.find((d) => d.subjectId === prev.activeSubjectId)?.id || nextDecks[0]?.id || ''
          : prev.activeDeckId;
      return { ...prev, decks: nextDecks, cards: nextCards, activeDeckId: nextActiveDeck };
    });
  };

  const handleDeleteDocument = (docId: string) => {
    setState((prev) => ({
      ...prev,
      documents: prev.documents.filter((d) => d.id !== docId),
    }));
  };

  const handleDeleteSubcategory = (subjectId: string, subcat: string) => {
    setState((prev) => {
      const targetSubject = prev.subjects.find((s) => s.id === subjectId);
      const remaining = (targetSubject?.subcategories || []).filter((sc) => sc !== subcat);
      const fallbackSubcat = remaining.find((sc) => sc !== '全部') || '默认';
      const nextSubcats = remaining.includes(fallbackSubcat)
        ? remaining
        : [...remaining, fallbackSubcat];

      return {
        ...prev,
        activeSubcategory:
          prev.activeSubjectId === subjectId && prev.activeSubcategory === subcat
            ? '全部'
            : prev.activeSubcategory,
        subjects: prev.subjects.map((s) =>
          s.id === subjectId ? { ...s, subcategories: nextSubcats } : s
        ),
        // Migrate decks, cards, and documents so deleting a subcategory never leaves orphans!
        decks: prev.decks.map((d) =>
          d.subjectId === subjectId && d.subcategory === subcat
            ? { ...d, subcategory: fallbackSubcat }
            : d
        ),
        cards: prev.cards.map((c) =>
          c.subjectId === subjectId && c.subcategory === subcat
            ? { ...c, subcategory: fallbackSubcat }
            : c
        ),
        documents: prev.documents.map((doc) =>
          doc.subjectId === subjectId && doc.subcategory === subcat
            ? { ...doc, subcategory: fallbackSubcat }
            : doc
        ),
      };
    });
  };

  const handleDeleteSubject = (subjectId: string) => {
    setState((prev) => {
      if (prev.subjects.length <= 1) return prev;
      const nextSubjects = prev.subjects.filter((s) => s.id !== subjectId);
      const nextDecks = prev.decks.filter((d) => d.subjectId !== subjectId);
      const nextCards = prev.cards.filter((c) => c.subjectId !== subjectId);
      const nextDocs = prev.documents.filter((d) => d.subjectId !== subjectId);
      const nextActiveSubj =
        prev.activeSubjectId === subjectId ? nextSubjects[0].id : prev.activeSubjectId;
      const nextActiveDeck =
        nextDecks.find((d) => d.subjectId === nextActiveSubj)?.id || nextDecks[0]?.id || '';
      return {
        ...prev,
        subjects: nextSubjects,
        decks: nextDecks,
        cards: nextCards,
        documents: nextDocs,
        activeSubjectId: nextActiveSubj,
        activeSubcategory: '全部',
        activeDeckId: nextActiveDeck,
      };
    });
  };

  const handleExportBackup = (includeApiKeys: boolean) => {
    const payload = buildBackupPayload(state, includeApiKeys);
    const dateStr = getLocalDateStr();
    saveOrShareTextFile(
      `拾句_数据备份_${dateStr}.json`,
      'application/json;charset=utf-8',
      JSON.stringify(payload, null, 2)
    );
  };

  const handleImportBackup = (rawJson: string): { ok: boolean; message: string } => {
    try {
      const { state: parsed } = parseBackupJson(rawJson);
      const nextSubjects =
        Array.isArray(parsed.subjects) && parsed.subjects.length > 0
          ? parsed.subjects
          : INITIAL_APP_STATE.subjects;
      const nextDecks = Array.isArray(parsed.decks) ? parsed.decks : [];
      const nextCards = Array.isArray(parsed.cards) ? parsed.cards : [];
      const nextDocs = Array.isArray(parsed.documents) ? parsed.documents : [];

      setPlayerCardIds(null);
      setPlayerStartCardId(null);
      setState((prev) => {
        const mergedTts = {
          ...INITIAL_APP_STATE.tts,
          ...(parsed.tts || {}),
          // Keep current API keys if backup intentionally stripped them
          apiKey: parsed.tts?.apiKey?.trim() ? parsed.tts.apiKey : prev.tts.apiKey,
        };
        const mergedAi = {
          ...INITIAL_APP_STATE.aiExtract,
          ...(parsed.aiExtract || {}),
          apiKey: parsed.aiExtract?.apiKey?.trim()
            ? parsed.aiExtract.apiKey
            : prev.aiExtract.apiKey,
        };
        const activeSubjId = nextSubjects.some((s) => s.id === parsed.activeSubjectId)
          ? parsed.activeSubjectId!
          : nextSubjects[0].id;
        const activeDeckId = nextDecks.some((d) => d.id === parsed.activeDeckId)
          ? parsed.activeDeckId!
          : nextDecks.find((d) => d.subjectId === activeSubjId)?.id || nextDecks[0]?.id || '';

        return {
          ...INITIAL_APP_STATE,
          ...parsed,
          subjects: nextSubjects,
          decks: nextDecks,
          cards: nextCards,
          documents: nextDocs,
          activeSubjectId: activeSubjId,
          activeSubcategory: parsed.activeSubcategory || '全部',
          activeDeckId,
          tts: mergedTts,
          aiExtract: mergedAi,
          ebbinghausIntervals:
            Array.isArray(parsed.ebbinghausIntervals) && parsed.ebbinghausIntervals.length > 0
              ? parsed.ebbinghausIntervals
              : INITIAL_APP_STATE.ebbinghausIntervals,
          ebbinghausByScope: parsed.ebbinghausByScope || {},
          asmrPersonas:
            Array.isArray(parsed.asmrPersonas) && parsed.asmrPersonas.length > 0
              ? parsed.asmrPersonas
              : INITIAL_APP_STATE.asmrPersonas,
          activeAsmrPersonaId:
            parsed.activeAsmrPersonaId || INITIAL_APP_STATE.activeAsmrPersonaId,
          asmrStories: Array.isArray(parsed.asmrStories) ? parsed.asmrStories : [],
          asmrSettings: {
            ...INITIAL_APP_STATE.asmrSettings!,
            ...(parsed.asmrSettings || {}),
          },
          playbackProgress: parsed.playbackProgress || {},
          studioPrefsByDeck: parsed.studioPrefsByDeck || {},
          stats: {
            ...INITIAL_APP_STATE.stats,
            ...(parsed.stats || {}),
            totalMastered: nextCards.filter((c) => c.mastered).length,
          },
        };
      });
      void saveDocumentsToIdb(nextDocs);
      return {
        ok: true,
        message: `恢复成功：${nextSubjects.length} 个学科 · ${nextDecks.length} 套卡组 · ${nextCards.length} 张卡片 · ${nextDocs.length} 份文档`,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : '导入失败，请检查备份文件',
      };
    }
  };

  const handleResetAll = () => {
    setPlayerCardIds(null);
    setPlayerStartCardId(null);
    setState(INITIAL_APP_STATE);
    void saveDocumentsToIdb(INITIAL_APP_STATE.documents);
    setSheet(null);
  };

  return (
    <div
      data-app-theme={state.theme}
      data-material={state.switchMaterial}
      className="h-[100dvh] w-full app-bg app-text flex items-center justify-center sm:py-4 overflow-hidden"
    >
      {/* Hidden SVG Gooey & Water-Drop Nav Filters */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <filter id="gooey-drop-filter">
            <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
          <filter id="water-drop-nav-filter">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6.5" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -10"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>

      {/* Mobile App Container (Exact 100dvh on mobile; height-clamped on desktop so bars NEVER clip) */}
      <div className="relative w-full h-full sm:h-[min(820px,calc(100dvh-2rem))] sm:max-w-[412px] sm:rounded-[38px] sm:border sm:border-white/50 sm:shadow-2xl overflow-hidden app-bg flex flex-col">
        {/* Top Subtle App Bar (Safe-Area Aware so it NEVER overlaps Android 15 / iOS Status Bar) */}
        <div
          className="px-4 pb-1.5 flex items-center justify-between text-xs shrink-0"
          style={{ paddingTop: 'calc(var(--safe-top, 0px) + 12px)' }}
        >
          <div className="flex items-center gap-2">
            <img
              src="/icon-192.png"
              alt="拾句"
              className="w-6 h-6 rounded-lg shadow-sm border border-white/50 object-cover"
            />
            <span className="font-semibold tracking-tight">拾句</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSheet('manage')}
              className="px-2.5 py-1 rounded-full ice-card text-[11px] font-medium app-text-2 inline-flex items-center gap-1 hover:opacity-85 transition"
              title="管理与删除卡组、文档、分类和语音缓存"
            >
              <IconSliders className="w-3.5 h-3.5" />
              <span>管理</span>
            </button>
            <MaterialSwitch
              checked={state.theme === 'dark'}
              material={state.switchMaterial}
              nightMode={state.theme === 'dark'}
              syncNightWithPosition
              title="切换浅色 / 暗夜模式"
              onToggle={() =>
                setState((prev) => ({
                  ...prev,
                  theme: prev.theme === 'light' ? 'dark' : 'light',
                }))
              }
            />
          </div>
        </div>

        {/* Persistent Tab Keep-Alive Screens (Preserves scroll, cloze state & continuous audio playback!) */}
        <div
          className={
            activeTab === 'home'
              ? 'flex-1 min-h-0 flex flex-col liquid-screen-enter'
              : 'hidden'
          }
        >
          <BookshelfView
            subjects={state.subjects}
            activeSubject={activeSubject}
            activeSubcategory={state.activeSubcategory}
            decks={state.decks}
            cards={state.cards}
            dueCount={dueCount}
            onSelectSubject={handleSelectSubject}
            onSelectSubcategory={(sc) =>
              setState((prev) => ({ ...prev, activeSubcategory: sc }))
            }
            onDeleteSubcategory={handleDeleteSubcategory}
            onOpenAllCats={() => setSheet('all-cats')}
            onOpenAddSubcat={() => {
              setNewNameInput('');
              setSheet('add-subcat');
            }}
            onOpenStats={() => setSheet('stats')}
            onOpenMaterials={() => setSheet('materials')}
            onGoImport={() => setActiveTab('import')}
            onOpenDeck={(deckId) => {
              const targetDeck = state.decks.find((d) => d.id === deckId);
              setPlayerCardIds(null);
              setPlayerStartCardId(null);
              setState((prev) => {
                const switchingSubject =
                  Boolean(targetDeck) && targetDeck!.subjectId !== prev.activeSubjectId;
                return {
                  ...prev,
                  activeSubjectId: targetDeck ? targetDeck.subjectId : prev.activeSubjectId,
                  activeSubcategory: switchingSubject ? '全部' : prev.activeSubcategory,
                  activeDeckId: deckId,
                };
              });
              setActiveTab('studio');
            }}
          />
        </div>

        <div
          className={
            activeTab === 'import'
              ? 'flex-1 min-h-0 flex flex-col liquid-screen-enter'
              : 'hidden'
          }
        >
          <ExtractView
            activeSubject={activeSubject}
            activeSubcategory={state.activeSubcategory}
            documents={state.documents}
            analyzingTasks={analyzingTasks}
            aiConfig={state.aiExtract}
            parseError={parseError}
            parseNotice={parseNotice}
            onDismissNotice={() => setParseNotice(null)}
            onDismissTask={handleDismissTask}
            onSetAiMode={(enabled) =>
              setState((prev) => ({
                ...prev,
                aiExtract: { ...prev.aiExtract, enabled },
              }))
            }
            onOpenAiConfig={() => {
              setAiTestStatus(null);
              setModelDetectMsg(null);
              setSheet('ai-config');
            }}
            onOpenAllCats={() => setSheet('all-cats')}
            onOpenAddSubcat={() => {
              setNewNameInput('');
              setSheet('add-subcat');
            }}
            onSelectSubcategory={(sc) =>
              setState((prev) => ({ ...prev, activeSubcategory: sc }))
            }
            onDeleteSubcategory={handleDeleteSubcategory}
            onDeleteDocument={handleDeleteDocument}
            onDeleteChapter={handleDeleteChapter}
            onUploadFile={handleUploadFile}
            onPasteText={handlePasteText}
            onToggleSentence={handleToggleSentence}
            onUpdateSentence={handleUpdateSentence}
            onSplitSentence={handleSplitSentence}
            onDeleteSentence={handleDeleteSentence}
            onSelectAllInChapter={handleSelectAllInChapter}
            onCommitToDeck={handleCommitToDeck}
          />
        </div>

        <div
          className={
            activeTab === 'studio'
              ? 'flex-1 min-h-0 flex flex-col liquid-screen-enter'
              : 'hidden'
          }
        >
          <StudioView
            subjects={state.subjects}
            activeSubject={activeSubject}
            deck={activeDeck}
            cards={activeDeckCards}
            aiConfig={state.aiExtract}
            ttsConfig={state.tts}
            ebbinghausIntervals={
              (activeDeck && state.ebbinghausByScope?.[`deck:${activeDeck.id}`]) ||
              (activeDeck &&
                state.ebbinghausByScope?.[`subcat:${activeDeck.subjectId}:${activeDeck.subcategory}`]) ||
              state.ebbinghausByScope?.[`subj:${activeSubject.id}`] ||
              state.ebbinghausIntervals
            }
            deckPrefs={activeDeck ? state.studioPrefsByDeck?.[activeDeck.id] : undefined}
            onUpdateDeckPrefs={handleUpdateDeckPrefs}
            onUpdateDeckMeta={handleUpdateDeckMeta}
            onUpdateCard={handleUpdateCard}
            onRateCard={handleRateCard}
            onBatchRateCards={handleBatchRateCards}
            onBatchDeleteCards={handleBatchDeleteCards}
            onRecordPractice={handleRecordPractice}
            onBatchUpdateCloze={handleBatchUpdateCloze}
            onOpenAiConfig={() => {
              setAiTestStatus(null);
              setModelDetectMsg(null);
              setSheet('ai-config');
            }}
            onAddCard={handleAddCard}
            onDeleteCard={handleDeleteCard}
            onMoveCard={handleMoveCard}
            onMergeCards={handleMergeCards}
            onSplitCard={handleSplitCard}
            onOpenAddSubcat={() => {
              setNewNameInput('');
              setSheet('add-subcat');
            }}
            onSpeakFiltered={(ids) => {
              setPlayerCardIds(ids);
              setPlayerStartCardId(ids[0] || null);
              setPlayerAutoPlayNonce((n) => n + 1);
              setActiveTab('player');
            }}
          />
        </div>

        <div
          className={
            activeTab === 'player'
              ? 'flex-1 min-h-0 flex flex-col liquid-screen-enter'
              : 'hidden'
          }
        >
          <PlayerView
            activeSubject={activeSubject}
            activeSubcategory={state.activeSubcategory}
            deck={activeDeck}
            cards={playerCards}
            allCards={state.cards}
            allDecks={state.decks}
            initialCardId={playerStartCardId}
            autoPlayNonce={playerAutoPlayNonce}
            ttsConfig={state.tts}
            aiConfig={state.aiExtract}
            asmrPersonas={state.asmrPersonas || INITIAL_APP_STATE.asmrPersonas || []}
            activeAsmrPersonaId={
              state.activeAsmrPersonaId || INITIAL_APP_STATE.activeAsmrPersonaId || 'persona_senior_f'
            }
            asmrStories={state.asmrStories || []}
            asmrSettings={state.asmrSettings || INITIAL_APP_STATE.asmrSettings!}
            playbackProgress={state.playbackProgress}
            onUpdatePlaybackProgress={handleUpdatePlaybackProgress}
            onRecordPractice={handleRecordPractice}
            onUpdateAsmrSettings={(next: AsmrSettings) =>
              setState((prev) => ({ ...prev, asmrSettings: next }))
            }
            onSelectAsmrPersona={(personaId) =>
              setState((prev) => ({ ...prev, activeAsmrPersonaId: personaId }))
            }
            onSaveAsmrPersona={(persona: AsmrPersona) =>
              setState((prev) => {
                const list = prev.asmrPersonas || INITIAL_APP_STATE.asmrPersonas || [];
                const exists = list.some((p) => p.id === persona.id);
                const nextList = exists
                  ? list.map((p) => (p.id === persona.id ? persona : p))
                  : [...list, persona];
                return {
                  ...prev,
                  asmrPersonas: nextList,
                  activeAsmrPersonaId: persona.id,
                };
              })
            }
            onDeleteAsmrPersona={(personaId) =>
              setState((prev) => {
                const list = prev.asmrPersonas || INITIAL_APP_STATE.asmrPersonas || [];
                if (list.length <= 1) return prev;
                const nextList = list.filter((p) => p.id !== personaId);
                return {
                  ...prev,
                  asmrPersonas: nextList,
                  activeAsmrPersonaId:
                    prev.activeAsmrPersonaId === personaId
                      ? nextList[0]?.id || ''
                      : prev.activeAsmrPersonaId,
                };
              })
            }
            onSaveAsmrStory={(story: AsmrStory) =>
              setState((prev) => ({
                ...prev,
                asmrStories: [story, ...(prev.asmrStories || [])],
              }))
            }
            onUpdateAsmrStory={(story: AsmrStory) =>
              setState((prev) => ({
                ...prev,
                asmrStories: (prev.asmrStories || []).map((s) =>
                  s.id === story.id ? story : s
                ),
              }))
            }
            onDeleteAsmrStory={(storyId) =>
              setState((prev) => ({
                ...prev,
                asmrStories: (prev.asmrStories || []).filter((s) => s.id !== storyId),
              }))
            }
            onUpdateTtsConfig={(tts) => setState((prev) => ({ ...prev, tts }))}
            onOpenAiConfig={() => {
              setAiTestStatus(null);
              setModelDetectMsg(null);
              setSheet('ai-config');
            }}
            onOpenTtsConfig={() => setSheet('tts-config')}
            onGoImport={() => setActiveTab('import')}
          />
        </div>

        {/* Floating Global Mini Player Bar (visible when playing in background on non-Player tabs) */}
        {bgMedia?.isPlaying && activeTab !== 'player' && !kbOpen && !undoToast && (
          <div
            className="absolute left-4 right-4 z-[54] flex items-center justify-between gap-2.5 px-3 py-2 rounded-2xl sheet-surface shadow-lg border app-hairline text-xs"
            style={{ bottom: 'calc(var(--safe-bottom, 0px) + 84px)' }}
          >
            <button
              type="button"
              onClick={() => setActiveTab('player')}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
            >
              <div className="flex items-end gap-0.5 h-3.5 shrink-0">
                <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0s' }} />
                <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-plum)', animationDelay: '0.2s' }} />
                <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.35s' }} />
              </div>
              <div className="min-w-0">
                <div className="font-semibold truncate text-[11px]">{bgMedia.title}</div>
                <div className="text-[10px] app-text-3 truncate">{bgMedia.subtitle}</div>
              </div>
            </button>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => triggerMediaAction('pause')}
                title="暂停播放"
                className="w-7 h-7 rounded-full app-ink-bg flex items-center justify-center active:scale-95 transition"
              >
                <IconPause className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => triggerMediaAction('next')}
                title="下一句"
                className="w-7 h-7 rounded-full ice-surface-2 flex items-center justify-center app-text-2 active:scale-95 transition"
              >
                <IconNext className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Double-Back Android Exit Toast */}
        {exitToast && (
          <div
            className="absolute left-1/2 -translate-x-1/2 z-[56] px-4 py-2 rounded-full app-ink-bg text-xs font-medium shadow-lg whitespace-nowrap pointer-events-none"
            style={{ bottom: 'calc(var(--safe-bottom, 0px) + 92px)' }}
          >
            再按一次返回退出拾句
          </div>
        )}

        {/* 5-Second Floating Undo Toast for Merge / Split / Delete */}
        {undoToast && (
          <div
            className="absolute left-4 right-4 z-[55] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl sheet-surface shadow-lg border app-hairline text-xs"
            style={{ bottom: 'calc(var(--safe-bottom, 0px) + 86px)' }}
          >
            <span className="font-medium truncate">{undoToast.label}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleUndoCards}
                className="px-3 py-1 rounded-xl app-ink-bg font-semibold"
              >
                撤销
              </button>
              <button
                type="button"
                onClick={() => setUndoToast(null)}
                className="app-text-3 px-1"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Liquid Glass Water-Drop Gooey Bottom Tab Bar (auto-hides while typing on soft keyboard) */}
        {!kbOpen && <LiquidBottomNav activeTab={activeTab} onChange={setActiveTab} />}

        {/* ================= GLOBAL SHEETS ================= */}

        {/* All Categories & Subcategories Sheet */}
        {sheet === 'all-cats' && (
          <div
            className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
            onClick={() => setSheet(null)}
          >
            <div
              className="w-full max-w-[412px] max-h-[78vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">全部分类与子分类</h3>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="text-xs app-text-2"
                >
                  关闭
                </button>
              </div>
              <div className="space-y-3 text-xs">
                {state.subjects.map((subj) => (
                  <div key={subj.id} className="p-3 rounded-2xl ice-surface-2 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{subj.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectSubject(subj.id);
                          setSheet(null);
                        }}
                        className="app-ice font-medium"
                      >
                        进入此学科
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {subj.subcategories
                        .filter((sc) => sc !== '全部')
                        .map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => {
                              handleSelectSubject(subj.id);
                              setState((prev) => ({ ...prev, activeSubcategory: sc }));
                              setSheet(null);
                            }}
                            className="px-2.5 py-1 rounded-full ice-card app-text-2"
                          >
                            {sc}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setNewNameInput('');
                    setSheet('add-subject');
                  }}
                  className="py-2.5 rounded-xl ice-surface-2 font-medium inline-flex items-center justify-center gap-1"
                >
                  <IconPlus className="w-3 h-3" />
                  <span>新建学科</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewNameInput('');
                    setSheet('add-subcat');
                  }}
                  className="py-2.5 rounded-xl app-ink-bg font-semibold inline-flex items-center justify-center gap-1"
                >
                  <IconPlus className="w-3 h-3" />
                  <span>新建子分类</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Add Subcategory / Subject Sheet */}
        {(sheet === 'add-subcat' || sheet === 'add-subject') && (
          <div
            className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
            onClick={() => setSheet(null)}
          >
            <div
              className="w-full max-w-[412px] rounded-t-3xl sheet-surface p-5 space-y-4"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  {sheet === 'add-subject'
                    ? '新建学科空间'
                    : `在「${activeSubject.name}」下新建子分类`}
                </h3>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="text-xs app-text-2"
                >
                  取消
                </button>
              </div>
              <input
                type="text"
                value={newNameInput}
                onChange={(e) => setNewNameInput(e.target.value)}
                placeholder={
                  sheet === 'add-subject'
                    ? '例如：医学、计算机、考研数学...'
                    : '例如：近代史纲要、刑法分论、专八作文...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl ice-surface-2 border app-hairline text-xs focus:outline-none"
              />
              <button
                type="button"
                onClick={sheet === 'add-subject' ? handleAddSubject : handleAddSubcategory}
                className="w-full py-2.5 rounded-xl app-ink-bg text-xs font-semibold"
              >
                确认创建
              </button>
            </div>
          </div>
        )}

        {/* 9 Natural Material Tactile Switch & Theme Customizer */}
        {sheet === 'materials' && (
          <div
            className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
            onClick={() => setSheet(null)}
          >
            <div
              className="w-full max-w-[412px] max-h-[82vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">自然材质主题与拟物开关</h3>
                  <p className="text-[11px] app-text-3 mt-0.5">
                    切换后，开关轨道、分类栏与全站主题色将同步变化
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="px-2.5 py-1 rounded-lg ice-surface-2 text-xs app-text-2"
                >
                  完成
                </button>
              </div>

              {/* Live Interactive Demo of Currently Selected Photorealistic WebGL Switch */}
              <div className="p-3.5 rounded-2xl ice-surface-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold">
                    当前材质：{SWITCH_MATERIALS.find((x) => x.id === state.switchMaterial)?.name}
                  </div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    {SWITCH_MATERIALS.find((x) => x.id === state.switchMaterial)?.tagline} · 点击水珠试拨
                  </div>
                </div>
                <MaterialSwitch
                  size="lg"
                  checked={state.theme === 'dark'}
                  material={state.switchMaterial}
                  nightMode={state.theme === 'dark'}
                  syncNightWithPosition
                  onToggle={() =>
                    setState((prev) => ({
                      ...prev,
                      theme: prev.theme === 'light' ? 'dark' : 'light',
                    }))
                  }
                />
              </div>

              {/* 3x3 Photorealistic Macro Material Grid */}
              <div className="grid grid-cols-3 gap-2.5 text-xs text-center">
                {SWITCH_MATERIALS.map((m) => {
                  const active = m.id === state.switchMaterial;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setState((prev) => ({ ...prev, switchMaterial: m.id }))}
                      className={`p-2 rounded-2xl flex flex-col items-center gap-1.5 transition active:scale-95 ${
                        active ? 'app-ice-soft ring-2 ring-current' : 'ice-surface-2'
                      }`}
                    >
                      <div className="w-full aspect-[16/10] rounded-xl overflow-hidden bg-[#F5F3EE] shadow-inner">
                        <img
                          src={`/materials/preview_${m.id}.jpg?v=4`}
                          alt={m.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span className="font-medium leading-tight">{m.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Interactive & Editable Per-Scope Ebbinghaus Forgetting Curve Modal (Lazy-loaded) */}
        {sheet === 'stats' && (
          <Suspense fallback={null}>
          <EbbinghausModal
            subjects={state.subjects}
            decks={state.decks}
            cards={state.cards}
            stats={state.stats}
            initialSubjectId={activeSubject.id}
            initialSubcategory={state.activeSubcategory}
            defaultIntervals={state.ebbinghausIntervals}
            intervalsByScope={state.ebbinghausByScope || {}}
            onUpdateScopeIntervals={(scopeKey, next) =>
              setState((prev) => ({
                ...prev,
                ebbinghausIntervals: scopeKey === 'global' ? next : prev.ebbinghausIntervals,
                ebbinghausByScope: {
                  ...(prev.ebbinghausByScope || {}),
                  [scopeKey]: next,
                },
              }))
            }
            onClose={() => setSheet(null)}
            onStartReview={(subjectId, deckId) => {
              const targetDeck = deckId ? state.decks.find((d) => d.id === deckId) : null;
              const resolvedSubjectId = subjectId || targetDeck?.subjectId;
              if (resolvedSubjectId || deckId) {
                setState((prev) => {
                  const switchingSubj =
                    Boolean(resolvedSubjectId) && resolvedSubjectId !== prev.activeSubjectId;
                  return {
                    ...prev,
                    activeSubjectId: resolvedSubjectId || prev.activeSubjectId,
                    activeSubcategory: switchingSubj ? '全部' : prev.activeSubcategory,
                    activeDeckId: deckId || prev.activeDeckId,
                  };
                });
              }
              setSheet(null);
              const hasAnyCards = state.cards.some(
                (c) =>
                  (!resolvedSubjectId || c.subjectId === resolvedSubjectId) &&
                  (!deckId || c.deckId === deckId)
              );
              setActiveTab(hasAnyCards ? 'studio' : 'import');
            }}
          />
          </Suspense>
        )}

        {/* LLM / AI Big-Model API Configuration Sheet (With Auto Model Detection!) */}
        {sheet === 'ai-config' && (
          <div
            className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
            onClick={() => setSheet(null)}
          >
            <div
              className="w-full max-w-[412px] max-h-[85vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5 text-xs"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">大模型 API 接口配置</h3>
                  <p className="text-[11px] app-text-3 mt-0.5">
                    填入 API Key 后自动检测可用模型（密钥仅存本机）
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="px-2.5 py-1 rounded-lg ice-surface-2 app-text-2"
                >
                  完成
                </button>
              </div>

              {/* 1-Tap Provider Presets */}
              <div className="space-y-1.5">
                <div className="app-text-2 font-medium">快捷填充常见大模型接口</div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { name: 'DeepSeek', url: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat' },
                    { name: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
                    { name: '硅基流动', url: 'https://api.siliconflow.cn/v1/chat/completions', model: 'Qwen/Qwen2.5-7B-Instruct' },
                    { name: '通义千问', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions', model: 'qwen-plus' },
                  ].map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setAiTestStatus(null);
                        setDetectedModels([]);
                        lastDetectSigRef.current = '';
                        setState((prev) => ({
                          ...prev,
                          aiExtract: { ...prev.aiExtract, apiUrl: p.url, model: p.model, enabled: true },
                        }));
                      }}
                      className="px-2.5 py-1 rounded-lg ice-surface-2 app-text hover:opacity-85 transition"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="block app-text-2 mb-1">接口地址（Base URL 或 Chat Completions URL）</label>
                  <input
                    type="text"
                    value={state.aiExtract.apiUrl}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        aiExtract: { ...prev.aiExtract, apiUrl: e.target.value },
                      }))
                    }
                    placeholder="https://api.deepseek.com/v1/chat/completions"
                    className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block app-text-2 mb-1">API Key（填完后自动拉取可用模型）</label>
                  <input
                    type="password"
                    value={state.aiExtract.apiKey}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        aiExtract: { ...prev.aiExtract, apiKey: e.target.value },
                      }))
                    }
                    placeholder="sk-..."
                    className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline font-mono focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="app-text-2">模型名称（Model）</label>
                    <button
                      type="button"
                      disabled={isDetectingModels}
                      onClick={() => {
                        lastDetectSigRef.current = '';
                        runModelDetection();
                      }}
                      className="inline-flex items-center gap-1 app-ice font-medium disabled:opacity-50"
                    >
                      <IconRefresh className={`w-3 h-3 ${isDetectingModels ? 'animate-spin' : ''}`} />
                      <span>{isDetectingModels ? '检测中...' : '检测可用模型'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={state.aiExtract.model}
                    onChange={(e) =>
                      setState((prev) => ({
                        ...prev,
                        aiExtract: { ...prev.aiExtract, model: e.target.value },
                      }))
                    }
                    placeholder="deepseek-chat / gpt-4o-mini / qwen-plus"
                    className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
                  />

                  {/* Live Auto-Detected Models Picker */}
                  {modelDetectMsg && (
                    <div className="mt-1.5 text-[11px] app-text-2">{modelDetectMsg}</div>
                  )}
                  {detectedModels.length > 0 && (
                    <div className="mt-2 p-2.5 rounded-xl ice-surface-2 space-y-2">
                      {detectedModels.length > 8 && (
                        <input
                          type="text"
                          value={modelSearch}
                          onChange={(e) => setModelSearch(e.target.value)}
                          placeholder={`搜索 ${detectedModels.length} 个可用模型...`}
                          className="w-full px-2.5 py-1.5 rounded-lg ice-card text-[11px] focus:outline-none"
                        />
                      )}
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto no-scrollbar">
                        {detectedModels
                          .filter(
                            (m) =>
                              !modelSearch.trim() ||
                              m.toLowerCase().includes(modelSearch.trim().toLowerCase())
                          )
                          .slice(0, 40)
                          .map((m) => {
                            const selected = state.aiExtract.model === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  setState((prev) => ({
                                    ...prev,
                                    aiExtract: { ...prev.aiExtract, model: m },
                                  }))
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-mono transition ${
                                  selected ? 'app-ink-bg font-semibold' : 'ice-card app-text-2'
                                }`}
                              >
                                {m}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl ice-surface-2 cursor-pointer">
                <span>上传文档时启用 AI 智能提炼必背句</span>
                <input
                  type="checkbox"
                  checked={state.aiExtract.enabled}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      aiExtract: { ...prev.aiExtract, enabled: e.target.checked },
                    }))
                  }
                />
              </label>

              {aiTestStatus && (
                <div className="p-2.5 rounded-xl ice-surface-2 app-text-2">{aiTestStatus}</div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!state.aiExtract.apiUrl.trim() || !state.aiExtract.apiKey.trim()) {
                      setAiTestStatus('请先填写接口地址和 API Key');
                      return;
                    }
                    setAiTestStatus('正在测试接口连通性...');
                    try {
                      const res = await callLlmChat(
                        state.aiExtract.apiUrl.trim(),
                        state.aiExtract.apiKey.trim(),
                        {
                          model: state.aiExtract.model || 'deepseek-chat',
                          max_tokens: 8,
                          messages: [{ role: 'user', content: 'hi' }],
                        },
                        20000
                      );
                      if (res.ok) setAiTestStatus('连接成功！大模型 API 可正常用于拆句提炼。');
                      else setAiTestStatus(`接口返回状态码 ${res.status}，请点上方「检测可用模型」选用正确模型名。`);
                    } catch (err) {
                      setAiTestStatus(
                        `请求失败：${err instanceof Error ? err.message : '网络受限'}`
                      );
                    }
                  }}
                  className="py-2.5 rounded-xl ice-surface-2 font-medium"
                >
                  测试连接
                </button>
                <button
                  type="button"
                  onClick={() => setSheet(null)}
                  className="py-2.5 rounded-xl app-ink-bg font-semibold"
                >
                  保存配置
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Direct Global Breeze TTS Configuration Sheet (Lazy-loaded, accessible from 管理 AND 朗读!) */}
        {sheet === 'tts-config' && (
          <Suspense fallback={null}>
            <TtsConfigModal
              ttsConfig={state.tts}
              onUpdateTtsConfig={(tts) => setState((prev) => ({ ...prev, tts }))}
              onClose={() => setSheet(null)}
            />
          </Suspense>
        )}

        {/* Content & Data Management Center (Lazy-loaded) */}
        {sheet === 'manage' && (
          <Suspense fallback={null}>
            <ManageCenterModal
              subjects={state.subjects}
              documents={state.documents}
              decks={state.decks}
              cards={state.cards}
              voices={state.tts.voices}
              activeVoiceId={state.tts.activeVoiceId}
              aiConfigured={Boolean(state.aiExtract.apiKey.trim())}
              ttsConfigured={Boolean(state.tts.apiUrl.trim() && state.tts.apiKey.trim())}
              onClose={() => setSheet(null)}
              onOpenAiConfig={() => {
                setAiTestStatus(null);
                setModelDetectMsg(null);
                setSheet('ai-config');
              }}
              onOpenTtsPlayer={() => {
                setSheet('tts-config');
              }}
              onSelectVoice={(voiceId) =>
                setState((prev) => ({
                  ...prev,
                  tts: { ...prev.tts, activeVoiceId: voiceId },
                }))
              }
              onDeleteVoice={(voiceId) =>
                setState((prev) => {
                  if (prev.tts.voices.length <= 1) return prev;
                  const nextVoices = prev.tts.voices.filter((v) => v.id !== voiceId);
                  return {
                    ...prev,
                    tts: {
                      ...prev.tts,
                      voices: nextVoices,
                      activeVoiceId:
                        prev.tts.activeVoiceId === voiceId
                          ? nextVoices[0]?.id || ''
                          : prev.tts.activeVoiceId,
                    },
                  };
                })
              }
              onRenameDeck={(deckId, nextTitle) => {
                const target = state.decks.find((d) => d.id === deckId);
                if (!target) return;
                handleUpdateDeckMeta(deckId, {
                  title: nextTitle,
                  subjectId: target.subjectId,
                  subcategory: target.subcategory,
                });
              }}
              onDeleteDeck={handleDeleteDeck}
              onDeleteDocument={handleDeleteDocument}
              onDeleteSubcategory={handleDeleteSubcategory}
              onDeleteSubject={handleDeleteSubject}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              onResetAll={handleResetAll}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default App;
