import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AiExtractConfig, StudyCard, StudyDeck, SubjectSpace, TtsConfig } from '../types';
import { exportDeckDocument } from '../services/exportService';
import { extractSmartClozeBatch } from '../services/llmService';
import { speakCardSentence, stopAllPlayback } from '../services/ttsService';
import {
  IconArrowDown,
  IconArrowUp,
  IconDrag,
  IconEdit,
  IconExport,
  IconEyeOff,
  IconMerge,
  IconPlay,
  IconPlus,
  IconSparkle,
  IconSpeaker,
  IconSplit,
  IconTrash,
} from './Icons';

const ZH_STOPWORDS = new Set([
  '又称', '称为', '是指', '就是', '即是', '即为', '而是', '不是', '也是', '都是', '也是', '属于',
  '包括', '分为', '具有', '拥有', '存在', '进行', '通过', '采用', '利用', '根据', '按照', '基于',
  '以及', '或者', '并且', '而且', '同时', '因此', '所以', '由于', '因为', '但是', '然而', '虽然',
  '如果', '只要', '只有', '不仅', '而且', '一方面', '另一方面', '其中', '之一', '一种', '一个',
  '一些', '主要', '基本', '一般', '通常', '往往', '常常', '总是', '必须', '应当', '应该', '需要',
  '可以', '能够', '可能', '容易', '关于', '对于', '针对', '围绕', '沿着', '随着', '作为', '成为',
  '人们', '人类', '个体', '自己', '自身', '我们', '他们', '它们', '这个', '那个', '这些', '那些',
  '这种', '那种', '某种', '各种', '所有', '一切', '任何', '每个', '方面', '过程', '阶段', '程度',
  '作用', '意义', '特点', '特征', '表现', '内容', '形式', '方式', '方法', '问题', '现象', '关系',
  '是在', '是的', '中的', '上的', '下的', '内的', '外的', '之间', '之内', '之外', '以上', '以下',
]);

const EN_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'been', 'being',
  'have', 'has', 'had', 'not', 'but', 'what', 'when', 'where', 'which', 'who', 'will', 'would',
  'can', 'could', 'should', 'may', 'might', 'must', 'into', 'onto', 'upon', 'about', 'after',
  'before', 'between', 'through', 'during', 'under', 'over', 'such', 'than', 'then', 'there',
  'their', 'they', 'them', 'these', 'those', 'also', 'very', 'more', 'most', 'only', 'just',
]);

interface SegmentToken {
  text: string;
  isPunct: boolean;
  isManual: boolean;
  manualRank: number; // 0 = highest priority, -1 = not manual/AI
  isStopword: boolean;
}

function segmentNaturalWords(text: string, isEnglish: boolean): string[] {
  if (isEnglish) {
    return text.match(/[A-Za-z0-9'-]+|[^A-Za-z0-9'-]+/g) || [text];
  }

  // Use native ICU Chinese word segmenter (Chrome / Android WebView / Safari / iOS)
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      opts: { granularity: 'word' | 'grapheme' | 'sentence' }
    ) => { segment: (s: string) => Iterable<{ segment: string; isWordLike?: boolean }> };
  };

  if (typeof IntlAny.Segmenter === 'function') {
    const seg = new IntlAny.Segmenter('zh-CN', { granularity: 'word' });
    const raw: Array<{ text: string; isWord: boolean }> = [];
    for (const part of seg.segment(text)) {
      raw.push({ text: part.segment, isWord: Boolean(part.isWordLike) });
    }

    // Merge short adjacent academic compound nouns (e.g. "人内"+"传播" -> "人内传播", "信息"+"交流" -> "信息交流")
    // while NEVER merging across stopwords ("又称", "是指", "的", "是", "等") or punctuation!
    const merged: string[] = [];
    let i = 0;
    while (i < raw.length) {
      const cur = raw[i];
      const curIsContent =
        cur.isWord &&
        /^[\u4e00-\u9fa5]{2,3}$/.test(cur.text) &&
        !ZH_STOPWORDS.has(cur.text);

      if (curIsContent && i + 1 < raw.length) {
        const nxt = raw[i + 1];
        const nxtIsContent =
          nxt.isWord &&
          /^[\u4e00-\u9fa5]{2}$/.test(nxt.text) &&
          !ZH_STOPWORDS.has(nxt.text) &&
          cur.text.length + nxt.text.length <= 4;

        if (nxtIsContent) {
          merged.push(cur.text + nxt.text);
          i += 2;
          continue;
        }
      }
      merged.push(cur.text);
      i += 1;
    }
    return merged;
  }

  // Fallback for very old runtimes without Intl.Segmenter
  return text.match(/[\u4e00-\u9fa5]{2,3}|[A-Za-z0-9]+|[^\u4e00-\u9fa5A-Za-z0-9]+|[\u4e00-\u9fa5]/g) || [text];
}

