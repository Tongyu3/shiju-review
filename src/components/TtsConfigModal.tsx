import React, { useEffect, useRef, useState } from 'react';
import type { BreezeVoice, TtsConfig } from '../types';
import { clearAllAudioCache, getCacheStats } from '../services/audioCache';
import {
  DEFAULT_BREEZE_API_URL,
  detectBreezeModelsAndVoices,
  speakCardSentence,
  stopAllPlayback,
  type DetectedBreezeModel,
} from '../services/ttsService';
import { IconPlay, IconPlus, IconRefresh, IconTrash } from './Icons';

interface TtsConfigModalProps {
  ttsConfig: TtsConfig;
  onUpdateTtsConfig: (next: TtsConfig) => void;
  onClose: () => void;
}

export const TtsConfigModal: React.FC<TtsConfigModalProps> = ({
  ttsConfig,
  onUpdateTtsConfig,
  onClose,
}) => {
  const [cacheStats, setCacheStats] = useState({ count: 0, totalBytes: 0 });
  const [customVoiceName, setCustomVoiceName] = useState('');
  const [customVoiceCode, setCustomVoiceCode] = useState('');
  const [customVoiceStyle, setCustomVoiceStyle] = useState('自定义');
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [manageVoices, setManageVoices] = useState(false);
  const [confirmDeleteVoiceId, setConfirmDeleteVoiceId] = useState<string | null>(null);

  // Auto-detect Breeze models (and opt-in remote voice catalog, NEVER auto-overwriting user's voice list!)
  const [detectedModels, setDetectedModels] = useState<DetectedBreezeModel[]>([]);
  const [discoveredVoices, setDiscoveredVoices] = useState<BreezeVoice[]>([]);
  const [showDiscoveredVoices, setShowDiscoveredVoices] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState('');
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectMsg, setDetectMsg] = useState<string | null>(null);
  const lastSigRef = useRef('');

  const refreshCacheInfo = async () => {
    const stats = await getCacheStats();
    setCacheStats(stats);
  };

  useEffect(() => {
    refreshCacheInfo();
    return () => {
      stopAllPlayback();
    };
  }, []);

  const runBreezeDetection = async (urlVal?: string, keyVal?: string, silent = false) => {
    const apiUrl = (urlVal ?? ttsConfig.apiUrl ?? DEFAULT_BREEZE_API_URL).trim();
    const apiKey = (keyVal ?? ttsConfig.apiKey).trim();
    if (!apiKey) {
      if (!silent) setDetectMsg('请先填入 Breeze API Key');
      return;
    }

    setIsDetecting(true);
    setDetectMsg('正在检测可用模型与远端音色...');
    const { models, voices, error } = await detectBreezeModelsAndVoices(apiUrl, apiKey);
    setIsDetecting(false);

    if (models.length > 0 || voices.length > 0) {
      setDetectedModels(models);
      // Store discovered remote voices in a separate opt-in picker — NEVER overwrite or re-add deleted voices!
      setDiscoveredVoices(voices);
      if (!silent && voices.length > 0) {
        setShowDiscoveredVoices(true);
      }

      let nextModel = ttsConfig.model;
      const shouldUpdateModel = models.length > 0 && !models.some((m) => m.id === nextModel);
      if (shouldUpdateModel) {
        nextModel = models[0].id;
        onUpdateTtsConfig({
          ...ttsConfig,
          apiUrl: apiUrl || DEFAULT_BREEZE_API_URL,
          model: nextModel,
        });
      }

      const parts: string[] = [];
      if (models.length > 0) parts.push(`${models.length} 个模型`);
      if (voices.length > 0) parts.push(`${voices.length} 个远端音色（可按需手动添加，不会自动覆盖）`);
      setDetectMsg(`已检测到 ${parts.join('、')}`);
    } else {
      setDetectedModels([]);
      setDiscoveredVoices([]);
      setDetectMsg(error || '未拉取到模型列表，请检查接口地址与 API Key');
    }
  };

  // Auto-detect ONLY models silently when API key is filled/changed — NEVER auto-imports unwanted voices!
  useEffect(() => {
    const url = (ttsConfig.apiUrl || DEFAULT_BREEZE_API_URL).trim();
    const key = ttsConfig.apiKey.trim();
    if (!url || key.length < 10) return;
    const sig = `${url}|${key}`;
    if (lastSigRef.current === sig && detectedModels.length > 0) return;

    const timer = window.setTimeout(() => {
      lastSigRef.current = sig;
      runBreezeDetection(url, key, true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [ttsConfig.apiUrl, ttsConfig.apiKey]);

  const handleTestVoice = async () => {
    if (isTesting) {
      stopAllPlayback();
      setIsTesting(false);
      setTestStatus('已停止试听');
      return;
    }
    setIsTesting(true);
    setTestStatus(
      ttsConfig.provider === 'breeze' && ttsConfig.apiKey.trim()
        ? '正在连接 Breeze TTS 生成试听语音...'
        : '正在使用手机原生语音试听...'
    );
    try {
      const res = await speakCardSentence(
        '拾句复习助手已就绪，祝你考试顺利通过。',
        ttsConfig,
        {
          forceRegenerate: true,
          onStage: (st) => {
            if (st === 'generating') setTestStatus('正在请求 Breeze TTS 生成语音...');
            else if (st === 'playing') setTestStatus('Breeze TTS 连接成功，正在播放试听...');
            else if (st === 'cache') setTestStatus('命中本地语音缓存，正在播放...');
            else setTestStatus('正在通过手机原生语音朗读...');
          },
        }
      );
      if (res.source === 'breeze') {
        setTestStatus('Breeze TTS 试听成功！已自动写入本地缓存。');
        await refreshCacheInfo();
      } else if (res.breezeError) {
        setTestStatus(
          `Breeze TTS 请求未成功（${res.breezeError}，请确认已点「检测可用模型」并选中真实音色 ID），已自动回退手机原生语音朗读。`
        );
      } else {
        setTestStatus('手机原生语音试听完成。');
      }
    } catch (err) {
      setTestStatus(`试听失败：${err instanceof Error ? err.message : '请检查网络与接口配置'}`);
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[412px] max-h-[85vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4"
        style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold">Breeze TTS 语音与音色配置</h3>
            <p className="text-[11px] app-text-3 mt-0.5">
              填入 API Key 后自动识别模型与音色 · 单句缓存零重复消耗
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg ice-surface-2 text-xs app-text-2 shrink-0"
          >
            完成
          </button>
        </div>

        {/* Engine Mode */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={() => onUpdateTtsConfig({ ...ttsConfig, provider: 'breeze' })}
            className={`py-2.5 rounded-xl font-medium transition ${
              ttsConfig.provider === 'breeze' ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
            }`}
          >
            外接 Breeze TTS
          </button>
          <button
            type="button"
            onClick={() => onUpdateTtsConfig({ ...ttsConfig, provider: 'system' })}
            className={`py-2.5 rounded-xl font-medium transition ${
              ttsConfig.provider === 'system' ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
            }`}
          >
            手机系统内置 TTS
          </button>
        </div>

        {/* Breeze API Fields */}
        <div className="space-y-2.5 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="app-text-2">Breeze 接口地址（Base URL）</label>
              <button
                type="button"
                onClick={() =>
                  onUpdateTtsConfig({ ...ttsConfig, apiUrl: DEFAULT_BREEZE_API_URL })
                }
                className="app-ice text-[11px] font-medium"
              >
                恢复官方默认
              </button>
            </div>
            <input
              type="text"
              value={ttsConfig.apiUrl}
              onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, apiUrl: e.target.value })}
              placeholder={DEFAULT_BREEZE_API_URL}
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline font-mono focus:outline-none"
            />
          </div>
          <div>
            <label className="block app-text-2 mb-1">API Key（填完自动识别模型与音色）</label>
            <input
              type="password"
              value={ttsConfig.apiKey}
              onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, apiKey: e.target.value })}
              placeholder="brz_..."
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline font-mono focus:outline-none"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="app-text-2">模型名称（Model ID）</label>
              <button
                type="button"
                disabled={isDetecting}
                onClick={() => {
                  lastSigRef.current = '';
                  runBreezeDetection();
                }}
                className="inline-flex items-center gap-1 app-ice font-medium disabled:opacity-50"
              >
                <IconRefresh className={`w-3 h-3 ${isDetecting ? 'animate-spin' : ''}`} />
                <span>{isDetecting ? '检测中...' : '检测可用模型'}</span>
              </button>
            </div>
            <input
              type="text"
              value={ttsConfig.model}
              onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, model: e.target.value })}
              placeholder="breeze-tts-2"
              className="w-full px-3 py-2 rounded-xl ice-surface-2 border app-hairline font-mono focus:outline-none"
            />

            {detectMsg && (
              <div className="mt-1.5 text-[11px] app-text-2">{detectMsg}</div>
            )}

            {detectedModels.length > 0 && (
              <div className="mt-2 p-2.5 rounded-xl ice-surface-2 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto no-scrollbar">
                {detectedModels.map((m) => {
                  const active = ttsConfig.model === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateTtsConfig({ ...ttsConfig, model: m.id })}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono transition ${
                        active ? 'app-ink-bg font-semibold' : 'ice-card app-text-2'
                      }`}
                    >
                      {m.name !== m.id ? `${m.name} (${m.id})` : m.id}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <label className="flex items-center justify-between p-2.5 rounded-xl ice-surface-2 cursor-pointer">
            <span>根据内容自动匹配朗读语气（智能语气识别）</span>
            <input
              type="checkbox"
              checked={ttsConfig.smartTone}
              onChange={(e) =>
                onUpdateTtsConfig({ ...ttsConfig, smartTone: e.target.checked })
              }
            />
          </label>
        </div>

        {/* Voice Management & Selection (Delete ANY voice, inspect Voice ID, switch active) */}
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold">音色管理（{ttsConfig.voices.length}）</span>
              <span className="text-[11px] app-text-3 font-mono truncate max-w-[120px]">
                {ttsConfig.voices.find((v) => v.id === ttsConfig.activeVoiceId)?.voiceCode || ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setManageVoices((v) => !v);
                setConfirmDeleteVoiceId(null);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition shrink-0 ${
                manageVoices ? 'app-ink-bg' : 'ice-surface-2 app-ice'
              }`}
            >
              {manageVoices ? '完成管理' : '管理 / 删除音色'}
            </button>
          </div>

          {ttsConfig.voices.length === 0 ? (
            <div className="p-3 rounded-2xl ice-surface-2 text-center app-text-3">
              暂无音色，请在下方添加自定义 Voice ID 或点上方「检测可用模型」同步音色
            </div>
          ) : manageVoices ? (
            <div className="space-y-1.5 max-h-44 overflow-y-auto no-scrollbar">
              {ttsConfig.voices.map((v) => {
                const active = v.id === ttsConfig.activeVoiceId;
                const confirming = confirmDeleteVoiceId === v.id;
                const canDelete = ttsConfig.voices.length > 1;
                return (
                  <div
                    key={v.id}
                    className={`p-2.5 rounded-2xl flex items-center justify-between gap-2 transition ${
                      active ? 'app-ice-soft' : 'ice-surface-2'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onUpdateTtsConfig({ ...ttsConfig, activeVoiceId: v.id })}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold truncate">{v.name}</span>
                        <span className="px-1.5 py-0.5 rounded-md ice-card text-[10px] app-text-2 shrink-0">
                          {v.style}
                        </span>
                        {active && (
                          <span className="text-[10px] font-semibold app-ice shrink-0">使用中</span>
                        )}
                      </div>
                      <div className="text-[11px] app-text-3 font-mono truncate mt-0.5">
                        ID: {v.voiceCode}
                      </div>
                    </button>
                    {canDelete ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirming) {
                            const nextVoices = ttsConfig.voices.filter((x) => x.id !== v.id);
                            onUpdateTtsConfig({
                              ...ttsConfig,
                              voices: nextVoices,
                              activeVoiceId:
                                ttsConfig.activeVoiceId === v.id
                                  ? nextVoices[0]?.id || ''
                                  : ttsConfig.activeVoiceId,
                            });
                            setConfirmDeleteVoiceId(null);
                          } else {
                            setConfirmDeleteVoiceId(v.id);
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition ${
                          confirming ? 'bg-red-500 text-white' : 'ice-card app-amber'
                        }`}
                      >
                        <IconTrash className="w-3 h-3" />
                        <span>{confirming ? '确认删' : '删除'}</span>
                      </button>
                    ) : (
                      <span className="text-[10px] app-text-3 shrink-0">至少保留1个</span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto no-scrollbar">
              {ttsConfig.voices.map((v) => {
                const active = v.id === ttsConfig.activeVoiceId;
                const confirming = confirmDeleteVoiceId === v.id;
                const canDelete = ttsConfig.voices.length > 1;
                return (
                  <div
                    key={v.id}
                    className={`inline-flex items-center rounded-xl overflow-hidden transition ${
                      active ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateTtsConfig({ ...ttsConfig, activeVoiceId: v.id });
                        setConfirmDeleteVoiceId(null);
                      }}
                      className={`py-1.5 font-medium ${canDelete ? 'pl-2.5 pr-1.5' : 'px-2.5'}`}
                    >
                      {v.name} · {v.style}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirming) {
                            const nextVoices = ttsConfig.voices.filter((x) => x.id !== v.id);
                            onUpdateTtsConfig({
                              ...ttsConfig,
                              voices: nextVoices,
                              activeVoiceId:
                                ttsConfig.activeVoiceId === v.id
                                  ? nextVoices[0]?.id || ''
                                  : ttsConfig.activeVoiceId,
                            });
                            setConfirmDeleteVoiceId(null);
                          } else {
                            setConfirmDeleteVoiceId(v.id);
                          }
                        }}
                        title={`删除音色「${v.name}」`}
                        className={`pr-2 pl-1 py-1.5 text-[11px] transition ${
                          confirming
                            ? 'bg-red-500 text-white font-semibold'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      >
                        {confirming ? '删?' : '×'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Opt-In Discovered Remote Voices Catalog (User chooses which ones to add; deleted voices NEVER come back!) */}
        {discoveredVoices.length > 0 && (
          <div className="p-3 rounded-2xl ice-surface-2 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                接口发现的远端音色（{discoveredVoices.length}）
              </span>
              <button
                type="button"
                onClick={() => setShowDiscoveredVoices((v) => !v)}
                className="app-ice text-[11px] font-medium"
              >
                {showDiscoveredVoices ? '收起' : '展开按需添加'}
              </button>
            </div>
            {showDiscoveredVoices && (
              <div className="space-y-2">
                {discoveredVoices.length > 6 && (
                  <input
                    type="text"
                    value={voiceSearch}
                    onChange={(e) => setVoiceSearch(e.target.value)}
                    placeholder="搜索音色名或 Voice ID..."
                    className="w-full px-2.5 py-1.5 rounded-lg ice-card text-[11px] focus:outline-none"
                  />
                )}
                <div className="space-y-1.5 max-h-36 overflow-y-auto no-scrollbar">
                  {discoveredVoices
                    .filter((dv) => {
                      const q = voiceSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        dv.name.toLowerCase().includes(q) ||
                        dv.voiceCode.toLowerCase().includes(q) ||
                        dv.style.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 40)
                    .map((dv) => {
                      const alreadyAdded = ttsConfig.voices.some(
                        (x) => x.voiceCode === dv.voiceCode
                      );
                      return (
                        <div
                          key={dv.voiceCode}
                          className="p-2 rounded-xl ice-card flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium truncate">
                              {dv.name} · <span className="app-text-3">{dv.style}</span>
                            </div>
                            <div className="text-[10px] app-text-3 font-mono truncate">
                              {dv.voiceCode}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => {
                              const added: BreezeVoice = { ...dv, isCustom: true };
                              onUpdateTtsConfig({
                                ...ttsConfig,
                                provider: 'breeze',
                                voices: [...ttsConfig.voices, added],
                                activeVoiceId: added.id,
                              });
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium shrink-0 ${
                              alreadyAdded ? 'ice-surface-2 app-text-3' : 'app-ink-bg'
                            }`}
                          >
                            {alreadyAdded ? '已添加' : '+ 添加'}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Add Custom Breeze Voice ID */}
        <div className="p-3.5 rounded-2xl ice-surface-2 space-y-2 text-xs">
          <div className="font-semibold">手动添加自定义音色（Voice ID）</div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={customVoiceName}
              onChange={(e) => setCustomVoiceName(e.target.value)}
              placeholder="音色名（如：知性女声）"
              className="px-2.5 py-2 rounded-xl ice-card focus:outline-none"
            />
            <input
              type="text"
              value={customVoiceCode}
              onChange={(e) => setCustomVoiceCode(e.target.value)}
              placeholder="如 voc_8rsb3nhb..."
              className="px-2.5 py-2 rounded-xl ice-card font-mono focus:outline-none"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={customVoiceStyle}
              onChange={(e) => setCustomVoiceStyle(e.target.value)}
              placeholder="风格标签（如：讲解/英式）"
              className="flex-1 px-2.5 py-2 rounded-xl ice-card focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!customVoiceName.trim() || !customVoiceCode.trim()) return;
                const newVoice: BreezeVoice = {
                  id: `v_custom_${Date.now()}`,
                  name: customVoiceName.trim(),
                  voiceCode: customVoiceCode.trim(),
                  style: customVoiceStyle.trim() || '自定义',
                  isCustom: true,
                };
                onUpdateTtsConfig({
                  ...ttsConfig,
                  voices: [...ttsConfig.voices, newVoice],
                  activeVoiceId: newVoice.id,
                });
                setCustomVoiceName('');
                setCustomVoiceCode('');
              }}
              className="px-3 py-2 rounded-xl app-ink-bg font-medium inline-flex items-center gap-1 shrink-0"
            >
              <IconPlus className="w-3 h-3" />
              <span>添加并选用</span>
            </button>
          </div>
        </div>

        {testStatus && (
          <div className="p-2.5 rounded-xl ice-surface-2 text-xs app-text-2 leading-5">
            {testStatus}
          </div>
        )}

        {/* Test Voice & Save */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={handleTestVoice}
            className="py-2.5 rounded-xl ice-surface-2 font-medium inline-flex items-center justify-center gap-1.5"
          >
            <IconPlay className="w-3.5 h-3.5 app-ice" />
            <span>{isTesting ? '停止试听' : '试听当前音色'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 rounded-xl app-ink-bg font-semibold"
          >
            保存配置
          </button>
        </div>

        <div className="p-3 rounded-2xl ice-surface-2 flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold">本地语音缓存库（省额度）</div>
            <div className="app-text-3 mt-0.5">
              已缓存 {cacheStats.count} 条语音 · {(cacheStats.totalBytes / 1024).toFixed(1)} KB
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await clearAllAudioCache();
              await refreshCacheInfo();
            }}
            className="px-2.5 py-1.5 rounded-xl ice-card app-amber font-medium"
          >
            清空缓存
          </button>
        </div>
      </div>
    </div>
  );
};
