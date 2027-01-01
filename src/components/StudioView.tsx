import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiExtractConfig,
  ClozeDifficulty,
  FocusSessionProgress,
  ReviewRating,
  StudyCard,
  StudyDeck,
  StudioDeckPrefs,
  SubjectSpace,
  TtsConfig,
} from '../types';
import {
  buildClickableSplitTokens,
  distributeClozeTermsForSplit,
  EN_STOPWORDS,
  extractLocalKeywords,
  findSmartSplitPoints,
  findSplitKeywordConflict,
  pickDefaultSplitIndex,
  segmentNaturalWords,
  ZH_STOPWORDS,
} from '../services/cardSplitter';
import { exportDeckDocument } from '../services/exportService';
import { extractSmartClozeBatch } from '../services/llmService';
import {
  notifyPlaybackPreempted,
  speakCardSentence,
  stopAllPlayback,
} from '../services/ttsService';
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconChevronDown,
  IconEdit,
  IconExport,
  IconMerge,
  IconMoreHorizontal,
  IconNext,
  IconPlay,
  IconPlus,
  IconPrev,
  IconSearch,
  IconSparkle,
  IconSpeaker,
  IconSplit,
  IconTrash,
  IconX,
} from './Icons';

interface SegmentToken {
  text: string;
  isPunct: boolean;
  isManual: boolean;
  manualRank: number; // 0 = highest priority, -1 = not manual/AI
  isStopword: boolean;
}

export interface CardSplitPayload {
  part1Text: string;
  part2Text: string;
  part1ClozeTerms: string[];
  part2ClozeTerms: string[];
}

interface StudioViewProps {
  subjects: SubjectSpace[];
  activeSubject: SubjectSpace;
  deck: StudyDeck | null;
  cards: StudyCard[];
  aiConfig: AiExtractConfig;
  ttsConfig: TtsConfig;
  ebbinghausIntervals: number[];
  deckPrefs?: StudioDeckPrefs;
  onUpdateDeckPrefs: (deckId: string, prefs: StudioDeckPrefs) => void;
  onUpdateDeckMeta: (
    deckId: string,
    patch: { title: string; subjectId: string; subcategory: string }
  ) => void;
  onUpdateCard: (card: StudyCard) => void;
  onRateCard: (cardId: string, rating: ReviewRating) => void;
  onBatchRateCards: (cardIds: string[], rating: ReviewRating) => void;
  onBatchDeleteCards: (cardIds: string[]) => void;
  onRecordPractice: (cardIds: string[], source: 'cloze' | 'audio') => void;
  onBatchUpdateCloze: (updates: Record<string, string[]>) => void;
  onOpenAiConfig: () => void;
  onAddCard: (text: string, chapterTitle: string, note: string) => void;
  onDeleteCard: (cardId: string) => void;
  onMoveCard: (cardId: string, dir: -1 | 1) => void;
  onMergeCards: (firstId: string, secondId: string) => void;
  onSplitCard: (cardId: string, payload: CardSplitPayload) => void;
  onOpenAddSubcat: () => void;
  onSpeakFiltered: (cardIds: string[]) => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  subjects,
  activeSubject,
  deck,
  cards,
  aiConfig,
  ttsConfig,
  ebbinghausIntervals,
  deckPrefs,
  onUpdateDeckPrefs,
  onUpdateDeckMeta,
  onUpdateCard,
  onRateCard,
  onBatchRateCards,
  onBatchDeleteCards,
  onRecordPractice,
  onBatchUpdateCloze,
  onOpenAiConfig,
  onAddCard,
  onDeleteCard,
  onMoveCard,
  onMergeCards,
  onSplitCard,
  onOpenAddSubcat,
  onSpeakFiltered,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'unmastered' | 'cloze'>(
    deckPrefs?.filterMode || 'all'
  );
  const [chapterFilter, setChapterFilter] = useState<string>(
    deckPrefs?.chapterFilter || '全部章节'
  );
  const [clozeDifficulty, setClozeDifficulty] = useState<ClozeDifficulty>(
    deckPrefs?.clozeDifficulty || 'medium'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [showChapterPicker, setShowChapterPicker] = useState(false);
  const [showToolbox, setShowToolbox] = useState(false);
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [actionCard, setActionCard] = useState<{
    card: StudyCard;
    nextCard?: StudyCard;
    index: number;
  } | null>(null);

  // Batch multi-select mode for rapid cleanup / batch mastery
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);

  // Deck rename & re-categorize sheet
  const [showDeckEdit, setShowDeckEdit] = useState(false);
  const [deckEditTitle, setDeckEditTitle] = useState('');
  const [deckEditSubjId, setDeckEditSubjId] = useState('');
  const [deckEditSubcat, setDeckEditSubcat] = useState('');

  // Touch swipe tracker for Focus Flashcard Mode
  const focusSwipeRef = useRef<{ x: number; y: number } | null>(null);

  // Full-screen Focused Flashcard Recitation Mode (locked queue snapshot so rating 'mastered' NEVER skips cards!)
  const [focusModeOpen, setFocusModeOpen] = useState(false);
  const [focusQueueIds, setFocusQueueIds] = useState<string[]>([]);
  const [focusIndex, setFocusIndex] = useState(0);
  const [focusShowAll, setFocusShowAll] = useState(false);
  const [focusSummary, setFocusSummary] = useState<{
    mastered: number;
    fuzzy: number;
    forgot: number;
    retryIds: string[];
  } | null>(null);
  const focusTalliesRef = useRef<{ mastered: number; fuzzy: number; forgot: number; retryIds: string[] }>({
    mastered: 0,
    fuzzy: 0,
    forgot: 0,
    retryIds: [],
  });
  const lastDeckIdRef = useRef<string>(deck?.id || '');

  // Restore saved prefs when switching to a different deck
  useEffect(() => {
    const nextDeckId = deck?.id || '';
    if (nextDeckId && nextDeckId !== lastDeckIdRef.current) {
      lastDeckIdRef.current = nextDeckId;
      setFilterMode(deckPrefs?.filterMode || 'all');
      setChapterFilter(deckPrefs?.chapterFilter || '全部章节');
      setClozeDifficulty(deckPrefs?.clozeDifficulty || 'medium');
      setSearchQuery('');
      setFocusModeOpen(false);
      setFocusIndex(0);
    }
  }, [deck?.id]);

  // Persist prefs whenever user adjusts filter / cloze difficulty / focus session
  const persistPrefs = (patch: Partial<StudioDeckPrefs>) => {
    if (!deck) return;
    onUpdateDeckPrefs(deck.id, {
      clozeDifficulty: patch.clozeDifficulty ?? clozeDifficulty,
      filterMode: patch.filterMode ?? filterMode,
      chapterFilter: patch.chapterFilter ?? chapterFilter,
      focusSession: 'focusSession' in patch ? patch.focusSession : deckPrefs?.focusSession,
    });
  };

  const saveFocusProgress = (
    queueIds: string[],
    index: number,
    tallies: { mastered: number; fuzzy: number; forgot: number; retryIds: string[] }
  ) => {
    if (!deck) return;
    const session: FocusSessionProgress = {
      queueIds,
      index: Math.max(0, Math.min(Math.max(0, queueIds.length - 1), index)),
      mastered: tallies.mastered,
      fuzzy: tallies.fuzzy,
      forgot: tallies.forgot,
      retryIds: [...tallies.retryIds],
      updatedAt: Date.now(),
    };
    persistPrefs({ focusSession: session });
  };

  const clearFocusProgress = () => {
    persistPrefs({ focusSession: undefined });
  };

  // LLM Smart Cloze extraction state
  const [isAiClozing, setIsAiClozing] = useState(false);
  const [aiClozeStatus, setAiClozeStatus] = useState<string | null>(null);
  const autoClozedDeckRef = useRef<string>('');

  // Inline card audio playback (clicking card's top-right speaker plays immediately right here!)
  const [speakingCardId, setSpeakingCardId] = useState<string | null>(null);
  const [inlineAudioStatus, setInlineAudioStatus] = useState<string | null>(null);
  const inlineSpeakSessionRef = useRef(0);

  useEffect(() => {
    const onPreempt = (ev: Event) => {
      const src = (ev as CustomEvent<{ source?: string }>).detail?.source;
      if (src !== 'studio') {
        inlineSpeakSessionRef.current += 1;
        setSpeakingCardId(null);
      }
    };
    window.addEventListener('shiju-playback-preempted', onPreempt);
    return () => {
      window.removeEventListener('shiju-playback-preempted', onPreempt);
    };
  }, []);

  const handleInlineSpeakCard = async (card: StudyCard) => {
    if (speakingCardId === card.id) {
      inlineSpeakSessionRef.current += 1;
      stopAllPlayback();
      setSpeakingCardId(null);
      setInlineAudioStatus(null);
      return;
    }

    notifyPlaybackPreempted('studio');
    const sessionId = ++inlineSpeakSessionRef.current;
    const voiceName =
      ttsConfig.voices.find((v) => v.id === ttsConfig.activeVoiceId)?.name || '当前音色';
    setSpeakingCardId(card.id);
    setInlineAudioStatus(`准备使用「${voiceName}」朗读...`);

    try {
      const res = await speakCardSentence(card.text, ttsConfig, {
        onStage: (st) => {
          if (inlineSpeakSessionRef.current !== sessionId) return;
          if (st === 'cache') setInlineAudioStatus(`「${voiceName}」本地缓存播放中（零额度）`);
          else if (st === 'generating') setInlineAudioStatus(`「${voiceName}」正在生成语音并入库...`);
          else if (st === 'playing') setInlineAudioStatus(`「${voiceName}」朗读中（已存入缓存）`);
          else setInlineAudioStatus('系统语音朗读中...');
        },
      });
      if (inlineSpeakSessionRef.current !== sessionId) return;
      onRecordPractice([card.id], 'audio');
      if (res.breezeError) {
        setInlineAudioStatus(`外接音色未连通(${res.breezeError})，已用系统语音读完`);
      } else {
        setInlineAudioStatus(null);
      }
      setSpeakingCardId(null);
    } catch (err) {
      if (inlineSpeakSessionRef.current === sessionId) {
        setSpeakingCardId(null);
        setInlineAudioStatus(err instanceof Error ? err.message : '朗读失败');
      }
    }
  };

