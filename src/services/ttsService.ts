import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { BreezeVoice, TtsApiProtocol, TtsConfig } from '../types';
import {
  buildAudioCacheKey,
  deleteCachedAudio,
  getCachedAudio,
  saveCachedAudio,
} from './audioCache';

export const DEFAULT_BREEZE_API_URL = 'https://api.breeze.blue/v1';

export interface TtsProviderPreset {
  id: TtsApiProtocol;
  label: string;
  defaultUrl: string;
  defaultModel: string;
  keyPlaceholder: string;
  voicePlaceholder: string;
  hint: string;
  supportsModelDetect: boolean;
  recommendedVoices?: Array<{ name: string; voiceCode: string; style: string }>;
}

export const TTS_PROVIDER_PRESETS: TtsProviderPreset[] = [
  {
    id: 'breeze',
    label: 'BreezeBlue',
    defaultUrl: 'https://api.breeze.blue/v1',
    defaultModel: 'breeze-tts-2',
    keyPlaceholder: 'brz_...',
    voicePlaceholder: '如 voc_8rsb3nhb...',
    hint: '支持自动检测模型与远端音色，完美适配 ASMR 情绪标签',
    supportsModelDetect: true,
  },
  {
    id: 'openai',
    label: 'OpenAI 兼容',
    defaultUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini-tts',
    keyPlaceholder: 'sk-...',
    voicePlaceholder: '如 nova / alloy / shimmer / coral',
    hint: '适配 OpenAI 官方、OneAPI / NewAPI 中转、Kokoro / Edge-TTS 代理',
    supportsModelDetect: true,
    recommendedVoices: [
      { name: 'Nova 柔和女声', voiceCode: 'nova', style: '自然' },
      { name: 'Shimmer 清澈女声', voiceCode: 'shimmer', style: '温柔' },
      { name: 'Coral 灵动女声', voiceCode: 'coral', style: '亲切' },
      { name: 'Alloy 中性播音', voiceCode: 'alloy', style: '标准' },
    ],
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    defaultUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'FunAudioLLM/CosyVoice2-0.5B',
    keyPlaceholder: 'sk-...',
    voicePlaceholder: '如 FunAudioLLM/CosyVoice2-0.5B:anna',
    hint: '支持 CosyVoice2 / IndexTTS / MOSS-TTS 及自定义上传音色',
    supportsModelDetect: true,
    recommendedVoices: [
      { name: 'Anna 沉稳女声', voiceCode: 'FunAudioLLM/CosyVoice2-0.5B:anna', style: '伴读' },
      { name: 'Bella 温柔女声', voiceCode: 'FunAudioLLM/CosyVoice2-0.5B:bella', style: '柔和' },
      { name: 'Claire 知性女声', voiceCode: 'FunAudioLLM/CosyVoice2-0.5B:claire', style: '讲解' },
      { name: 'Alex 沉稳男声', voiceCode: 'FunAudioLLM/CosyVoice2-0.5B:alex', style: '播音' },
    ],
  },
  {
    id: 'fish',
    label: 'Fish Audio',
    defaultUrl: 'https://api.fish.audio/v1',
    defaultModel: 's1',
    keyPlaceholder: 'Fish Audio API Key',
    voicePlaceholder: '填写 32 位 reference_id 音色 ID',
    hint: '支持 Fish Audio 官方及自建 Fish Speech 服务（需填 reference_id）',
    supportsModelDetect: false,
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    defaultUrl: 'https://api.minimaxi.com/v1/t2a_v2',
    defaultModel: 'speech-02-hd',
    keyPlaceholder: 'MiniMax API Key',
    voicePlaceholder: '如 female-shaonv / male-qn-qingse',
    hint: '支持海螺语音 speech-02-hd / speech-02-turbo，自动解码音频流',
    supportsModelDetect: false,
    recommendedVoices: [
      { name: '甜美少女', voiceCode: 'female-shaonv', style: '轻甜' },
      { name: '温婉学姐', voiceCode: 'female-yujie', style: '温柔' },
      { name: '青涩男声', voiceCode: 'male-qn-qingse', style: '清爽' },
    ],
  },
  {
    id: 'dashscope',
    label: '阿里百炼',
    defaultUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-tts',
    keyPlaceholder: 'sk-...',
    voicePlaceholder: '如 Cherry / Serena / Chelsie / Ethan',
    hint: '支持通义千问 Qwen-TTS / CosyVoice 兼容模式与百炼原生接口',
    supportsModelDetect: true,
    recommendedVoices: [
      { name: 'Cherry 温柔女声', voiceCode: 'Cherry', style: '亲切' },
      { name: 'Serena 知性女声', voiceCode: 'Serena', style: '伴读' },
      { name: 'Ethan 沉稳男声', voiceCode: 'Ethan', style: '讲解' },
    ],
  },
  {
    id: 'custom',
    label: '自定义 HTTP',
    defaultUrl: '',
    defaultModel: 'default',
    keyPlaceholder: '可选（本地 GPT-SoVITS 等可留空）',
    voicePlaceholder: '对应模板中的 {{voice}} 参数值',
    hint: '任意第三方或自建 TTS（GPT-SoVITS / 火山 / Azure / 本地接口），支持占位符模板',
    supportsModelDetect: false,
  },
];

export function resolveTtsProtocol(config: TtsConfig): TtsApiProtocol {
  if (config.apiProtocol) return config.apiProtocol;
  const u = (config.apiUrl || '').trim().toLowerCase();
  if (/siliconflow/.test(u)) return 'siliconflow';
  if (/fish\.audio|\/tts(?:\?|$)/i.test(u) && !/text-to-speech/i.test(u)) return 'fish';
  if (/minimax|t2a_v2/.test(u)) return 'minimax';
  if (/dashscope|aliyuncs/.test(u)) return 'dashscope';
  if (/openai\.com|\/audio\/speech$/i.test(u)) return 'openai';
  return 'breeze';
}

