import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiExtractConfig,
  AsmrPersona,
  AsmrSegment,
  AsmrSettings,
  AsmrStory,
  StudyCard,
  StudyDeck,
  SubjectSpace,
  TeaseLevel,
  TtsConfig,
} from '../types';
import { ambientAudio, type AmbientPreset } from '../services/ambientAudio';
import { generateAsmrStory, pickFreshMixedCards } from '../services/asmrService';
import { speakCardSentence, stopAllPlayback } from '../services/ttsService';
import {
  IconCheck,
  IconEdit,
  IconMic,
  IconNext,
  IconPause,
  IconPlay,
  IconPlus,
  IconPrev,
  IconRefresh,
  IconSliders,
  IconSparkle,
  IconTrash,
} from './Icons';

interface AsmrViewProps {
  activeSubject: SubjectSpace;
  activeSubcategory: string;
  deck: StudyDeck | null;
  cards: StudyCard[];
  allCards: StudyCard[];
  allDecks: StudyDeck[];
  aiConfig: AiExtractConfig;
  ttsConfig: TtsConfig;
  personas: AsmrPersona[];
  activePersonaId: string;
  stories: AsmrStory[];
  settings: AsmrSettings;
  onUpdateSettings: (next: AsmrSettings) => void;
  onSelectPersona: (personaId: string) => void;
  onSavePersona: (persona: AsmrPersona) => void;
  onDeletePersona: (personaId: string) => void;
  onSaveStory: (story: AsmrStory) => void;
  onUpdateStory: (story: AsmrStory) => void;
  onDeleteStory: (storyId: string) => void;
  onOpenAiConfig: () => void;
  onOpenTtsConfig: () => void;
  onGoImport: () => void;
}

const ACT_LABELS: Record<AsmrSegment['act'], { title: string; badgeClass: string }> = {
  intro: { title: '第一幕 · 入戏', badgeClass: 'app-plum-soft' },
  tease: { title: '第二幕 · 断续渗透', badgeClass: 'app-amber-soft' },
  recap: { title: '第三幕 · 终局串联', badgeClass: 'app-ice-soft' },
};

const TEASE_OPTIONS: Array<{ key: TeaseLevel; label: string; desc: string }> = [
  { key: 'subtle', label: '克制', desc: '温柔电台低语' },
  { key: 'playful', label: '轻撩', desc: '耳边推拉考问' },
  { key: 'immersive', label: '沉浸', desc: '贴耳强氛围感' },
];

const AMBIENT_OPTIONS: Array<{ key: AmbientPreset; label: string }> = [
  { key: 'off', label: '无底噪' },
  { key: 'rain', label: '深夜细雨' },
  { key: 'library', label: '图书馆翻书' },
  { key: 'fireplace', label: '暖意壁炉' },
];

