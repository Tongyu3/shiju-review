import React, { useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_APP_STATE } from './data/seedData';
import type {
  AnalyzingTask,
  AppState,
  AsmrPersona,
  AsmrSettings,
  AsmrStory,
  ImportedDocument,
  StudyCard,
  StudyDeck,
  SubjectSpace,
} from './types';
import { parsePastedTextDocument, parseUploadedDocument } from './services/docParser';
import { callLlmChat, fetchAvailableModels } from './services/llmService';
import { BookshelfView } from './components/BookshelfView';
import { ANALYZING_SUBCAT_KEY, ExtractView } from './components/ExtractView';
import { StudioView } from './components/StudioView';
import { PlayerView } from './components/PlayerView';
import { MaterialSwitch, SWITCH_MATERIALS } from './components/MaterialSwitch';
import { ManageCenterModal } from './components/ManageCenterModal';
import { EbbinghausModal } from './components/EbbinghausModal';
import { TtsConfigModal } from './components/TtsConfigModal';
import { LiquidBottomNav, type NavTabKey } from './components/LiquidBottomNav';
import { IconPlus, IconRefresh, IconSliders } from './components/Icons';

const STORAGE_KEY = 'shiju_app_state_v2';

type TabKey = NavTabKey;

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_APP_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const parsedTts = { ...INITIAL_APP_STATE.tts, ...(parsed.tts || {}) };
    if (!parsedTts.apiUrl?.trim()) {
      parsedTts.apiUrl = 'https://api.breeze.blue/v1';
    }
    if (!parsedTts.model?.trim() || parsedTts.model === 'breeze-tts-1') {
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

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  // Sync Android native status bar icon contrast & query exact native safe-area insets on mount
  useEffect(() => {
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
                    nextSentences.push({ ...s, text: parts[0], tag });
                    nextSentences.push({
                      ...s,
                      id: `s_split_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      text: parts[1],
                      tag,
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

  const handlePasteText = (title: string, text: string) => {
    const doc = parsePastedTextDocument(title, text, activeSubject.id, state.activeSubcategory);
    setState((prev) => ({
      ...prev,
      documents: [doc, ...prev.documents],
    }));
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
      state.activeSubcategory !== '全部'
        ? state.activeSubcategory
        : activeSubject.subcategories[1] || '默认';

    const existingDeck = state.decks.find(
      (d) => d.subjectId === activeSubject.id && d.title === cleanTitle
    );

    const deckId = existingDeck?.id || `deck_${Date.now()}`;
    const existingCount = state.cards.filter((c) => c.deckId === deckId).length;
    const now = Date.now();

    const newCards: StudyCard[] = selectedSentences.map((s, idx) => ({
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
      cards: [...prev.cards, ...newCards],
    }));

    setPlayerCardIds(null);
    setActiveTab('studio');
  };

  // Studio card operations (stamps accurate firstStudiedAt & reviewHistory per card for true per-scope tracking)
  const handleUpdateCard = (updated: StudyCard) => {
    const nowTs = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);
    setState((prev) => {
      const old = prev.cards.find((c) => c.id === updated.id);
      const masteryChanged = old && old.mastered !== updated.mastered;
      const stamped: StudyCard = masteryChanged
        ? {
            ...updated,
            firstStudiedAt: old?.firstStudiedAt || updated.firstStudiedAt || nowTs,
            lastReviewedAt: nowTs,
            reviewHistory: [...(old?.reviewHistory || []), nowTs],
          }
        : updated;

      let nextStreak = prev.stats.streakDays;
      let nextLastDate = prev.stats.lastStudyDate;
      if (masteryChanged && nextLastDate !== todayStr) {
        nextStreak = prev.stats.streakDays + 1;
        nextLastDate = todayStr;
      }

      return {
        ...prev,
        cards: prev.cards.map((c) => (c.id === updated.id ? stamped : c)),
        stats: {
          ...prev.stats,
          streakDays: nextStreak,
          lastStudyDate: nextLastDate,
        },
      };
    });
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

  const handleDeleteCard = (cardId: string) => {
    setState((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
    }));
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
    const first = state.cards.find((c) => c.id === firstId);
    const second = state.cards.find((c) => c.id === secondId);
    if (!first || !second) return;
    const merged: StudyCard = {
      ...first,
      text: `${first.text} ${second.text}`.trim(),
      clozeTerms: Array.from(new Set([...first.clozeTerms, ...second.clozeTerms])),
      note: [first.note, second.note].filter(Boolean).join('；'),
    };
    setState((prev) => ({
      ...prev,
      cards: prev.cards
        .filter((c) => c.id !== secondId)
        .map((c) => (c.id === firstId ? merged : c)),
    }));
  };

  const handleSplitCard = (cardId: string) => {
    const card = state.cards.find((c) => c.id === cardId);
    if (!card || card.text.length < 10) return;
    const mid = Math.floor(card.text.length / 2);
    // Prefer splitting near punctuation close to midpoint
    const punctMatch = card.text.slice(Math.max(4, mid - 12), mid + 14).search(/[，。；,;、]/);
    const splitAt = punctMatch >= 0 ? Math.max(4, mid - 12) + punctMatch + 1 : mid;
    const part1 = card.text.slice(0, splitAt).trim();
    const part2 = card.text.slice(splitAt).trim();
    if (!part1 || !part2) return;

    const secondCard: StudyCard = {
      ...card,
      id: `card_split_${Date.now()}`,
      text: part2,
      clozeTerms: card.clozeTerms.filter((t) => part2.includes(t)),
      note: '',
      order: card.order + 0.5,
    };

    const nextDeckCards = state.cards
      .filter((c) => c.deckId === card.deckId)
      .map((c) =>
        c.id === card.id
          ? { ...c, text: part1, clozeTerms: card.clozeTerms.filter((t) => part1.includes(t)) }
          : c
      )
      .concat(secondCard)
      .sort((a, b) => a.order - b.order)
      .map((c, i) => ({ ...c, order: i }));

    const nextMap = new Map(nextDeckCards.map((c) => [c.id, c]));
    setState((prev) => ({
      ...prev,
      cards: [
        ...prev.cards.filter((c) => c.deckId !== card.deckId),
        ...Array.from(nextMap.values()),
      ],
    }));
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
    setState((prev) => ({
      ...prev,
      activeSubcategory:
        prev.activeSubjectId === subjectId && prev.activeSubcategory === subcat
          ? '全部'
          : prev.activeSubcategory,
      subjects: prev.subjects.map((s) =>
        s.id === subjectId
          ? { ...s, subcategories: s.subcategories.filter((sc) => sc !== subcat) }
          : s
      ),
    }));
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

  const handleResetAll = () => {
    setPlayerCardIds(null);
    setPlayerStartCardId(null);
    setState(INITIAL_APP_STATE);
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

      {/* Mobile App Container (Exact 100dvh on mobile so bottom dock is NEVER clipped by browser bars) */}
      <div className="relative w-full h-full sm:h-[820px] sm:max-w-[412px] sm:rounded-[38px] sm:border sm:border-white/50 sm:shadow-2xl overflow-hidden app-bg flex flex-col">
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

        {/* Active Screen with Silky Liquid Transition */}
        <div key={activeTab} className="flex-1 min-h-0 flex flex-col liquid-screen-enter">
        {activeTab === 'home' && (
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
              setPlayerCardIds(null);
              setState((prev) => ({ ...prev, activeDeckId: deckId }));
              setActiveTab('studio');
            }}
          />
        )}

        {activeTab === 'import' && (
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
        )}

        {activeTab === 'studio' && (
          <StudioView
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
            onUpdateCard={handleUpdateCard}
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
        )}

        {activeTab === 'player' && (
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
        )}
        </div>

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

        {/* Interactive & Editable Per-Scope Ebbinghaus Forgetting Curve Modal */}
        {sheet === 'stats' && (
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
              if (subjectId) {
                setState((prev) => ({
                  ...prev,
                  activeSubjectId: subjectId,
                  activeDeckId: deckId || prev.activeDeckId,
                }));
              } else if (deckId) {
                setState((prev) => ({ ...prev, activeDeckId: deckId }));
              }
              setSheet(null);
              const hasAnyCards = state.cards.some(
                (c) => (!subjectId || c.subjectId === subjectId) && (!deckId || c.deckId === deckId)
              );
              setActiveTab(hasAnyCards ? 'studio' : 'import');
            }}
          />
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

        {/* Direct Global Breeze TTS Configuration Sheet (accessible from 管理 AND 朗读!) */}
        {sheet === 'tts-config' && (
          <TtsConfigModal
            ttsConfig={state.tts}
            onUpdateTtsConfig={(tts) => setState((prev) => ({ ...prev, tts }))}
            onClose={() => setSheet(null)}
          />
        )}

        {/* Content & Data Management Center */}
        {sheet === 'manage' && (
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
            onDeleteDeck={handleDeleteDeck}
            onDeleteDocument={handleDeleteDocument}
            onDeleteSubcategory={handleDeleteSubcategory}
            onDeleteSubject={handleDeleteSubject}
            onResetAll={handleResetAll}
          />
        )}
      </div>
    </div>
  );
};

export default App;