export function getTtsProviderPreset(protocol: TtsApiProtocol): TtsProviderPreset {
  return TTS_PROVIDER_PRESETS.find((p) => p.id === protocol) || TTS_PROVIDER_PRESETS[0];
}

export function getActiveTtsProviderLabel(config: TtsConfig): string {
  if (config.provider === 'system') return '系统语音';
  return getTtsProviderPreset(resolveTtsProtocol(config)).label;
}

export interface SmartToneResult {
  label: string;
  instruction: string;
  rateFactor: number;
  pitch: number;
}

export interface DetectedBreezeModel {
  id: string;
  name: string;
}

export interface SpeakResult {
  source: 'cache' | 'breeze' | 'system';
  cacheKey: string;
  toneLabel: string;
  breezeError?: string;
}

export type MediaControlAction = 'play' | 'pause' | 'toggle' | 'prev' | 'next' | 'stop';

export interface MediaSessionMeta {
  title: string;
  subtitle: string;
  isPlaying: boolean;
  mode?: 'standard' | 'asmr';
}

interface NativeBridge {
  playBase64Audio?: (base64Audio: string, speed: number, playbackId: string) => boolean;
  stopNativeAudio?: () => void;
  speakNative?: (
    text: string,
    lang: string,
    rate: number,
    pitch: number,
    utteranceId: string
  ) => boolean;
  stopNativeSpeak?: () => void;
  updateMediaNotification?: (
    title: string,
    subtitle: string,
    isPlaying: boolean,
    mode: string
  ) => void;
  stopMediaNotification?: () => void;
  shareTextFile?: (filename: string, mimeType: string, content: string) => boolean;
  printHtmlDocument?: (jobName: string, htmlContent: string) => boolean;
}

function getNativeBridge(): NativeBridge | undefined {
  return (window as unknown as { ShijuNative?: NativeBridge }).ShijuNative;
}

const mediaActionListeners = new Set<(action: MediaControlAction) => void>();
let nativeMediaBound = false;

function dispatchMediaAction(action: MediaControlAction): void {
  mediaActionListeners.forEach((fn) => {
    try {
      fn(action);
    } catch {
      // ignore listener errors
    }
  });
}

function ensureMediaActionBridge(): void {
  if (nativeMediaBound || typeof window === 'undefined') return;
  nativeMediaBound = true;

  window.addEventListener('shiju-media-action', (ev: Event) => {
    const action = (ev as CustomEvent<{ action?: MediaControlAction }>).detail?.action;
    if (action) dispatchMediaAction(action);
  });

  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => dispatchMediaAction('play'));
      ms.setActionHandler('pause', () => dispatchMediaAction('pause'));
      ms.setActionHandler('previoustrack', () => dispatchMediaAction('prev'));
      ms.setActionHandler('nexttrack', () => dispatchMediaAction('next'));
      ms.setActionHandler('stop', () => dispatchMediaAction('stop'));
    } catch {
      // Some WebViews only support a subset of MediaSession actions
    }
  }
}

export function subscribeMediaActions(handler: (action: MediaControlAction) => void): () => void {
  ensureMediaActionBridge();
  mediaActionListeners.add(handler);
  return () => {
    mediaActionListeners.delete(handler);
  };
}

export function triggerMediaAction(action: MediaControlAction): void {
  ensureMediaActionBridge();
  dispatchMediaAction(action);
}

const mediaStateListeners = new Set<(meta: MediaSessionMeta | null) => void>();
let lastMediaState: MediaSessionMeta | null = null;

export function subscribeMediaState(handler: (meta: MediaSessionMeta | null) => void): () => void {
  mediaStateListeners.add(handler);
  handler(lastMediaState);
  return () => {
    mediaStateListeners.delete(handler);
  };
}

export function syncMediaSession(meta: MediaSessionMeta): void {
  ensureMediaActionBridge();
  const title = meta.title.trim() || '拾句 · 语音磨耳朵';
  const subtitle = meta.subtitle.trim() || '正在背诵复习';
  const normalized: MediaSessionMeta = {
    title,
    subtitle,
    isPlaying: meta.isPlaying,
    mode: meta.mode || 'standard',
  };
  lastMediaState = normalized;
  mediaStateListeners.forEach((fn) => {
    try {
      fn(normalized);
    } catch {
      // ignore
    }
  });

  getNativeBridge()?.updateMediaNotification?.(
    title,
    subtitle,
    meta.isPlaying,
    meta.mode || 'standard'
  );

  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist: meta.mode === 'asmr' ? '拾句 · 剧情 ASMR' : '拾句 · 语音磨耳朵',
          album: subtitle.slice(0, 60),
        });
      }
      navigator.mediaSession.playbackState = meta.isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore unsupported MediaMetadata
    }
  }
}

export function clearMediaSession(): void {
  lastMediaState = null;
  mediaStateListeners.forEach((fn) => {
    try {
      fn(null);
    } catch {
      // ignore
    }
  });
  getNativeBridge()?.stopMediaNotification?.();
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = 'none';
    } catch {
      // ignore
    }
  }
}

export function notifyPlaybackPreempted(source: 'studio' | 'player' | 'asmr' | 'test'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('shiju-playback-preempted', { detail: { source } }));
}

