import React, { useEffect, useRef, useState } from 'react';
import type { BreezeVoice, TtsApiProtocol, TtsConfig } from '../types';
import { clearAllAudioCache, getCacheStats } from '../services/audioCache';
import {
  TTS_PROVIDER_PRESETS,
  detectBreezeModelsAndVoices,
  getActiveTtsProviderLabel,
  getTtsProviderPreset,
  resolveTtsProtocol,
  speakCardSentence,
  stopAllPlayback,
  type DetectedBreezeModel,
} from '../services/ttsService';
import {
  IconChevronDown,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconX,
} from './Icons';

interface TtsConfigModalProps {
  ttsConfig: TtsConfig;
  onUpdateTtsConfig: (next: TtsConfig) => void;
  onClose: () => void;
}

const CUSTOM_HTTP_TEMPLATES: Array<{
  label: string;
  url: string;
  body: string;
  headers: string;
}> = [
  {
    label: 'OpenAI 风格 POST',
    url: 'https://your-host.com/v1/audio/speech',
    body: '{"model":"{{model}}","input":"{{text}}","voice":"{{voice}}","response_format":"mp3"}',
    headers: '',
  },
  {
    label: 'GPT-SoVITS GET',
    url: 'http://127.0.0.1:9880/tts?text={{text}}&text_lang=zh&ref_audio_path={{voice}}',
    body: '',
    headers: '',
  },
  {
    label: '通用 JSON POST',
    url: 'https://your-host.com/api/tts',
    body: '{"text":"{{text}}","voice":"{{voice}}","model":"{{model}}","speed":{{speed}}}',
    headers: '',
  },
];

