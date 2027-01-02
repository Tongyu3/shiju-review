import React, { useEffect, useRef, useState } from 'react';
import type {
  AiExtractConfig,
  AsmrPersona,
  AsmrSettings,
  AsmrStory,
  BreezeVoice,
  LoopMode,
  PlaybackProgress,
  StudyCard,
  StudyDeck,
  SubjectSpace,
  TtsConfig,
} from '../types';
import { listCachedKeys } from '../services/audioCache';
import {
  clearMediaSession,
  computeCardAudioCacheKey,
  detectSmartTone,
  getActiveTtsProviderLabel,
  notifyPlaybackPreempted,
  prefetchCardSentence,
  resolveTtsProtocol,
  speakCardSentence,
  stopAllPlayback,
  subscribeMediaActions,
  syncMediaSession,
  triggerMediaAction,
} from '../services/ttsService';
import { AsmrView } from './AsmrView';
import {
  IconClock,
  IconMic,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconRefresh,
  IconRepeat,
  IconSliders,
  IconSparkle,
  IconSpeed,
} from './Icons';

interface PlayerViewProps {
  activeSubject: SubjectSpace;
  activeSubcategory: string;
  deck: StudyDeck | null;
  cards: StudyCard[];
  allCards: StudyCard[];
  allDecks: StudyDeck[];
  initialCardId: string | null;
  autoPlayNonce?: number;
  ttsConfig: TtsConfig;
  aiConfig: AiExtractConfig;
  asmrPersonas: AsmrPersona[];
  activeAsmrPersonaId: string;
  asmrStories: AsmrStory[];
  asmrSettings: AsmrSettings;
  playbackProgress?: PlaybackProgress;
  onUpdatePlaybackProgress: (patch: Partial<PlaybackProgress>) => void;
  onRecordPractice: (cardIds: string[], source: 'cloze' | 'audio') => void;
  onUpdateAsmrSettings: (next: AsmrSettings) => void;
  onSelectAsmrPersona: (personaId: string) => void;
  onSaveAsmrPersona: (persona: AsmrPersona) => void;
  onDeleteAsmrPersona: (personaId: string) => void;
  onSaveAsmrStory: (story: AsmrStory) => void;
  onUpdateAsmrStory: (story: AsmrStory) => void;
  onDeleteAsmrStory: (storyId: string) => void;
  onUpdateTtsConfig: (next: TtsConfig) => void;
  onOpenAiConfig: () => void;
  onOpenTtsConfig: () => void;
  onGoImport: () => void;
}