export function normalizeBreezeBaseUrl(rawUrl: string): string {
  let clean = (rawUrl || DEFAULT_BREEZE_API_URL).trim().replace(/\/+$/, '');
  if (!clean) clean = DEFAULT_BREEZE_API_URL;
  clean = clean
    .replace(/\/text-to-speech\/.*$/i, '')
    .replace(/\/audio\/speech$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/voices$/i, '');
  if (!/\/v\d+(?:alpha|beta)?$/i.test(clean) && /breeze\.blue/i.test(clean)) {
    clean = `${clean}/v1`;
  }
  return clean;
}

function isOpenAiSpeechUrl(rawUrl: string): boolean {
  return /\/audio\/speech$/i.test(rawUrl.trim());
}

export function detectSmartTone(text: string): SmartToneResult {
  const isEnglish =
    /[a-zA-Z]{4,}/.test(text) && (text.match(/[a-zA-Z]/g)?.length || 0) > text.length * 0.45;
  if (isEnglish) {
    return {
      label: '清晰英文领读',
      instruction: 'Read clearly in natural academic English with steady pacing and crisp articulation.',
      rateFactor: 0.94,
      pitch: 1.0,
    };
  }
  if (/[？?]$/.test(text.trim()) || /(为什么|如何理解|怎样看待|有何意义)/.test(text)) {
    return {
      label: '启发设问引导',
      instruction: '用温和启发、略带思考停顿与微扬尾音的设问语气朗读，引导听众回忆答案。',
      rateFactor: 0.96,
      pitch: 1.03,
    };
  }
  if (/(是指|定义|概念|又称|称为|意味着)/.test(text)) {
    return {
      label: '清晰概念释义',
      instruction: '用沉着清晰、重点术语吐字分明的学术讲解语气朗读，在概念词前后自然略顿。',
      rateFactor: 0.95,
      pitch: 1.0,
    };
  }
  if (/(必须|唯一标准|根本|无效|禁止|核心|本质|绝对|决定)/.test(text)) {
    return {
      label: '重点强调讲解',
      instruction: '用清晰笃定、略带重点强调的讲师语气朗读考点，突出核心判断词。',
      rateFactor: 0.95,
      pitch: 1.02,
    };
  }
  if (/(第一|第二|一、|二、|包括|分为|构成要件|主要特征)/.test(text)) {
    return {
      label: '条理分明宣读',
      instruction: '用条理清晰、层次分明的播音语气朗读，在分点与顿号处自然略作停顿。',
      rateFactor: 0.98,
      pitch: 1.0,
    };
  }
  return {
    label: '沉稳柔和伴读',
    instruction: '用温和沉稳、适合长时间复习磨耳朵的语气自然朗读，语调舒缓不机械。',
    rateFactor: 0.98,
    pitch: 0.99,
  };
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let activeNativeTtsCleanup: (() => void) | null = null;
let activeNativeAudioCleanup: (() => void) | null = null;

export function stopAllPlayback(): void {
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.onended = null;
    activeAudioEl.onerror = null;
    activeAudioEl = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (activeNativeAudioCleanup) {
    activeNativeAudioCleanup();
    activeNativeAudioCleanup = null;
  }
  if (activeNativeTtsCleanup) {
    activeNativeTtsCleanup();
    activeNativeTtsCleanup = null;
  }
  getNativeBridge()?.stopNativeAudio?.();
  getNativeBridge()?.stopNativeSpeak?.();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('音频编码失败'));
    reader.readAsDataURL(blob);
  });
}

async function playBlob(blob: Blob, speed: number, estimatedDurationMs = 180000): Promise<void> {
  stopAllPlayback();

  // 1. On Android APK, play through real native MediaPlayer (immune to WebView autoplay & codec blocks!)
  const bridge = getNativeBridge();
  if (bridge?.playBase64Audio) {
    const b64 = await blobToBase64(blob);
    await new Promise<void>((resolve, reject) => {
      const playId = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      let settled = false;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        window.removeEventListener('shiju-audio-done', onDone);
        window.clearTimeout(timer);
        if (activeNativeAudioCleanup === cleanup) activeNativeAudioCleanup = null;
      };
      const onDone = (ev: Event) => {
        const detail = (ev as CustomEvent<{ id?: string; ok?: boolean; err?: string }>).detail;
        if (!detail?.id || detail.id === playId) {
          cleanup();
          if (detail?.ok === false) reject(new Error(detail.err || '原生播放器播放失败'));
          else resolve();
        }
      };
      // Generous safety timeout (2 min ~ 6 min) so long ASMR Act 3 recaps are NEVER cut off mid-sentence
      const safetyMs = Math.max(120000, Math.min(360000, estimatedDurationMs));
      const timer = window.setTimeout(() => {
        cleanup();
        resolve();
      }, safetyMs);
      activeNativeAudioCleanup = () => {
        cleanup();
        resolve();
      };
      window.addEventListener('shiju-audio-done', onDone);
      const started = bridge.playBase64Audio!(b64, speed || 1.0, playId);
      if (!started) {
        cleanup();
        reject(new Error('原生音频启动失败'));
      }
    });
    return;
  }

  // 2. Web / iOS browser HTML5 Audio playback
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    activeObjectUrl = url;
    const audio = new Audio(url);
    audio.volume = 1.0;
    audio.playbackRate = Math.max(0.5, Math.min(2.0, speed || 1.0));
    activeAudioEl = audio;
    audio.onended = () => {
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      resolve();
    };
    audio.onerror = () => {
      if (activeObjectUrl === url) {
        URL.revokeObjectURL(url);
        activeObjectUrl = null;
      }
      reject(new Error('音频解码或播放失败'));
    };
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (activeObjectUrl === url) {
          URL.revokeObjectURL(url);
          activeObjectUrl = null;
        }
        reject(err instanceof Error ? err : new Error('音频播放被浏览器拦截'));
      });
    }
  });
}

