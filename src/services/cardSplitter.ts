export const ZH_STOPWORDS = new Set([
  '又称', '称为', '是指', '就是', '即是', '即为', '而是', '不是', '也是', '都是', '属于',
  '包括', '分为', '具有', '拥有', '存在', '进行', '通过', '采用', '利用', '根据', '按照', '基于',
  '以及', '或者', '并且', '而且', '同时', '因此', '所以', '由于', '因为', '但是', '然而', '虽然',
  '如果', '只要', '只有', '不仅', '一方面', '另一方面', '其中', '之一', '一种', '一个',
  '一些', '主要', '基本', '一般', '通常', '往往', '常常', '总是', '必须', '应当', '应该', '需要',
  '可以', '能够', '可能', '容易', '关于', '对于', '针对', '围绕', '沿着', '随着', '作为', '成为',
  '人们', '人类', '个体', '自己', '自身', '我们', '他们', '它们', '这个', '那个', '这些', '那些',
  '这种', '那种', '某种', '各种', '所有', '一切', '任何', '每个', '方面', '过程', '阶段', '程度',
  '作用', '意义', '特点', '特征', '表现', '内容', '形式', '方式', '方法', '问题', '现象', '关系',
  '是在', '是的', '中的', '上的', '下的', '内的', '外的', '之间', '之内', '之外', '以上', '以下',
]);

export const EN_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were', 'been', 'being',
  'have', 'has', 'had', 'not', 'but', 'what', 'when', 'where', 'which', 'who', 'will', 'would',
  'can', 'could', 'should', 'may', 'might', 'must', 'into', 'onto', 'upon', 'about', 'after',
  'before', 'between', 'through', 'during', 'under', 'over', 'such', 'than', 'then', 'there',
  'their', 'they', 'them', 'these', 'those', 'also', 'very', 'more', 'most', 'only', 'just',
]);

export function isEnglishDominant(text: string): boolean {
  return (text.match(/[a-zA-Z]/g)?.length || 0) > text.length * 0.45;
}

export function segmentNaturalWords(text: string, isEnglish?: boolean): string[] {
  const en = isEnglish ?? isEnglishDominant(text);
  if (en) {
    return text.match(/[A-Za-z0-9'-]+|[^A-Za-z0-9'-]+/g) || [text];
  }

  // Use native ICU Chinese word segmenter (Chrome / Android WebView / Safari / iOS / Node 18+)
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

    // Merge short adjacent academic compound nouns (e.g. "人内"+"传播" -> "人内传播")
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

  return (
    text.match(/[\u4e00-\u9fa5]{2,3}|[A-Za-z0-9]+|[^\u4e00-\u9fa5A-Za-z0-9]+|[\u4e00-\u9fa5]/g) || [
      text,
    ]
  );
}

/**
 * Extracts high-value standalone keywords/phrases verbatim from a sentence using local ICU segmentation.
 * Used as an instant offline fallback when a split half ends up without any cloze keywords.
 */