export const AsmrView: React.FC<AsmrViewProps> = ({
  activeSubject,
  activeSubcategory,
  deck,
  cards,
  allCards,
  allDecks,
  aiConfig,
  ttsConfig,
  personas,
  activePersonaId,
  stories,
  settings,
  onUpdateSettings,
  onSelectPersona,
  onSavePersona,
  onDeletePersona,
  onSaveStory,
  onUpdateStory,
  onDeleteStory,
  onOpenAiConfig,
  onOpenTtsConfig,
  onGoImport,
}) => {
  const activePersona =
    personas.find((p) => p.id === activePersonaId) || personas[0];

  // Compute the card pool according to the user's ASMR partition mixing setting!
  const partitionPool = useMemo(() => {
    if (settings.mixScope === 'deck' && cards.length > 0) {
      return cards;
    }
    if (
      settings.mixScope === 'subcategory' &&
      activeSubcategory &&
      activeSubcategory !== '全部' &&
      activeSubcategory !== '__analyzing__'
    ) {
      const subPool = allCards.filter(
        (c) => c.subjectId === activeSubject.id && c.subcategory === activeSubcategory
      );
      if (subPool.length > 0) return subPool;
    }
    const subjPool = allCards.filter((c) => c.subjectId === activeSubject.id);
    return subjPool.length > 0 ? subjPool : cards;
  }, [settings.mixScope, cards, allCards, activeSubject.id, activeSubcategory]);

  const scopeLabel = useMemo(() => {
    if (settings.mixScope === 'deck' && deck) return deck.title;
    if (
      settings.mixScope === 'subcategory' &&
      activeSubcategory &&
      activeSubcategory !== '全部' &&
      activeSubcategory !== '__analyzing__'
    ) {
      return `${activeSubject.name} · ${activeSubcategory}`;
    }
    return `${activeSubject.name}全分区`;
  }, [settings.mixScope, deck, activeSubject.name, activeSubcategory]);

  const deckNameById = useMemo(
    () => new Map(allDecks.map((d) => [d.id, d.title])),
    [allDecks]
  );

  // Selected card IDs to weave into the next generated ASMR story
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [showCardPicker, setShowCardPicker] = useState(false);
  const [showAsmrSettings, setShowAsmrSettings] = useState(false);

  // Story selection & generation state
  const [activeStoryId, setActiveStoryId] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genNotice, setGenNotice] = useState<string | null>(null);

  // Playback state
  const [segIndex, setSegIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [stageText, setStageText] = useState('就绪 · 点击播放开启耳边伴读');
  const [pauseCountdown, setPauseCountdown] = useState<number | null>(null);
  const [ambientPreset, setAmbientPreset] = useState<AmbientPreset>('rain');
  const [ambientVol, setAmbientVol] = useState(0.16);

  // Persona editor modal
  const [editingPersona, setEditingPersona] = useState<AsmrPersona | null>(null);
  const [pName, setPName] = useState('');
  const [pNick, setPNick] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pTease, setPTease] = useState<TeaseLevel>('playful');

  // Segment text inline editor modal
  const [editingSeg, setEditingSeg] = useState<AsmrSegment | null>(null);
  const [segEditText, setSegEditText] = useState('');
  const [segEditCue, setSegEditCue] = useState('');

  // Two-tap confirm key for deleting personas / stories
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  const playSessionRef = useRef(0);
  const pauseTimerRef = useRef<number | null>(null);

  // Keep default selected cards synced to current partition pool (auto-picks fresh mix)
  useEffect(() => {
    if (partitionPool.length === 0) {
      setSelectedCardIds([]);
      return;
    }
    setSelectedCardIds((prev) => {
      const valid = prev.filter((id) => partitionPool.some((c) => c.id === id));
      if (valid.length > 0) return valid;
      return pickFreshMixedCards(partitionPool, settings, stories).map((c) => c.id);
    });
  }, [activeSubject.id, activeSubcategory, deck?.id, settings.mixScope, partitionPool.length]);

  const activeStory = useMemo(() => {
    if (activeStoryId) {
      const found = stories.find((s) => s.id === activeStoryId);
      if (found) return found;
    }
    if (deck) {
      const forDeck = stories.find((s) => s.deckId === deck.id);
      if (forDeck) return forDeck;
    }
    return stories[0] || null;
  }, [stories, activeStoryId, deck?.id]);

  const currentSeg = activeStory?.segments[segIndex] || activeStory?.segments[0] || null;

  useEffect(() => {
    if (activeStory && segIndex >= activeStory.segments.length) {
      setSegIndex(0);
    }
  }, [activeStory?.id, activeStory?.segments.length]);

  useEffect(() => {
    return () => {
      playSessionRef.current += 1;
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      stopAllPlayback();
      ambientAudio.stop();
    };
  }, []);

  const stopStoryPlayback = () => {
    playSessionRef.current += 1;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    stopAllPlayback();
    ambientAudio.stop();
    setIsPlaying(false);
    setPauseCountdown(null);
    setStageText('已暂停');
  };

  const playFromSegment = async (
    story: AsmrStory,
    startIdx: number,
    forceRegenerate = false
  ) => {
    const seg = story.segments[startIdx];
    if (!seg) {
      stopStoryPlayback();
      setStageText('整段 ASMR 伴读已完成');
      return;
    }

    const sessionId = ++playSessionRef.current;
    setSegIndex(startIdx);
    setIsPlaying(true);
    setPauseCountdown(null);

    if (ambientPreset !== 'off') {
      ambientAudio.start(ambientPreset, ambientVol);
    }

    const activeVoiceName =
      ttsConfig.voices.find((v) => v.id === ttsConfig.activeVoiceId)?.name || '当前音色';

    try {
      // Slightly gentler speed (0.94x relative) for natural late-night whisper cadence
      const asmrTtsConfig: TtsConfig = {
        ...ttsConfig,
        speed: Math.max(0.75, Math.min(1.3, Number((ttsConfig.speed * 0.95).toFixed(2)))),
      };

      const res = await speakCardSentence(seg.spokenText, asmrTtsConfig, {
        forceRegenerate,
        onStage: (st) => {
          if (playSessionRef.current !== sessionId) return;
          if (st === 'cache') setStageText(`「${activeVoiceName}」本地缓存播放中（零额度）`);
          else if (st === 'generating') setStageText(`「${activeVoiceName}」正在合成第 ${startIdx + 1} 幕语音...`);
          else if (st === 'playing') setStageText(`「${activeVoiceName}」贴耳朗读中（已存入缓存）`);
          else setStageText('系统语音朗读中...');
        },
      });

      if (playSessionRef.current !== sessionId) return;
      if (res.breezeError) {
        setStageText(`外接语音未连通(${res.breezeError})，已用系统语音续读`);
      }

      // Dramatic breathing / recall pause after this line
      const gapSec = Math.max(1, Math.round(seg.pauseAfterSec || 2));
      if (startIdx < story.segments.length - 1) {
        for (let s = gapSec; s >= 1; s--) {
          if (playSessionRef.current !== sessionId) return;
          setPauseCountdown(s);
          setStageText(
            seg.act === 'tease' ? `留白 ${s}s · 闭眼接一下刚才的考点...` : `轻呼吸停顿 ${s}s...`
          );
          await new Promise<void>((resolve) => {
            pauseTimerRef.current = window.setTimeout(resolve, 1000);
          });
        }
        setPauseCountdown(null);
        if (playSessionRef.current !== sessionId) return;
        playFromSegment(story, startIdx + 1, false);
      } else {
        ambientAudio.stop();
        setIsPlaying(false);
        setStageText('今晚的剧情伴读已完成，知识点已经串好啦');
      }
    } catch (err) {
      if (playSessionRef.current === sessionId) {
        ambientAudio.stop();
        setIsPlaying(false);
        setStageText(err instanceof Error ? err.message : '朗读已中断');
      }
    }
  };

  const handleGenerate = async (shuffleFirst = false) => {
    if (partitionPool.length === 0) return;

    let finalCards: StudyCard[];
    if (shuffleFirst) {
      finalCards = pickFreshMixedCards(partitionPool, settings, stories);
      setSelectedCardIds(finalCards.map((c) => c.id));
    } else {
      const chosen = partitionPool.filter((c) => selectedCardIds.includes(c.id));
      finalCards =
        chosen.length > 0 ? chosen : pickFreshMixedCards(partitionPool, settings, stories);
    }

    stopStoryPlayback();
    setIsGenerating(true);
    setGenNotice(null);

    try {
      const { story, notice } = await generateAsmrStory(
        deck?.id || `scope_${activeSubject.id}`,
        scopeLabel,
        finalCards,
        activePersona,
        aiConfig,
        settings,
        stories
      );
      onSaveStory(story);
      setActiveStoryId(story.id);
      setSegIndex(0);
      setStageText(
        shuffleFirst
          ? `已打乱「${scopeLabel}」混搭出全新剧本，点击播放开听`
          : '三幕式剧本已就绪，点击播放开始耳边伴读'
      );
      if (notice) setGenNotice(notice);
    } catch (err) {
      setGenNotice(err instanceof Error ? err.message : '剧本生成失败，请重试');
    } finally {
      setIsGenerating(false);
    }
  };

  const openNewPersona = () => {
    setEditingPersona({
      id: `persona_custom_${Date.now()}`,
      name: '',
      userNickname: '',
      personality: '',
      teaseLevel: 'playful',
      isCustom: true,
    });
    setPName('');
    setPNick('你');
    setPDesc('');
    setPTease('playful');
  };

  const openEditPersona = (persona: AsmrPersona) => {
    setEditingPersona(persona);
    setPName(persona.name);
    setPNick(persona.userNickname);
    setPDesc(persona.personality);
    setPTease(persona.teaseLevel);
  };

  const requestConfirm = (key: string, fn: () => void) => {
    if (confirmKey === key) {
      fn();
      setConfirmKey(null);
    } else {
      setConfirmKey(key);
    }
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* 1. Persona Selector & Custom Persona Builder */}
      <div className="rounded-2xl p-3.5 ice-card space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <IconSparkle className="w-3.5 h-3.5 app-plum shrink-0" />
            <span className="font-semibold">陪伴人设</span>
            <span className="px-1.5 py-0.5 rounded-md app-plum-soft text-[10px] shrink-0">
              {TEASE_OPTIONS.find((x) => x.key === activePersona.teaseLevel)?.label || '轻撩'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowAsmrSettings(true)}
              className="px-2 py-1 rounded-lg ice-surface-2 app-text-2 inline-flex items-center gap-1"
            >
              <IconSliders className="w-3 h-3" />
              <span>ASMR 设置</span>
            </button>
            <button
              type="button"
              onClick={() => openEditPersona(activePersona)}
              className="px-2 py-1 rounded-lg ice-surface-2 app-text-2 inline-flex items-center gap-1"
            >
              <IconEdit className="w-3 h-3" />
              <span>编辑</span>
            </button>
            <button
              type="button"
              onClick={openNewPersona}
              className="px-2 py-1 rounded-lg app-ice-soft font-medium inline-flex items-center gap-0.5"
            >
              <IconPlus className="w-3 h-3" />
              <span>自定义</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {personas.map((p) => {
            const active = p.id === activePersona.id;
            const canDelete = Boolean(p.isCustom) && personas.length > 1;
            const delKey = `p_${p.id}`;
            const confirming = confirmKey === delKey;
            return (
              <div
                key={p.id}
                className={`inline-flex items-center rounded-xl overflow-hidden transition ${
                  active ? 'app-ink-bg font-medium' : 'ice-surface-2 app-text-2'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectPersona(p.id);
                    setConfirmKey(null);
                  }}
                  className={`py-1.5 ${canDelete ? 'pl-2.5 pr-1' : 'px-2.5'}`}
                >
                  {p.name}
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => requestConfirm(delKey, () => onDeletePersona(p.id))}
                    className={`pr-2 pl-1 py-1.5 text-[11px] ${
                      confirming ? 'bg-red-500 text-white font-semibold' : 'opacity-70'
                    }`}
                  >
                    {confirming ? '删?' : '×'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <p className="text-[11px] app-text-3 leading-relaxed line-clamp-2">
          称呼「{activePersona.userNickname || '你'}」· {activePersona.personality}
        </p>
      </div>

      {/* 2. Knowledge Card Partition Pool + Shuffle & Generate Story Actions */}
      {partitionPool.length === 0 ? (
        <div className="rounded-3xl p-6 ice-card text-center space-y-3 text-xs">
          <div className="text-sm font-semibold">先导入几条知识点卡片</div>
          <p className="app-text-2 leading-5">
            导入课件并拆句拼卡后，就能从同一分区随机打乱混搭考点，让大模型按你设定的人设编排成每天不重样的贴耳 ASMR 伴读剧本。
          </p>
          <button
            type="button"
            onClick={onGoImport}
            className="px-4 py-2.5 rounded-xl app-ink-bg font-semibold"
          >
            去拆句导入文档
          </button>
        </div>
      ) : (
        <div className="rounded-2xl p-3.5 ice-card space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-semibold truncate">
                {scopeLabel}（共 {partitionPool.length} 卡 · 已选 {selectedCardIds.length} 条）
              </div>
              <div className="text-[11px] app-text-3 mt-0.5 truncate">
                {aiConfig.apiKey.trim()
                  ? `大模型 ${aiConfig.model || '已连接'} · ${
                      settings.autoFreshScene ? '自动切换新鲜场景' : '固定场景'
                    }`
                  : '未接大模型（将用本地混搭模板 · 接大模型效果更惊艳）'}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const fresh = pickFreshMixedCards(partitionPool, settings, stories);
                  setSelectedCardIds(fresh.map((c) => c.id));
                }}
                title="随机换一批该分区里的考点"
                className="px-2 py-1.5 rounded-xl ice-surface-2 font-medium app-text inline-flex items-center gap-1"
              >
                <IconRefresh className="w-3 h-3" />
                <span>换一批</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCardPicker(true)}
                className="px-2.5 py-1.5 rounded-xl ice-surface-2 font-medium app-text"
              >
                自选
              </button>
              {!aiConfig.apiKey.trim() && (
                <button
                  type="button"
                  onClick={onOpenAiConfig}
                  className="px-2 py-1.5 rounded-xl app-ice-soft font-medium inline-flex items-center gap-1"
                >
                  <IconSliders className="w-3 h-3" />
                  <span>接AI</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => handleGenerate(true)}
              className="py-2.5 px-2.5 rounded-xl app-ink-bg font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 active:scale-[0.99] transition"
            >
              <IconSparkle className={`w-3.5 h-3.5 shrink-0 ${isGenerating ? 'animate-spin' : ''}`} />
              <span className="truncate">
                {isGenerating ? '正在创作新故事...' : '打乱混搭新故事'}
              </span>
            </button>
            <button
              type="button"
              disabled={isGenerating || selectedCardIds.length === 0}
              onClick={() => handleGenerate(false)}
              className="py-2.5 px-2.5 rounded-xl app-ice-soft font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 active:scale-[0.99] transition"
            >
              <span className="truncate">按已选 {selectedCardIds.length} 卡生成</span>
            </button>
          </div>

          {genNotice && (
            <div className="p-2.5 rounded-xl app-amber-soft text-[11px] leading-5 flex items-center justify-between gap-2">
              <span>{genNotice}</span>
              <button
                type="button"
                onClick={() => setGenNotice(null)}
                className="px-1.5 py-0.5 rounded-md ice-card app-text-2 shrink-0"
              >
                ×
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3. Saved Stories Switcher (Replay anytime with zero LLM / TTS cost!) */}
      {stories.length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {stories.map((st) => {
            const active = activeStory?.id === st.id;
            const sDelKey = `story_${st.id}`;
            const confirming = confirmKey === sDelKey;
            return (
              <div
                key={st.id}
                className={`inline-flex items-center rounded-xl overflow-hidden max-w-full transition ${
                  active ? 'app-ice-soft font-medium' : 'ice-card app-text-2'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    stopStoryPlayback();
                    setActiveStoryId(st.id);
                    setSegIndex(0);
                    setConfirmKey(null);
                  }}
                  className="pl-2.5 pr-1.5 py-1.5 truncate max-w-[180px]"
                >
                  {st.title}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm(sDelKey, () => {
                      if (activeStory?.id === st.id) stopStoryPlayback();
                      onDeleteStory(st.id);
                    })
                  }
                  className={`px-2 py-1.5 text-[11px] shrink-0 ${
                    confirming ? 'bg-red-500 text-white font-semibold' : 'opacity-70'
                  }`}
                >
                  {confirming ? '删?' : '×'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* 4. Active Immersive ASMR Stage Card + Ambient Mixer + Editable Script */}
      {activeStory && currentSeg && (
        <div className="space-y-3">
          <div className="rounded-3xl p-5 ice-card space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                    ACT_LABELS[currentSeg.act].badgeClass
                  }`}
                >
                  {ACT_LABELS[currentSeg.act].title}
                </span>
                <span className="text-[11px] app-text-3 truncate">{currentSeg.cue}</span>
              </div>
              <div className={`flex items-end gap-1 h-4 shrink-0 ${isPlaying ? '' : 'wave-paused'}`}>
                <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-plum)', animationDelay: '0s' }} />
                <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.2s' }} />
                <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-plum)', animationDelay: '0.4s' }} />
                <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.15s' }} />
              </div>
            </div>

            <p className="text-[15px] leading-7 font-medium break-words">
              {currentSeg.spokenText}
            </p>

            {currentSeg.highlightedPoint && (
              <div className="px-3 py-1.5 rounded-xl ice-surface-2 text-[11px] app-text-2 flex items-center gap-1.5">
                <IconMic className="w-3 h-3 app-ice shrink-0" />
                <span className="truncate">融入考点：{currentSeg.highlightedPoint}</span>
              </div>
            )}

            <div className="pt-2 border-t app-hairline flex items-center justify-between gap-2 text-xs">
              <span className="app-text-3 truncate">
                {pauseCountdown !== null ? `留白停顿 ${pauseCountdown}s...` : stageText}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenTtsConfig}
                  className="app-ice text-[11px] font-medium"
                >
                  换音色
                </button>
                <button
                  type="button"
                  onClick={() => playFromSegment(activeStory, segIndex, true)}
                  className="inline-flex items-center gap-1 app-text-2 text-[11px]"
                >
                  <IconRefresh className="w-3 h-3" />
                  <span>重生成</span>
                </button>
              </div>
            </div>

            {/* Transport Controls */}
            <div className="pt-1 flex items-center justify-center gap-6">
              <button
                type="button"
                onClick={() => {
                  const prev = Math.max(0, segIndex - 1);
                  if (isPlaying) playFromSegment(activeStory, prev, false);
                  else setSegIndex(prev);
                }}
                className="w-10 h-10 rounded-full ice-surface-2 flex items-center justify-center app-text-2"
              >
                <IconPrev className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isPlaying) stopStoryPlayback();
                  else playFromSegment(activeStory, segIndex, false);
                }}
                className="w-13 h-13 rounded-full app-ink-bg flex items-center justify-center shadow-lg active:scale-95 transition"
              >
                {isPlaying ? (
                  <IconPause className="w-5 h-5" />
                ) : (
                  <IconPlay className="w-5 h-5 ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = Math.min(activeStory.segments.length - 1, segIndex + 1);
                  if (isPlaying) playFromSegment(activeStory, next, false);
                  else setSegIndex(next);
                }}
                className="w-10 h-10 rounded-full ice-surface-2 flex items-center justify-center app-text-2"
              >
                <IconNext className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Ambient White-Noise Soundscape Mixer (100% Offline Web Audio) */}
          <div className="rounded-2xl p-3 ice-card space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium app-text-2">环境白噪音底噪</span>
              {ambientPreset !== 'off' && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] app-text-3">{Math.round(ambientVol * 250)}%</span>
                  <input
                    type="range"
                    min={0.04}
                    max={0.4}
                    step={0.02}
                    value={ambientVol}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setAmbientVol(v);
                      ambientAudio.setVolume(v);
                    }}
                    className="w-20 accent-current"
                  />
                </div>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {AMBIENT_OPTIONS.map((opt) => {
                const act = ambientPreset === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setAmbientPreset(opt.key);
                      if (opt.key === 'off') ambientAudio.stop();
                      else if (isPlaying) ambientAudio.start(opt.key, ambientVol);
                    }}
                    className={`py-1.5 rounded-xl text-[11px] font-medium transition ${
                      act ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full 3-Act Interactive Script Timeline (Tap to jump, Edit any line) */}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between px-0.5">
              <span className="font-semibold app-text-2">
                完整分幕台本（{segIndex + 1}/{activeStory.segments.length} · 点击任意幕跳转）
              </span>
            </div>
            {activeStory.segments.map((seg, idx) => {
              const isCur = idx === segIndex;
              return (
                <div
                  key={seg.id}
                  onClick={() => {
                    if (isPlaying) playFromSegment(activeStory, idx, false);
                    else setSegIndex(idx);
                  }}
                  className={`p-3 rounded-2xl cursor-pointer transition space-y-1.5 ${
                    isCur ? 'ice-card border-2' : 'ice-surface-2 opacity-85'
                  }`}
                  style={isCur ? { borderColor: 'var(--app-ice)' } : undefined}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium shrink-0 ${
                          ACT_LABELS[seg.act].badgeClass
                        }`}
                      >
                        {ACT_LABELS[seg.act].title}
                      </span>
                      <span className="text-[11px] app-text-3 truncate">{seg.cue}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingSeg(seg);
                        setSegEditText(seg.spokenText);
                        setSegEditCue(seg.cue);
                      }}
                      title="微调这句台词"
                      className="p-1 app-text-3 hover:opacity-100 shrink-0"
                    >
                      <IconEdit className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="leading-5 break-words">{seg.spokenText}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= CARD PICKER SHEET (Select 1-6 keypoints) ================= */}
      {showCardPicker && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowCardPicker(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[78vh] rounded-t-3xl sheet-surface flex flex-col overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b app-hairline shrink-0">
              <div>
                <h3 className="text-sm font-semibold">选择要融入剧情的考点（建议 3~6 条）</h3>
                <p className="text-[11px] app-text-3 mt-0.5">
                  已选 {selectedCardIds.length} / 6 条 · 数量适中节奏最上头
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCardPicker(false)}
                className="px-2.5 py-1 rounded-lg app-ink-bg font-semibold shrink-0"
              >
                选好了
              </button>
            </div>
            <div
              className="flex-1 overflow-y-auto no-scrollbar px-5 pt-3 space-y-2"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)' }}
            >
              {partitionPool.map((c, idx) => {
                const picked = selectedCardIds.includes(c.id);
                const sourceDeckName = deckNameById.get(c.deckId);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCardIds((prev) => {
                        if (prev.includes(c.id)) return prev.filter((id) => id !== c.id);
                        if (prev.length >= 6) return prev;
                        return [...prev, c.id];
                      });
                    }}
                    className={`w-full text-left p-3 rounded-2xl flex items-start justify-between gap-2.5 transition ${
                      picked ? 'app-ice-soft border border-current' : 'ice-surface-2'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-[11px] app-text-3 truncate">
                        #{String(idx + 1).padStart(2, '0')} ·{' '}
                        {sourceDeckName ? `${sourceDeckName} · ` : ''}
                        {c.chapterTitle || '知识点'}
                      </div>
                      <div className="leading-5 break-words app-text">{c.text}</div>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                        picked ? 'app-ink-bg' : 'border app-hairline text-transparent'
                      }`}
                    >
                      <IconCheck className="w-3 h-3" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= CUSTOM / EDIT PERSONA SHEET ================= */}
      {editingPersona && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setEditingPersona(null)}
        >
          <div
            className="w-full max-w-[430px] max-h-[84vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {personas.some((p) => p.id === editingPersona.id) ? '编辑陪伴人设' : '创建自定义人设'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPersona(null)}
                className="app-text-2"
              >
                取消
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block app-text-2 mb-1">人设名称</label>
                <input
                  type="text"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="如：温柔轻撩学姐"
                  className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
                />
              </div>
              <div>
                <label className="block app-text-2 mb-1">对你的称呼</label>
                <input
                  type="text"
                  value={pNick}
                  onChange={(e) => setPNick(e.target.value)}
                  placeholder="如：小学弟 / 笨蛋 / 宝"
                  className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block app-text-2 mb-1.5">轻撩与氛围浓度</label>
              <div className="grid grid-cols-3 gap-2">
                {TEASE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPTease(opt.key)}
                    className={`p-2 rounded-xl text-center transition ${
                      pTease === opt.key ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    <div>{opt.label}</div>
                    <div className="text-[10px] opacity-75 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block app-text-2 mb-1">人设性格、场景与说话风格（越具体越上头）</label>
              <textarea
                rows={4}
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="例如：下雨夜在图书馆角落和你共用一副耳机，声音又轻又软，喜欢故意凑近考你重点，答不上来会轻轻笑你再贴耳揭晓答案..."
                className="w-full px-3 py-2.5 rounded-xl ice-surface-2 border app-hairline leading-5 focus:outline-none resize-none"
              />
            </div>

            <div className="flex gap-2 pt-1">
              {editingPersona.isCustom && personas.some((p) => p.id === editingPersona.id) && (
                <button
                  type="button"
                  onClick={() => {
                    onDeletePersona(editingPersona.id);
                    setEditingPersona(null);
                  }}
                  className="px-3.5 py-2.5 rounded-xl ice-surface-2 app-amber font-medium inline-flex items-center gap-1"
                >
                  <IconTrash className="w-3.5 h-3.5" />
                  <span>删除</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!pName.trim() || !pDesc.trim()) return;
                  onSavePersona({
                    ...editingPersona,
                    name: pName.trim(),
                    userNickname: pNick.trim() || '你',
                    personality: pDesc.trim(),
                    teaseLevel: pTease,
                  });
                  setEditingPersona(null);
                }}
                className="flex-1 py-2.5 rounded-xl app-ink-bg font-semibold"
              >
                保存人设并选用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ASMR PREFERENCES & PARTITION SHUFFLE SETTINGS SHEET ================= */}
      {showAsmrSettings && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowAsmrSettings(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[85vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">剧情 ASMR 设置与同分区混搭</h3>
                <p className="text-[11px] app-text-3 mt-0.5">
                  自动打乱同分区多套资料并轮换场景，每天都能听全新故事
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAsmrSettings(false)}
                className="px-2.5 py-1 rounded-lg ice-surface-2 app-text-2 shrink-0"
              >
                完成
              </button>
            </div>

            {/* Mix Scope */}
            <div className="space-y-1.5">
              <div className="font-medium app-text-2">随机混搭选题范围</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'subject', label: '整个学科分区', desc: '跨卡组全混搭' },
                    { key: 'subcategory', label: '同一子分类', desc: '仅同专题混搭' },
                    { key: 'deck', label: '仅当前卡组', desc: '专注单份资料' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, mixScope: opt.key })}
                    className={`p-2.5 rounded-xl text-center transition ${
                      settings.mixScope === opt.key
                        ? 'app-ink-bg font-semibold'
                        : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    <div>{opt.label}</div>
                    <div className="text-[10px] opacity-75 mt-0.5">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Shuffle Count */}
            <div className="space-y-1.5">
              <div className="font-medium app-text-2">每次混搭融入考点数量</div>
              <div className="grid grid-cols-4 gap-2">
                {[3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, shuffleCount: n })}
                    className={`py-2 rounded-xl font-medium transition ${
                      settings.shuffleCount === n
                        ? 'app-ink-bg font-semibold'
                        : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    {n} 条
                  </button>
                ))}
              </div>
            </div>

            {/* Freshness Toggles */}
            <div className="space-y-2">
              <label className="flex items-center justify-between p-3 rounded-xl ice-surface-2 cursor-pointer">
                <div>
                  <div className="font-medium">优先抽选未掌握 / 遗忘到期考点</div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    边听新鲜剧情边攻克薄弱知识点
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.preferUnmastered}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, preferUnmastered: e.target.checked })
                  }
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl ice-surface-2 cursor-pointer">
                <div>
                  <div className="font-medium">防重复抽题（避开最近听过的卡片）</div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    打乱重排时自动避开前两次故事刚出现过的考点
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.avoidRecentRepeat}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, avoidRecentRepeat: e.target.checked })
                  }
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl ice-surface-2 cursor-pointer">
                <div>
                  <div className="font-medium">每次自动轮换全新故事场景</div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    自动切换雨夜自习室、图书馆耳机、暖灯被窝等不同氛围
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoFreshScene}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, autoFreshScene: e.target.checked })
                  }
                />
              </label>
            </div>

            {/* Optional Custom Scene */}
            <div className="space-y-1">
              <label className="block font-medium app-text-2">
                自定义指定故事场景（留空则自动轮换新鲜场景）
              </label>
              <input
                type="text"
                value={settings.customScenePrompt}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, customScenePrompt: e.target.value })
                }
                placeholder="例如：期末考试前一晚在空教室里一起吹空调背重点..."
                className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setShowAsmrSettings(false);
                handleGenerate(true);
              }}
              className="w-full py-2.5 rounded-xl app-ink-bg font-semibold flex items-center justify-center gap-1.5"
            >
              <IconSparkle className="w-3.5 h-3.5" />
              <span>保存并立即打乱生成新故事</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= EDIT SINGLE SCRIPT SEGMENT SHEET ================= */}
      {editingSeg && activeStory && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setEditingSeg(null)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-3 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">微调这一幕台词</h3>
              <button
                type="button"
                onClick={() => setEditingSeg(null)}
                className="app-text-2"
              >
                取消
              </button>
            </div>
            <input
              type="text"
              value={segEditCue}
              onChange={(e) => setSegEditCue(e.target.value)}
              placeholder="氛围提示（如：凑近耳边 · 轻笑）"
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
            />
            <textarea
              rows={5}
              value={segEditText}
              onChange={(e) => setSegEditText(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl ice-surface-2 border app-hairline leading-5 focus:outline-none resize-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!segEditText.trim()) return;
                onUpdateStory({
                  ...activeStory,
                  segments: activeStory.segments.map((s) =>
                    s.id === editingSeg.id
                      ? { ...s, cue: segEditCue.trim() || s.cue, spokenText: segEditText.trim() }
                      : s
                  ),
                });
                setEditingSeg(null);
              }}
              className="w-full py-2.5 rounded-xl app-ink-bg font-semibold"
            >
              保存台词修改
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
