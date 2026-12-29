import React, { useEffect, useRef, useState } from 'react';
import type {
  AiExtractConfig,
  AsmrPersona,
  AsmrSettings,
  AsmrStory,
  BreezeVoice,
  LoopMode,
  StudyCard,
  StudyDeck,
  SubjectSpace,
  TtsConfig,
} from '../types';
import {
  buildAudioCacheKey,
  listCachedKeys,
} from '../services/audioCache';
import { detectSmartTone, speakCardSentence, stopAllPlayback } from '../services/ttsService';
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
  const [playerMode, setPlayerMode] = useState<'standard' | 'asmr'>('standard');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [stageText, setStageText] = useState<string>('就绪');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [cachedKeys, setCachedKeys] = useState<Set<string>>(new Set());

  const playSessionRef = useRef(0);
  const pauseTimerRef = useRef<number | null>(null);
  const handledAutoPlayRef = useRef(0);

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

  useEffect(() => {
    if (initialCardId && cards.length > 0) {
      const idx = cards.findIndex((c) => c.id === initialCardId);
      if (idx >= 0) setCurrentIndex(idx);
    } else if (currentIndex >= cards.length && cards.length > 0) {
      setCurrentIndex(0);
    }
  }, [initialCardId, cards.length]);

  useEffect(() => {
    if (autoPlayNonce > 0 && autoPlayNonce !== handledAutoPlayRef.current && cards.length > 0) {
      handledAutoPlayRef.current = autoPlayNonce;
      setPlayerMode('standard');
      const startIdx = initialCardId
        ? Math.max(0, cards.findIndex((c) => c.id === initialCardId))
        : 0;
      runPlaybackAt(startIdx, false);
    }
  }, [autoPlayNonce, cards.length, initialCardId]);

  useEffect(() => {
    return () => {
      playSessionRef.current += 1;
      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      stopAllPlayback();
    };
  }, []);

  const currentTone = currentCard
    ? ttsConfig.smartTone
      ? detectSmartTone(currentCard.text)
      : { label: '标准朗读', instruction: '', rateFactor: 1, pitch: 1 }
    : { label: '标准朗读', instruction: '', rateFactor: 1, pitch: 1 };

  const currentCacheKey = currentCard
    ? buildAudioCacheKey(
        currentCard.text,
        activeVoice.voiceCode,
        ttsConfig.smartTone ? currentTone.label : 'plain'
      )
    : '';
  const isCurrentCached = currentCacheKey ? cachedKeys.has(currentCacheKey) : false;

  const stopPlayback = () => {
    playSessionRef.current += 1;
    if (pauseTimerRef.current) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    stopAllPlayback();
    setIsPlaying(false);
    setCountdown(null);
    setStageText('已暂停');
  };

  const runPlaybackAt = async (index: number, forceRegenerate = false) => {
    const card = cards[index];
    if (!card) {
      stopPlayback();
      return;
    }

    const sessionId = ++playSessionRef.current;
    setCurrentIndex(index);
    setIsPlaying(true);
    setCountdown(null);

    try {
      const result = await speakCardSentence(card.text, ttsConfig, {
        forceRegenerate,
        onStage: (st) => {
          if (playSessionRef.current !== sessionId) return;
          if (st === 'cache') setStageText('命中本地缓存 · 零额度播放');
          else if (st === 'generating') setStageText('Breeze TTS 首次生成并入库...');
          else if (st === 'playing') setStageText('Breeze TTS 朗读中（已存入缓存）');
          else setStageText('系统语音离线朗读中');
        },
      });

      if (playSessionRef.current !== sessionId) return;
      if (result.source === 'breeze') {
        await refreshCacheInfo();
      } else if (result.breezeError) {
        setStageText(`Breeze 未连通(${result.breezeError}) · 已用手机语音朗读`);
      }

      // Pause gap for silent self-recitation before next sentence
      const gap = ttsConfig.pauseSeconds;
      if (gap > 0 && ttsConfig.loopMode !== 'once') {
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

      if (ttsConfig.loopMode === 'single') {
        runPlaybackAt(index, false);
      } else if (ttsConfig.loopMode === 'deck') {
        const nextIdx = (index + 1) % cards.length;
        runPlaybackAt(nextIdx, false);
      } else {
        setIsPlaying(false);
        setStageText('本句朗读完成');
      }
    } catch (err) {
      if (playSessionRef.current === sessionId) {
        setIsPlaying(false);
        setStageText(err instanceof Error ? err.message : '朗读已中断');
      }
    }
  };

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
    const speeds = [1.0, 1.25, 0.85];
    const next = speeds[(speeds.indexOf(ttsConfig.speed) + 1) % speeds.length];
    onUpdateTtsConfig({ ...ttsConfig, speed: next });
  };

  const isBreezeReady =
    ttsConfig.provider === 'breeze' &&
    Boolean(ttsConfig.apiUrl.trim()) &&
    Boolean(ttsConfig.apiKey.trim());

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-24 flex flex-col justify-between">
      <div className="space-y-3.5 pt-2">
        {/* Always-Visible Header with Direct Breeze TTS Settings Entry */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">
              {playerMode === 'asmr' ? '剧情 ASMR 伴读' : '语音磨耳朵'}
            </h2>
            <p className="text-xs app-text-2 truncate">
              {playerMode === 'asmr'
                ? `${deck?.title || '自选卡组'} · 自定义人设 · 断续渗透 + 终局串联`
                : currentCard
                ? `${deck?.title || '复习卡组'} · ${String(currentIndex + 1).padStart(2, '0')} / ${String(cards.length).padStart(2, '0')}`
                : isBreezeReady
                ? `Breeze TTS 已就绪 · ${activeVoice.name}`
                : `系统内置语音 · 可随时接入 Breeze TTS`}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenTtsConfig}
            className="px-3 py-1.5 rounded-xl ice-card text-xs font-medium flex items-center gap-1.5 shrink-0"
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

        {/* Clean 2-Mode Capsule Switcher: 标准磨耳朵 | 剧情 ASMR */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl ice-surface-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              if (playerMode !== 'standard') {
                stopPlayback();
                setPlayerMode('standard');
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
                stopPlayback();
                setPlayerMode('asmr');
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

        {/* ================= ASMR STORY MODE ================= */}
        {playerMode === 'asmr' ? (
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
        ) : !currentCard ? (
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
        )}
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