export const PlayerView: React.FC<PlayerViewProps> = ({
  activeSubject,
  activeSubcategory,
  deck,
  cards,
  allCards,
  allDecks,
  initialCardId,
  autoPlayNonce = 0,
  ttsConfig,
  aiConfig,
  asmrPersonas,
  activeAsmrPersonaId,
  asmrStories,
  asmrSettings,
  playbackProgress,
  onUpdatePlaybackProgress,
  onRecordPractice,
  onUpdateAsmrSettings,
  onSelectAsmrPersona,
  onSaveAsmrPersona,
  onDeleteAsmrPersona,
  onSaveAsmrStory,
  onUpdateAsmrStory,
  onDeleteAsmrStory,
  onUpdateTtsConfig,
  onOpenAiConfig,
  onOpenTtsConfig,
  onGoImport,
}) => {
  const [playerMode, setPlayerMode] = useState<'standard' | 'asmr'>(
    playbackProgress?.playerMode || 'standard'
  );
  const initialSavedIdx =
    deck?.id && playbackProgress?.deckPositions?.[deck.id] != null
      ? Math.max(0, Math.min(cards.length - 1, playbackProgress.deckPositions[deck.id]))
      : 0;
  // Tagged with deckId so switching decks can NEVER overwrite the new deck's saved index with stale state
  const [indexState, setIndexState] = useState<{ deckId: string; index: number }>({
    deckId: deck?.id || '',
    index: initialSavedIdx,
  });
  const currentIndex = indexState.index;
  const setCurrentIndex = (nextIdx: number) => {
    setIndexState({ deckId: stateRef.current.deck?.id || '', index: nextIdx });
  };
  const [isPlaying, setIsPlaying] = useState(false);
  const [stageText, setStageText] = useState<string>('就绪');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [cachedKeys, setCachedKeys] = useState<Set<string>>(new Set());

  // Shared Sleep Timer (works for both Standard Recitation and Story ASMR!)
  const [sleepMode, setSleepMode] = useState<'off' | '15' | '30' | '45' | 'round'>('off');
  const [sleepRemainSec, setSleepRemainSec] = useState<number>(0);
  const sleepModeRef = useRef(sleepMode);
  sleepModeRef.current = sleepMode;

  useEffect(() => {
    if (sleepMode === 'off' || sleepMode === 'round') {
      setSleepRemainSec(0);
      return;
    }
    const mins = Number(sleepMode);
    setSleepRemainSec(mins * 60);
    const id = window.setInterval(() => {
      setSleepRemainSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setSleepMode('off');
          triggerMediaAction('stop');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepMode]);

  const cycleSleepTimer = () => {
    const order: Array<'off' | '15' | '30' | '45' | 'round'> = ['off', '15', '30', '45', 'round'];
    setSleepMode((prev) => order[(order.indexOf(prev) + 1) % order.length]);
  };

  const formatSleepLabel = () => {
    if (sleepMode === 'off') return '定时关闭';
    if (sleepMode === 'round') return '播完本轮停';
    const m = Math.floor(sleepRemainSec / 60);
    const s = sleepRemainSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const playSessionRef = useRef(0);
  const pauseTimerRef = useRef<number | null>(null);
  const handledAutoPlayRef = useRef(0);
  const lastInitialCardRef = useRef<string | null>(initialCardId);
  const lastDeckIdRef = useRef<string>(deck?.id || '');
  const stateRef = useRef({
    playerMode,
    currentIndex,
    isPlaying,
    cards,
    deck,
    ttsConfig,
  });
  stateRef.current = { playerMode, currentIndex, isPlaying, cards, deck, ttsConfig };

  const activeVoice: BreezeVoice =
    ttsConfig.voices.find((v) => v.id === ttsConfig.activeVoiceId) ||
    ttsConfig.voices[0] || {
      id: 'default',
      name: '默认音色',
      style: '标准',
      voiceCode: 'breeze-female-lecture',
    };

  const currentCard = cards[currentIndex] || cards[0] || null;

  const refreshCacheInfo = async () => {
    const keys = await listCachedKeys();
    setCachedKeys(new Set(keys));
  };

  useEffect(() => {
    refreshCacheInfo();
  }, [ttsConfig.activeVoiceId, ttsConfig.smartTone]);

  // Restore saved deck position when switching decks (tagged by deckId so zero race with persist!)
  useEffect(() => {
    const nextDeckId = deck?.id || '';
    if (nextDeckId && nextDeckId !== lastDeckIdRef.current) {
      lastDeckIdRef.current = nextDeckId;
      const saved = playbackProgress?.deckPositions?.[nextDeckId];
      const nextIdx =
        saved != null && cards.length > 0
          ? Math.max(0, Math.min(cards.length - 1, saved))
          : 0;
      setIndexState({ deckId: nextDeckId, index: nextIdx });
    }
  }, [deck?.id, cards.length]);

  // Persist current deck index ONLY when indexState belongs to the active deck
  useEffect(() => {
    if (!deck?.id || cards.length === 0 || indexState.deckId !== deck.id) return;
    const prevSaved = playbackProgress?.deckPositions?.[deck.id];
    if (prevSaved !== indexState.index) {
      onUpdatePlaybackProgress({
        deckPositions: {
          ...(playbackProgress?.deckPositions || {}),
          [deck.id]: indexState.index,
        },
      });
    }
  }, [deck?.id, indexState.deckId, indexState.index, cards.length]);

  // Jump to initialCardId ONLY when initialCardId actually changes (not when cards.length mutates on split/edit!)
  useEffect(() => {
    if (initialCardId && initialCardId !== lastInitialCardRef.current && cards.length > 0) {
      lastInitialCardRef.current = initialCardId;
      const idx = cards.findIndex((c) => c.id === initialCardId);
      if (idx >= 0) {
        setIndexState({ deckId: deck?.id || '', index: idx });
      }
    } else if (!initialCardId) {
      lastInitialCardRef.current = null;
    }
  }, [initialCardId, cards, deck?.id]);

  // Clamp index only if card list shrinks below currentIndex
  useEffect(() => {
    if (cards.length > 0 && indexState.index >= cards.length) {
      setIndexState((prev) => ({
        deckId: deck?.id || prev.deckId,
        index: Math.max(0, cards.length - 1),
      }));
    }
  }, [cards.length, indexState.index, deck?.id]);

  useEffect(() => {
    if (autoPlayNonce > 0 && autoPlayNonce !== handledAutoPlayRef.current && cards.length > 0) {
      handledAutoPlayRef.current = autoPlayNonce;
      setPlayerMode('standard');
      onUpdatePlaybackProgress({ playerMode: 'standard' });
      const startIdx = initialCardId
        ? Math.max(0, cards.findIndex((c) => c.id === initialCardId))
        : 0;
      runPlaybackAt(startIdx, false);
    }
  }, [autoPlayNonce, cards.length, initialCardId]);

  // Stop local session cleanly if Studio inline speaker or ASMR preempts playback
  useEffect(() => {
    const onPreempt = (ev: Event) => {
      const src = (ev as CustomEvent<{ source?: string }>).detail?.source;
      if (src !== 'player') {
        const wasPlaying = stateRef.current.isPlaying;
        playSessionRef.current += 1;
        if (pauseTimerRef.current) {
          window.clearTimeout(pauseTimerRef.current);
          pauseTimerRef.current = null;
        }
        setIsPlaying(false);
        setCountdown(null);
        // Release background foreground-service / WakeLock state when Studio or Test preempts us
        if (wasPlaying && src !== 'asmr') {
          const cur = stateRef.current.cards[stateRef.current.currentIndex];
          if (cur) {
            syncMediaSession({
              title: stateRef.current.deck?.title || '拾句 · 语音磨耳朵',
              subtitle: cur.text,
              isPlaying: false,
              mode: 'standard',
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
      clearMediaSession();
    };
  }, []);

  const currentTone = currentCard
    ? ttsConfig.smartTone
      ? detectSmartTone(currentCard.text)
      : { label: '标准朗读', instruction: '', rateFactor: 1, pitch: 1 }
    : { label: '标准朗读', instruction: '', rateFactor: 1, pitch: 1 };

  const currentCacheKey = currentCard
    ? computeCardAudioCacheKey(currentCard.text, ttsConfig)
    : '';
  const isCurrentCached = currentCacheKey ? cachedKeys.has(currentCacheKey) : false;

  const stopPlayback = (clearNotification = false) => {
    playSessionRef.current += 1;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    stopAllPlayback();
    setIsPlaying(false);
    setCountdown(null);
    setStageText('已暂停');
    if (clearNotification) {
      clearMediaSession();
    } else {
      const cur = stateRef.current.cards[stateRef.current.currentIndex];
      if (cur) {
        syncMediaSession({
          title: stateRef.current.deck?.title || '拾句 · 语音磨耳朵',
          subtitle: cur.text,
          isPlaying: false,
          mode: 'standard',
        });
      }
    }
  };

  const runPlaybackAt = async (index: number, forceRegenerate = false) => {
    const activeCards = stateRef.current.cards;
    const activeTts = stateRef.current.ttsConfig;
    const activeDeckObj = stateRef.current.deck;
    const card = activeCards[index];
    if (!card) {
      stopPlayback(true);
      return;
    }

    notifyPlaybackPreempted('player');
    const sessionId = ++playSessionRef.current;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    setCurrentIndex(index);
    setIsPlaying(true);
    setCountdown(null);

    syncMediaSession({
      title: `${activeDeckObj?.title || '语音磨耳朵'} (${index + 1}/${activeCards.length})`,
      subtitle: card.text,
      isPlaying: true,
      mode: 'standard',
    });

    // Silently prefetch NEXT sentence audio while current one plays (zero wait gap!)
    if (activeTts.loopMode === 'deck' && activeCards.length > 1) {
      const nextCard = activeCards[(index + 1) % activeCards.length];
      if (nextCard) {
        prefetchCardSentence(nextCard.text, activeTts);
      }
    }

    try {
      const providerLabel = getActiveTtsProviderLabel(activeTts);
      const result = await speakCardSentence(card.text, activeTts, {
        forceRegenerate,
        onStage: (st) => {
          if (playSessionRef.current !== sessionId) return;
          if (st === 'cache') setStageText('命中本地缓存 · 零额度播放');
          else if (st === 'generating') setStageText(`${providerLabel} 首次生成并入库...`);
          else if (st === 'playing') setStageText(`${providerLabel} 朗读中（已存入缓存）`);
          else setStageText('系统语音离线朗读中');
        },
      });

      if (playSessionRef.current !== sessionId) return;
      onRecordPractice([card.id], 'audio');
      if (result.source === 'breeze') {
        await refreshCacheInfo();
      } else if (result.breezeError) {
        setStageText(`${providerLabel} 未连通(${result.breezeError}) · 已用手机语音朗读`);
      }

      // Pause gap for silent self-recitation before next sentence
      const latestTts = stateRef.current.ttsConfig;
      const gap = latestTts.pauseSeconds;
      if (gap > 0 && latestTts.loopMode !== 'once') {
        for (let sec = gap; sec >= 1; sec--) {
          if (playSessionRef.current !== sessionId) return;
          setCountdown(sec);
          setStageText(`默背留白倒计时 ${sec} 秒`);
          await new Promise<void>((res) => {
            pauseTimerRef.current = window.setTimeout(res, 1000);
          });
        }
        setCountdown(null);
      }

      if (playSessionRef.current !== sessionId) return;

      const latestCards = stateRef.current.cards;
      const latestMode = stateRef.current.ttsConfig.loopMode;
      if (latestMode === 'single') {
        if (sleepModeRef.current === 'round') {
          setSleepMode('off');
          stopPlayback(true);
          setStageText('本句播完 · 睡眠定时已停止');
          return;
        }
        runPlaybackAt(index, false);
      } else if (latestMode === 'deck' && latestCards.length > 0) {
        if (sleepModeRef.current === 'round' && index >= latestCards.length - 1) {
          setSleepMode('off');
          stopPlayback(true);
          setStageText('本轮整组播完 · 睡眠定时已停止');
          return;
        }
        const nextIdx = (index + 1) % latestCards.length;
        runPlaybackAt(nextIdx, false);
      } else {
        setIsPlaying(false);
        setStageText('本句朗读完成');
        syncMediaSession({
          title: `${stateRef.current.deck?.title || '语音磨耳朵'} (${index + 1}/${latestCards.length})`,
          subtitle: card.text,
          isPlaying: false,
          mode: 'standard',
        });
      }
    } catch (err) {
      if (playSessionRef.current === sessionId) {
        setIsPlaying(false);
        setStageText(err instanceof Error ? err.message : '朗读已中断');
        syncMediaSession({
          title: stateRef.current.deck?.title || '拾句 · 语音磨耳朵',
          subtitle: card.text,
          isPlaying: false,
          mode: 'standard',
        });
      }
    }
  };

  // Handle Android notification bar / lockscreen / Bluetooth MediaSession controls
  useEffect(() => {
    return subscribeMediaActions((action) => {
      const snap = stateRef.current;
      if (snap.playerMode !== 'standard' || snap.cards.length === 0) return;
      if (action === 'play') {
        if (!snap.isPlaying) runPlaybackAt(snap.currentIndex, false);
      } else if (action === 'pause') {
        if (snap.isPlaying) stopPlayback(false);
      } else if (action === 'toggle') {
        if (snap.isPlaying) stopPlayback(false);
        else runPlaybackAt(snap.currentIndex, false);
      } else if (action === 'prev') {
        const prevIdx = (snap.currentIndex - 1 + snap.cards.length) % snap.cards.length;
        if (snap.isPlaying) {
          runPlaybackAt(prevIdx, false);
        } else {
          setCurrentIndex(prevIdx);
          syncMediaSession({
            title: `${snap.deck?.title || '语音磨耳朵'} (${prevIdx + 1}/${snap.cards.length})`,
            subtitle: snap.cards[prevIdx]?.text || '',
            isPlaying: false,
            mode: 'standard',
          });
        }
      } else if (action === 'next') {
        const nextIdx = (snap.currentIndex + 1) % snap.cards.length;
        if (snap.isPlaying) {
          runPlaybackAt(nextIdx, false);
        } else {
          setCurrentIndex(nextIdx);
          syncMediaSession({
            title: `${snap.deck?.title || '语音磨耳朵'} (${nextIdx + 1}/${snap.cards.length})`,
            subtitle: snap.cards[nextIdx]?.text || '',
            isPlaying: false,
            mode: 'standard',
          });
        }
      } else if (action === 'stop') {
        stopPlayback(true);
      }
    });
  }, []);

  const loopLabel: Record<LoopMode, string> = {
    deck: '整组连读',
    single: '单句循环',
    once: '播完即停',
  };

  const cycleLoopMode = () => {
    const order: LoopMode[] = ['deck', 'single', 'once'];
    const next = order[(order.indexOf(ttsConfig.loopMode) + 1) % order.length];
    onUpdateTtsConfig({ ...ttsConfig, loopMode: next });
  };

  const cyclePauseGap = () => {
    const gaps = [3, 5, 0];
    const next = gaps[(gaps.indexOf(ttsConfig.pauseSeconds) + 1) % gaps.length];
    onUpdateTtsConfig({ ...ttsConfig, pauseSeconds: next });
  };

  const cycleSpeed = () => {
    const speeds = [1.0, 1.25, 1.5, 0.85];
    const next = speeds[(speeds.indexOf(ttsConfig.speed) + 1) % speeds.length];
    onUpdateTtsConfig({ ...ttsConfig, speed: next });
  };

  const activeProtocol = resolveTtsProtocol(ttsConfig);
  const activeProviderLabel = getActiveTtsProviderLabel(ttsConfig);
  const isBreezeReady =
    ttsConfig.provider === 'breeze' &&
    Boolean(ttsConfig.apiUrl.trim()) &&
    (Boolean(ttsConfig.apiKey.trim()) || activeProtocol === 'custom');

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-24 flex flex-col justify-between">
      <div className="space-y-3.5 pt-2">
        {/* Always-Visible Header with Direct TTS Settings Entry */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">
              {playerMode === 'asmr' ? '剧情 ASMR 伴读' : '语音磨耳朵'}
            </h2>
            <p className="text-xs app-text-2 truncate">
              {playerMode === 'asmr'
                ? `${deck?.title || '自选卡组'} · 剧情自然浸润 · 逐幕自动语气`
                : currentCard
                ? `${deck?.title || '复习卡组'} · ${String(currentIndex + 1).padStart(2, '0')} / ${String(cards.length).padStart(2, '0')}`
                : isBreezeReady
                ? `${activeProviderLabel} 已就绪 · ${activeVoice.name}`
                : `系统内置语音 · 可接入任意外接语音模型`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={cycleSleepTimer}
              title="点击切换睡眠定时（关闭 / 15分 / 30分 / 45分 / 播完本轮）"
              className={`px-2.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1 transition ${
                sleepMode !== 'off' ? 'app-amber-soft font-semibold' : 'ice-card app-text-2'
              }`}
            >
              <IconClock className="w-3.5 h-3.5" />
              <span className="font-mono">{formatSleepLabel()}</span>
            </button>
            <button
              type="button"
              onClick={onOpenTtsConfig}
              className="px-2.5 py-1.5 rounded-xl ice-card text-xs font-medium flex items-center gap-1.5 shrink-0"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  background: isBreezeReady ? '#4CAF50' : 'var(--app-amber)',
                }}
              />
              <IconSliders className="w-3.5 h-3.5" />
              <span>语音配置</span>
            </button>
          </div>
        </div>

        {/* Clean 2-Mode Capsule Switcher: 标准磨耳朵 | 剧情 ASMR */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl ice-surface-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              if (playerMode !== 'standard') {
                notifyPlaybackPreempted('player');
                stopPlayback(true);
                setPlayerMode('standard');
                onUpdatePlaybackProgress({ playerMode: 'standard' });
              }
            }}
            className={`py-2 rounded-xl transition flex items-center justify-center gap-1.5 ${
              playerMode === 'standard' ? 'ice-card app-text font-semibold shadow-sm' : 'app-text-2'
            }`}
          >
            <IconMic className="w-3.5 h-3.5" />
            <span>标准磨耳朵</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (playerMode !== 'asmr') {
                stopPlayback(true);
                setPlayerMode('asmr');
                onUpdatePlaybackProgress({ playerMode: 'asmr' });
              }
            }}
            className={`py-2 rounded-xl transition flex items-center justify-center gap-1.5 ${
              playerMode === 'asmr' ? 'ice-card app-plum font-semibold shadow-sm' : 'app-text-2'
            }`}
          >
            <IconSparkle className="w-3.5 h-3.5" />
            <span>剧情 ASMR</span>
          </button>
        </div>

        {/* ================= ASMR STORY MODE (Kept mounted inside PlayerView!) ================= */}
        <div className={playerMode === 'asmr' ? '' : 'hidden'}>
          <AsmrView
            activeSubject={activeSubject}
            activeSubcategory={activeSubcategory}
            deck={deck}
            cards={cards}
            allCards={allCards}
            allDecks={allDecks}
            aiConfig={aiConfig}
            ttsConfig={ttsConfig}
            personas={asmrPersonas}
            activePersonaId={activeAsmrPersonaId}
            stories={asmrStories}
            settings={asmrSettings}
            playbackProgress={playbackProgress}
            isActiveMode={playerMode === 'asmr'}
            onUpdatePlaybackProgress={onUpdatePlaybackProgress}
            onRecordPractice={onRecordPractice}
            onUpdateSettings={onUpdateAsmrSettings}
            onSelectPersona={onSelectAsmrPersona}
            onSavePersona={onSaveAsmrPersona}
            onDeletePersona={onDeleteAsmrPersona}
            onSaveStory={onSaveAsmrStory}
            onUpdateStory={onUpdateAsmrStory}
            onDeleteStory={onDeleteAsmrStory}
            onOpenAiConfig={onOpenAiConfig}
            onOpenTtsConfig={onOpenTtsConfig}
            onGoImport={onGoImport}
          />
        </div>

        {playerMode === 'standard' && (!currentCard ? (
          <div className="space-y-3 pt-2">
            <div className="rounded-3xl p-6 ice-card text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-2xl app-ice-soft flex items-center justify-center">
                <IconMic className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-sm font-semibold">当前暂无可朗读的句子卡片</div>
                <p className="text-xs app-text-2 leading-5">
                  你可以先配置好外接 Breeze TTS 接口与常用音色，或在「拆句」导入课件后自动连读背诵。
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={onOpenTtsConfig}
                  className="py-2.5 px-3 rounded-xl app-ink-bg font-semibold"
                >
                  配置 Breeze TTS
                </button>
                <button
                  type="button"
                  onClick={onGoImport}
                  className="py-2.5 px-3 rounded-xl ice-surface-2 font-medium app-text"
                >
                  去导入文档
                </button>
              </div>
            </div>

            {/* Voice Selector Always Accessible Even When Empty */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5 text-xs">
                <span className="font-medium app-text-2">当前音色库</span>
                <button
                  type="button"
                  onClick={onOpenTtsConfig}
                  className="app-ice font-medium"
                >
                  外接接口 / 添加音色
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {ttsConfig.voices.map((v) => {
                  const active = v.id === activeVoice.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onUpdateTtsConfig({ ...ttsConfig, activeVoiceId: v.id })}
                      className={`px-2.5 py-1.5 rounded-xl font-medium transition ${
                        active ? 'app-ink-bg' : 'ice-card app-text-2'
                      }`}
                    >
                      {v.name} · {v.style}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Active Sentence Card */}
            <div className="rounded-3xl p-5 ice-card space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-full text-xs font-medium app-ice-soft inline-flex items-center gap-1.5">
                  <IconMic className="w-3.5 h-3.5" />
                  <span>
                    {activeVoice.name} · {currentTone.label}
                  </span>
                </span>
                <div className={`flex items-end gap-1 h-4 ${isPlaying ? '' : 'wave-paused'}`}>
                  <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0s' }} />
                  <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.2s' }} />
                  <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.4s' }} />
                  <span className="wave-bar w-1 h-4 rounded-full" style={{ background: 'var(--app-ice)', animationDelay: '0.15s' }} />
                </div>
              </div>

              <p className="text-[15px] leading-7 font-medium break-words">{currentCard.text}</p>

              <div className="text-xs app-text-3 pt-2 border-t app-hairline flex items-center justify-between gap-2">
                <span className="truncate">
                  {countdown !== null
                    ? `停顿默背 ${countdown}s...`
                    : isCurrentCached
                    ? '已存入本地语音库 · 重复朗读免额度'
                    : stageText}
                </span>
                <button
                  type="button"
                  onClick={() => runPlaybackAt(currentIndex, true)}
                  title="强制重新生成此句语音"
                  className="inline-flex items-center gap-1 app-text-2 hover:opacity-80 shrink-0"
                >
                  <IconRefresh className="w-3 h-3" />
                  <span>重生成</span>
                </button>
              </div>
            </div>

            {/* Multi-Voice Selector (Built-in + User Custom Breeze Voices) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5 text-xs">
                <span className="font-medium app-text-2">音色选择</span>
                <button
                  type="button"
                  onClick={onOpenTtsConfig}
                  className="app-ice font-medium"
                >
                  外接接口 / 添加音色
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {ttsConfig.voices.map((v) => {
                  const active = v.id === activeVoice.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        stopPlayback();
                        onUpdateTtsConfig({ ...ttsConfig, activeVoiceId: v.id });
                      }}
                      className={`px-2.5 py-1.5 rounded-xl font-medium transition ${
                        active ? 'app-ink-bg' : 'ice-card app-text-2'
                      }`}
                    >
                      {v.name} · {v.style}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Playback Mode Controls */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={cycleLoopMode}
                className="py-2.5 px-2 rounded-2xl ice-card font-medium flex flex-col items-center gap-1.5"
              >
                <IconRepeat className="w-4 h-4 app-ice" />
                <span>{loopLabel[ttsConfig.loopMode]}</span>
              </button>
              <button
                type="button"
                onClick={cyclePauseGap}
                className="py-2.5 px-2 rounded-2xl ice-card font-medium flex flex-col items-center gap-1.5"
              >
                <IconClock className="w-4 h-4 app-amber" />
                <span>{ttsConfig.pauseSeconds > 0 ? `句间停 ${ttsConfig.pauseSeconds}s` : '无停顿'}</span>
              </button>
              <button
                type="button"
                onClick={cycleSpeed}
                className="py-2.5 px-2 rounded-2xl ice-card font-medium flex flex-col items-center gap-1.5"
              >
                <IconSpeed className="w-4 h-4 app-text-2" />
                <span>{ttsConfig.speed}x 语速</span>
              </button>
            </div>
          </>
        ))}
      </div>

      {/* Transport Controls (Only in Standard mode when cards exist) */}
      {playerMode === 'standard' && currentCard && (
        <div className="pt-4 pb-2 flex items-center justify-center gap-6">
          <button
            type="button"
            onClick={() => {
              const prevIdx = (currentIndex - 1 + cards.length) % cards.length;
              if (isPlaying) runPlaybackAt(prevIdx, false);
              else setCurrentIndex(prevIdx);
            }}
            className="w-11 h-11 rounded-full ice-card flex items-center justify-center app-text-2"
          >
            <IconPrev className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (isPlaying) stopPlayback();
              else runPlaybackAt(currentIndex, false);
            }}
            className="w-14 h-14 rounded-full app-ink-bg flex items-center justify-center shadow-lg active:scale-95 transition"
          >
            {isPlaying ? <IconPause className="w-5 h-5" /> : <IconPlay className="w-5 h-5 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              const nextIdx = (currentIndex + 1) % cards.length;
              if (isPlaying) runPlaybackAt(nextIdx, false);
              else setCurrentIndex(nextIdx);
            }}
            className="w-11 h-11 rounded-full ice-card flex items-center justify-center app-text-2"
          >
            <IconNext className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