interface StudioViewProps {
  activeSubject: SubjectSpace;
  deck: StudyDeck | null;
  cards: StudyCard[];
  aiConfig: AiExtractConfig;
  ttsConfig: TtsConfig;
  ebbinghausIntervals: number[];
  onUpdateCard: (card: StudyCard) => void;
  onBatchUpdateCloze: (updates: Record<string, string[]>) => void;
  onOpenAiConfig: () => void;
  onAddCard: (text: string, chapterTitle: string, note: string) => void;
  onDeleteCard: (cardId: string) => void;
  onMoveCard: (cardId: string, dir: -1 | 1) => void;
  onMergeCards: (firstId: string, secondId: string) => void;
  onSplitCard: (cardId: string) => void;
  onOpenAddSubcat: () => void;
  onSpeakFiltered: (cardIds: string[]) => void;
}

export const StudioView: React.FC<StudioViewProps> = ({
  activeSubject,
  deck,
  cards,
  aiConfig,
  ttsConfig,
  ebbinghausIntervals,
  onUpdateCard,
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
  const [filterMode, setFilterMode] = useState<'all' | 'unmastered' | 'cloze'>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('全部章节');
  const [clozeDifficulty, setClozeDifficulty] = useState<'off' | 'low' | 'medium' | 'high'>('medium');
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [showChapterPicker, setShowChapterPicker] = useState(false);

  // LLM Smart Cloze extraction state
  const [isAiClozing, setIsAiClozing] = useState(false);
  const [aiClozeStatus, setAiClozeStatus] = useState<string | null>(null);
  const autoClozedDeckRef = useRef<string>('');

  // Inline card audio playback (clicking card's top-right speaker plays immediately right here!)
  const [speakingCardId, setSpeakingCardId] = useState<string | null>(null);
  const [inlineAudioStatus, setInlineAudioStatus] = useState<string | null>(null);
  const inlineSpeakSessionRef = useRef(0);

  useEffect(() => {
    return () => {
      inlineSpeakSessionRef.current += 1;
      stopAllPlayback();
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
    return sortedCards.filter((c) => {
      if (chapterFilter !== '全部章节' && (c.chapterTitle || '未分章节') !== chapterFilter) {
        return false;
      }
      if (filterMode === 'unmastered' && c.mastered) return false;
      if (filterMode === 'cloze' && c.clozeTerms.length === 0) return false;
      return true;
    });
  }, [sortedCards, filterMode, chapterFilter]);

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
  const renderClozeText = (card: StudyCard) => {
    if (clozeDifficulty === 'off') return card.text;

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
          onClick={() => setRevealedKeys((prev) => ({ ...prev, [key]: !prev[key] }))}
          className={`cloze-chip ${isRevealed ? 'cloze-revealed' : 'cloze-hidden'}`}
        >
          {tok.text}
        </span>
      );
    });
  };

  if (!deck) {
    return (
      <div className="flex-1 flex items-center justify-center px-6 text-center text-xs app-text-2">
        当前学科暂无卡组，请先前往「拆句」导入文档并拼入卡组。
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-24 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between pt-2 gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold truncate">{deck.title}</h2>
          <p className="text-xs app-text-2">
            {activeSubject.name} · {deck.subcategory} · 共 {sortedCards.length} 卡
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowExport(true)}
          className="px-3 py-1.5 rounded-xl app-ink-soft text-xs font-semibold flex items-center gap-1.5 shrink-0"
        >
          <IconExport className="w-3.5 h-3.5" />
          <span>排版导出</span>
        </button>
      </div>

      {/* Quick Filters (Flex-Wrap: Zero Clipping) */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setFilterMode('all')}
          className={`px-2.5 py-1 rounded-full font-medium transition ${
            filterMode === 'all' ? 'app-ink-bg' : 'ice-card app-text-2'
          }`}
        >
          全部 ({sortedCards.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterMode('unmastered')}
          className={`px-2.5 py-1 rounded-full font-medium transition ${
            filterMode === 'unmastered' ? 'app-ink-bg' : 'ice-card app-text-2'
          }`}
        >
          未掌握
        </button>
        <button
          type="button"
          onClick={() => setFilterMode('cloze')}
          className={`px-2.5 py-1 rounded-full font-medium transition ${
            filterMode === 'cloze' ? 'app-ink-bg' : 'ice-card app-text-2'
          }`}
        >
          含挖空
        </button>
        <button
          type="button"
          onClick={() => setShowChapterPicker(true)}
          className={`px-2.5 py-1 rounded-full font-medium transition ${
            chapterFilter !== '全部章节' ? 'app-ice-soft' : 'ice-card app-text-2'
          }`}
        >
          {chapterFilter === '全部章节' ? '按章筛选' : chapterFilter.slice(0, 8)}
        </button>
        <button
          type="button"
          onClick={onOpenAddSubcat}
          className="px-2.5 py-1 rounded-full ice-card border-dashed app-text-2 inline-flex items-center gap-1"
        >
          <IconPlus className="w-3 h-3" />
          <span>子分类</span>
        </button>
      </div>

      {/* Cloze Difficulty Selector (全显 / 低 / 中 / 高) + AI Smart Keyword Highlight + Continuous Read */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl ice-card text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <IconEyeOff className="w-3.5 h-3.5 app-amber shrink-0" />
            <div className="inline-flex items-center p-0.5 rounded-full ice-surface-2 text-[11px]">
              {(
                [
                  { key: 'off', label: '全显' },
                  { key: 'low', label: '低' },
                  { key: 'medium', label: '中' },
                  { key: 'high', label: '高' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setClozeDifficulty(opt.key);
                    setRevealedKeys({});
                  }}
                  className={`px-2 py-0.5 rounded-full font-medium transition ${
                    clozeDifficulty === opt.key ? 'app-ink-bg font-semibold' : 'app-text-2'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={isAiClozing}
              onClick={() => {
                if (!aiConfig.apiKey.trim()) {
                  onOpenAiConfig();
                  return;
                }
                runAiSmartCloze(filteredCards, true);
              }}
              className="px-2 py-0.5 rounded-full app-ice-soft text-[11px] font-medium inline-flex items-center gap-1 shrink-0 disabled:opacity-60"
              title="调用大模型精准识别每张卡片的核心考点词组"
            >
              <IconSparkle className={`w-3 h-3 ${isAiClozing ? 'animate-spin' : ''}`} />
              <span>{isAiClozing ? '划词中' : 'AI划词'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => onSpeakFiltered(filteredCards.map((c) => c.id))}
            className="app-ice font-medium flex items-center gap-1 shrink-0"
          >
            <IconPlay className="w-3.5 h-3.5" />
            <span>连读 ({filteredCards.length})</span>
          </button>
        </div>

        {aiClozeStatus && (
          <div className="px-3 py-1.5 rounded-xl ice-surface-2 text-[11px] app-text-2 flex items-center justify-between gap-2">
            <span className="truncate">{aiClozeStatus}</span>
            {!isAiClozing && (
              <button
                type="button"
                onClick={() => setAiClozeStatus(null)}
                className="app-text-3 shrink-0"
              >
                ×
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
              className="px-1.5 py-0.5 rounded-md ice-card app-text-2 shrink-0"
            >
              {speakingCardId ? '停止' : '关闭'}
            </button>
          </div>
        )}
      </div>

      {/* Modular Sentence Cards */}
      <div className="space-y-2.5">
        {filteredCards.map((card, idx) => {
          const nextCard = filteredCards[idx + 1];
          return (
            <React.Fragment key={card.id}>
              <div
                onPointerDown={(e) => startStudioLongPress(e, card)}
                onPointerMove={moveStudioLongPress}
                onPointerUp={cancelStudioLongPress}
                onPointerCancel={cancelStudioLongPress}
                onPointerLeave={cancelStudioLongPress}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openEditor(card);
                }}
                className="ice-card stage-card rounded-2xl p-3.5 space-y-2.5 select-none"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <IconDrag className="w-3.5 h-3.5 app-text-3 shrink-0" />
                    <span className="text-xs font-semibold app-ice shrink-0">
                      #{String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[11px] app-ink-soft truncate">
                      {card.chapterTitle || deck.subcategory}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 app-text-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => onMoveCard(card.id, -1)}
                      title="上移"
                      className="hover:opacity-75"
                    >
                      <IconArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveCard(card.id, 1)}
                      title="下移"
                      className="hover:opacity-75"
                    >
                      <IconArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSplitCard(card.id)}
                      title="拆分为两张小卡"
                      className="hover:opacity-75"
                    >
                      <IconSplit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(card)}
                      title="编辑与挖空"
                      className="hover:opacity-75"
                    >
                      <IconEdit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleInlineSpeakCard(card);
                      }}
                      title={speakingCardId === card.id ? '停止朗读' : '直接朗读此句'}
                      className={`hover:opacity-80 transition rounded-full p-1 -m-1 ${
                        speakingCardId === card.id
                          ? 'app-ink-bg animate-pulse'
                          : 'app-ice'
                      }`}
                    >
                      <IconSpeaker className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <p className="text-[13px] leading-6 break-words">{renderClozeText(card)}</p>

                <div className="pt-1.5 border-t app-hairline flex items-center justify-between gap-2 text-xs">
                  <span className="app-text-3 truncate">
                    {card.note ? `批注：${card.note}` : '点击编辑可添加批注或关键词挖空'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMastered = !card.mastered;
                      const intervals =
                        ebbinghausIntervals.length > 0 ? ebbinghausIntervals : [1, 2, 4, 7, 15, 30];
                      const nextStage = nextMastered
                        ? Math.min(intervals.length - 1, card.reviewStage + 1)
                        : 0;
                      onUpdateCard({
                        ...card,
                        mastered: nextMastered,
                        reviewStage: nextStage,
                        nextReviewAt: Date.now() + intervals[nextStage] * 86400 * 1000,
                      });
                    }}
                    className={`px-2 py-0.5 rounded-md font-medium shrink-0 ${
                      card.mastered ? 'app-ice-soft' : 'app-amber-soft'
                    }`}
                  >
                    {card.mastered ? '已熟记' : '未掌握'}
                  </button>
                </div>
              </div>

              {/* Merge Connector between adjacent cards */}
              {nextCard && filterMode === 'all' && chapterFilter === '全部章节' && (
                <div className="flex items-center justify-center -my-1">
                  <button
                    type="button"
                    onClick={() => onMergeCards(card.id, nextCard.id)}
                    className="px-2.5 py-0.5 rounded-full ice-surface-2 text-[11px] app-text-3 inline-flex items-center gap-1 hover:opacity-85 transition"
                  >
                    <IconMerge className="w-3 h-3" />
                    <span>合并为同一张卡</span>
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}

        <button
          type="button"
          onClick={() => {
            setNewChapter(chapters[0] || '第一章 · 自定义补充');
            setShowNewModal(true);
          }}
          className="w-full py-2.5 rounded-2xl border border-dashed app-hairline text-xs app-text-2 hover:opacity-85 transition flex items-center justify-center gap-1.5"
        >
          <IconPlus className="w-3.5 h-3.5" />
          <span>手动新增小卡片</span>
        </button>
      </div>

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
