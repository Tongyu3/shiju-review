import { Capacitor, CapacitorHttp } from '@capacitor/core';

/**
 * Normalizes a user-entered OpenAI-compatible URL into a chat/completions endpoint.
 * Handles bare base URLs (e.g. https://api.deepseek.com or https://api.deepseek.com/v1)
 * as well as full .../chat/completions URLs.
 */
export function normalizeChatUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  if (/\/models$/i.test(trimmed)) return trimmed.replace(/\/models$/i, '/chat/completions');
  if (/\/v\d+(?:alpha|beta)?$/i.test(trimmed) || /\/compatible-mode\/v1$/i.test(trimmed)) {
    return `${trimmed}/chat/completions`;
  }
  return `${trimmed}/v1/chat/completions`;
}

/**
 * Derives the OpenAI-compatible /models listing endpoint from any chat or base URL.
 */
export function deriveModelsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/models$/i.test(trimmed)) return trimmed;
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed.replace(/\/chat\/completions$/i, '/models');
  }
  if (/\/v\d+(?:alpha|beta)?$/i.test(trimmed) || /\/compatible-mode\/v1$/i.test(trimmed)) {
    return `${trimmed}/models`;
  }
  return `${trimmed}/v1/models`;
}

function scoreModelPriority(id: string): number {
  const lower = id.toLowerCase();
  // Push non-chat utility models (embeddings, audio, image, moderation) to the bottom
  if (/(embed|whisper|tts|dall-e|moderation|rerank|bge-|text-embedding|flux|sdxl|stable-diffusion|audio|speech)/i.test(lower)) {
    return 1000;
  }
  if (/deepseek-chat|deepseek-v3/i.test(lower)) return 10;
  if (/deepseek-reasoner|deepseek-r1/i.test(lower)) return 15;
  if (/gpt-4o-mini|gpt-4\.1-mini|gpt-4o$/i.test(lower)) return 20;
  if (/qwen.*plus|qwen2\.5-7b|qwen3/i.test(lower)) return 25;
  if (/gemini-2\.5-flash|gemini-2\.0-flash|gemini-.*flash/i.test(lower)) return 28;
  if (/claude-3\.5|claude-3\.7|claude-sonnet/i.test(lower)) return 30;
  if (/chat|instruct|turbo|flash|plus|mini|pro/i.test(lower)) return 50;
  return 100;
}

function extractModelIds(payload: unknown): string[] {
  const ids: string[] = [];
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const list = Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.models)
      ? obj.models
      : Array.isArray(payload)
      ? payload
      : [];
    for (const item of list) {
      if (typeof item === 'string' && item.trim()) {
        ids.push(item.trim());
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const candidate = (rec.id || rec.name || rec.model) as string | undefined;
        if (typeof candidate === 'string' && candidate.trim()) {
          ids.push(candidate.replace(/^models\//, '').trim());
        }
      }
    }
  }
  const unique = Array.from(new Set(ids));
  return unique.sort((a, b) => {
    const diff = scoreModelPriority(a) - scoreModelPriority(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

async function nativeOrFetchJson(
  method: 'GET' | 'POST',
  url: string,
  headers: Record<string, string>,
  body?: unknown,
  timeoutMs = 30000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method,
      url,
      headers,
      data: body,
      connectTimeout: Math.min(timeoutMs, 15000),
      readTimeout: timeoutMs,
    });
    let parsed: unknown = res.data;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        // leave as string
      }
    }
    return { ok: res.status >= 200 && res.status < 300, status: res.status, data: parsed };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw text
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchAvailableModels(
  apiUrl: string,
  apiKey: string
): Promise<{ models: string[]; error?: string }> {
  const modelsUrl = deriveModelsUrl(apiUrl);
  const key = apiKey.trim();
  if (!modelsUrl || !key) {
    return { models: [], error: '请先填写接口地址与 API Key' };
  }

  try {
    const res = await nativeOrFetchJson(
      'GET',
      modelsUrl,
      {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
      undefined,
      15000
    );

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { models: [], error: `API Key 鉴权失败 (${res.status})，请检查密钥是否正确` };
      }
      return { models: [], error: `模型列表接口返回 ${res.status}，可手动输入模型名称` };
    }

    const models = extractModelIds(res.data);
    if (models.length === 0) {
      return { models: [], error: '该接口未返回模型列表，请手动输入模型名称' };
    }
    return { models };
  } catch (err) {
    return {
      models: [],
      error: `自动检测失败：${err instanceof Error ? err.message : '网络连接超时或跨域受限'}`,
    };
  }
}

export async function callLlmChat(
  apiUrl: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs = 45000
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const chatUrl = normalizeChatUrl(apiUrl);
  return nativeOrFetchJson(
    'POST',
    chatUrl,
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body,
    timeoutMs
  );
}

/**
 * Uses the user's configured LLM to identify genuine, complete exam-grade keywords/phrases
 * for Cloze masking (ordered from highest-priority core terms to secondary concepts).
 * Strictly validates that every returned term appears verbatim in the original card sentence.
 */
export async function extractSmartClozeBatch(
  cards: Array<{ id: string; text: string }>,
  apiUrl: string,
  apiKey: string,
  model: string
): Promise<Record<string, string[]>> {
  if (!apiUrl.trim() || !apiKey.trim() || cards.length === 0) return {};

  const numbered = cards.map((c, idx) => `${idx + 1}. [${c.id}] ${c.text}`).join('\n');

  const res = await callLlmChat(
    apiUrl,
    apiKey,
    {
      model: model || 'deepseek-chat',
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content:
            '你是大学专业课考试命题与背诵专家。请为每条复习句提取 3~6 个最需要挖空背诵的【完整核心术语/专有名词/关键考点短语】，按考点重要程度从高到低排序。严格要求：1) 每个词组必须一字不差地原样出现在原句中；2) 必须是语义完整的完整词汇或核心短语，严禁把词语劈成半截；3) 严禁提取“又称、是指、是、的、等、主要、包括、之一”等连接词或虚词。只返回严格 JSON 对象，键为方括号里的 cardId，值为字符串数组，例如：{"card_1":["人内传播","内向传播","自身传播","信息交流活动"]}。不要输出任何解释文字。',
        },
        {
          role: 'user',
          content: numbered,
        },
      ],
    },
    45000
  );

  if (!res.ok) {
    throw new Error(`大模型挖空请求失败 (${res.status})`);
  }

  const data = res.data as { choices?: Array<{ message?: { content?: string } }> };
  const content = data?.choices?.[0]?.message?.content || '';
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('大模型返回格式无法解析');
  }

  const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
  const cardMap = new Map(cards.map((c) => [c.id, c.text]));
  const result: Record<string, string[]> = {};

  for (const [id, rawList] of Object.entries(parsed)) {
    const original = cardMap.get(id);
    if (!original || !Array.isArray(rawList)) continue;
    const validTerms = Array.from(
      new Set(
        rawList
          .map((t) => String(t || '').trim())
          .filter((t) => t.length >= 2 && t.length <= 24 && original.includes(t))
      )
    );
    if (validTerms.length > 0) {
      result[id] = validTerms;
    }
  }

  return result;
}