  // Edit / New Card Modal state
  const [editingCard, setEditingCard] = useState<StudyCard | null>(null);
  const [editText, setEditText] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editChapter, setEditChapter] = useState('');
  const [newClozeInput, setNewClozeInput] = useState('');
  const [editClozeTerms, setEditClozeTerms] = useState<string[]>([]);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newText, setNewText] = useState('');
  const [newChapter, setNewChapter] = useState('第一章 · 自定义补充');
  const [newNote, setNewNote] = useState('');

  // Export sheet
  const [showExport, setShowExport] = useState(false);
  const [exportNotes, setExportNotes] = useState(true);
  const [exportMaskCloze, setExportMaskCloze] = useState(false);

  // Interactive Card Split Modal state (user picks exact split position + auto cloze preservation)
  const [splittingCard, setSplittingCard] = useState<StudyCard | null>(null);
  const [splitIndex, setSplitIndex] = useState(0);
  const [splitAutoFillCloze, setSplitAutoFillCloze] = useState(true);
  const [splitPart1Terms, setSplitPart1Terms] = useState<string[]>([]);
  const [splitPart2Terms, setSplitPart2Terms] = useState<string[]>([]);
  const [splitPart1Input, setSplitPart1Input] = useState('');
  const [splitPart2Input, setSplitPart2Input] = useState('');
  const [splitAiLoading, setSplitAiLoading] = useState(false);
  const [splitAiMsg, setSplitAiMsg] = useState<string | null>(null);
  const splitAiReqIdRef = useRef(0);

  const studioBackRef = useRef({
    focusModeOpen,
    splittingCard: Boolean(splittingCard),
    editingCard: Boolean(editingCard),
    showDeckEdit,
    showNewModal,
    showExport,
    showChapterPicker,
    batchMode,
  });
  studioBackRef.current = {
    focusModeOpen,
    splittingCard: Boolean(splittingCard),
    editingCard: Boolean(editingCard),
    showDeckEdit,
    showNewModal,
    showExport,
    showChapterPicker,
    batchMode,
  };

  useEffect(() => {
    const onBack = (e: Event) => {
      const cur = studioBackRef.current;
      if (cur.focusModeOpen) {
        setFocusSummary(null);
        setFocusModeOpen(false);
        e.preventDefault();
      } else if (cur.splittingCard) {
        splitAiReqIdRef.current += 1;
        setSplittingCard(null);
        setSplitAiLoading(false);
        setSplitAiMsg(null);
        e.preventDefault();
      } else if (cur.editingCard) {
        setEditingCard(null);
        e.preventDefault();
      } else if (cur.showDeckEdit) {
        setShowDeckEdit(false);
        e.preventDefault();
      } else if (cur.showNewModal) {
        setShowNewModal(false);
        e.preventDefault();
      } else if (cur.showExport) {
        setShowExport(false);
        e.preventDefault();
      } else if (cur.showChapterPicker) {
        setShowChapterPicker(false);
        e.preventDefault();
      } else if (cur.batchMode) {
        setBatchMode(false);
        setBatchSelectedIds([]);
        e.preventDefault();
      }
    };
    window.addEventListener('shiju-back-child', onBack);
    return () => window.removeEventListener('shiju-back-child', onBack);
  }, []);

  const clearRevealedForCard = (cardId: string) => {
    setRevealedKeys((prev) => {
      const prefix = `${cardId}_`;
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(prefix)) {
          changed = true;
        } else {
          next[k] = v;
        }
      }
      return changed ? next : prev;
    });
  };

  const closeSplitter = () => {
    splitAiReqIdRef.current += 1;
    setSplittingCard(null);
    setSplitAiLoading(false);
    setSplitAiMsg(null);
    setSplitPart1Input('');
    setSplitPart2Input('');
  };

  const openSplitter = (card: StudyCard) => {
    const cleanLen = card.text.trim().length;
    if (cleanLen < 6) {
      setAiClozeStatus('该卡片字数过短，无需拆分');
      return;
    }
    splitAiReqIdRef.current += 1;
    const defaultIdx = pickDefaultSplitIndex(card.text, card.clozeTerms);
    const p1 = card.text.slice(0, defaultIdx).trim();
    const p2 = card.text.slice(defaultIdx).trim();
    const alloc = distributeClozeTermsForSplit(card.clozeTerms, p1, p2, {
      autoFillMissing: true,
    });
    setSplittingCard(card);
    setSplitIndex(defaultIdx);
    setSplitAutoFillCloze(true);
    setSplitPart1Terms(alloc.part1Terms);
    setSplitPart2Terms(alloc.part2Terms);
    setSplitPart1Input('');
    setSplitPart2Input('');
    setSplitAiMsg(null);
    setSplitAiLoading(false);
  };

  const applySplitIndexChange = (nextIdx: number, autoFill = splitAutoFillCloze) => {
    if (!splittingCard) return;
    splitAiReqIdRef.current += 1;
    setSplitAiLoading(false);
    const clamped = Math.max(1, Math.min(splittingCard.text.length - 1, nextIdx));
    setSplitIndex(clamped);
    const p1 = splittingCard.text.slice(0, clamped).trim();
    const p2 = splittingCard.text.slice(clamped).trim();
    const alloc = distributeClozeTermsForSplit(splittingCard.clozeTerms, p1, p2, {
      autoFillMissing: autoFill,
    });
    setSplitPart1Terms(alloc.part1Terms);
    setSplitPart2Terms(alloc.part2Terms);
    setSplitAiMsg(null);
  };

  const runAiClozeForSplitPreview = async () => {
    if (!splittingCard) return;
    if (!aiConfig.apiUrl.trim() || !aiConfig.apiKey.trim()) {
      setSplitAiMsg('尚未配置大模型 API，当前已自动使用本地分词提取关键词');
      return;
    }
    const p1 = splittingCard.text.slice(0, splitIndex).trim();
    const p2 = splittingCard.text.slice(splitIndex).trim();
    if (!p1 || !p2) return;
    const reqId = ++splitAiReqIdRef.current;
    setSplitAiLoading(true);
    setSplitAiMsg('大模型正在为拆分后的两张卡精准划重点...');
    try {
      const res = await extractSmartClozeBatch(
        [
          { id: 'split_p1', text: p1 },
          { id: 'split_p2', text: p2 },
        ],
        aiConfig.apiUrl,
        aiConfig.apiKey,
        aiConfig.model
      );
      if (splitAiReqIdRef.current !== reqId) return;
      if (res.split_p1 && res.split_p1.length > 0) {
        const valid1 = res.split_p1.filter((t) => t && p1.includes(t));
        if (valid1.length > 0) {
          setSplitPart1Terms((prev) => Array.from(new Set([...prev, ...valid1])));
        }
      }
      if (res.split_p2 && res.split_p2.length > 0) {
        const valid2 = res.split_p2.filter((t) => t && p2.includes(t));
        if (valid2.length > 0) {
          setSplitPart2Terms((prev) => Array.from(new Set([...prev, ...valid2])));
        }
      }
      setSplitAiMsg('已完成 AI 考点划词，点击词条可增删');
    } catch (err) {
      if (splitAiReqIdRef.current !== reqId) return;
      setSplitAiMsg(
        `AI 划词失败（${err instanceof Error ? err.message : '网络异常'}），已保留自动分配词条`
      );
    } finally {
      if (splitAiReqIdRef.current === reqId) {
        setSplitAiLoading(false);
      }
    }
  };

  // Long-press on any card directly opens the editor
  const cardLongPressTimer = useRef<number | null>(null);
  const cardPressStart = useRef<{ x: number; y: number } | null>(null);

  const startStudioLongPress = (e: React.PointerEvent, card: StudyCard) => {
    cardPressStart.current = { x: e.clientX, y: e.clientY };
    if (cardLongPressTimer.current) window.clearTimeout(cardLongPressTimer.current);
    cardLongPressTimer.current = window.setTimeout(() => {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(18);
        } catch {
          // ignore
        }
      }
      openEditor(card);
    }, 450);
  };

  const moveStudioLongPress = (e: React.PointerEvent) => {
    if (!cardPressStart.current || !cardLongPressTimer.current) return;
    if (
      Math.abs(e.clientX - cardPressStart.current.x) > 10 ||
      Math.abs(e.clientY - cardPressStart.current.y) > 10
    ) {
      window.clearTimeout(cardLongPressTimer.current);
      cardLongPressTimer.current = null;
    }
  };

  const cancelStudioLongPress = () => {
    if (cardLongPressTimer.current) {
      window.clearTimeout(cardLongPressTimer.current);
      cardLongPressTimer.current = null;
    }
    cardPressStart.current = null;
  };

  const sortedCards = useMemo(() => [...cards].sort((a, b) => a.order - b.order), [cards]);
  const chapters = useMemo(
    () => Array.from(new Set(sortedCards.map((c) => c.chapterTitle || '未分章节'))),
    [sortedCards]
  );

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedCards.filter((c) => {
      if (chapterFilter !== '全部章节' && (c.chapterTitle || '未分章节') !== chapterFilter) {
        return false;
      }
      if (filterMode === 'unmastered' && c.mastered) return false;
      if (filterMode === 'cloze' && c.clozeTerms.length === 0) return false;
      if (
        q &&
        !c.text.toLowerCase().includes(q) &&
        !c.note.toLowerCase().includes(q) &&
        !(c.chapterTitle || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sortedCards, filterMode, chapterFilter, searchQuery]);

  const openEditor = (card: StudyCard) => {
    setEditingCard(card);
    setEditText(card.text);
    setEditNote(card.note);
    setEditChapter(card.chapterTitle);
    setEditClozeTerms([...card.clozeTerms]);
    setNewClozeInput('');
  };

  // Run LLM batch exam-keyword extraction for cards missing clozeTerms (persisted locally so only paid ONCE!)
  const runAiSmartCloze = async (targetCards: StudyCard[], forceAll = false) => {
    if (!aiConfig.apiUrl.trim() || !aiConfig.apiKey.trim()) {
      setAiClozeStatus('尚未配置大模型 API，当前已启用本地中文分词智能挖空');
      return;
    }
    const needList = forceAll
      ? targetCards
      : targetCards.filter((c) => c.clozeTerms.length === 0);
    if (needList.length === 0) {
      setAiClozeStatus('当前筛选卡片均已完成 AI 考点划词');
      return;
    }

    setIsAiClozing(true);
    const batchSize = 12;
    let updatedTotal = 0;

    try {
      for (let i = 0; i < needList.length; i += batchSize) {
        const chunk = needList.slice(i, i + batchSize);
        setAiClozeStatus(
          `大模型正在划重点挖空 (${Math.min(i + chunk.length, needList.length)}/${needList.length})...`
        );
        const batchResult = await extractSmartClozeBatch(
          chunk.map((c) => ({ id: c.id, text: c.text })),
          aiConfig.apiUrl,
          aiConfig.apiKey,
          aiConfig.model
        );
        const keysCount = Object.keys(batchResult).length;
        if (keysCount > 0) {
          onBatchUpdateCloze(batchResult);
          updatedTotal += keysCount;
        }
      }
      setAiClozeStatus(`AI 精准划重点完成：已为 ${updatedTotal} 张卡片标出核心考点词`);
    } catch (err) {
      setAiClozeStatus(
        `AI 划重点未连通（${err instanceof Error ? err.message : '请检查大模型 API'}），已自动使用本地中文分词挖空`
      );
    } finally {
      setIsAiClozing(false);
    }
  };

  // Automatically invoke LLM keyword extraction once per deck if user has configured API Key and turns on Cloze
  useEffect(() => {
    if (!deck || clozeDifficulty === 'off') return;
    if (!aiConfig.apiKey.trim() || !aiConfig.apiUrl.trim()) return;
    if (isAiClozing) return;
    const missing = filteredCards.filter((c) => c.clozeTerms.length === 0);
    if (missing.length === 0) return;
    const sig = `${deck.id}_${chapterFilter}_${aiConfig.model}`;
    if (autoClozedDeckRef.current === sig) return;
    autoClozedDeckRef.current = sig;
    // Process first 24 visible cards smoothly in background
    runAiSmartCloze(missing.slice(0, 24), false);
  }, [deck?.id, clozeDifficulty, chapterFilter, aiConfig.apiKey, aiConfig.model]);

  /**
   * Dual-Engine Progressive 3-Level Cloze (低 / 中 / 高):
   * 1) If AI or manual exam terms (card.clozeTerms) exist, masks strictly by exam importance order:
   *    - low: top ~35% core terms (at least 1)
   *    - medium: top ~70% core terms (at least 2)
   *    - high: 100% of core terms + key content words (~80% active recall), keeping connectors intact!
   * 2) Offline / fallback: uses native ICU `Intl.Segmenter('zh-CN', { granularity: 'word' })` +
   *    academic compound-noun merging + strict stopword exclusion (NEVER splits words in half,
   *    NEVER masks "又称/是指/是/的/等"!).
   */
  const renderClozeText = (card: StudyCard, forceRevealAll = false) => {
    if (clozeDifficulty === 'off' || forceRevealAll) return card.text;

    const isEnglish = (card.text.match(/[a-zA-Z]/g)?.length || 0) > card.text.length * 0.45;
    const orderedTerms = card.clozeTerms.filter((t) => t && card.text.includes(t));

    // Match longest terms first when splitting text so nested terms don't fragment each other
    const matchOrderTerms = [...orderedTerms].sort((a, b) => b.length - a.length);
    const rankMap = new Map<string, number>(orderedTerms.map((t, idx) => [t, idx]));

    const tokens: SegmentToken[] = [];
    const pushSegmented = (part: string) => {
      const sub = segmentNaturalWords(part, isEnglish);
      sub.forEach((s) => {
        const trimmed = s.trim();
        const isPunct = /^[\s，。；、：！？,.!?;:（）()《》“”"'「」『』\-—·]+$/.test(s);
        const isStop = isEnglish
          ? EN_STOPWORDS.has(trimmed.toLowerCase()) || trimmed.length <= 2
          : ZH_STOPWORDS.has(trimmed) || trimmed.length <= 1;
        tokens.push({
          text: s,
          isPunct,
          isManual: false,
          manualRank: -1,
          isStopword: isStop,
        });
      });
    };

    if (matchOrderTerms.length > 0) {
      const escaped = matchOrderTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      const regex = new RegExp(`(${escaped.join('|')})`, 'g');
      const rawParts = card.text.split(regex).filter(Boolean);
      rawParts.forEach((part) => {
        if (rankMap.has(part)) {
          tokens.push({
            text: part,
            isPunct: false,
            isManual: true,
            manualRank: rankMap.get(part)!,
            isStopword: false,
          });
        } else {
          pushSegmented(part);
        }
      });
    } else {
      pushSegmented(card.text);
    }

    const maskedSet = new Set<number>();

    const manualTokens = tokens
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => t.isManual)
      .sort((a, b) => a.t.manualRank - b.t.manualRank);

    const contentTokens = tokens
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => !t.isPunct && !t.isStopword && t.text.trim().length >= (isEnglish ? 3 : 2));

    if (manualTokens.length > 0) {
      // Progressive masking over true AI/manual exam terms!
      const manualQuota =
        clozeDifficulty === 'low'
          ? Math.max(1, Math.ceil(manualTokens.length * 0.35))
          : clozeDifficulty === 'medium'
          ? Math.max(Math.min(2, manualTokens.length), Math.ceil(manualTokens.length * 0.7))
          : manualTokens.length;

      for (let k = 0; k < Math.min(manualQuota, manualTokens.length); k++) {
        maskedSet.add(manualTokens[k].i);
      }

      // In HIGH difficulty, also mask additional semantic content words (keeping leading cue & stopwords visible)
      if (clozeDifficulty === 'high') {
        const targetTotal = Math.max(maskedSet.size, Math.round(contentTokens.length * 0.78));
        const extra = contentTokens
          .filter(({ i }) => !maskedSet.has(i) && i > 0)
          .sort((a, b) => b.t.text.length - a.t.text.length);
        for (const item of extra) {
          if (maskedSet.size >= targetTotal) break;
          maskedSet.add(item.i);
        }
      }
    } else {
      // Smart local ICU word-segmented Cloze (excludes stopwords & punctuation, keeps anchor word visible in low/medium)
      const ratio = clozeDifficulty === 'low' ? 0.28 : clozeDifficulty === 'medium' ? 0.52 : 0.78;
      const targetMaskCount = Math.max(1, Math.round(contentTokens.length * ratio));

      const scored = [...contentTokens].sort((a, b) => {
        // Prefer longer real nouns/terms, keep first token visible as memory cue in low/medium
        const cuePenaltyA = a.i === 0 && clozeDifficulty !== 'high' ? -20 : 0;
        const cuePenaltyB = b.i === 0 && clozeDifficulty !== 'high' ? -20 : 0;
        const scoreA = cuePenaltyA + a.t.text.length * 5 + (a.i % 3);
        const scoreB = cuePenaltyB + b.t.text.length * 5 + (b.i % 3);
        return scoreB - scoreA;
      });

      for (const item of scored) {
        if (maskedSet.size >= targetMaskCount) break;
        maskedSet.add(item.i);
      }
    }

    return tokens.map((tok, idx) => {
      if (!maskedSet.has(idx)) {
        return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
      }
      const key = `${card.id}_${clozeDifficulty}_${idx}`;
      const isRevealed = Boolean(revealedKeys[key]);
      return (
        <span
          key={key}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            const nextVal = !isRevealed;
            setRevealedKeys((prev) => ({ ...prev, [key]: nextVal }));
            // Automatically log passive active-recall practice when student checks a hidden blank!
            if (nextVal) {
              onRecordPractice([card.id], 'cloze');
            }
          }}
          className={`cloze-chip ${isRevealed ? 'cloze-revealed' : 'cloze-hidden'}`}
        >
          {tok.text}
        </span>
      );
    });
  };

  // Check if there is an unfinished persisted Focus Mode session for this deck so exit -> re-enter resumes!
  const resumableFocus = useMemo(() => {
    const saved = deckPrefs?.focusSession;
    if (!saved || !Array.isArray(saved.queueIds) || saved.queueIds.length === 0) return null;
    const existingIds = new Set(sortedCards.map((c) => c.id));
    const validQueue = saved.queueIds.filter((id) => existingIds.has(id));
    if (validQueue.length === 0) return null;
    const safeIndex = Math.max(0, Math.min(validQueue.length - 1, saved.index || 0));
    const hasProgress =
      safeIndex > 0 || (saved.mastered || 0) + (saved.fuzzy || 0) + (saved.forgot || 0) > 0;
    if (!hasProgress) return null;
    return {
      queueIds: validQueue,
      index: safeIndex,
      mastered: saved.mastered || 0,
      fuzzy: saved.fuzzy || 0,
      forgot: saved.forgot || 0,
      retryIds: (saved.retryIds || []).filter((id) => existingIds.has(id)),
    };
  }, [deckPrefs?.focusSession, sortedCards]);

  const startFreshFocusRound = (customIds?: string[]) => {
    const ids = (customIds && customIds.length > 0 ? customIds : filteredCards.map((c) => c.id));
    if (ids.length === 0) return;
    const freshTallies = { mastered: 0, fuzzy: 0, forgot: 0, retryIds: [] as string[] };
    setFocusQueueIds(ids);
    setFocusIndex(0);
    setFocusShowAll(false);
    setFocusSummary(null);
    focusTalliesRef.current = freshTallies;
    saveFocusProgress(ids, 0, freshTallies);
    setFocusModeOpen(true);
  };

  const openOrResumeFocus = () => {
    if (resumableFocus) {
      setFocusQueueIds(resumableFocus.queueIds);
      setFocusIndex(resumableFocus.index);
      setFocusShowAll(false);
      setFocusSummary(null);
      focusTalliesRef.current = {
        mastered: resumableFocus.mastered,
        fuzzy: resumableFocus.fuzzy,
        forgot: resumableFocus.forgot,
        retryIds: [...resumableFocus.retryIds],
      };
      setFocusModeOpen(true);
      return;
    }
    startFreshFocusRound();
  };

  if (!deck) {
    return (
      <div className="flex-1 flex items-center justify-center px-6 text-center text-xs app-text-2">
        当前学科暂无卡组，请先前往「拆句」导入文档并拼入卡组。
      </div>
    );
  }

  const masteredInDeck = sortedCards.filter((c) => c.mastered).length;
  const hasActiveFilter =
    filterMode !== 'all' || chapterFilter !== '全部章节' || Boolean(searchQuery.trim());

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-24 space-y-3">
      {/* Compact Header: Deck Title + Focus CTA + Toolbox ··· */}
      <div className="flex items-center justify-between pt-2 gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold truncate">{deck.title}</h2>
          <p className="text-[11px] app-text-2 truncate mt-0.5">
            {activeSubject.name} · {deck.subcategory} · 已熟记 {masteredInDeck}/{sortedCards.length}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {(filteredCards.length > 0 || resumableFocus) && (
            <button
              type="button"
              onClick={openOrResumeFocus}
              className="px-3 py-1.5 rounded-full app-ink-bg text-xs font-semibold flex items-center gap-1 shrink-0 active:scale-95 transition"
              title={
                resumableFocus
                  ? `继续上次进度（第 ${resumableFocus.index + 1}/${resumableFocus.queueIds.length} 张）`
                  : '进入沉浸单卡专注背诵模式'
              }
            >
              <IconPlay className="w-3 h-3" />
              <span>
                {resumableFocus
                  ? `续刷 ${resumableFocus.index + 1}/${resumableFocus.queueIds.length}`
                  : '专注刷卡'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowToolbox(true)}
            title="卡组工具箱（AI划词 / 多选 / 新增 / 导出）"
            className="w-8 h-8 rounded-full ice-card flex items-center justify-center app-text-2 active:scale-95 transition shrink-0"
          >
            <IconMoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* SINGLE Unified Control Bar: Cloze Mini-Trough + Filter Popover + Continuous Read */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs">
          <div className="cat-trough flex-1" style={{ padding: '3px' }}>
            {(
              [
                { key: 'off', label: '全显' },
                { key: 'low', label: '低' },
                { key: 'medium', label: '中' },
                { key: 'high', label: '高' },
              ] as const
            ).map((opt) => {
              const active = clozeDifficulty === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setClozeDifficulty(opt.key);
                    setRevealedKeys({});
                    persistPrefs({ clozeDifficulty: opt.key });
                  }}
                  className={`flex-1 py-1 rounded-full text-[11px] transition ${
                    active ? 'font-semibold app-text' : 'font-medium app-text-2'
                  }`}
                  style={
                    active
                      ? {
                          background: 'var(--ceramic-pill-bg)',
                          boxShadow: 'var(--ceramic-pill-shadow)',
                        }
                      : undefined
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowFilterSheet(true)}
            className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition ${
              hasActiveFilter ? 'app-ice-soft font-semibold' : 'ice-card app-text-2'
            }`}
          >
            <span>筛选</span>
            {hasActiveFilter && (
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: 'var(--app-ice)' }}
              />
            )}
            <IconChevronDown className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => onSpeakFiltered(filteredCards.map((c) => c.id))}
            className="px-2.5 py-1.5 rounded-full app-ice-soft text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 active:scale-95 transition"
          >
            <IconPlay className="w-3 h-3" />
            <span>连读</span>
          </button>
        </div>

        {/* Active Filter Indicator Chip (Only appears when user narrowed down cards) */}
        {hasActiveFilter && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl ice-surface-2 text-[11px]">
            <span className="truncate app-text-2">
              已筛选：
              {filterMode === 'unmastered' ? '未掌握' : filterMode === 'cloze' ? '含挖空' : '全部'}
              {chapterFilter !== '全部章节' ? ` · ${chapterFilter}` : ''}
              {searchQuery.trim() ? ` · 「${searchQuery.trim()}」` : ''}（{filteredCards.length} 张）
            </span>
            <button
              type="button"
              onClick={() => {
                setFilterMode('all');
                setChapterFilter('全部章节');
                setSearchQuery('');
                persistPrefs({ filterMode: 'all', chapterFilter: '全部章节' });
              }}
              className="app-ice font-semibold shrink-0"
            >
              重置
            </button>
          </div>
        )}

        {/* Batch Action Bar (Only visible when Multi-Select is toggled on from toolbox) */}
        {batchMode && (
          <div className="px-3 py-2 rounded-2xl app-amber-soft flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (batchSelectedIds.length === filteredCards.length) {
                    setBatchSelectedIds([]);
                  } else {
                    setBatchSelectedIds(filteredCards.map((c) => c.id));
                  }
                }}
                className="px-2 py-1 rounded-lg ice-card font-medium"
              >
                {batchSelectedIds.length === filteredCards.length ? '取消全选' : '全选'}
              </button>
              <span className="font-semibold">已选 {batchSelectedIds.length} 张</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={batchSelectedIds.length === 0}
                onClick={() => {
                  onBatchRateCards(batchSelectedIds, 'mastered');
                  setBatchSelectedIds([]);
                  setBatchMode(false);
                }}
                className="px-2.5 py-1 rounded-lg app-ice-soft font-semibold disabled:opacity-45"
              >
                全部记牢
              </button>
              <button
                type="button"
                disabled={batchSelectedIds.length === 0}
                onClick={() => {
                  onBatchDeleteCards(batchSelectedIds);
                  setBatchSelectedIds([]);
                  setBatchMode(false);
                }}
                className="px-2.5 py-1 rounded-lg bg-red-500 text-white font-semibold disabled:opacity-45"
              >
                删除
              </button>
              <button
                type="button"
                onClick={() => {
                  setBatchMode(false);
                  setBatchSelectedIds([]);
                }}
                className="px-2 py-1 rounded-lg ice-card app-text-2"
              >
                退出
              </button>
            </div>
          </div>
        )}

        {aiClozeStatus && (
          <div className="px-3 py-1.5 rounded-xl ice-surface-2 text-[11px] app-text-2 flex items-center justify-between gap-2">
            <span className="truncate">{aiClozeStatus}</span>
            {!isAiClozing && (
              <button
                type="button"
                onClick={() => setAiClozeStatus(null)}
                className="app-text-3 shrink-0"
              >
                <IconX className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {inlineAudioStatus && (
          <div className="px-3 py-1.5 rounded-xl app-ice-soft text-[11px] flex items-center justify-between gap-2">
            <span className="truncate">{inlineAudioStatus}</span>
            <button
              type="button"
              onClick={() => {
                inlineSpeakSessionRef.current += 1;
                stopAllPlayback();
                setSpeakingCardId(null);
                setInlineAudioStatus(null);
              }}
              className="px-2 py-0.5 rounded-md ice-card app-text-2 shrink-0"
            >
              {speakingCardId ? '停止' : '关闭'}
            </button>
          </div>
        )}
      </div>

      {/* Ultra-Clean Modular Sentence Cards (ZERO inter-card merge bars, ONLY Speaker + ···) */}
      <div className="space-y-3">
        {filteredCards.map((card, idx) => {
          const nextCard = filteredCards[idx + 1];
          const isBatchSelected = batchMode && batchSelectedIds.includes(card.id);
          return (
            <div
              key={card.id}
              onPointerDown={(e) => {
                if (!batchMode) startStudioLongPress(e, card);
              }}
              onPointerMove={moveStudioLongPress}
              onPointerUp={cancelStudioLongPress}
              onPointerCancel={cancelStudioLongPress}
              onPointerLeave={cancelStudioLongPress}
              onClick={() => {
                if (!batchMode) return;
                setBatchSelectedIds((prev) =>
                  prev.includes(card.id)
                    ? prev.filter((id) => id !== card.id)
                    : [...prev, card.id]
                );
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!batchMode) openEditor(card);
              }}
              className={`ice-card stage-card rounded-2xl p-4 space-y-3 select-none transition ${
                batchMode ? 'cursor-pointer' : ''
              } ${isBatchSelected ? 'ring-2 ring-current app-ice-soft' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {batchMode && (
                    <span
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                        isBatchSelected ? 'app-ink-bg' : 'border app-hairline text-transparent'
                      }`}
                    >
                      <IconCheck className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <span className="text-[11px] font-semibold app-text-3 shrink-0">
                    #{String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium app-ice-soft truncate">
                    {card.chapterTitle || deck.subcategory}
                  </span>
                  {(card.practiceCount || 0) > 0 && (
                    <span className="text-[10px] app-text-3 shrink-0">
                      已练{card.practiceCount}次
                    </span>
                  )}
                </div>

                {/* ONLY 2 Clean Circular Actions: Speaker + More */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleInlineSpeakCard(card);
                    }}
                    title={speakingCardId === card.id ? '停止朗读' : '朗读此句'}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
                      speakingCardId === card.id
                        ? 'app-ink-bg animate-pulse'
                        : 'ice-surface-2 app-text-2 hover:opacity-85'
                    }`}
                  >
                    <IconSpeaker className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActionCard({ card, nextCard, index: idx });
                    }}
                    title="拆分 / 合并 / 编辑 / 排序"
                    className="w-7 h-7 rounded-full ice-surface-2 flex items-center justify-center app-text-2 hover:opacity-85 transition"
                  >
                    <IconMoreHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-[13.5px] leading-7 break-words">{renderClozeText(card)}</p>

              {card.note && (
                <div className="text-[11px] app-text-3 truncate">批注：{card.note}</div>
              )}

              {/* Clean 3-Level Recall Feedback Row */}
              <div
                className="grid grid-cols-3 gap-1.5 pt-1"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRateCard(card.id, 'forgot');
                  }}
                  className={`py-1.5 rounded-xl text-[11px] font-medium transition ${
                    !card.mastered && card.lastRating === 'forgot'
                      ? 'app-amber-soft font-semibold'
                      : 'ice-surface-2 app-text-2'
                  }`}
                >
                  忘了 · 重练
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRateCard(card.id, 'fuzzy');
                  }}
                  className={`py-1.5 rounded-xl text-[11px] font-medium transition ${
                    !card.mastered && card.lastRating === 'fuzzy'
                      ? 'app-amber-soft font-semibold'
                      : 'ice-surface-2 app-text-2'
                  }`}
                >
                  模糊
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRateCard(card.id, 'mastered');
                  }}
                  title={
                    card.mastered
                      ? `已熟记（第 ${card.reviewStage + 1} 阶段），再次点击可巩固并推进下一周期`
                      : '标记记牢，进入艾宾浩斯抗遗忘周期'
                  }
                  className={`py-1.5 rounded-xl text-[11px] font-medium transition ${
                    card.mastered ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text-2'
                  }`}
                >
                  {card.mastered
                    ? card.nextReviewAt <= Date.now()
                      ? '再巩固'
                      : `记牢 · ${ebbinghausIntervals[Math.min(card.reviewStage, Math.max(0, ebbinghausIntervals.length - 1))] || 1}天`
                    : '记牢'}
                </button>
              </div>
            </div>
          );
        })}

        {filteredCards.length === 0 && (
          <div className="ice-card rounded-2xl p-6 text-center text-xs app-text-2 space-y-2">
            <div>当前筛选条件下暂无匹配卡片</div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setFilterMode('all');
                  setChapterFilter('全部章节');
                  setSearchQuery('');
                  persistPrefs({ filterMode: 'all', chapterFilter: '全部章节' });
                }}
                className="px-3 py-1.5 rounded-xl app-ice-soft font-semibold"
              >
                清除筛选条件
              </button>
            )}
          </div>
        )}
      </div>

      {/* ================= DECK TOOLBOX SHEET (Top ···) ================= */}
      {showToolbox && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowToolbox(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">卡组工具箱</h3>
              <button
                type="button"
                onClick={() => setShowToolbox(false)}
                className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isAiClozing}
                onClick={() => {
                  setShowToolbox(false);
                  if (!aiConfig.apiKey.trim()) {
                    onOpenAiConfig();
                    return;
                  }
                  runAiSmartCloze(filteredCards, true);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconSparkle className={`w-4 h-4 app-ice ${isAiClozing ? 'animate-spin' : ''}`} />
                <span>{isAiClozing ? 'AI划词中...' : 'AI 智能划词'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowToolbox(false);
                  setBatchMode((v) => !v);
                  setBatchSelectedIds([]);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconCheck className="w-4 h-4 app-ice" />
                <span>{batchMode ? '退出多选' : '多选批量管理'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowToolbox(false);
                  setNewChapter(chapters[0] || '第一章 · 自定义补充');
                  setShowNewModal(true);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconPlus className="w-4 h-4 app-ice" />
                <span>手动新增卡片</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowToolbox(false);
                  setShowExport(true);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconExport className="w-4 h-4 app-ice" />
                <span>导出 Word / PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowToolbox(false);
                  setDeckEditTitle(deck.title);
                  setDeckEditSubjId(deck.subjectId);
                  setDeckEditSubcat(deck.subcategory || '默认');
                  setShowDeckEdit(true);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconEdit className="w-4 h-4 app-text-2" />
                <span>重命名 / 改分类</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowToolbox(false);
                  onOpenAddSubcat();
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconPlus className="w-4 h-4 app-text-2" />
                <span>新建子分类</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= FILTER & SEARCH SHEET ================= */}
      {showFilterSheet && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowFilterSheet(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[78vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">筛选与卡内搜索</h3>
              <button
                type="button"
                onClick={() => setShowFilterSheet(false)}
                className="px-2.5 py-1 rounded-full app-ice-soft text-[11px] font-semibold"
              >
                完成
              </button>
            </div>

            {/* Card search inside sheet */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-2xl ice-surface-2">
              <IconSearch className="w-3.5 h-3.5 app-text-3 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`在《${deck.title}》中搜索句子、批注或章节...`}
                className="flex-1 bg-transparent text-xs focus:outline-none min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="app-text-3 p-0.5"
                >
                  <IconX className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Status Filter */}
            <div className="space-y-2">
              <div className="text-[11px] app-text-3">卡片状态</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { key: 'all', label: `全部 (${sortedCards.length})` },
                    {
                      key: 'unmastered',
                      label: `未掌握 (${sortedCards.length - masteredInDeck})`,
                    },
                    { key: 'cloze', label: '含挖空' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setFilterMode(item.key);
                      persistPrefs({ filterMode: item.key });
                    }}
                    className={`px-3 py-1.5 rounded-full font-medium transition ${
                      filterMode === item.key ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Chapter Filter */}
            {chapters.length > 1 && (
              <div className="space-y-2">
                <div className="text-[11px] app-text-3">按章节筛选</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setChapterFilter('全部章节');
                      persistPrefs({ chapterFilter: '全部章节' });
                    }}
                    className={`px-3 py-1.5 rounded-full font-medium transition ${
                      chapterFilter === '全部章节' ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    全部章节
                  </button>
                  {chapters.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setChapterFilter(ch);
                        persistPrefs({ chapterFilter: ch });
                      }}
                      className={`px-3 py-1.5 rounded-full font-medium transition max-w-full truncate ${
                        chapterFilter === ch ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= CARD ACTION SHEET (Card ···) ================= */}
      {actionCard && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setActionCard(null)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">
                  卡片操作 · #{String(actionCard.index + 1).padStart(2, '0')}
                </h3>
                <p className="text-[11px] app-text-3 truncate mt-0.5">{actionCard.card.text}</p>
              </div>
              <button
                type="button"
                onClick={() => setActionCard(null)}
                className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2 shrink-0"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = actionCard.card;
                  setActionCard(null);
                  openSplitter(target);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconSplit className="w-4 h-4 app-ice" />
                <span>点字智能拆分</span>
              </button>

              <button
                type="button"
                disabled={!actionCard.nextCard}
                onClick={() => {
                  if (!actionCard.nextCard) return;
                  const firstId = actionCard.card.id;
                  const secondId = actionCard.nextCard.id;
                  setActionCard(null);
                  onMergeCards(firstId, secondId);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium disabled:opacity-40 active:scale-[0.98] transition"
              >
                <IconMerge className="w-4 h-4 app-ice" />
                <span>与下一张合并</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionCard.card;
                  setActionCard(null);
                  openEditor(target);
                }}
                className="p-3 rounded-2xl ice-card flex items-center justify-center gap-2 font-medium active:scale-[0.98] transition"
              >
                <IconEdit className="w-4 h-4 app-text-2" />
                <span>编辑内容与挖空</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onMoveCard(actionCard.card.id, -1);
                    setActionCard(null);
                  }}
                  className="p-3 rounded-2xl ice-card flex items-center justify-center gap-1 font-medium active:scale-[0.98] transition"
                >
                  <IconArrowUp className="w-3.5 h-3.5" />
                  <span>上移</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onMoveCard(actionCard.card.id, 1);
                    setActionCard(null);
                  }}
                  className="p-3 rounded-2xl ice-card flex items-center justify-center gap-1 font-medium active:scale-[0.98] transition"
                >
                  <IconArrowDown className="w-3.5 h-3.5" />
                  <span>下移</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                const id = actionCard.card.id;
                setActionCard(null);
                onDeleteCard(id);
              }}
              className="w-full py-2.5 rounded-2xl ice-surface-2 app-amber font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <IconTrash className="w-3.5 h-3.5" />
              <span>删除此卡片</span>
            </button>
          </div>
        </div>
      )}

      {/* Chapter Filter Sheet */}
      {showChapterPicker && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowChapterPicker(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[76vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">按章节筛选卡片</h3>
              <button
                type="button"
                onClick={() => setShowChapterPicker(false)}
                className="text-xs app-text-2"
              >
                关闭
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setChapterFilter('全部章节');
                  persistPrefs({ chapterFilter: '全部章节' });
                  setShowChapterPicker(false);
                }}
                className={`w-full text-left p-3 rounded-2xl ${
                  chapterFilter === '全部章节' ? 'app-ice-soft font-semibold' : 'ice-surface-2'
                }`}
              >
                全部章节（{sortedCards.length} 张）
              </button>
              {chapters.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    setChapterFilter(ch);
                    persistPrefs({ chapterFilter: ch });
                    setShowChapterPicker(false);
                  }}
                  className={`w-full text-left p-3 rounded-2xl flex items-center justify-between ${
                    chapterFilter === ch ? 'app-ice-soft font-semibold' : 'ice-surface-2'
                  }`}
                >
                  <span className="truncate">{ch}</span>
                  <span className="app-text-3">
                    {sortedCards.filter((c) => (c.chapterTitle || '未分章节') === ch).length} 张
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Card + Cloze Modal */}
      {editingCard && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setEditingCard(null)}
        >
          <div
            className="w-full max-w-[430px] max-h-[82vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">编辑小卡片 & 挖空关键词</h3>
              <button
                type="button"
                onClick={() => {
                  onDeleteCard(editingCard.id);
                  setEditingCard(null);
                }}
                className="text-xs app-amber inline-flex items-center gap-1"
              >
                <IconTrash className="w-3.5 h-3.5" />
                <span>删除</span>
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block app-text-2">所属章节</label>
              <input
                type="text"
                value={editChapter}
                onChange={(e) => setEditChapter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
              />

              <label className="block app-text-2 pt-1">背诵句子内容</label>
              <textarea
                rows={4}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline leading-5 focus:outline-none resize-none"
              />

              <label className="block app-text-2 pt-1">关键词挖空（输入句中词条添加）</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newClozeInput}
                  onChange={(e) => setNewClozeInput(e.target.value)}
                  placeholder="输入句中的关键词..."
                  className="flex-1 px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const term = newClozeInput.trim();
                    if (term && !editClozeTerms.includes(term)) {
                      setEditClozeTerms((prev) => [...prev, term]);
                    }
                    setNewClozeInput('');
                  }}
                  className="px-3 py-2 rounded-xl app-ice-soft font-medium shrink-0"
                >
                  设为挖空
                </button>
              </div>
              {editClozeTerms.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {editClozeTerms.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => setEditClozeTerms((prev) => prev.filter((t) => t !== term))}
                      className="px-2 py-0.5 rounded-md app-amber-soft text-xs"
                    >
                      {term} ×
                    </button>
                  ))}
                </div>
              )}

              <label className="block app-text-2 pt-1">助记批注</label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="例如：简答题第一点、易错区分..."
                className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="flex-1 py-2.5 rounded-xl ice-surface-2 text-xs font-medium"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editText.trim()) return;
                  if (editText.trim() !== editingCard.text) {
                    clearRevealedForCard(editingCard.id);
                  }
                  onUpdateCard({
                    ...editingCard,
                    text: editText.trim(),
                    note: editNote.trim(),
                    chapterTitle: editChapter.trim() || editingCard.chapterTitle,
                    clozeTerms: editClozeTerms,
                  });
                  setEditingCard(null);
                }}
                className="flex-1 py-2.5 rounded-xl app-ink-bg text-xs font-semibold"
              >
                保存修改
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add New Card Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowNewModal(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[82vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">新增背诵小卡片</h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="text-xs app-text-2"
              >
                取消
              </button>
            </div>
            <input
              type="text"
              value={newChapter}
              onChange={(e) => setNewChapter(e.target.value)}
              placeholder="章节名称"
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline text-xs focus:outline-none"
            />
            <textarea
              rows={4}
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="输入需要背诵的句子..."
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline text-xs leading-5 focus:outline-none resize-none"
            />
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="助记批注（可选）"
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!newText.trim()) return;
                onAddCard(newText.trim(), newChapter.trim(), newNote.trim());
                setNewText('');
                setNewNote('');
                setShowNewModal(false);
              }}
              className="w-full py-2.5 rounded-xl app-ink-bg text-xs font-semibold"
            >
              添加到卡组
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Focused Flashcard Recitation Mode (Locked Queue Snapshot + Round Summary) */}
      {focusModeOpen && (() => {
        const cardById = new Map(sortedCards.map((c) => [c.id, c]));
        const focusCards = focusQueueIds
          .map((id) => cardById.get(id))
          .filter((c): c is StudyCard => Boolean(c));

        if (focusCards.length === 0) {
          return null;
        }

        if (focusSummary) {
          const total = focusSummary.mastered + focusSummary.fuzzy + focusSummary.forgot;
          return (
            <div className="fixed inset-0 z-[70] app-bg flex flex-col">
              <div
                className="px-4 pb-2 flex items-center justify-between text-xs shrink-0 border-b app-hairline"
                style={{ paddingTop: 'calc(var(--safe-top, 0px) + 12px)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setFocusSummary(null);
                    setFocusModeOpen(false);
                  }}
                  className="px-2.5 py-1 rounded-lg ice-card app-text-2 font-medium"
                >
                  返回拼卡
                </button>
                <div className="font-semibold">本轮专注背诵完成</div>
                <span className="w-12" />
              </div>

              <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-5">
                <div className="w-14 h-14 rounded-3xl app-ice-soft flex items-center justify-center">
                  <IconSparkle className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold">本轮共刷完 {total} 张卡片</h3>
                  <p className="text-xs app-text-2">所有练习与记忆评级已同步写入艾宾浩斯遗忘曲线</p>
                </div>
                <div className="w-full max-w-xs grid grid-cols-3 gap-2.5 text-xs">
                  <div className="p-3 rounded-2xl ice-card">
                    <div className="text-lg font-bold app-ice">{focusSummary.mastered}</div>
                    <div className="app-text-3 mt-0.5">记牢</div>
                  </div>
                  <div className="p-3 rounded-2xl ice-card">
                    <div className="text-lg font-bold app-amber">{focusSummary.fuzzy}</div>
                    <div className="app-text-3 mt-0.5">模糊</div>
                  </div>
                  <div className="p-3 rounded-2xl ice-card">
                    <div className="text-lg font-bold text-red-500">{focusSummary.forgot}</div>
                    <div className="app-text-3 mt-0.5">需重练</div>
                  </div>
                </div>
                <div className="w-full max-w-xs space-y-2 text-xs pt-2">
                  {focusSummary.retryIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startFreshFocusRound(focusSummary.retryIds)}
                      className="w-full py-3 rounded-2xl app-ink-bg font-semibold"
                    >
                      只复刷忘了与模糊（{focusSummary.retryIds.length} 张）
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => startFreshFocusRound(focusCards.map((c) => c.id))}
                    className="w-full py-2.5 rounded-2xl app-ice-soft font-medium"
                  >
                    全部再来一轮（{focusCards.length} 张）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearFocusProgress();
                      setFocusSummary(null);
                      setFocusModeOpen(false);
                    }}
                    className="w-full py-2.5 rounded-2xl ice-surface-2 app-text-2 font-medium"
                  >
                    回到拼卡列表
                  </button>
                </div>
              </div>
            </div>
          );
        }

        const safeIdx = Math.min(focusIndex, focusCards.length - 1);
        const fCard = focusCards[safeIdx];
        const moveFocusTo = (nextIdx: number) => {
          setFocusShowAll(false);
          setFocusIndex(nextIdx);
          saveFocusProgress(
            focusCards.map((c) => c.id),
            nextIdx,
            focusTalliesRef.current
          );
        };
        const advanceFocus = (rating: ReviewRating) => {
          onRateCard(fCard.id, rating);
          const tallies = focusTalliesRef.current;
          if (rating === 'mastered') tallies.mastered += 1;
          else if (rating === 'fuzzy') {
            tallies.fuzzy += 1;
            if (!tallies.retryIds.includes(fCard.id)) tallies.retryIds.push(fCard.id);
          } else {
            tallies.forgot += 1;
            if (!tallies.retryIds.includes(fCard.id)) tallies.retryIds.push(fCard.id);
          }

          setFocusShowAll(false);
          if (safeIdx < focusCards.length - 1) {
            const nextIdx = safeIdx + 1;
            setFocusIndex(nextIdx);
            saveFocusProgress(
              focusCards.map((c) => c.id),
              nextIdx,
              tallies
            );
          } else {
            clearFocusProgress();
            setFocusSummary({
              mastered: tallies.mastered,
              fuzzy: tallies.fuzzy,
              forgot: tallies.forgot,
              retryIds: [...tallies.retryIds],
            });
          }
        };
        return (
          <div className="fixed inset-0 z-[70] app-bg flex flex-col">
            <div
              className="px-4 pb-2 flex items-center justify-between text-xs shrink-0 border-b app-hairline"
              style={{ paddingTop: 'calc(var(--safe-top, 0px) + 12px)' }}
            >
              <button
                type="button"
                onClick={() => setFocusModeOpen(false)}
                className="px-2.5 py-1 rounded-lg ice-card app-text-2 font-medium"
              >
                退出专注
              </button>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold">
                  专注刷卡 · {String(safeIdx + 1).padStart(2, '0')} / {String(focusCards.length).padStart(2, '0')}
                </span>
                {safeIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => startFreshFocusRound()}
                    title="从第 1 张重新开始本轮专注刷卡"
                    className="px-2 py-0.5 rounded-md ice-surface-2 text-[11px] app-text-2"
                  >
                    重头刷
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleInlineSpeakCard(fCard)}
                className={`px-2.5 py-1 rounded-lg inline-flex items-center gap-1 font-medium ${
                  speakingCardId === fCard.id ? 'app-ink-bg' : 'app-ice-soft'
                }`}
              >
                <IconSpeaker className="w-3.5 h-3.5" />
                <span>{speakingCardId === fCard.id ? '停止' : '朗读'}</span>
              </button>
            </div>

            <div
              className="flex-1 overflow-y-auto no-scrollbar px-5 py-6 flex flex-col justify-center"
              onTouchStart={(e) => {
                const t = e.touches[0];
                if (t) focusSwipeRef.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const start = focusSwipeRef.current;
                focusSwipeRef.current = null;
                const t = e.changedTouches[0];
                if (!start || !t) return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
                  if (dx < 0) {
                    moveFocusTo((safeIdx + 1) % focusCards.length);
                  } else {
                    moveFocusTo((safeIdx - 1 + focusCards.length) % focusCards.length);
                  }
                }
              }}
            >
              <div className="ice-card rounded-3xl p-6 space-y-5 shadow-md">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="px-2.5 py-0.5 rounded-full app-ink-soft truncate">
                    {fCard.chapterTitle || deck.subcategory}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(fCard.practiceCount || 0) > 0 && (
                      <span className="text-[11px] app-text-3">已练 {fCard.practiceCount} 次</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const next = !focusShowAll;
                        setFocusShowAll(next);
                        if (next) onRecordPractice([fCard.id], 'cloze');
                      }}
                      className="px-2 py-0.5 rounded-md app-ice-soft text-[11px] font-medium"
                    >
                      {focusShowAll ? '重新遮挡' : '核对全文'}
                    </button>
                  </div>
                </div>

                <p className="text-[17px] leading-8 font-medium break-words">
                  {renderClozeText(fCard, focusShowAll)}
                </p>

                {fCard.note && (
                  <div className="p-3 rounded-2xl ice-surface-2 text-xs app-text-2 leading-5">
                    批注：{fCard.note}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t app-hairline text-xs">
                  <button
                    type="button"
                    onClick={() => moveFocusTo((safeIdx - 1 + focusCards.length) % focusCards.length)}
                    className="px-3 py-1.5 rounded-xl ice-surface-2 inline-flex items-center gap-1 app-text-2"
                  >
                    <IconPrev className="w-3.5 h-3.5" />
                    <span>上一卡</span>
                  </button>
                  <div className="inline-flex items-center p-0.5 rounded-full ice-surface-2 text-[11px]">
                    {(['low', 'medium', 'high'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          setClozeDifficulty(lvl);
                          setRevealedKeys({});
                          setFocusShowAll(false);
                          persistPrefs({ clozeDifficulty: lvl });
                        }}
                        className={`px-2 py-0.5 rounded-full ${
                          clozeDifficulty === lvl ? 'app-ink-bg font-semibold' : 'app-text-2'
                        }`}
                      >
                        {lvl === 'low' ? '低' : lvl === 'medium' ? '中' : '高'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => moveFocusTo((safeIdx + 1) % focusCards.length)}
                    className="px-3 py-1.5 rounded-xl ice-surface-2 inline-flex items-center gap-1 app-text-2"
                  >
                    <span>下一卡</span>
                    <IconNext className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-center text-[10px] app-text-3">
                  支持左右滑动切换卡片 · 点击挖空核对自动记入遗忘曲线
                </div>
              </div>
            </div>

            <div
              className="px-5 pt-3 grid grid-cols-3 gap-2.5 text-xs shrink-0 border-t app-hairline"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 18px)' }}
            >
              <button
                type="button"
                onClick={() => advanceFocus('forgot')}
                className="py-3 rounded-2xl bg-red-500/12 text-red-500 font-semibold flex flex-col items-center gap-0.5 active:scale-95 transition"
              >
                <span>忘了</span>
                <span className="text-[10px] opacity-75">立即重练</span>
              </button>
              <button
                type="button"
                onClick={() => advanceFocus('fuzzy')}
                className="py-3 rounded-2xl app-amber-soft font-semibold flex flex-col items-center gap-0.5 active:scale-95 transition"
              >
                <span>模糊</span>
                <span className="text-[10px] opacity-75">短期巩固</span>
              </button>
              <button
                type="button"
                onClick={() => advanceFocus('mastered')}
                className="py-3 rounded-2xl app-ink-bg font-semibold flex flex-col items-center gap-0.5 active:scale-95 transition"
              >
                <span>记牢 ✓</span>
                <span className="text-[10px] opacity-80">推进遗忘周期</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Interactive Card Split Sheet (User-Chosen Split Position + Auto Cloze Preservation) */}
      {splittingCard && (() => {
        const text = splittingCard.text;
        const smartPoints = findSmartSplitPoints(text);
        const tokens = buildClickableSplitTokens(text);
        const conflict = findSplitKeywordConflict(text, splitIndex, splittingCard.clozeTerms);
        const part1 = text.slice(0, splitIndex).trim();
        const part2 = text.slice(splitIndex).trim();
        const part1Suggestions = extractLocalKeywords(part1, 6).filter(
          (w) => !splitPart1Terms.includes(w)
        );
        const part2Suggestions = extractLocalKeywords(part2, 6).filter(
          (w) => !splitPart2Terms.includes(w)
        );
        const canConfirm = part1.length > 0 && part2.length > 0;
        // Precompute existing cloze ranges so tokens overlapping existing keywords are visually marked
        const existingClozeRanges: Array<{ start: number; end: number }> = [];
        for (const term of splittingCard.clozeTerms) {
          if (!term) continue;
          let from = 0;
          while (from < text.length) {
            const idx = text.indexOf(term, from);
            if (idx < 0) break;
            existingClozeRanges.push({ start: idx, end: idx + term.length });
            from = idx + 1;
          }
        }
        const tokenTouchesCloze = (start: number, end: number) =>
          existingClozeRanges.some((r) => start < r.end && end > r.start);

        const addCustomTerm = (half: 1 | 2) => {
          const raw = (half === 1 ? splitPart1Input : splitPart2Input).trim();
          const targetText = half === 1 ? part1 : part2;
          if (!raw) return;
          if (!targetText.includes(raw)) {
            setSplitAiMsg(`「${raw}」未出现在卡片 ${half === 1 ? 'A' : 'B'} 的文本中`);
            return;
          }
          if (half === 1) {
            setSplitPart1Terms((prev) => (prev.includes(raw) ? prev : [...prev, raw]));
            setSplitPart1Input('');
          } else {
            setSplitPart2Terms((prev) => (prev.includes(raw) ? prev : [...prev, raw]));
            setSplitPart2Input('');
          }
          setSplitAiMsg(null);
        };

        return (
          <div
            className="fixed inset-0 z-[65] bg-black/45 flex items-end justify-center"
            onClick={closeSplitter}
          >
            <div
              className="w-full max-w-[430px] max-h-[88vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5 text-xs"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">自定义拆分卡片 & 自动保留挖空</h3>
                  <p className="text-[11px] app-text-3 mt-0.5">
                    点选词句或标点决定切分位置，下划线为已有挖空词
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeSplitter}
                  className="px-2.5 py-1 rounded-lg ice-surface-2 app-text-2 shrink-0"
                >
                  取消
                </button>
              </div>

              {/* 1. Interactive Tap-to-Split Token Canvas (scrollable on long cards) */}
              <div className="p-3 rounded-2xl ice-surface-2 space-y-2">
                <div className="flex items-center justify-between text-[11px] app-text-2">
                  <span>点击任意词后位置即可设为拆分点</span>
                  <span className="font-mono app-text-3">
                    {part1.length}字 ｜ {part2.length}字
                  </span>
                </div>
                <div className="max-h-40 overflow-y-auto no-scrollbar leading-7 text-[13px] flex flex-wrap items-center gap-y-1 select-none">
                  {tokens.map((tok, i) => {
                    const isBeforeCut = tok.end <= splitIndex;
                    const isAfterCut = tok.start >= splitIndex;
                    const isStraddling = !isBeforeCut && !isAfterCut;
                    const showCutAfter = tok.end === splitIndex;
                    const hasCloze = tokenTouchesCloze(tok.start, tok.end);
                    const clozeUnderline = hasCloze
                      ? 'underline decoration-amber-500 decoration-2 underline-offset-2'
                      : '';

                    if (isStraddling) {
                      const leftPiece = tok.text.slice(0, splitIndex - tok.start);
                      const rightPiece = tok.text.slice(splitIndex - tok.start);
                      return (
                        <React.Fragment key={`${i}_${tok.start}`}>
                          <button
                            type="button"
                            onClick={() => applySplitIndexChange(tok.start > 0 ? tok.start : tok.end)}
                            className={`px-0.5 rounded-l app-ice-soft font-medium ${clozeUnderline}`}
                          >
                            {leftPiece}
                          </button>
                          <span className="mx-0.5 px-1.5 py-0.5 rounded-full app-ink-bg text-[10px] font-bold leading-none">
                            ✂ 拆分点
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              applySplitIndexChange(tok.end < text.length ? tok.end : tok.start)
                            }
                            className={`px-0.5 rounded-r app-amber-soft font-medium ${clozeUnderline}`}
                          >
                            {rightPiece}
                          </button>
                        </React.Fragment>
                      );
                    }

                    const targetIdx =
                      tok.end < text.length ? tok.end : Math.max(1, tok.start);
                    return (
                      <React.Fragment key={`${i}_${tok.start}`}>
                        <button
                          type="button"
                          onClick={() => applySplitIndexChange(targetIdx)}
                          className={`px-0.5 rounded transition active:scale-95 ${
                            isBeforeCut
                              ? 'app-ice-soft'
                              : 'app-amber-soft'
                          } ${clozeUnderline}`}
                        >
                          {tok.text}
                        </button>
                        {showCutAfter && (
                          <span className="mx-1 px-1.5 py-0.5 rounded-full app-ink-bg text-[10px] font-bold leading-none shrink-0">
                            ✂ 拆分点
                          </span>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Precision Fine-Tune Slider & Stepper */}
                <div className="pt-1.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => applySplitIndexChange(splitIndex - 1)}
                    disabled={splitIndex <= 1}
                    className="px-2 py-1 rounded-lg ice-card app-text-2 font-medium disabled:opacity-40 shrink-0"
                  >
                    -1字
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={Math.max(1, text.length - 1)}
                    value={splitIndex}
                    onChange={(e) => applySplitIndexChange(Number(e.target.value))}
                    className="flex-1 accent-current"
                  />
                  <button
                    type="button"
                    onClick={() => applySplitIndexChange(splitIndex + 1)}
                    disabled={splitIndex >= text.length - 1}
                    className="px-2 py-1 rounded-lg ice-card app-text-2 font-medium disabled:opacity-40 shrink-0"
                  >
                    +1字
                  </button>
                </div>
              </div>

              {/* 2. Quick Smart Split Suggestions (Punctuation / List Markers) */}
              {smartPoints.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] app-text-2 font-medium">快捷推荐切点</div>
                  <div className="flex flex-wrap gap-1.5">
                    {smartPoints.slice(0, 8).map((pt) => {
                      const active = pt.index === splitIndex;
                      return (
                        <button
                          key={pt.index}
                          type="button"
                          onClick={() => applySplitIndexChange(pt.index)}
                          className={`px-2 py-1 rounded-xl text-[11px] transition ${
                            active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                          }`}
                        >
                          <span>{pt.label}</span>
                          <span className="opacity-70 ml-1">{pt.preview}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Keyword Boundary Conflict Warning + 1-Tap Snap */}
              {conflict && (
                <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 space-y-1.5">
                  <div className="text-[11px] font-medium app-amber">
                    当前切点切开了已有挖空词「{conflict.term}」，建议对齐到词边界：
                  </div>
                  <div className="flex gap-2">
                    {conflict.start >= 1 && (
                      <button
                        type="button"
                        onClick={() => applySplitIndexChange(conflict.start)}
                        className="px-2.5 py-1 rounded-lg ice-card text-[11px] font-medium"
                      >
                        移到「{conflict.term}」前
                      </button>
                    )}
                    {conflict.end <= text.length - 1 && (
                      <button
                        type="button"
                        onClick={() => applySplitIndexChange(conflict.end)}
                        className="px-2.5 py-1 rounded-lg ice-card text-[11px] font-medium"
                      >
                        移到「{conflict.term}」后
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 4. Auto Cloze Controls + Live AI Refine */}
              <div className="flex items-center justify-between gap-2 px-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] app-text-2">
                  <input
                    type="checkbox"
                    checked={splitAutoFillCloze}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSplitAutoFillCloze(next);
                      applySplitIndexChange(splitIndex, next);
                    }}
                  />
                  <span>自动为无词半句提取挖空词</span>
                </label>
                {aiConfig.apiKey.trim() && (
                  <button
                    type="button"
                    disabled={splitAiLoading || !canConfirm}
                    onClick={runAiClozeForSplitPreview}
                    className="px-2.5 py-1 rounded-lg app-ice-soft text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-50 shrink-0"
                  >
                    <IconSparkle className={`w-3 h-3 ${splitAiLoading ? 'animate-spin' : ''}`} />
                    <span>{splitAiLoading ? 'AI划词中...' : 'AI 精修两卡关键词'}</span>
                  </button>
                )}
              </div>

              {splitAiMsg && (
                <div className="px-3 py-1.5 rounded-xl ice-surface-2 text-[11px] app-text-2">
                  {splitAiMsg}
                </div>
              )}

              {/* 5. Live Preview of Card A & Card B + 1-Tap Keyword Chips */}
              <div className="space-y-2">
                {/* Card A */}
                <div className="p-3 rounded-2xl ice-card space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-md app-ice-soft text-[11px] font-semibold">
                      拆分后 · 卡片 A
                    </span>
                    <span className="text-[11px] app-text-3">
                      已配 {splitPart1Terms.length} 个挖空词
                    </span>
                  </div>
                  <p className="text-xs leading-5 break-words">{part1 || '（前半句为空）'}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {splitPart1Terms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() =>
                          setSplitPart1Terms((prev) => prev.filter((t) => t !== term))
                        }
                        className="px-2 py-0.5 rounded-md app-amber-soft text-[11px]"
                        title="点击移除此挖空词"
                      >
                        {term} ×
                      </button>
                    ))}
                    {part1Suggestions.slice(0, 4).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() =>
                          setSplitPart1Terms((prev) =>
                            prev.includes(w) ? prev : [...prev, w]
                          )
                        }
                        className="px-2 py-0.5 rounded-md ice-surface-2 app-text-3 text-[11px] border border-dashed app-hairline"
                        title="点击加入挖空词"
                      >
                        + {w}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1.5 pt-0.5">
                    <input
                      type="text"
                      value={splitPart1Input}
                      onChange={(e) => setSplitPart1Input(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTerm(1);
                        }
                      }}
                      placeholder="补充卡片 A 自定义挖空词..."
                      className="flex-1 px-2.5 py-1 rounded-lg ice-surface-2 border app-hairline text-[11px] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => addCustomTerm(1)}
                      className="px-2.5 py-1 rounded-lg app-ice-soft text-[11px] font-medium shrink-0"
                    >
                      添加
                    </button>
                  </div>
                </div>

                {/* Card B */}
                <div className="p-3 rounded-2xl ice-card space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-md app-amber-soft text-[11px] font-semibold">
                      拆分后 · 卡片 B
                    </span>
                    <span className="text-[11px] app-text-3">
                      已配 {splitPart2Terms.length} 个挖空词
                    </span>
                  </div>
                  <p className="text-xs leading-5 break-words">{part2 || '（后半句为空）'}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {splitPart2Terms.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() =>
                          setSplitPart2Terms((prev) => prev.filter((t) => t !== term))
                        }
                        className="px-2 py-0.5 rounded-md app-amber-soft text-[11px]"
                        title="点击移除此挖空词"
                      >
                        {term} ×
                      </button>
                    ))}
                    {part2Suggestions.slice(0, 4).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() =>
                          setSplitPart2Terms((prev) =>
                            prev.includes(w) ? prev : [...prev, w]
                          )
                        }
                        className="px-2 py-0.5 rounded-md ice-surface-2 app-text-3 text-[11px] border border-dashed app-hairline"
                        title="点击加入挖空词"
                      >
                        + {w}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1.5 pt-0.5">
                    <input
                      type="text"
                      value={splitPart2Input}
                      onChange={(e) => setSplitPart2Input(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomTerm(2);
                        }
                      }}
                      placeholder="补充卡片 B 自定义挖空词..."
                      className="flex-1 px-2.5 py-1 rounded-lg ice-surface-2 border app-hairline text-[11px] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => addCustomTerm(2)}
                      className="px-2.5 py-1 rounded-lg app-amber-soft text-[11px] font-medium shrink-0"
                    >
                      添加
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={!canConfirm}
                onClick={() => {
                  if (!canConfirm) return;
                  clearRevealedForCard(splittingCard.id);
                  onSplitCard(splittingCard.id, {
                    part1Text: part1,
                    part2Text: part2,
                    part1ClozeTerms: splitPart1Terms.filter((t) => part1.includes(t)),
                    part2ClozeTerms: splitPart2Terms.filter((t) => part2.includes(t)),
                  });
                  closeSplitter();
                }}
                className="w-full py-2.5 rounded-xl app-ink-bg font-semibold disabled:opacity-40"
              >
                确认拆分为两张小卡
              </button>
            </div>
          </div>
        );
      })()}

      {/* Deck Rename & Re-Categorize Sheet */}
      {showDeckEdit && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowDeckEdit(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-3.5 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">重命名卡组 & 调整分类</h3>
              <button
                type="button"
                onClick={() => setShowDeckEdit(false)}
                className="app-text-2"
              >
                取消
              </button>
            </div>
            <div className="space-y-1">
              <label className="block app-text-2">卡组名称</label>
              <input
                type="text"
                value={deckEditTitle}
                onChange={(e) => setDeckEditTitle(e.target.value)}
                placeholder="输入清晰的卡组标题..."
                className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="block app-text-2">所属学科</label>
              <div className="flex flex-wrap gap-1.5">
                {subjects.map((s) => {
                  const active = s.id === deckEditSubjId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setDeckEditSubjId(s.id);
                        const subs = s.subcategories.filter((sc) => sc !== '全部');
                        if (!subs.includes(deckEditSubcat)) {
                          setDeckEditSubcat(subs[0] || '默认');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-xl font-medium transition ${
                        active ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="space-y-1">
              <label className="block app-text-2">所属子分类</label>
              <div className="flex flex-wrap gap-1.5">
                {((subjects.find((s) => s.id === deckEditSubjId)?.subcategories || ['默认'])
                  .filter((sc) => sc !== '全部')
                  .concat(
                    (subjects.find((s) => s.id === deckEditSubjId)?.subcategories || []).some(
                      (sc) => sc !== '全部'
                    )
                      ? []
                      : ['默认']
                  )).map((sc) => {
                  const active = sc === deckEditSubcat;
                  return (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setDeckEditSubcat(sc)}
                      className={`px-2.5 py-1 rounded-xl font-medium transition ${
                        active ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {sc}
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!deckEditTitle.trim()) return;
                onUpdateDeckMeta(deck.id, {
                  title: deckEditTitle.trim(),
                  subjectId: deckEditSubjId || deck.subjectId,
                  subcategory: deckEditSubcat || '默认',
                });
                setShowDeckEdit(false);
              }}
              className="w-full py-2.5 rounded-xl app-ink-bg font-semibold"
            >
              保存卡组修改
            </button>
          </div>
        </div>
      )}

      {/* Auto-Typeset Export Sheet */}
      {showExport && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowExport(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-4"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">自动排版并导出完整文档</h3>
              <button
                type="button"
                onClick={() => setShowExport(false)}
                className="text-xs app-text-2"
              >
                关闭
              </button>
            </div>

            <div className="p-3.5 rounded-2xl ice-surface-2 text-xs space-y-1.5 leading-relaxed">
              <div className="font-semibold text-center">《{deck.title}》</div>
              <div className="app-text-2">已按 {chapters.length} 个章节自动编号排版 · 共 {sortedCards.length} 句</div>
              {sortedCards.slice(0, 2).map((c, i) => (
                <div key={c.id} className="truncate app-text">
                  {i + 1}. {c.text}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-xs px-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportNotes}
                  onChange={(e) => setExportNotes(e.target.checked)}
                />
                <span>附带助记批注</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportMaskCloze}
                  onChange={(e) => setExportMaskCloze(e.target.checked)}
                />
                <span>导出为挖空默写卷</span>
              </label>
            </div>

            <div className="grid grid-cols-4 gap-2 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  exportDeckDocument(deck, sortedCards, {
                    format: 'docx',
                    includeNotes: exportNotes,
                    maskCloze: exportMaskCloze,
                  });
                  setShowExport(false);
                }}
                className="py-2.5 rounded-xl app-ink-soft"
              >
                Word
              </button>
              <button
                type="button"
                onClick={() => {
                  exportDeckDocument(deck, sortedCards, {
                    format: 'pdf',
                    includeNotes: exportNotes,
                    maskCloze: exportMaskCloze,
                  });
                  setShowExport(false);
                }}
                className="py-2.5 rounded-xl app-amber-soft"
              >
                PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  exportDeckDocument(deck, sortedCards, {
                    format: 'md',
                    includeNotes: exportNotes,
                    maskCloze: exportMaskCloze,
                  });
                  setShowExport(false);
                }}
                className="py-2.5 rounded-xl app-ice-soft"
              >
                MD
              </button>
              <button
                type="button"
                onClick={() => {
                  exportDeckDocument(deck, sortedCards, {
                    format: 'txt',
                    includeNotes: exportNotes,
                    maskCloze: exportMaskCloze,
                  });
                  setShowExport(false);
                }}
                className="py-2.5 rounded-xl ice-surface-2"
              >
                TXT
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
