import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiExtractConfig,
  AsmrBlendStyle,
  AsmrMoodKey,
  AsmrPersona,
  AsmrSegment,
  AsmrSettings,
  AsmrStory,
  PlaybackProgress,
  StudyCard,
  StudyDeck,
  SubjectSpace,
  TeaseLevel,
  TtsConfig,
} from '../types';
import { ambientAudio, type AmbientPreset } from '../services/ambientAudio';
import {
  ASMR_BLEND_STYLES,
  ASMR_MOOD_LIST,
  ASMR_MOOD_PROFILES,
  generateAsmrStory,
  getActDisplayMeta,
  inferAsmrMood,
  pickFreshMixedCards,
  resolveAsmrSegmentTone,
} from '../services/asmrService';
import {
  clearMediaSession,
  notifyPlaybackPreempted,
  prefetchCardSentence,
  speakCardSentence,
  stopAllPlayback,
  subscribeMediaActions,
  syncMediaSession,
} from '../services/ttsService';
import {
  IconCheck,
  IconChevronDown,
  IconEdit,
  IconMenuList,
  IconMic,
  IconMoon,
  IconNext,
  IconPause,
  IconPlay,
  IconPlus,
  IconPrev,
  IconRain,
  IconRefresh,
  IconSliders,
  IconSparkle,
  IconTrash,
  IconX,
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
  playbackProgress?: PlaybackProgress;
  isActiveMode?: boolean;
  onUpdatePlaybackProgress: (patch: Partial<PlaybackProgress>) => void;
  onRecordPractice: (cardIds: string[], source: 'cloze' | 'audio') => void;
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
  playbackProgress,
  isActiveMode = true,
  onUpdatePlaybackProgress,
  onRecordPractice,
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

  // Story selection & generation state (restored from saved playbackProgress)
  const [activeStoryId, setActiveStoryId] = useState<string>(
    playbackProgress?.asmrStoryId || ''
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [genNotice, setGenNotice] = useState<string | null>(null);

  // Playback state (tagged with storyId so switching stories NEVER overwrites another story's saved position)
  const [segState, setSegState] = useState<{ storyId: string; index: number }>(() => {
    const savedId = playbackProgress?.asmrStoryId || '';
    if (savedId && playbackProgress?.asmrSegByStory?.[savedId] != null) {
      return { storyId: savedId, index: Math.max(0, playbackProgress.asmrSegByStory[savedId]) };
    }
    return { storyId: savedId, index: 0 };
  });
  const segIndex = segState.index;
  const setSegIndex = (nextIdx: number, storyIdOverride?: string) => {
    setSegState({
      storyId: storyIdOverride ?? asmrStateRef.current.activeStory?.id ?? '',
      index: nextIdx,
    });
  };
  const [isPlaying, setIsPlaying] = useState(false);
  const [stageText, setStageText] = useState('就绪 · 点击播放开启耳边伴读');
  const [pauseCountdown, setPauseCountdown] = useState<number | null>(null);
  const [ambientPreset, setAmbientPreset] = useState<AmbientPreset>('rain');
  const [ambientVol, setAmbientVol] = useState(0.16);
  const [showConfigSheet, setShowConfigSheet] = useState(false);
  const [showStorySheet, setShowStorySheet] = useState(false);
  const [showAmbientSheet, setShowAmbientSheet] = useState(false);
  const [scriptExpanded, setScriptExpanded] = useState(false);

  // Persona editor modal
  const [editingPersona, setEditingPersona] = useState<AsmrPersona | null>(null);
  const [pName, setPName] = useState('');
  const [pNick, setPNick] = useState('');
  const [pVoiceStyle, setPVoiceStyle] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pTease, setPTease] = useState<TeaseLevel>('playful');

  // Segment text & auto-tone inline editor modal
  const [editingSeg, setEditingSeg] = useState<AsmrSegment | null>(null);
  const [segEditText, setSegEditText] = useState('');
  const [segEditCue, setSegEditCue] = useState('');
  const [segEditMood, setSegEditMood] = useState<AsmrMoodKey>('whisper');
  const [segEditToneDir, setSegEditToneDir] = useState('');
  const [segEditRate, setSegEditRate] = useState(0.9);

  // Two-tap confirm key for deleting personas / stories
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  const playSessionRef = useRef(0);
  const pauseTimerRef = useRef<number | null>(null);
  const lastStoryIdRef = useRef<string>('');

  const asmrBackRef = useRef({
    editingSeg,
    editingPersona,
    showCardPicker,
    showAsmrSettings,
    showConfigSheet,
    showStorySheet,
    showAmbientSheet,
  });
  asmrBackRef.current = {
    editingSeg,
    editingPersona,
    showCardPicker,
    showAsmrSettings,
    showConfigSheet,
    showStorySheet,
    showAmbientSheet,
  };

  useEffect(() => {
    const onBack = (e: Event) => {
      const cur = asmrBackRef.current;
      if (cur.editingSeg) {
        setEditingSeg(null);
        e.preventDefault();
      } else if (cur.editingPersona) {
        setEditingPersona(null);
        e.preventDefault();
      } else if (cur.showCardPicker) {
        setShowCardPicker(false);
        e.preventDefault();
      } else if (cur.showAsmrSettings) {
        setShowAsmrSettings(false);
        e.preventDefault();
      } else if (cur.showAmbientSheet) {
        setShowAmbientSheet(false);
        e.preventDefault();
      } else if (cur.showStorySheet) {
        setShowStorySheet(false);
        e.preventDefault();
      } else if (cur.showConfigSheet) {
        setShowConfigSheet(false);
        e.preventDefault();
      }
    };
    window.addEventListener('shiju-back-child', onBack);
    return () => window.removeEventListener('shiju-back-child', onBack);
  }, []);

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

  const asmrStateRef = useRef({
    activeStory,
    activePersona,
    settings,
    segIndex,
    isPlaying,
    isActiveMode,
    ttsConfig,
    ambientPreset,
    ambientVol,
  });
  asmrStateRef.current = {
    activeStory,
    activePersona,
    settings,
    segIndex,
    isPlaying,
    isActiveMode,
    ttsConfig,
    ambientPreset,
    ambientVol,
  };

  // Restore saved segment index when switching to a different ASMR story
  useEffect(() => {
    const nextId = activeStory?.id || '';
    if (nextId && nextId !== lastStoryIdRef.current) {
      lastStoryIdRef.current = nextId;
      const savedSeg = playbackProgress?.asmrSegByStory?.[nextId];
      const nextIdx =
        savedSeg != null && activeStory
          ? Math.max(0, Math.min(activeStory.segments.length - 1, savedSeg))
          : 0;
      setSegState({ storyId: nextId, index: nextIdx });
    }
  }, [activeStory?.id]);

  useEffect(() => {
    if (activeStory && segState.index >= activeStory.segments.length) {
      setSegState({ storyId: activeStory.id, index: 0 });
    }
  }, [activeStory?.id, activeStory?.segments.length, segState.index]);

  // Persist active ASMR story & segment index ONLY when segState matches activeStory
  useEffect(() => {
    if (!activeStory?.id || segState.storyId !== activeStory.id) return;
    const prevStoryId = playbackProgress?.asmrStoryId;
    const prevSeg = playbackProgress?.asmrSegByStory?.[activeStory.id];
    if (prevStoryId !== activeStory.id || prevSeg !== segState.index) {
      onUpdatePlaybackProgress({
        asmrStoryId: activeStory.id,
        asmrSegByStory: {
          ...(playbackProgress?.asmrSegByStory || {}),
          [activeStory.id]: segState.index,
        },
      });
    }
  }, [activeStory?.id, segState.storyId, segState.index]);

  // Stop cleanly if Studio inline speaker or Standard player preempts playback
  useEffect(() => {
    const onPreempt = (ev: Event) => {
      const src = (ev as CustomEvent<{ source?: string }>).detail?.source;
      if (src !== 'asmr') {
        const wasPlaying = asmrStateRef.current.isPlaying;
        playSessionRef.current += 1;
        if (pauseTimerRef.current) {
          window.clearTimeout(pauseTimerRef.current);
          pauseTimerRef.current = null;
        }
        ambientAudio.stop();
        setIsPlaying(false);
        setPauseCountdown(null);
        // Release foreground/WakeLock when Studio inline speaker or Test preempts ASMR
        if (wasPlaying && src !== 'player') {
          const st = asmrStateRef.current.activeStory;
          const seg = st?.segments[asmrStateRef.current.segIndex];
          if (st && seg) {
            syncMediaSession({
              title: `${st.title} (${asmrStateRef.current.segIndex + 1}/${st.segments.length})`,
              subtitle: seg.spokenText,
              isPlaying: false,
              mode: 'asmr',
            });
          } else {
            clearMediaSession();
          }
        }
      }
    };
    window.addEventListener('shiju-playback-preempted', onPreempt);
    return () => {
      window.removeEventListener('shiju-playback-preempted', onPreempt);
    };
  }, []);

  useEffect(() => {
    return () => {
      playSessionRef.current += 1;
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      stopAllPlayback();
      ambientAudio.stop();
      clearMediaSession();
    };
  }, []);

  const stopStoryPlayback = (clearNotification = false) => {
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
    if (clearNotification) {
      clearMediaSession();
    } else {
      const st = asmrStateRef.current.activeStory;
      const seg = st?.segments[asmrStateRef.current.segIndex];
      if (st && seg) {
        syncMediaSession({
          title: `${st.title} (${asmrStateRef.current.segIndex + 1}/${st.segments.length})`,
          subtitle: seg.spokenText,
          isPlaying: false,
          mode: 'asmr',
        });
      }
    }
  };

  const playFromSegment = async (
    story: AsmrStory,
    startIdx: number,
    forceRegenerate = false
  ) => {
    const seg = story.segments[startIdx];
    if (!seg) {
      stopStoryPlayback(true);
      setStageText('整段 ASMR 伴读已完成');
      return;
    }

    notifyPlaybackPreempted('asmr');
    const sessionId = ++playSessionRef.current;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    setSegIndex(startIdx, story.id);
    setIsPlaying(true);
    setPauseCountdown(null);

    const {
      ttsConfig: activeTts,
      ambientPreset: curAmbient,
      ambientVol: curVol,
      activePersona: curPersona,
      settings: curSettings,
    } = asmrStateRef.current;

    if (curAmbient !== 'off') {
      ambientAudio.start(curAmbient, curVol);
    }

    const prevSeg = startIdx > 0 ? story.segments[startIdx - 1] : null;
    const segTone = resolveAsmrSegmentTone(
      seg,
      curPersona,
      curSettings,
      story.blendStyle,
      prevSeg
    );
    const activeVoiceName =
      activeTts.voices.find((v) => v.id === activeTts.activeVoiceId)?.name || '当前音色';

    syncMediaSession({
      title: `${story.title} (${startIdx + 1}/${story.segments.length})`,
      subtitle: `[${segTone.label}] ${seg.spokenText}`,
      isPlaying: true,
      mode: 'asmr',
    });

    try {
      // Aggressive 2-step lookahead prefetch so upcoming chapters are ALREADY cached before this chapter ends!
      for (let offset = 1; offset <= 2; offset++) {
        const upcomingIdx = startIdx + offset;
        if (upcomingIdx < story.segments.length) {
          const upcomingSeg = story.segments[upcomingIdx];
          const priorSeg = story.segments[upcomingIdx - 1] || null;
          if (upcomingSeg) {
            const upcomingTone = resolveAsmrSegmentTone(
              upcomingSeg,
              curPersona,
              curSettings,
              story.blendStyle,
              priorSeg
            );
            prefetchCardSentence(upcomingSeg.spokenText, activeTts, upcomingTone);
          }
        }
      }

      const toneTagText = `${activeVoiceName} · ${segTone.label} ${segTone.rateFactor.toFixed(2)}x`;
      const res = await speakCardSentence(seg.spokenText, activeTts, {
        forceRegenerate,
        toneOverride: segTone,
        onStage: (st) => {
          if (playSessionRef.current !== sessionId) return;
          if (st === 'cache') setStageText(`「${toneTagText}」无缝连播中（零额度缓存）`);
          else if (st === 'generating') setStageText(`「${toneTagText}」正在按连贯情绪合成第 ${startIdx + 1} 章...`);
          else if (st === 'playing') setStageText(`「${toneTagText}」贴耳连贯朗读中（已入缓存）`);
          else setStageText(`系统语音 · ${segTone.label} 连贯朗读中...`);
        },
      });

      if (playSessionRef.current !== sessionId) return;
      if ((seg.act === 'tease' || seg.act === 'recap') && story.cardIds.length > 0) {
        onRecordPractice(story.cardIds, 'audio');
      }
      if (res.breezeError) {
        setStageText(`外接语音未连通(${res.breezeError})，已用系统语音续读`);
      }

      // Continuous seamless transition between chapters (no jarring 2-3s silence unless quiz recall pause!)
      if (startIdx < story.segments.length - 1) {
        const seamless = curSettings.seamlessFlow !== false;
        const explicitQuizPause =
          story.blendStyle === 'roleplay_quiz' && (seg.pauseAfterSec || 0) > 0
            ? Math.round(seg.pauseAfterSec)
            : 0;
        const gapSec = seamless
          ? explicitQuizPause
          : Math.max(0, Math.round(seg.pauseAfterSec ?? 1));

        if (gapSec > 0) {
          for (let s = gapSec; s >= 1; s--) {
            if (playSessionRef.current !== sessionId) return;
            setPauseCountdown(s);
            setStageText(`留白 ${s}s · 闭眼接一下刚才的考点...`);
            await new Promise<void>((resolve) => {
              pauseTimerRef.current = window.setTimeout(resolve, 1000);
            });
          }
          setPauseCountdown(null);
        } else {
          // Tiny natural 220ms breath between chapters so audio feels like one unbroken take
          await new Promise<void>((resolve) => {
            pauseTimerRef.current = window.setTimeout(resolve, 220);
          });
        }

        if (playSessionRef.current !== sessionId) return;
        playFromSegment(story, startIdx + 1, false);
      } else {
        ambientAudio.stop();
        setIsPlaying(false);
        setStageText('今晚的剧情伴读已完成，知识点已经串好啦');
        syncMediaSession({
          title: `${story.title} · 已完成`,
          subtitle: seg.spokenText,
          isPlaying: false,
          mode: 'asmr',
        });
      }
    } catch (err) {
      if (playSessionRef.current === sessionId) {
        ambientAudio.stop();
        setIsPlaying(false);
        setStageText(err instanceof Error ? err.message : '朗读已中断');
        syncMediaSession({
          title: story.title,
          subtitle: seg.spokenText,
          isPlaying: false,
          mode: 'asmr',
        });
      }
    }
  };

  // Handle Android notification bar / lockscreen / Bluetooth MediaSession controls for ASMR
  useEffect(() => {
    return subscribeMediaActions((action) => {
      const snap = asmrStateRef.current;
      if (!snap.isActiveMode) return;
      const story = snap.activeStory;
      if (!story || story.segments.length === 0) return;
      if (action === 'play') {
        if (!snap.isPlaying) playFromSegment(story, snap.segIndex, false);
      } else if (action === 'pause') {
        if (snap.isPlaying) stopStoryPlayback(false);
      } else if (action === 'toggle') {
        if (snap.isPlaying) stopStoryPlayback(false);
        else playFromSegment(story, snap.segIndex, false);
      } else if (action === 'prev') {
        const prev = Math.max(0, snap.segIndex - 1);
        if (snap.isPlaying) {
          playFromSegment(story, prev, false);
        } else {
          setSegIndex(prev);
          syncMediaSession({
            title: `${story.title} (${prev + 1}/${story.segments.length})`,
            subtitle: story.segments[prev]?.spokenText || '',
            isPlaying: false,
            mode: 'asmr',
          });
        }
      } else if (action === 'next') {
        const next = Math.min(story.segments.length - 1, snap.segIndex + 1);
        if (snap.isPlaying) {
          playFromSegment(story, next, false);
        } else {
          setSegIndex(next);
          syncMediaSession({
            title: `${story.title} (${next + 1}/${story.segments.length})`,
            subtitle: story.segments[next]?.spokenText || '',
            isPlaying: false,
            mode: 'asmr',
          });
        }
      } else if (action === 'stop') {
        stopStoryPlayback(true);
      }
    });
  }, []);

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
      setSegIndex(0, story.id);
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
      voiceStyle: '',
      personality: '',
      teaseLevel: 'playful',
      isCustom: true,
    });
    setPName('');
    setPNick('你');
    setPVoiceStyle('');
    setPDesc('');
    setPTease('playful');
  };

  const openEditPersona = (persona: AsmrPersona) => {
    setEditingPersona(persona);
    setPName(persona.name);
    setPNick(persona.userNickname);
    setPVoiceStyle(persona.voiceStyle || '');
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

  const activeBlendMeta =
    ASMR_BLEND_STYLES.find((s) => s.key === (settings.blendStyle || 'story_weave')) ||
    ASMR_BLEND_STYLES[0];
  const activeAmbientLabel =
    AMBIENT_OPTIONS.find((o) => o.key === ambientPreset)?.label || '无底噪';

  return (
    <div className="space-y-3 pb-6">
      {/* 1. Compact Top Config Capsule + Generate Button (Replaces giant Persona + Card Pool + Blend forms!) */}
      <div className="rounded-2xl px-2.5 py-2 ice-card flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setShowConfigSheet(true)}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left active:opacity-80 transition"
        >
          <span className="w-8 h-8 rounded-full app-plum-soft flex items-center justify-center shrink-0">
            <IconMoon className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-xs font-semibold truncate">
                {activePersona.name} · {activeBlendMeta.label}
              </span>
              <IconChevronDown className="w-3 h-3 app-text-3 shrink-0" />
            </div>
            <div className="text-[11px] app-text-3 truncate mt-0.5">
              已选 {selectedCardIds.length} 卡 · {scopeLabel} · 点击换人设/配置
            </div>
          </div>
        </button>
        <button
          type="button"
          disabled={isGenerating || partitionPool.length === 0}
          onClick={() => handleGenerate(true)}
          className="px-3 py-1.5 rounded-full app-ink-bg text-xs font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-55 active:scale-95 transition"
        >
          <IconSparkle className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
          <span>{isGenerating ? '创作中...' : '新剧情'}</span>
        </button>
      </div>

      {genNotice && (
        <div className="px-3 py-2 rounded-xl app-amber-soft text-[11px] leading-5 flex items-center justify-between gap-2">
          <span>{genNotice}</span>
          <button
            type="button"
            onClick={() => setGenNotice(null)}
            className="p-0.5 rounded-md ice-card app-text-2 shrink-0"
          >
            <IconX className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* 2. Empty Pool or First-Time Prompt */}
      {partitionPool.length === 0 ? (
        <div className="rounded-3xl p-6 ice-card text-center space-y-3 text-xs">
          <div className="text-sm font-semibold">先导入几条知识点卡片</div>
          <p className="app-text-2 leading-5">
            导入课件并拆句拼卡后，就能从同一分区打乱混搭考点，按你设定的人设编排成每天不重样的贴耳 ASMR 伴读剧本。
          </p>
          <button
            type="button"
            onClick={onGoImport}
            className="px-4 py-2.5 rounded-xl app-ink-bg font-semibold"
          >
            去拆句导入文档
          </button>
        </div>
      ) : !activeStory ? (
        <div className="rounded-3xl p-6 ice-card text-center space-y-3.5 text-xs">
          <div className="w-12 h-12 rounded-2xl app-plum-soft mx-auto flex items-center justify-center">
            <IconMoon className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-semibold">开启第一段耳边伴读剧情</div>
            <p className="app-text-2 leading-5">
              当前人设「{activePersona.name}」· 已备好 {selectedCardIds.length} 条考点，将自然融入情绪连贯的有声剧台本。
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => handleGenerate(true)}
              className="py-2.5 px-3 rounded-2xl app-ink-bg font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <IconSparkle className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{isGenerating ? '创作中...' : '打乱混搭新故事'}</span>
            </button>
            <button
              type="button"
              disabled={isGenerating || selectedCardIds.length === 0}
              onClick={() => handleGenerate(false)}
              className="py-2.5 px-3 rounded-2xl app-ice-soft font-semibold disabled:opacity-60"
            >
              按已选 {selectedCardIds.length} 卡生成
            </button>
          </div>
        </div>
      ) : null}

      {/* 3. Immersive ASMR Stage Card (~70% viewport focus!) */}
      {activeStory && currentSeg && (() => {
        const currentActMeta = getActDisplayMeta(currentSeg.act, activeStory.blendStyle);
        const prevSegForStage = segIndex > 0 ? activeStory.segments[segIndex - 1] : null;
        const currentTone = resolveAsmrSegmentTone(
          currentSeg,
          activePersona,
          settings,
          activeStory.blendStyle,
          prevSegForStage
        );
        return (
          <div className="space-y-3">
            <div className="rounded-3xl p-5 ice-card space-y-4">
              {/* Story Selector Header + Auto-Tone Pill */}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowStorySheet(true)}
                  className="flex items-center gap-1 min-w-0 text-left hover:opacity-80 transition"
                >
                  <span className="text-xs font-semibold truncate">{activeStory.title}</span>
                  <IconChevronDown className="w-3 h-3 app-text-3 shrink-0" />
                </button>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold app-plum-soft shrink-0">
                  {currentTone.label} · {currentTone.rateFactor.toFixed(2)}x
                </span>
              </div>

              {/* Segmented Emotion Arc Progress Bar */}
              <div className="flex items-center gap-1.5">
                <div className="flex-1 flex items-center gap-1">
                  {activeStory.segments.map((seg, i) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => {
                        if (isPlaying) playFromSegment(activeStory, i, false);
                        else setSegIndex(i);
                      }}
                      title={`跳转第 ${i + 1} 段`}
                      className="flex-1 h-1 rounded-full transition-all"
                      style={{
                        background:
                          i <= segIndex ? 'var(--app-plum)' : 'var(--app-surface-2)',
                      }}
                    />
                  ))}
                </div>
                <span className="text-[10px] app-text-3 shrink-0">
                  {segIndex + 1}/{activeStory.segments.length}
                </span>
              </div>

              {/* Centered Serene Dialogue Block */}
              <div className="py-2 px-1 text-center space-y-2.5">
                <div className="text-[11px] app-plum tracking-wide truncate">
                  — {currentSeg.cue || currentActMeta.title} —
                </div>
                <p className="text-[15.5px] leading-8 font-medium break-words">
                  {currentSeg.spokenText}
                </p>
                {currentSeg.highlightedPoint && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full app-ice-soft text-[11px] font-medium max-w-full">
                    <IconMic className="w-3 h-3 shrink-0" />
                    <span className="truncate">{currentSeg.highlightedPoint}</span>
                  </div>
                )}
              </div>

              {/* Subtle Audio Waves + Live Status */}
              <div className="flex items-center justify-center gap-2.5">
                <div className={`flex items-end gap-1 h-3.5 shrink-0 ${isPlaying ? '' : 'wave-paused'}`}>
                  <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-plum)', animationDelay: '0s' }} />
                  <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.18s' }} />
                  <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-plum)', animationDelay: '0.36s' }} />
                  <span className="wave-bar w-0.5 h-3.5 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.12s' }} />
                </div>
                <span className="text-[11px] app-text-3 truncate">
                  {pauseCountdown !== null ? `留白停顿 ${pauseCountdown}s...` : stageText}
                </span>
              </div>

              {/* Transport Controls */}
              <div className="flex items-center justify-center gap-6 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const prev = Math.max(0, segIndex - 1);
                    if (isPlaying) playFromSegment(activeStory, prev, false);
                    else setSegIndex(prev);
                  }}
                  className="w-10 h-10 rounded-full ice-surface-2 flex items-center justify-center app-text-2 active:scale-95 transition"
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
                  className="w-10 h-10 rounded-full ice-surface-2 flex items-center justify-center app-text-2 active:scale-95 transition"
                >
                  <IconNext className="w-4 h-4" />
                </button>
              </div>

              {/* Single-Line Compact Bottom Utility Row (Ambient + Regenerate + Voice) */}
              <div className="pt-3 border-t app-hairline flex items-center justify-between gap-2 text-[11px] app-text-2">
                <button
                  type="button"
                  onClick={() => setShowAmbientSheet(true)}
                  className="inline-flex items-center gap-1 hover:opacity-80 transition truncate"
                >
                  <IconRain className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {activeAmbientLabel}
                    {ambientPreset !== 'off' ? ` · ${Math.round(ambientVol * 250)}%` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => playFromSegment(activeStory, segIndex, true)}
                  className="inline-flex items-center gap-1 hover:opacity-80 transition shrink-0"
                >
                  <IconRefresh className="w-3 h-3" />
                  <span>重生成</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenTtsConfig}
                  className="app-ice font-semibold inline-flex items-center gap-0.5 shrink-0"
                >
                  <span>音色</span>
                  <IconChevronDown className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* 4. Collapsible Script Timeline Bar */}
            <div className="space-y-2 text-xs">
              <button
                type="button"
                onClick={() => setScriptExpanded((v) => !v)}
                className="w-full px-3.5 py-2.5 rounded-2xl ice-card flex items-center justify-between gap-2 transition active:scale-[0.99]"
              >
                <span className="font-semibold inline-flex items-center gap-2 truncate">
                  <IconMenuList className="w-3.5 h-3.5 app-text-2 shrink-0" />
                  <span className="truncate">
                    {scriptExpanded ? '收起完整剧情台本' : '展开完整剧情台本'}（
                    {activeStory.segments.length} 段）
                  </span>
                </span>
                <IconChevronDown
                  className={`w-3.5 h-3.5 app-text-3 shrink-0 transition-transform ${
                    scriptExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {scriptExpanded && (
                <div className="space-y-2 ink-wash-anim">
                  {activeStory.emotionArc && (
                    <div className="px-3 py-1.5 rounded-xl ice-surface-2 text-[11px] app-text-2">
                      情绪弧线：{activeStory.emotionArc}
                    </div>
                  )}
                  {activeStory.segments.map((seg, idx) => {
                    const isCur = idx === segIndex;
                    const segActMeta = getActDisplayMeta(seg.act, activeStory.blendStyle);
                    const segMoodKey = inferAsmrMood(seg, activePersona, activeStory.blendStyle);
                    const segMoodLabel = ASMR_MOOD_PROFILES[segMoodKey].label;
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
                          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium shrink-0 ${
                                segActMeta.badgeClass
                              }`}
                            >
                              {segActMeta.title}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] app-ice-soft shrink-0">
                              {segMoodLabel}
                            </span>
                            <span className="text-[11px] app-text-3 truncate">{seg.cue}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const resolvedMood = inferAsmrMood(
                                seg,
                                activePersona,
                                activeStory.blendStyle
                              );
                              const profile = ASMR_MOOD_PROFILES[resolvedMood];
                              setEditingSeg(seg);
                              setSegEditText(seg.spokenText);
                              setSegEditCue(seg.cue);
                              setSegEditMood(resolvedMood);
                              setSegEditToneDir(seg.toneInstruction || profile.instruction);
                              setSegEditRate(seg.speechRate ?? profile.rateFactor);
                            }}
                            title="微调这句台词与语气"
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
              )}
            </div>
          </div>
        );
      })()}

      {/* ================= UNIFIED PERSONA / STYLE / POOL CONFIG SHEET ================= */}
      {showConfigSheet && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowConfigSheet(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[84vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">人设、融合风格与选题池</h3>
                <p className="text-[11px] app-text-3 mt-0.5">
                  {aiConfig.apiKey.trim()
                    ? `大模型 ${aiConfig.model || '已连接'} · 逐幕自动情绪连贯`
                    : '未接大模型（本地模板可用 · 接大模型效果更佳）'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigSheet(false)}
                className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2 shrink-0"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Persona Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold">陪伴人设</span>
                  <span className="px-1.5 py-0.5 rounded-md app-plum-soft text-[10px]">
                    {TEASE_OPTIONS.find((x) => x.key === activePersona.teaseLevel)?.label || '轻撩'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowConfigSheet(false);
                      openEditPersona(activePersona);
                    }}
                    className="px-2 py-1 rounded-lg ice-surface-2 app-text-2 inline-flex items-center gap-1"
                  >
                    <IconEdit className="w-3 h-3" />
                    <span>编辑</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowConfigSheet(false);
                      openNewPersona();
                    }}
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
                      className={`inline-flex items-center rounded-full overflow-hidden transition ${
                        active ? 'app-ink-bg font-medium' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectPersona(p.id);
                          setConfirmKey(null);
                        }}
                        className={`py-1.5 ${canDelete ? 'pl-2.5 pr-1' : 'px-3'}`}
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

              <div className="p-2.5 rounded-xl ice-surface-2 space-y-1 text-[11px]">
                {activePersona.voiceStyle && (
                  <div className="app-ice truncate">声线：{activePersona.voiceStyle}</div>
                )}
                <div className="app-text-2 line-clamp-2">
                  称呼「{activePersona.userNickname || '你'}」· {activePersona.personality}
                </div>
              </div>
            </div>

            {/* Blend Style Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold">知识点融入方式</span>
                <span className="app-ice">
                  {settings.autoVoiceTone !== false ? '逐幕自动语气已开' : '固定柔和语气'}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {ASMR_BLEND_STYLES.map((st) => {
                  const active = (settings.blendStyle || 'story_weave') === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, blendStyle: st.key })}
                      className={`py-2 px-1 rounded-xl text-[11px] font-medium transition text-center ${
                        active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Card Pool & Advanced Actions */}
            {partitionPool.length > 0 && (
              <div className="p-3 rounded-2xl ice-surface-2 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">
                      {scopeLabel}（已选 {selectedCardIds.length}/{partitionPool.length} 卡）
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const fresh = pickFreshMixedCards(partitionPool, settings, stories);
                        setSelectedCardIds(fresh.map((c) => c.id));
                      }}
                      className="px-2 py-1 rounded-lg ice-card app-text inline-flex items-center gap-1"
                    >
                      <IconRefresh className="w-3 h-3" />
                      <span>换一批</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowConfigSheet(false);
                        setShowCardPicker(true);
                      }}
                      className="px-2.5 py-1 rounded-lg app-ice-soft font-semibold"
                    >
                      自选卡片
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => {
                      setShowConfigSheet(false);
                      handleGenerate(true);
                    }}
                    className="py-2 rounded-xl app-ink-bg font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <IconSparkle className="w-3.5 h-3.5" />
                    <span>打乱混搭新故事</span>
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating || selectedCardIds.length === 0}
                    onClick={() => {
                      setShowConfigSheet(false);
                      handleGenerate(false);
                    }}
                    className="py-2 rounded-xl app-ice-soft font-semibold"
                  >
                    按已选 {selectedCardIds.length} 卡生成
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowConfigSheet(false);
                  setShowAsmrSettings(true);
                }}
                className="flex-1 py-2.5 rounded-xl ice-surface-2 font-medium inline-flex items-center justify-center gap-1.5"
              >
                <IconSliders className="w-3.5 h-3.5" />
                <span>高级 ASMR 设置</span>
              </button>
              {!aiConfig.apiKey.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setShowConfigSheet(false);
                    onOpenAiConfig();
                  }}
                  className="px-3.5 py-2.5 rounded-xl app-ice-soft font-semibold shrink-0"
                >
                  配置大模型 API
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= SAVED STORIES SWITCHER SHEET ================= */}
      {showStorySheet && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowStorySheet(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[75vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">已保存的剧情（{stories.length} 篇）</h3>
              <button
                type="button"
                onClick={() => setShowStorySheet(false)}
                className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1.5">
              {stories.map((st) => {
                const active = activeStory?.id === st.id;
                const sDelKey = `story_${st.id}`;
                const confirming = confirmKey === sDelKey;
                return (
                  <div
                    key={st.id}
                    className={`p-2.5 rounded-2xl flex items-center justify-between gap-2 transition ${
                      active ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        stopStoryPlayback();
                        setActiveStoryId(st.id);
                        setConfirmKey(null);
                        setShowStorySheet(false);
                      }}
                      className="flex-1 text-left min-w-0 truncate"
                    >
                      {st.title}（{st.segments.length} 段）
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        requestConfirm(sDelKey, () => {
                          if (activeStory?.id === st.id) stopStoryPlayback();
                          onDeleteStory(st.id);
                        })
                      }
                      className={`px-2 py-1 rounded-lg text-[11px] shrink-0 inline-flex items-center gap-0.5 ${
                        confirming ? 'bg-red-500 text-white font-semibold' : 'ice-card app-amber'
                      }`}
                    >
                      <IconTrash className="w-3 h-3" />
                      {confirming && <span>确认</span>}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= AMBIENT SOUND MIXER SHEET ================= */}
      {showAmbientSheet && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowAmbientSheet(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">环境白噪音底噪</h3>
              <button
                type="button"
                onClick={() => setShowAmbientSheet(false)}
                className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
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
                    className={`py-2 rounded-xl text-[11px] font-medium transition ${
                      act ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {ambientPreset !== 'off' && (
              <div className="flex items-center justify-between gap-3 px-1">
                <span className="app-text-2">底噪音压</span>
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
                  className="flex-1 accent-current"
                />
                <span className="font-semibold w-9 text-right">
                  {Math.round(ambientVol * 250)}%
                </span>
              </div>
            )}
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
              <label className="block app-text-2 mb-1">声线与说话质感（驱动自动语气与语速基调）</label>
              <input
                type="text"
                value={pVoiceStyle}
                onChange={(e) => setPVoiceStyle(e.target.value)}
                placeholder="例如：贴耳微气声、尾音轻拖带笑意、语速慢半拍、松弛温柔..."
                className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
              />
            </div>

            <div>
              <label className="block app-text-2 mb-1">人设性格、互动习惯与小动作（越细腻越连贯）</label>
              <textarea
                rows={4}
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="例如：下雨夜在图书馆角落和你共用一副耳机，先轻声聊两句窗外的雨帮你放松，再拿笔尾轻点重点，把枯燥概念化成生活比喻顺滑讲给你听..."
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
                    voiceStyle: pVoiceStyle.trim() || undefined,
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

            {/* Narrative Blending Style */}
            <div className="space-y-1.5">
              <div className="font-medium app-text-2">知识点融合风格（告别生硬硬塞）</div>
              <div className="grid grid-cols-2 gap-2">
                {ASMR_BLEND_STYLES.map((st) => {
                  const active = (settings.blendStyle || 'story_weave') === st.key;
                  return (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, blendStyle: st.key as AsmrBlendStyle })
                      }
                      className={`p-2.5 rounded-xl text-left transition ${
                        active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      <div>{st.label}</div>
                      <div className="text-[10px] opacity-75 mt-0.5">{st.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Freshness & Auto-Tone Toggles */}
            <div className="space-y-2">
              <label className="flex items-center justify-between p-3 rounded-xl ice-surface-2 cursor-pointer">
                <div>
                  <div className="font-medium">连贯无缝连播（消除章节断续感）</div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    双幕提前后台预取音频，章节间仅保留极短自然换气，一气呵成不断续
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.seamlessFlow !== false}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, seamlessFlow: e.target.checked })
                  }
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl ice-surface-2 cursor-pointer">
                <div>
                  <div className="font-medium">语音逐幕自动语气生成</div>
                  <div className="text-[11px] app-text-3 mt-0.5">
                    自动规划跨章情绪弧线、情绪承接指令与平滑语速，绝不突兀变腔
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoVoiceTone !== false}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, autoVoiceTone: e.target.checked })
                  }
                />
              </label>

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

      {/* ================= EDIT SINGLE SCRIPT SEGMENT & AUTO-TONE SHEET ================= */}
      {editingSeg && activeStory && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setEditingSeg(null)}
        >
          <div
            className="w-full max-w-[430px] max-h-[86vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">微调台词与本幕自动语气</h3>
              <button
                type="button"
                onClick={() => setEditingSeg(null)}
                className="app-text-2"
              >
                取消
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="app-text-2 font-medium">选择本幕情绪语气（自动匹配语速与音色表达）</div>
              <div className="grid grid-cols-4 gap-1.5">
                {ASMR_MOOD_LIST.map((m) => {
                  const active = segEditMood === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => {
                        setSegEditMood(m.key);
                        setSegEditToneDir(m.instruction);
                        setSegEditRate(m.rateFactor);
                      }}
                      className={`py-1.5 px-1 rounded-xl text-[11px] font-medium transition ${
                        active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between app-text-2">
                <span>本幕相对语速</span>
                <span className="font-mono font-semibold app-ice">{segEditRate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.78}
                max={1.06}
                step={0.02}
                value={segEditRate}
                onChange={(e) => setSegEditRate(parseFloat(e.target.value))}
                className="w-full accent-current"
              />
            </div>

            <input
              type="text"
              value={segEditToneDir}
              onChange={(e) => setSegEditToneDir(e.target.value)}
              placeholder="语音语气导演指令（如：贴耳轻柔气声，尾音微扬）"
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
            />

            <input
              type="text"
              value={segEditCue}
              onChange={(e) => setSegEditCue(e.target.value)}
              placeholder="画面氛围提示（如：雨声渐轻 · 凑近耳畔）"
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline focus:outline-none"
            />
            <textarea
              rows={4}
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
                      ? {
                          ...s,
                          cue: segEditCue.trim() || s.cue,
                          spokenText: segEditText.trim(),
                          voiceMood: segEditMood,
                          toneInstruction: segEditToneDir.trim() || ASMR_MOOD_PROFILES[segEditMood].instruction,
                          speechRate: segEditRate,
                        }
                      : s
                  ),
                });
                setEditingSeg(null);
              }}
              className="w-full py-2.5 rounded-xl app-ink-bg font-semibold"
            >
              保存台词与语气设置
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