function speakWithSystemTts(text: string, speed: number, tone: SmartToneResult): Promise<void> {
  return new Promise((resolve) => {
    stopAllPlayback();
    // Strip Breeze vocal cue tags so offline Android TTS never reads literal "[笑]"
    const cleanText = text
      .replace(/\[(笑|轻笑|叹气|轻叹|咳嗽|清嗓子|低语)\]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (!cleanText) {
      resolve();
      return;
    }
    const isEnglish = tone.label.includes('英文');
    const lang = isEnglish ? 'en-US' : 'zh-CN';
    const rate = Math.max(0.6, Math.min(2.0, (speed || 1.0) * tone.rateFactor));
    const pitch = tone.pitch;

    // 1. Prefer real Android native TextToSpeech when running inside Android APK!
    const bridge = getNativeBridge();
    if (bridge?.speakNative) {
      const uttId = `utt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.removeEventListener('shiju-tts-done', onDone);
        window.clearTimeout(fallbackTimer);
        if (activeNativeTtsCleanup === finish) activeNativeTtsCleanup = null;
        resolve();
      };
      const onDone = (ev: Event) => {
        const detail = (ev as CustomEvent<{ id?: string }>).detail;
        if (!detail?.id || detail.id === uttId) {
          finish();
        }
      };
      // Safety fallback timeout in case OEM TTS engine never fires onDone
      const estMs = Math.max(4000, Math.min(45000, cleanText.length * 360));
      const fallbackTimer = window.setTimeout(finish, estMs);
      activeNativeTtsCleanup = finish;
      window.addEventListener('shiju-tts-done', onDone);

      const ok = bridge.speakNative(cleanText, lang, rate, pitch, uttId);
      if (ok) return;
      finish();
    }

    // 2. Web / iOS browser speechSynthesis fallback
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setTimeout(resolve, 1200);
      return;
    }
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = lang;
    utter.rate = rate;
    utter.pitch = pitch;
    utter.onend = () => resolve();
    utter.onerror = () => resolve();
    window.speechSynthesis.speak(utter);
  });
}

async function nativeOrFetchJson(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url,
      headers,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    let parsed: unknown = res.data;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        // leave string
      }
    }
    return { ok: res.status >= 200 && res.status < 300, status: res.status, data: parsed };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Auto-detects available models & voices from https://api.breeze.blue/v1 (or any compatible endpoint)
 * using xi-api-key + Bearer auth headers.
 */
export async function detectBreezeModelsAndVoices(
  apiUrl: string,
  apiKey: string,
  protocol: TtsApiProtocol = 'breeze'
): Promise<{
  models: DetectedBreezeModel[];
  voices: BreezeVoice[];
  error?: string;
}> {
  const baseUrl = normalizeBreezeBaseUrl(apiUrl);
  const key = apiKey.trim();
  if (!key) {
    return { models: [], voices: [], error: '请先填写 API Key' };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${key}`,
  };
  if (protocol === 'breeze') {
    headers['xi-api-key'] = key;
  }

  let models: DetectedBreezeModel[] = [];
  let voices: BreezeVoice[] = [];
  let errMsg: string | undefined;

  // 1. Fetch GET /models (Breeze, OpenAI-compatible, SiliconFlow, DashScope)
  try {
    const mRes = await nativeOrFetchJson(`${baseUrl}/models`, headers, 15000);
    if (mRes.ok) {
      const payload = mRes.data;
      const list = Array.isArray(payload)
        ? payload
        : payload && typeof payload === 'object'
        ? ((payload as Record<string, unknown>).models ||
            (payload as Record<string, unknown>).data ||
            []) as unknown[]
        : [];
      const seen = new Set<string>();
      for (const item of list) {
        if (typeof item === 'string' && item.trim() && !seen.has(item.trim())) {
          seen.add(item.trim());
          models.push({ id: item.trim(), name: item.trim() });
        } else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const id = String(rec.model_id || rec.id || rec.model || '').trim();
          const name = String(rec.name || id).trim();
          if (id && !seen.has(id)) {
            seen.add(id);
            models.push({ id, name });
          }
        }
      }
      // Prioritize TTS / Speech / Audio models at the top
      models.sort((a, b) => {
        const score = (id: string) =>
          /breeze|cosyvoice|indextts|qwen.*tts|gpt-4o.*tts|^tts-/i.test(id)
            ? 0
            : /tts|speech|audio|voice|kokoro|fish/i.test(id)
            ? 1
            : 2;
        return score(a.id) - score(b.id) || a.id.localeCompare(b.id);
      });
      // For huge aggregators (SiliconFlow / OneAPI), keep TTS models first and cap list at 40
      const ttsOnly = models.filter((m) =>
        /breeze|tts|speech|audio|voice|cosyvoice|kokoro|fish|moss/i.test(m.id)
      );
      if (ttsOnly.length > 0 && models.length > 25) {
        models = ttsOnly.slice(0, 40);
      } else {
        models = models.slice(0, 40);
      }
    } else if (mRes.status === 401 || mRes.status === 403) {
      errMsg = `API Key 鉴权失败 (${mRes.status})，请检查 Key 是否正确`;
    } else {
      errMsg = `模型检测返回状态码 ${mRes.status}`;
    }
  } catch (err) {
    errMsg = `模型检测网络异常：${err instanceof Error ? err.message : '连接失败'}`;
  }

  // 2. Fetch remote voices if supported (Breeze /voices OR SiliconFlow /audio/voice/list)
  const voiceEndpoint =
    protocol === 'siliconflow' ? `${baseUrl}/audio/voice/list` : `${baseUrl}/voices`;
  if (protocol === 'breeze' || protocol === 'siliconflow') {
    try {
      const vRes = await nativeOrFetchJson(voiceEndpoint, headers, 15000);
      if (vRes.ok) {
        const payload = vRes.data;
        const list = Array.isArray(payload)
          ? payload
          : payload && typeof payload === 'object'
          ? ((payload as Record<string, unknown>).voices ||
              (payload as Record<string, unknown>).result ||
              (payload as Record<string, unknown>).data ||
              []) as unknown[]
          : [];
        const seenVoices = new Set<string>();
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Record<string, unknown>;
          const voiceCode = String(rec.voice_id || rec.uri || rec.id || '').trim();
          if (!voiceCode || seenVoices.has(voiceCode)) continue;
          seenVoices.add(voiceCode);
          const name = String(rec.customName || rec.name || voiceCode).trim();
          const labels = rec.labels as Record<string, unknown> | undefined;
          const style = String(
            labels?.accent ||
              labels?.style ||
              labels?.use_case ||
              rec.category ||
              (protocol === 'siliconflow' ? '硅基音色' : 'Breeze音色')
          ).slice(0, 10);
          voices.push({
            id: `v_${protocol}_${voiceCode}`,
            name,
            voiceCode,
            style,
            isCustom: false,
          });
        }
      }
    } catch {
      // Voices listing is optional; keep existing voices if unsupported
    }
  }

  if (models.length === 0 && !errMsg) {
    const preset = getTtsProviderPreset(protocol);
    errMsg = `接口未返回模型列表，可手动输入 ${preset.defaultModel || '模型名'}`;
  }

  return { models, voices, error: models.length > 0 ? undefined : errMsg };
}

function base64ToBlob(b64: string, mime = 'audio/mpeg'): Blob {
  const clean = b64.replace(/^data:audio\/[^;]+;base64,/, '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function hexToBlob(hexStr: string, mime = 'audio/mpeg'): Blob {
  const clean = hexStr.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  const len = Math.floor(clean.length / 2);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return new Blob([bytes], { type: mime });
}

function decodeAudioString(raw: string, mime = 'audio/mpeg'): Blob {
  const trimmed = raw.trim();
  // MiniMax t2a_v2 returns pure hexadecimal audio strings by default
  if (trimmed.length >= 64 && /^[0-9a-fA-F]+$/.test(trimmed) && trimmed.length % 2 === 0) {
    return hexToBlob(trimmed, mime);
  }
  return base64ToBlob(trimmed, mime);
}

function extractAudioFromJsonPayload(
  json: Record<string, unknown>
): { encoded?: string; url?: string } {
  const dataObj =
    json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : null;
  const outputObj =
    json.output && typeof json.output === 'object'
      ? (json.output as Record<string, unknown>)
      : null;
  const outputAudio =
    outputObj?.audio && typeof outputObj.audio === 'object'
      ? (outputObj.audio as Record<string, unknown>)
      : null;

  const encoded =
    (typeof json.audio_base64 === 'string' && json.audio_base64) ||
    (typeof json.audio === 'string' && json.audio) ||
    (typeof dataObj?.audio === 'string' && dataObj.audio) ||
    (typeof dataObj?.audio_base64 === 'string' && dataObj.audio_base64) ||
    (typeof outputAudio?.data === 'string' && outputAudio.data) ||
    (typeof json.data === 'string' && json.data.length > 64 ? json.data : undefined) ||
    undefined;

  const url =
    (typeof json.audio_url === 'string' && json.audio_url) ||
    (typeof json.url === 'string' && json.url) ||
    (typeof dataObj?.audio_url === 'string' && dataObj.audio_url) ||
    (typeof dataObj?.url === 'string' && dataObj.url) ||
    (typeof outputAudio?.url === 'string' && outputAudio.url) ||
    undefined;

  return { encoded, url };
}

function stripBreezeCueTags(text: string): string {
  return text
    .replace(/\[(笑|轻笑|叹气|轻叹|咳嗽|清嗓子|低语)\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function fillTemplatePlaceholders(
  template: string,
  vars: Record<string, string | number>,
  encodeForUrl = false
): string {
  return template.replace(/\{\{\s*(text|voice|model|speed|instruction)\s*\}\}/gi, (_, k: string) => {
    const val = String(vars[k.toLowerCase()] ?? '');
    if (encodeForUrl) return encodeURIComponent(val);
    // Escape safely for JSON string embedding
    return JSON.stringify(val).slice(1, -1);
  });
}

async function sendHttpForAudioBlob(
  method: 'GET' | 'POST',
  endpoint: string,
  headers: Record<string, string>,
  payload?: unknown
): Promise<Blob> {
  if (Capacitor.isNativePlatform()) {
    const nativeRes =
      method === 'GET'
        ? await CapacitorHttp.get({
            url: endpoint,
            headers,
            responseType: 'blob',
            connectTimeout: 15000,
            readTimeout: 35000,
          })
        : await CapacitorHttp.post({
            url: endpoint,
            headers,
            data: payload,
            responseType: 'blob',
            connectTimeout: 15000,
            readTimeout: 35000,
          });
    if (nativeRes.status < 200 || nativeRes.status >= 300) {
      let detail = '';
      try {
        if (typeof nativeRes.data === 'string' && nativeRes.data.length > 0) {
          const decoded = nativeRes.data.trim().startsWith('{')
            ? nativeRes.data
            : atob(nativeRes.data);
          detail = decoded.slice(0, 120);
        }
      } catch {
        // ignore decode errors
      }
      throw new Error(`HTTP ${nativeRes.status}${detail ? ` ${detail}` : ''}`);
    }
    const contentType = String(
      nativeRes.headers['content-type'] || nativeRes.headers['Content-Type'] || ''
    );
    if (contentType.includes('application/json')) {
      let json: Record<string, unknown> = {};
      if (typeof nativeRes.data === 'string') {
        const rawStr = nativeRes.data.trim().startsWith('{')
          ? nativeRes.data
          : atob(nativeRes.data);
        json = JSON.parse(rawStr);
      } else if (nativeRes.data && typeof nativeRes.data === 'object') {
        json = nativeRes.data as Record<string, unknown>;
      }
      const { encoded, url } = extractAudioFromJsonPayload(json);
      if (encoded) return decodeAudioString(encoded, 'audio/mpeg');
      if (url) {
        const audioRes = await CapacitorHttp.get({ url, responseType: 'blob' });
        return base64ToBlob(String(audioRes.data || ''), 'audio/mpeg');
      }
      const baseResp = json.base_resp as Record<string, unknown> | undefined;
      const errHint =
        baseResp?.status_msg ||
        (json.error as Record<string, unknown> | undefined)?.message ||
        json.message ||
        '接口返回 JSON 中无音频数据';
      throw new Error(String(errHint).slice(0, 120));
    }
    if (typeof nativeRes.data === 'string' && nativeRes.data.length > 32) {
      return base64ToBlob(
        nativeRes.data,
        contentType.includes('audio/') ? contentType : 'audio/mpeg'
      );
    }
    throw new Error('返回音频数据为空');
  }

  const res = await fetch(endpoint, {
    method,
    headers,
    body: method === 'POST' ? (typeof payload === 'string' ? payload : JSON.stringify(payload)) : undefined,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${errBody ? ` ${errBody.slice(0, 120)}` : ''}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = (await res.json()) as Record<string, unknown>;
    const { encoded, url } = extractAudioFromJsonPayload(json);
    if (encoded) return decodeAudioString(encoded, 'audio/mpeg');
    if (url) {
      const audioRes = await fetch(url);
      return await audioRes.blob();
    }
    const baseResp = json.base_resp as Record<string, unknown> | undefined;
    const errHint =
      baseResp?.status_msg ||
      (json.error as Record<string, unknown> | undefined)?.message ||
      json.message ||
      '返回格式未包含音频数据';
    throw new Error(String(errHint).slice(0, 120));
  }

  return await res.blob();
}

async function fetchExternalTtsBlob(
  text: string,
  config: TtsConfig,
  voice: BreezeVoice,
  tone: SmartToneResult
): Promise<Blob> {
  const protocol = resolveTtsProtocol(config);
  const preset = getTtsProviderPreset(protocol);
  const key = config.apiKey.trim();
  const rawUrl = (config.apiUrl || preset.defaultUrl).trim();
  const targetVoiceCode = voice.voiceCode.trim();
  const modelName = (config.model || preset.defaultModel).trim();
  const cleanText = stripBreezeCueTags(text);

  // 1. Custom HTTP Template Protocol (supports GPT-SoVITS, Volcengine, Azure, self-hosted FastAPI, etc.)
  if (protocol === 'custom') {
    if (!rawUrl) throw new Error('请先填写自定义 TTS 接口地址');
    const vars = {
      text: cleanText,
      voice: targetVoiceCode,
      model: modelName,
      speed: 1.0,
      instruction: tone.instruction || '',
    };
    const finalUrl = fillTemplatePlaceholders(rawUrl, vars, true);
    const headers: Record<string, string> = {
      Accept: 'audio/mpeg, audio/wav, audio/*, application/json',
    };
    if (key) headers['Authorization'] = `Bearer ${key}`;
    if (config.customHeadersJson?.trim()) {
      try {
        const parsed = JSON.parse(config.customHeadersJson.trim()) as Record<string, string>;
        Object.entries(parsed).forEach(([k, v]) => {
          if (k && v != null) headers[k] = String(v);
        });
      } catch {
        throw new Error('自定义请求头 JSON 格式有误');
      }
    }
    const bodyTmpl = (config.customBodyTemplate || '').trim();
    if (!bodyTmpl && /\{\{\s*text\s*\}\}/i.test(rawUrl)) {
      return await sendHttpForAudioBlob('GET', finalUrl, headers);
    }
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    let payload: unknown;
    if (bodyTmpl) {
      const filled = fillTemplatePlaceholders(bodyTmpl, vars, false);
      try {
        payload = JSON.parse(filled);
      } catch {
        throw new Error('自定义 Body 模板 JSON 格式有误');
      }
    } else {
      payload = {
        model: modelName || 'default',
        input: cleanText,
        text: cleanText,
        voice: targetVoiceCode,
        speed: 1.0,
        response_format: 'mp3',
      };
    }
    return await sendHttpForAudioBlob('POST', finalUrl, headers, payload);
  }

  // 2. Fish Audio Protocol (POST /v1/tts)
  if (protocol === 'fish') {
    const cleanBase = rawUrl.replace(/\/+$/, '');
    const endpoint = /\/tts$/i.test(cleanBase) ? cleanBase : `${cleanBase}/tts`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg, audio/*, application/json',
      Authorization: `Bearer ${key}`,
      model: modelName || 's1',
    };
    const payload: Record<string, unknown> = {
      text: cleanText,
      format: 'mp3',
      mp3_bitrate: 128,
    };
    if (targetVoiceCode) {
      payload.reference_id = targetVoiceCode;
    }
    return await sendHttpForAudioBlob('POST', endpoint, headers, payload);
  }

  // 3. MiniMax T2A v2 Protocol (POST /v1/t2a_v2, hex audio in JSON)
  if (protocol === 'minimax') {
    let endpoint = rawUrl.replace(/\/+$/, '');
    if (!/t2a_v2/i.test(endpoint)) {
      endpoint = `${endpoint}/t2a_v2`;
    }
    if (config.groupId?.trim() && !/GroupId=/i.test(endpoint)) {
      endpoint += `${endpoint.includes('?') ? '&' : '?'}GroupId=${encodeURIComponent(config.groupId.trim())}`;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, audio/*',
      Authorization: `Bearer ${key}`,
    };
    const payload = {
      model: modelName || 'speech-02-hd',
      text: cleanText,
      stream: false,
      voice_setting: {
        voice_id: targetVoiceCode || 'female-shaonv',
        speed: 1.0,
        vol: 1.0,
        pitch: 0,
      },
      audio_setting: {
        sample_rate: 32000,
        bitrate: 128000,
        format: 'mp3',
        channel: 1,
      },
    };
    return await sendHttpForAudioBlob('POST', endpoint, headers, payload);
  }

  // 4. DashScope Native Multimodal Generation (if user explicitly enters dashscope multimodal-generation URL)
  if (protocol === 'dashscope' && /multimodal-generation/i.test(rawUrl)) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${key}`,
    };
    const payload = {
      model: modelName || 'qwen-tts',
      input: {
        text: cleanText,
        voice: targetVoiceCode || 'Cherry',
      },
    };
    return await sendHttpForAudioBlob('POST', rawUrl, headers, payload);
  }

  // 5. OpenAI-Compatible / SiliconFlow / DashScope-Compatible / BreezeBlue
  const useOpenAi =
    protocol === 'openai' ||
    protocol === 'siliconflow' ||
    protocol === 'dashscope' ||
    isOpenAiSpeechUrl(rawUrl);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'audio/mpeg, audio/*, application/json',
  };
  if (key) {
    headers['Authorization'] = `Bearer ${key}`;
    if (protocol === 'breeze') {
      headers['xi-api-key'] = key;
    }
  }

  const requestWithProtocol = async (mode: 'eleven' | 'openai'): Promise<Blob> => {
    const baseUrl = normalizeBreezeBaseUrl(rawUrl);
    const preparedText = mode === 'openai' ? cleanText : text;
    if (mode === 'openai') {
      const endpoint = isOpenAiSpeechUrl(rawUrl) ? rawUrl : `${baseUrl}/audio/speech`;
      const payload: Record<string, unknown> = {
        model: modelName || 'tts-1',
        input: preparedText,
        voice: targetVoiceCode,
        speed: 1.0,
        response_format: 'mp3',
      };
      if (tone.instruction && protocol !== 'siliconflow') {
        payload.instructions = tone.instruction;
      }
      return await sendHttpForAudioBlob('POST', endpoint, headers, payload);
    }

    const endpoint = `${baseUrl}/text-to-speech/${encodeURIComponent(targetVoiceCode)}?output_format=mp3`;
    const payload = {
      text: preparedText,
      model_id: modelName || 'breeze-tts-2',
    };
    return await sendHttpForAudioBlob('POST', endpoint, headers, payload);
  };

  if (useOpenAi) {
    return await requestWithProtocol('openai');
  }

  // BreezeBlue default with automatic OpenAI /audio/speech fallback
  const preferOpenAi =
    !targetVoiceCode.startsWith('voc_') &&
    /Neural$|^[a-z]{2}-[A-Z]{2}-|^(alloy|echo|fable|onyx|nova|shimmer|ash|coral|sage)$/i.test(
      targetVoiceCode
    );
  const primary: 'eleven' | 'openai' = preferOpenAi ? 'openai' : 'eleven';
  const secondary: 'eleven' | 'openai' = primary === 'openai' ? 'eleven' : 'openai';

  try {
    return await requestWithProtocol(primary);
  } catch (primaryErr) {
    try {
      return await requestWithProtocol(secondary);
    } catch {
      throw primaryErr;
    }
  }
}

export function sanitizeSpokenText(raw: string): string {
  return raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/g, '')
    .replace(/\[(图片|image|img|图\s*[\d.\-]*)\]/gi, '')
    .replace(
      /[（(]\s*(?:如图|见图|详见图|见下图|见上图|见右图|见左图|图|表|Fig\.?|Figure)\s*[\d一二三四五六七八九十.\-]*\s*(?:所示)?\s*[)）]/gi,
      ''
    )
    .replace(/[\uFFFC]/g, '')
    .trim();
}

// Track in-flight background prefetches so speakCardSentence can await them instead of firing duplicate API calls
const inFlightPrefetches = new Map<string, Promise<Blob | null>>();

function resolveVoiceAndTone(
  rawText: string,
  config: TtsConfig,
  toneOverride?: SmartToneResult
) {
  const text = sanitizeSpokenText(rawText);
  const voice =
    config.voices.find((v) => v.id === config.activeVoiceId) ||
    config.voices[0] || {
      id: 'default',
      name: '默认音色',
      style: '讲师',
      voiceCode: 'breeze-female-lecture',
    };

  const tone: SmartToneResult = toneOverride
    ? toneOverride
    : config.smartTone
    ? detectSmartTone(text)
    : { label: '标准朗读', instruction: '', rateFactor: 1.0, pitch: 1.0 };

  const toneTag = toneOverride
    ? `${tone.label}:${tone.instruction.slice(0, 18)}`
    : config.smartTone
    ? tone.label
    : 'plain';

  const protocol = resolveTtsProtocol(config);
  const voiceKey = `${protocol}:${config.model || ''}:${voice.voiceCode}`;
  const cacheKey = text ? buildAudioCacheKey(text, voiceKey, toneTag) : '';

  return { text, voice, tone, cacheKey };
}

export function computeCardAudioCacheKey(
  rawText: string,
  config: TtsConfig,
  toneOverride?: SmartToneResult
): string {
  return resolveVoiceAndTone(rawText, config, toneOverride).cacheKey;
}

function canUseExternalTts(config: TtsConfig, forceRegenerate?: boolean): boolean {
  const protocol = resolveTtsProtocol(config);
  const hasCredsOrLocalCustom =
    Boolean(config.apiKey.trim()) ||
    (protocol === 'custom' && Boolean(config.apiUrl.trim()));
  return hasCredsOrLocalCustom && (config.provider === 'breeze' || Boolean(forceRegenerate));
}

/**
 * Silently pre-synthesizes and caches the NEXT sentence/segment in IndexedDB while the current one plays.
 * Eliminates dead-air gaps between sentences with zero duplicate quota consumption.
 */
export function prefetchCardSentence(
  rawText: string,
  config: TtsConfig,
  toneOverride?: SmartToneResult
): void {
  if (!canUseExternalTts(config, false)) return;
  const { text, voice, tone, cacheKey } = resolveVoiceAndTone(rawText, config, toneOverride);
  if (!text || !cacheKey || inFlightPrefetches.has(cacheKey)) return;

  const task = (async (): Promise<Blob | null> => {
    try {
      const existing = await getCachedAudio(cacheKey);
      if (existing && existing.blob.size > 0) return existing.blob;
      const blob = await fetchExternalTtsBlob(text, config, voice, tone);
      if (blob && blob.size > 0) {
        await saveCachedAudio(cacheKey, blob, voice.voiceCode, text);
        return blob;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightPrefetches.delete(cacheKey);
    }
  })();

  inFlightPrefetches.set(cacheKey, task);
}

/**
 * Generates (only once!) or replays cached audio for a sentence card.
 * If already cached in IndexedDB for (text + provider + voiceCode), zero TTS API calls are made!
 */
export async function speakCardSentence(
  rawText: string,
  config: TtsConfig,
  options?: {
    forceRegenerate?: boolean;
    toneOverride?: SmartToneResult;
    onStage?: (stage: 'cache' | 'generating' | 'playing' | 'system') => void;
  }
): Promise<SpeakResult> {
  const { text, voice, tone, cacheKey } = resolveVoiceAndTone(
    rawText,
    config,
    options?.toneOverride
  );
  if (!text) {
    return { source: 'system', cacheKey: '', toneLabel: '空白' };
  }

  const effectivePlaybackSpeed = Math.max(
    0.55,
    Math.min(2.0, Number(((config.speed || 1.0) * (tone.rateFactor || 1.0)).toFixed(2)))
  );
  const estDurationMs = Math.max(120000, text.length * 1000);
  const useExternalTts = canUseExternalTts(config, options?.forceRegenerate);

  // 1. Check persistent IndexedDB cache first -> ZERO API calls on replay!
  if (useExternalTts && !options?.forceRegenerate) {
    const cached = await getCachedAudio(cacheKey);
    if (cached && cached.blob.size > 0) {
      options?.onStage?.('cache');
      await playBlob(cached.blob, effectivePlaybackSpeed, estDurationMs);
      return { source: 'cache', cacheKey, toneLabel: tone.label };
    }

    // 1b. If a background prefetch for this exact sentence is already in flight, reuse it!
    const pending = inFlightPrefetches.get(cacheKey);
    if (pending) {
      options?.onStage?.('generating');
      const prefetchedBlob = await pending;
      if (prefetchedBlob && prefetchedBlob.size > 0) {
        options?.onStage?.('playing');
        await playBlob(prefetchedBlob, effectivePlaybackSpeed, estDurationMs);
        return { source: 'breeze', cacheKey, toneLabel: tone.label };
      }
    }
  }

  // 2. If user explicitly clicked "重生成", purge stale cache first and force external API regeneration!
  if (useExternalTts) {
    try {
      if (options?.forceRegenerate) {
        await deleteCachedAudio(cacheKey).catch(() => {});
      }
      options?.onStage?.('generating');
      const blob = await fetchExternalTtsBlob(text, config, voice, tone);
      await saveCachedAudio(cacheKey, blob, voice.voiceCode, text);
      options?.onStage?.('playing');
      await playBlob(blob, effectivePlaybackSpeed, estDurationMs);
      return { source: 'breeze', cacheKey, toneLabel: tone.label };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : '请求失败';
      const providerLabel = getActiveTtsProviderLabel(config);
      // When user explicitly requested "重生成", surface the exact remote error instead of silently playing local TTS!
      if (options?.forceRegenerate) {
        throw new Error(`${providerLabel}(${voice.name})生成失败：${errMsg}`);
      }
      // During continuous study loop, fall back to native Android TTS while reporting the exact reason
      options?.onStage?.('system');
      await speakWithSystemTts(text, config.speed, tone);
      return { source: 'system', cacheKey, toneLabel: tone.label, breezeError: errMsg };
    }
  }

  // 3. Offline Android native TTS (or Web SpeechSynthesis on desktop)
  options?.onStage?.('system');
  await speakWithSystemTts(text, config.speed, tone);
  return { source: 'system', cacheKey, toneLabel: tone.label };
}