export const TtsConfigModal: React.FC<TtsConfigModalProps> = ({
  ttsConfig,
  onUpdateTtsConfig,
  onClose,
}) => {
  const activeProtocol = resolveTtsProtocol(ttsConfig);
  const activePreset = getTtsProviderPreset(activeProtocol);
  const activeProviderLabel = getActiveTtsProviderLabel(ttsConfig);

  const [cacheStats, setCacheStats] = useState({ count: 0, totalBytes: 0 });
  const [showAddVoice, setShowAddVoice] = useState(false);
  const [customVoiceName, setCustomVoiceName] = useState('');
  const [customVoiceCode, setCustomVoiceCode] = useState('');
  const [customVoiceStyle, setCustomVoiceStyle] = useState('自定义');
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [manageVoices, setManageVoices] = useState(false);
  const [confirmDeleteVoiceId, setConfirmDeleteVoiceId] = useState<string | null>(null);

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

  const handleSelectProtocol = (nextProtocol: TtsApiProtocol) => {
    const preset = getTtsProviderPreset(nextProtocol);
    const prevPreset = getTtsProviderPreset(activeProtocol);
    const curUrl = (ttsConfig.apiUrl || '').trim();
    const curModel = (ttsConfig.model || '').trim();
    const isDefaultOrEmptyUrl = !curUrl || curUrl === prevPreset.defaultUrl;
    const isDefaultOrEmptyModel = !curModel || curModel === prevPreset.defaultModel;

    setDetectedModels([]);
    setDiscoveredVoices([]);
    setDetectMsg(null);
    lastSigRef.current = '';

    onUpdateTtsConfig({
      ...ttsConfig,
      provider: 'breeze',
      apiProtocol: nextProtocol,
      apiUrl: nextProtocol === 'custom'
        ? isDefaultOrEmptyUrl
          ? ''
          : curUrl
        : isDefaultOrEmptyUrl || curUrl !== preset.defaultUrl
        ? preset.defaultUrl
        : curUrl,
      model: isDefaultOrEmptyModel || curModel !== preset.defaultModel
        ? preset.defaultModel
        : curModel,
    });
  };

  const runModelDetection = async (urlVal?: string, keyVal?: string, silent = false) => {
    if (!activePreset.supportsModelDetect) return;
    const apiUrl = (urlVal ?? ttsConfig.apiUrl ?? activePreset.defaultUrl).trim();
    const apiKey = (keyVal ?? ttsConfig.apiKey).trim();
    if (!apiKey) {
      if (!silent) setDetectMsg(`请先填入 ${activePreset.label} API Key`);
      return;
    }

    setIsDetecting(true);
    setDetectMsg('正在检测可用语音模型...');
    const { models, voices, error } = await detectBreezeModelsAndVoices(
      apiUrl,
      apiKey,
      activeProtocol
    );
    setIsDetecting(false);

    if (models.length > 0 || voices.length > 0) {
      setDetectedModels(models);
      setDiscoveredVoices(voices);
      if (!silent && voices.length > 0) {
        setShowDiscoveredVoices(true);
      }

      if (models.length > 0 && !models.some((m) => m.id === ttsConfig.model)) {
        onUpdateTtsConfig({
          ...ttsConfig,
          apiUrl: apiUrl || activePreset.defaultUrl,
          model: models[0].id,
        });
      }

      const parts: string[] = [];
      if (models.length > 0) parts.push(`${models.length} 个模型`);
      if (voices.length > 0) parts.push(`${voices.length} 个远端音色（按需添加）`);
      setDetectMsg(`已检测到 ${parts.join('、')}`);
    } else {
      setDetectedModels([]);
      setDiscoveredVoices([]);
      setDetectMsg(error || '未拉取到模型列表，可手动输入模型名');
    }
  };

  useEffect(() => {
    if (ttsConfig.provider !== 'breeze' || !activePreset.supportsModelDetect) return;
    const url = (ttsConfig.apiUrl || activePreset.defaultUrl).trim();
    const key = ttsConfig.apiKey.trim();
    if (!url || key.length < 10) return;
    const sig = `${activeProtocol}|${url}|${key}`;
    if (lastSigRef.current === sig && detectedModels.length > 0) return;

    const timer = window.setTimeout(() => {
      lastSigRef.current = sig;
      runModelDetection(url, key, true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [ttsConfig.provider, activeProtocol, ttsConfig.apiUrl, ttsConfig.apiKey]);

  const handleTestVoice = async () => {
    if (isTesting) {
      stopAllPlayback();
      setIsTesting(false);
      setTestStatus('已停止试听');
      return;
    }
    setIsTesting(true);
    const label = activeProviderLabel;
    setTestStatus(
      ttsConfig.provider === 'breeze'
        ? `正在连接 ${label} 生成试听语音...`
        : '正在使用手机原生语音试听...'
    );
    try {
      const res = await speakCardSentence(
        '拾句复习助手已就绪，祝你考试顺利通过。',
        ttsConfig,
        {
          forceRegenerate: true,
          onStage: (st) => {
            if (st === 'generating') setTestStatus(`正在请求 ${label} 生成语音...`);
            else if (st === 'playing') setTestStatus(`${label} 连接成功，正在播放试听...`);
            else if (st === 'cache') setTestStatus('命中本地语音缓存，正在播放...');
            else setTestStatus('正在通过手机原生语音朗读...');
          },
        }
      );
      if (res.source === 'breeze') {
        setTestStatus(`${label} 试听成功！已自动写入本地缓存。`);
        await refreshCacheInfo();
      } else if (res.breezeError) {
        setTestStatus(
          `${label} 请求未成功（${res.breezeError}），已回退手机原生语音朗读。`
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

  const addRecommendedVoice = (rv: { name: string; voiceCode: string; style: string }) => {
    const existing = ttsConfig.voices.find((v) => v.voiceCode === rv.voiceCode);
    if (existing) {
      onUpdateTtsConfig({ ...ttsConfig, activeVoiceId: existing.id });
      return;
    }
    const created: BreezeVoice = {
      id: `v_rec_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: rv.name,
      voiceCode: rv.voiceCode,
      style: rv.style,
      isCustom: true,
    };
    onUpdateTtsConfig({
      ...ttsConfig,
      provider: 'breeze',
      voices: [...ttsConfig.voices, created],
      activeVoiceId: created.id,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[412px] max-h-[88vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface px-4 pt-3 space-y-3.5"
        style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="w-9 h-1 rounded-full mx-auto opacity-30"
          style={{ background: 'var(--app-text-3)' }}
        />

        {/* Clean Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold truncate">语音模型与音色配置</h3>
            <p className="text-[11px] app-text-3 mt-0.5 truncate">
              支持多厂商与自定义语音接口 · 单句缓存省额度
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="关闭"
            className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2 shrink-0"
          >
            <IconX className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Sculpted Ceramic Engine Switch */}
        <div className="cat-trough" style={{ padding: '3px' }}>
          <button
            type="button"
            onClick={() => onUpdateTtsConfig({ ...ttsConfig, provider: 'breeze' })}
            className={`flex-1 py-1.5 rounded-full text-xs transition ${
              ttsConfig.provider === 'breeze' ? 'font-semibold app-text' : 'font-medium app-text-2'
            }`}
            style={
              ttsConfig.provider === 'breeze'
                ? { background: 'var(--ceramic-pill-bg)', boxShadow: 'var(--ceramic-pill-shadow)' }
                : undefined
            }
          >
            外接语音模型 API
          </button>
          <button
            type="button"
            onClick={() => onUpdateTtsConfig({ ...ttsConfig, provider: 'system' })}
            className={`flex-1 py-1.5 rounded-full text-xs transition ${
              ttsConfig.provider === 'system' ? 'font-semibold app-text' : 'font-medium app-text-2'
            }`}
            style={
              ttsConfig.provider === 'system'
                ? { background: 'var(--ceramic-pill-bg)', boxShadow: 'var(--ceramic-pill-shadow)' }
                : undefined
            }
          >
            手机系统内置 TTS
          </button>
        </div>

        {/* External Provider Protocol Switcher & Clean Fields */}
        {ttsConfig.provider === 'breeze' && (
          <div className="space-y-3 text-xs">
            {/* Compact 1-Row Horizontal Protocol Presets (Zero Visual Bloat) */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {TTS_PROVIDER_PRESETS.map((p) => {
                  const active = activeProtocol === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectProtocol(p.id)}
                      className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition ${
                        active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] app-text-3 px-0.5 leading-4">{activePreset.hint}</p>
            </div>

            {/* Clean Unified API Credentials Card */}
            <div className="p-3 rounded-2xl ice-surface-2 space-y-2.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="app-text-2">
                    {activeProtocol === 'custom' ? '接口 URL（支持占位符）' : '接口地址（Base URL）'}
                  </label>
                  {activePreset.defaultUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateTtsConfig({ ...ttsConfig, apiUrl: activePreset.defaultUrl })
                      }
                      className="app-ice text-[11px] font-medium"
                    >
                      恢复默认
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={ttsConfig.apiUrl}
                  onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, apiUrl: e.target.value })}
                  placeholder={activePreset.defaultUrl || 'https://your-tts.example.com/v1/tts'}
                  className="w-full px-3 py-2 rounded-xl ice-card font-mono text-[11.5px] focus:outline-none"
                />
              </div>

              <div>
                <label className="block app-text-2 mb-1">
                  API Key{activeProtocol === 'custom' ? '（可选）' : ''}
                </label>
                <input
                  type="password"
                  value={ttsConfig.apiKey}
                  onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, apiKey: e.target.value })}
                  placeholder={activePreset.keyPlaceholder}
                  className="w-full px-3 py-2 rounded-xl ice-card font-mono text-[11.5px] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="app-text-2">模型名称（Model ID）</label>
                  {activePreset.supportsModelDetect && (
                    <button
                      type="button"
                      disabled={isDetecting}
                      onClick={() => {
                        lastSigRef.current = '';
                        runModelDetection();
                      }}
                      className="inline-flex items-center gap-1 app-ice font-medium disabled:opacity-50"
                    >
                      <IconRefresh className={`w-3 h-3 ${isDetecting ? 'animate-spin' : ''}`} />
                      <span>{isDetecting ? '检测中...' : '检测可用模型'}</span>
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={ttsConfig.model}
                  onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, model: e.target.value })}
                  placeholder={activePreset.defaultModel}
                  className="w-full px-3 py-2 rounded-xl ice-card font-mono text-[11.5px] focus:outline-none"
                />

                {detectMsg && <div className="mt-1.5 text-[11px] app-text-2">{detectMsg}</div>}

                {detectedModels.length > 0 && (
                  <div className="mt-2 p-2 rounded-xl ice-card flex flex-wrap gap-1.5 max-h-24 overflow-y-auto no-scrollbar">
                    {detectedModels.map((m) => {
                      const active = ttsConfig.model === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateTtsConfig({ ...ttsConfig, model: m.id })}
                          className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono transition ${
                            active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                          }`}
                        >
                          {m.name !== m.id ? `${m.name} (${m.id})` : m.id}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Contextual Field: MiniMax GroupId (Only shown for MiniMax) */}
              {activeProtocol === 'minimax' && (
                <div>
                  <label className="block app-text-2 mb-1">Group ID（旧版 MiniMax 密钥填写，新版可留空）</label>
                  <input
                    type="text"
                    value={ttsConfig.groupId || ''}
                    onChange={(e) => onUpdateTtsConfig({ ...ttsConfig, groupId: e.target.value })}
                    placeholder="可选，如 181234567890..."
                    className="w-full px-3 py-2 rounded-xl ice-card font-mono text-[11.5px] focus:outline-none"
                  />
                </div>
              )}

              {/* Contextual Fields: Custom HTTP Template (Only shown for Custom HTTP) */}
              {activeProtocol === 'custom' && (
                <div className="pt-1.5 border-t app-hairline space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="app-text-2 font-medium">快速套用模板</span>
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {CUSTOM_HTTP_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() =>
                            onUpdateTtsConfig({
                              ...ttsConfig,
                              apiUrl: tpl.url,
                              customBodyTemplate: tpl.body,
                              customHeadersJson: tpl.headers,
                            })
                          }
                          className="px-2 py-0.5 rounded-full ice-card app-ice text-[10px] font-medium shrink-0"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block app-text-3 text-[10.5px] mb-1">
                      POST Body JSON 模板（留空且 URL 含 {'{{text}}'} 则发 GET）
                    </label>
                    <textarea
                      rows={3}
                      value={ttsConfig.customBodyTemplate || ''}
                      onChange={(e) =>
                        onUpdateTtsConfig({ ...ttsConfig, customBodyTemplate: e.target.value })
                      }
                      placeholder='{"text":"{{text}}","voice":"{{voice}}","model":"{{model}}"}'
                      className="w-full px-2.5 py-2 rounded-xl ice-card font-mono text-[11px] leading-4 focus:outline-none resize-none"
                    />
                  </div>

                  <div>
                    <label className="block app-text-3 text-[10.5px] mb-1">
                      自定义请求头 JSON（可选，如 {'{"X-API-Key":"..."}'}）
                    </label>
                    <input
                      type="text"
                      value={ttsConfig.customHeadersJson || ''}
                      onChange={(e) =>
                        onUpdateTtsConfig({ ...ttsConfig, customHeadersJson: e.target.value })
                      }
                      placeholder='可选，默认带 Authorization: Bearer'
                      className="w-full px-2.5 py-2 rounded-xl ice-card font-mono text-[11px] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>

            <label className="flex items-center justify-between px-3 py-2.5 rounded-2xl ice-surface-2 cursor-pointer">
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
        )}

        {/* Voice Management & Quick Recommendations */}
        {ttsConfig.provider === 'breeze' && (
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-semibold">我的音色（{ttsConfig.voices.length}）</span>
                <span className="text-[10.5px] app-text-3 font-mono truncate max-w-[125px]">
                  {ttsConfig.voices.find((v) => v.id === ttsConfig.activeVoiceId)?.voiceCode || ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAddVoice((v) => !v)}
                  className="px-2 py-1 rounded-lg app-ice-soft text-[11px] font-medium inline-flex items-center gap-0.5"
                >
                  <IconPlus className="w-3 h-3" />
                  <span>添音色</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManageVoices((v) => !v);
                    setConfirmDeleteVoiceId(null);
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition ${
                    manageVoices ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                  }`}
                >
                  {manageVoices ? '完成' : '管理'}
                </button>
              </div>
            </div>

            {/* Active Voice Chips / Detailed Manager */}
            {ttsConfig.voices.length === 0 ? (
              <div className="p-3 rounded-2xl ice-surface-2 text-center app-text-3">
                暂无音色，点击右上角「添音色」输入 Voice ID
              </div>
            ) : manageVoices ? (
              <div className="space-y-1.5 max-h-40 overflow-y-auto no-scrollbar">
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
                        <div className="text-[10.5px] app-text-3 font-mono truncate mt-0.5">
                          {v.voiceCode}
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
                          className={`px-2 py-1 rounded-xl text-[11px] font-medium inline-flex items-center gap-1 shrink-0 ${
                            confirming ? 'bg-red-500 text-white' : 'ice-card app-amber'
                          }`}
                        >
                          <IconTrash className="w-3 h-3" />
                          <span>{confirming ? '确认' : '删'}</span>
                        </button>
                      ) : (
                        <span className="text-[10px] app-text-3 shrink-0">保留1个</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto no-scrollbar">
                {ttsConfig.voices.map((v) => {
                  const active = v.id === ttsConfig.activeVoiceId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => onUpdateTtsConfig({ ...ttsConfig, activeVoiceId: v.id })}
                      className={`px-2.5 py-1.5 rounded-full font-medium transition ${
                        active ? 'app-ink-bg font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      {v.name} · {v.style}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Quick Recommended Voices for Selected Provider (1-tap add & select!) */}
            {activePreset.recommendedVoices && activePreset.recommendedVoices.length > 0 && (
              <div className="p-2.5 rounded-2xl ice-surface-2 space-y-1.5">
                <div className="text-[10.5px] app-text-3">
                  {activePreset.label} 常用音色（点选即添加并启用）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activePreset.recommendedVoices.map((rv) => {
                    const isCurrent =
                      ttsConfig.voices.find((v) => v.id === ttsConfig.activeVoiceId)?.voiceCode ===
                      rv.voiceCode;
                    return (
                      <button
                        key={rv.voiceCode}
                        type="button"
                        onClick={() => addRecommendedVoice(rv)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                          isCurrent ? 'app-ice-soft font-semibold' : 'ice-card app-text-2'
                        }`}
                      >
                        {rv.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Collapsible Manual Voice ID Adder */}
            {showAddVoice && (
              <div className="p-3 rounded-2xl ice-surface-2 space-y-2 ink-wash-anim">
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
                    placeholder={activePreset.voicePlaceholder}
                    className="px-2.5 py-2 rounded-xl ice-card font-mono text-[11px] focus:outline-none"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customVoiceStyle}
                    onChange={(e) => setCustomVoiceStyle(e.target.value)}
                    placeholder="风格标签（如：讲解/温柔）"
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
                      setShowAddVoice(false);
                    }}
                    className="px-3 py-2 rounded-xl app-ink-bg font-semibold shrink-0"
                  >
                    添加并选用
                  </button>
                </div>
              </div>
            )}

            {/* Opt-In Discovered Remote Voices Catalog */}
            {discoveredVoices.length > 0 && (
              <div className="p-3 rounded-2xl ice-surface-2 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowDiscoveredVoices((v) => !v)}
                  className="w-full flex items-center justify-between gap-2"
                >
                  <span className="font-semibold">
                    接口发现的远端音色（{discoveredVoices.length}）
                  </span>
                  <IconChevronDown
                    className={`w-3.5 h-3.5 app-text-3 transition-transform ${
                      showDiscoveredVoices ? 'rotate-180' : ''
                    }`}
                  />
                </button>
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
                                {alreadyAdded ? '已添加' : '添加'}
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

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
            className="py-2.5 rounded-2xl ice-surface-2 font-medium inline-flex items-center justify-center gap-1.5"
          >
            <IconPlay className="w-3.5 h-3.5 app-ice" />
            <span>{isTesting ? '停止试听' : '试听当前音色'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 rounded-2xl app-ink-bg font-semibold"
          >
            保存配置
          </button>
        </div>

        {/* Local Audio Cache Bar */}
        <div className="px-3.5 py-2.5 rounded-2xl ice-surface-2 flex items-center justify-between text-xs">
          <div>
            <div className="font-semibold">本地语音缓存库</div>
            <div className="text-[11px] app-text-3 mt-0.5">
              已缓存 {cacheStats.count} 条 · {(cacheStats.totalBytes / 1024).toFixed(1)} KB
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