export function extractLocalKeywords(text: string, maxCount = 3): string[] {
  const clean = text.trim();
  if (clean.length < 4 || maxCount <= 0) return [];
  const isEnglish = isEnglishDominant(clean);
  const words = segmentNaturalWords(clean, isEnglish);

  const candidates: Array<{ term: string; score: number; pos: number }> = [];
  const seen = new Set<string>();

  words.forEach((raw, idx) => {
    const term = raw.trim();
    if (!term || seen.has(term)) return;
    if (/^[\s，。；、：！？,.!?;:（）()《》“”"'「」『』\-—·\d]+$/.test(term)) return;

    if (isEnglish) {
      const isAcronym = /^[A-Z]{2,}$/.test(term);
      if ((!isAcronym && term.length < 4) || EN_STOPWORDS.has(term.toLowerCase())) return;
    } else {
      if (term.length < 2 || ZH_STOPWORDS.has(term)) return;
      // Only skip tokens with leading/trailing pure structural particles ("的/了/着/过")
      if (/^[的了着过]|[的了着过]$/.test(term)) return;
    }

    if (!clean.includes(term)) return;
    seen.add(term);

    // Prefer 3-6 char domain terms; gently deprioritize the very first word as a recall cue
    const cuePenalty = idx === 0 && words.length > 3 ? -4 : 0;
    const idealLenBonus = isEnglish
      ? Math.min(10, term.length)
      : term.length >= 3 && term.length <= 6
      ? 12
      : term.length * 3;
    const score = cuePenalty + idealLenBonus;
    candidates.push({ term, score, pos: idx });
  });

  candidates.sort((a, b) => b.score - a.score || a.pos - b.pos);
  return candidates.slice(0, maxCount).map((c) => c.term);
}

export interface SplitCandidate {
  index: number; // split offset in text: part1 = text.slice(0, index), part2 = text.slice(index)
  label: string;
  preview: string;
  priority: number; // higher is more natural
}

/**
 * Finds natural semantic split candidates (newlines, sentence ends, semicolons, list markers, commas)
 * so users can pick their desired split point in 1 tap instead of a random midpoint cut.
 */
export function findSmartSplitPoints(text: string): SplitCandidate[] {
  const len = text.length;
  if (len < 4) return [];

  const minEdge = Math.min(3, Math.floor(len / 3));
  const byIndex = new Map<number, SplitCandidate>();

  const register = (index: number, label: string, priority: number) => {
    if (index < minEdge || index > len - minEdge) return;
    const left = text.slice(0, index).trim();
    const right = text.slice(index).trim();
    if (!left || !right) return;
    const existing = byIndex.get(index);
    if (existing && existing.priority >= priority) return;

    const tail = left.slice(-5);
    const head = right.slice(0, 5);
    byIndex.set(index, {
      index,
      label,
      preview: `${tail} ｜ ${head}`,
      priority,
    });
  };

  // 1. Explicit newlines (highest intent)
  for (let i = 0; i < len; i++) {
    if (text[i] === '\n') {
      register(i + 1, '换行处', 100);
    }
  }

  // 2. Enumerated list markers inside a card: （2） / (2) / ② / 2. / 2、 / 其次 / 第二
  const listMarkerRe =
    /(?:[（(][2-9一二三四五六七八九][)）]|[②③④⑤⑥⑦⑧⑨]|(?:第[二三四五六七八九]|其次|再次|此外|另外|最后|另一方面)[，、：:]?)/g;
  let match: RegExpExecArray | null;
  while ((match = listMarkerRe.exec(text)) !== null) {
    if (match.index >= minEdge) {
      register(match.index, `「${match[0].slice(0, 4)}」前`, 92);
    }
  }

  // 2b. Numeric list markers like "2. " or "2、" preceded by boundary/punctuation (never decimal like 3.14)
  const numMarkerRe = /(?:^|[\s，。；;：:,])([2-9][.、])(?!\d)/g;
  let numMatch: RegExpExecArray | null;
  while ((numMatch = numMarkerRe.exec(text)) !== null) {
    const marker = numMatch[1];
    const markerStart = numMatch.index + numMatch[0].length - marker.length;
    if (markerStart >= minEdge) {
      register(markerStart, `「${marker}」前`, 92);
    }
  }

  // 3. Sentence-ending punctuation
  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if ('。！？!?'.includes(ch)) {
      // Keep closing quotes/brackets with the left half
      let cut = i + 1;
      while (cut < len && '”’」』）)'.includes(text[cut])) cut++;
      register(cut, `「${ch}」后`, 88);
    } else if ('；;'.includes(ch)) {
      register(i + 1, `「${ch}」后`, 80);
    } else if ('：:'.includes(ch)) {
      register(i + 1, `「${ch}」后`, 68);
    } else if ('，,'.includes(ch)) {
      register(i + 1, `「${ch}」后`, 56);
    } else if (ch === '、') {
      // Do NOT suggest splitting right AFTER a list-item number like "1、" / "2、" / "一、"
      const prevCh = i > 0 ? text[i - 1] : '';
      const beforePrev = i > 1 ? text[i - 2] : '';
      const isListNumPunct =
        /[0-9一二三四五六七八九十]/.test(prevCh) &&
        (i === 1 || /[\s，。；;：:,（(]/.test(beforePrev));
      if (!isListNumPunct) {
        register(i + 1, '「、」后', 40);
      }
    }
  }

  return Array.from(byIndex.values()).sort((a, b) => a.index - b.index);
}

/**
 * Picks the best initial split position (natural boundary closest to balanced midpoint),
 * avoiding slicing through any existing cloze keyword when possible.
 */
export function pickDefaultSplitIndex(text: string, existingClozeTerms: string[] = []): number {
  const len = text.length;
  if (len < 2) return 0;
  const mid = Math.floor(len / 2);
  const candidates = findSmartSplitPoints(text);

  if (candidates.length > 0) {
    const scored = candidates.map((c) => {
      const distRatio = Math.abs(c.index - mid) / len;
      const crossesKeyword = findSplitKeywordConflict(text, c.index, existingClozeTerms) !== null;
      const score = c.priority - distRatio * 65 - (crossesKeyword ? 45 : 0);
      return { c, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].c.index;
  }

  // Fallback: snap away from any existing cloze keyword if midpoint slices it
  const conflict = findSplitKeywordConflict(text, mid, existingClozeTerms);
  if (conflict) {
    if (conflict.start >= 2 && text.slice(0, conflict.start).trim().length > 0) {
      return conflict.start;
    }
    if (conflict.end <= len - 2 && text.slice(conflict.end).trim().length > 0) {
      return conflict.end;
    }
  }
  // Ensure midpoint yields non-empty trimmed halves even if text has leading/trailing spaces
  const trimmedStart = text.length - text.trimStart().length;
  const trimmedEnd = text.trimEnd().length;
  if (trimmedEnd - trimmedStart >= 2) {
    return Math.max(trimmedStart + 1, Math.min(trimmedEnd - 1, mid));
  }
  return mid;
}

export interface SplitKeywordConflict {
  term: string;
  start: number;
  end: number;
}

/**
 * Detects whether a proposed split index slices right through the middle of an existing cloze keyword.
 */
export function findSplitKeywordConflict(
  text: string,
  splitIndex: number,
  clozeTerms: string[]
): SplitKeywordConflict | null {
  for (const term of clozeTerms) {
    if (!term || term.length < 2) continue;
    let from = 0;
    while (from < text.length) {
      const idx = text.indexOf(term, from);
      if (idx < 0) break;
      const end = idx + term.length;
      if (splitIndex > idx && splitIndex < end) {
        return { term, start: idx, end };
      }
      from = idx + 1;
    }
  }
  return null;
}

export interface SplitClozeAllocation {
  part1Terms: string[];
  part2Terms: string[];
  part1AutoFilled: boolean;
  part2AutoFilled: boolean;
  droppedTerms: string[];
}

/**
 * Allocates existing cloze terms accurately to both split halves and automatically extracts
 * local keywords for any half that ends up without cloze terms (so the user never has to re-add from scratch).
 */
export function distributeClozeTermsForSplit(
  originalTerms: string[],
  part1: string,
  part2: string,
  options?: { autoFillMissing?: boolean; minKeywordsPerHalf?: number }
): SplitClozeAllocation {
  const autoFill = options?.autoFillMissing ?? true;
  const maxAuto = options?.minKeywordsPerHalf ?? 3;

  const cleanOriginal = Array.from(
    new Set(originalTerms.map((t) => t.trim()).filter(Boolean))
  );

  const part1Terms: string[] = [];
  const part2Terms: string[] = [];
  const droppedTerms: string[] = [];

  for (const term of cleanOriginal) {
    const in1 = part1.includes(term);
    const in2 = part2.includes(term);
    if (in1) part1Terms.push(term);
    if (in2) part2Terms.push(term);
    if (!in1 && !in2) {
      droppedTerms.push(term);
    }
  }

  let part1AutoFilled = false;
  let part2AutoFilled = false;

  if (autoFill && part1Terms.length === 0 && part1.trim().length >= 4) {
    const auto1 = extractLocalKeywords(part1, maxAuto);
    if (auto1.length > 0) {
      part1Terms.push(...auto1);
      part1AutoFilled = true;
    }
  }

  if (autoFill && part2Terms.length === 0 && part2.trim().length >= 4) {
    const auto2 = extractLocalKeywords(part2, maxAuto);
    if (auto2.length > 0) {
      part2Terms.push(...auto2);
      part2AutoFilled = true;
    }
  }

  return {
    part1Terms,
    part2Terms,
    part1AutoFilled,
    part2AutoFilled,
    droppedTerms,
  };
}

/**
 * Splits text into clickable visual segments (preserving exact character offsets)
 * for the interactive tap-to-split UI.
 */
export function buildClickableSplitTokens(
  text: string
): Array<{ text: string; start: number; end: number; isPunct: boolean }> {
  const words = segmentNaturalWords(text);
  const result: Array<{ text: string; start: number; end: number; isPunct: boolean }> = [];
  let cursor = 0;
  for (const w of words) {
    const start = cursor;
    const end = cursor + w.length;
    const isPunct = /^[\s，。；、：！？,.!?;:（）()《》“”"'「」『』\-—·]+$/.test(w);
    result.push({ text: w, start, end, isPunct });
    cursor = end;
  }
  return result;
}
