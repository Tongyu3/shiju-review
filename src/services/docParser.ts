import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AiExtractConfig, ExtractedChapter, ExtractedSentence, ImportedDocument } from '../types';
import { callLlmChat } from './llmService';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface RawBlock {
  text: string;
  pageHint: string;
  headingHint?: string;
}

export type ParseProgressCallback = (stage: string, progress: number) => void;

export interface ParseDocumentResult {
  doc: ImportedDocument;
  aiNotice?: string;
}

const CHAPTER_REGEX =
  /^(第[一二三四五六七八九十百\d]+[章节讲单元篇课节][\s：:.、-]*.*|(?:Chapter|Unit|Lesson|Part|Section|Lecture|Topic)\s*\d+[\s：:.、-]*.*|#{1,3}\s+.+|[一二三四五六七八九十]+[、.．]\s*.{2,28}|专题[一二三四五六七八九十\d]+[\s：:.、-]*.*)$/i;

// Subheadings / structural titles / slide chrome that should NEVER become memorization cards
const HEADING_ONLY_REGEX =
  /^(\d+(\.\d+)+\s*[^，。；！？!?]{1,30}|[（(]?[一二三四五六七八九十\d]+[）)、.．]\s*[^，。；！？!?]{2,22}|(目录|前言|绪论|引言|小结|总结|复习提纲|思考题|课后习题|练习题|参考文献|学习目标|教学目标|本章要点|重点回顾|知识框架|思维导图|致谢|谢谢观看|谢谢聆听|Thanks|Thank\s+You|Contents|Outline|Summary|References|Overview|Q\s*&\s*A)[\s：:]*)$/i;

// Aggressive Figure / Diagram / Table caption detector (since images are NOT shown, captions & diagram labels are skipped)
const FIGURE_PREFIX_REGEX =
  /^(?:(?:附|插|示|例|总|分|主|子)?图\s*(?:[\d一二三四五六七八九十]+(?:[.\-—_]\d+)*|[解示注表例说]\s*[：:\d]?)[\s：:.、\-—]*|表\s*[\d一二三四五六七八九十]+(?:[.\-—_]\d+)*[\s：:.、\-—]*|(?:示意图|结构图|流程图|原理图|曲线图|柱状图|饼状图|对比图|分布图|关系图|架构图|模型图|思维导图|概念图|坐标图|剖面图|电路图|光路图|受力图)[\s：:.、\-—]*|(?:Fig\.?|Figure|Image|Photo|Diagram|Chart|Graph|Plot|Scheme|Table|Tab\.?|Illustration|Caption)\s*[\dA-Za-z.\-]*[\s:：.\-—]|(?:注|说明)[：:]\s*(?:如?上图|如?下图|左图|右图|本图|图中|图示|图\s*\d)|(?:见下图|见上图|见右图|见左图|如图所示|如下图所示|如上图所示|详见附图|详见图|如图\s*\d))/i;

const FIGURE_SUFFIX_REGEX =
  /(?:示意图|结构图|流程图|原理图|曲线图|柱状图|饼状图|对比图|分布图|关系图|架构图|模型图|思维导图|概念图|坐标图|剖面图|电路图|光路图|受力图|图解|图示)[）)。.]?$/;

const FIGURE_PHRASE_ONLY_REGEX =
  /(?:如图\s*[\d一二三四五六七八九十.\-]*\s*所示|见[上下左右]图|图\s*[\d]+(?:[.\-]\d+)+|图解[：:]|图示[：:]|图注[：:]|图中[甲乙丙丁ABCD\d]+(?:表示|代表|所示|为)|阴影部分(?:表示|代表)|横坐标(?:表示|为)|纵坐标(?:表示|为)|箭头(?:表示|指向))/i;

const KEYPOINT_PATTERNS: Array<{ re: RegExp; tag: string }> = [
  { re: /(是指|定义|概念|本质是|意味着|称为|is defined as|refers to)/i, tag: '核心定义' },
  { re: /(必须|应当|要求我们|启示|方法论|途径|对策|should|ought to)/i, tag: '方法论' },
  { re: /(原则|特征|特点|意义|作用|原因|包括|分为|构成要件|唯一标准|根本)/i, tag: '高频考点' },
  { re: /(定律|规律|定理|条文|规定|无效|撤销|责任)/i, tag: '核心条文' },
  { re: /(universally acknowledged|play a .* role|not only|perspective|conclusion|first and foremost)/i, tag: '高分句型' },
];

function detectTag(sentence: string): { isKeyPoint: boolean; tag: string } {
  for (const rule of KEYPOINT_PATTERNS) {
    if (rule.re.test(sentence)) {
      return { isKeyPoint: true, tag: rule.tag };
    }
  }
  const hasStrongLength = sentence.length >= 14 && sentence.length <= 140;
  return { isKeyPoint: hasStrongLength, tag: '重点句' };
}

function makeShortChapterTitle(fullTitle: string, index: number): string {
  const cnMatch = fullTitle.match(/第([一二三四五六七八九十百\d]+)[章节讲单元篇课]/);
  if (cnMatch) return `第${cnMatch[1]}章`;
  const topicMatch = fullTitle.match(/专题([一二三四五六七八九十\d]+)/);
  if (topicMatch) return `专题${topicMatch[1]}`;
  const unitMatch = fullTitle.match(/(Unit|Chapter|Lesson|Part|Lecture|Topic)\s*(\d+)/i);
  if (unitMatch) return `${unitMatch[1]} ${unitMatch[2]}`;
  const cleaned = fullTitle.replace(/^#+\s*/, '').trim();
  if (cleaned.length <= 6) return cleaned;
  return `第${index + 1}章`;
}

/**
 * Strips any image syntax, base64 image payloads, picture placeholders, inline figure refs,
 * LaTeX display equations, or image file references to guarantee 100% pure memorizable text.
 */
function sanitizePureText(input: string): string {
  return input
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // Markdown images ![alt](url)
    .replace(/<img\b[^>]*>/gi, '') // HTML <img> tags
    .replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/g, '') // Inline base64 images
    .replace(/\[(图片|image|img|图\s*[\d.\-]*|公式|formula)\]/gi, '') // Common placeholders
    .replace(/\$\$[\s\S]*?\$\$/g, '') // Block LaTeX $$...$$
    .replace(/\\\[[\s\S]*?\\\]/g, '') // Block LaTeX \[...\]
    .replace(/\\(?:frac|sum|int|sqrt|lim|begin|end|left|right|alpha|beta|gamma|delta|theta|lambda|sigma|omega|cdot|times|leq|geq|neq|approx|infty)\b[^，。；！？\n]*/g, '')
    .replace(/[（(]\s*(?:如图|见图|详见图|见下图|见上图|见右图|见左图|图|表|Fig\.?|Figure|Table|Diagram)\s*[\d一二三四五六七八九十.\-]*\s*(?:所示)?\s*[)）]/gi, '')
    .replace(/\b[\w-]+\.(png|jpe?g|gif|webp|bmp|svg)\b/gi, '') // Standalone image filenames
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFC\uFFFD]/g, '') // Control chars & replacement chars
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Detects diagram captions, figure callouts, and arrow-only flowcharts that should NOT be read or memorized.
 */
function isFigureOrDiagramNoise(line: string): boolean {
  const s = line.trim();
  if (!s) return true;
  if (FIGURE_PREFIX_REGEX.test(s)) return true;
  if (s.length <= 45 && FIGURE_SUFFIX_REGEX.test(s)) return true;
  if (s.length <= 60 && FIGURE_PHRASE_ONLY_REGEX.test(s)) return true;
  // Flowchart / diagram arrow chains like "输入 → 编码器 → 注意力 → 输出"
  const arrowCount = (s.match(/[→←↑↓↔⇒⇐⇔]|-->|<--|->|<-/g) || []).length;
  if (arrowCount >= 2 && s.length < 70) return true;
  // Page numbers / headers / footers like "第 12 页", "- 5 -", "Page 3 of 20", "12 / 45"
  if (/^(?:第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?|Page\s*\d+(?:\s*(?:of|\/)\s*\d+)?|[-—–]\s*\d+\s*[-—–]|\d+\s*\/\s*\d+|\d{1,4})$/i.test(s)) {
    return true;
  }
  return false;
}

/**
 * Detects standalone mathematical / physics / chemical formulas and PDF math-font garbage
 * so unwanted formulas are excluded from spoken recitation cards.
 */
function isFormulaOrMathNoise(line: string): boolean {
  const s = line.trim();
  if (!s) return true;

  // Contains unmistakable math operators/symbols (integrals, summations, calculus, logic, Greek math)
  const hardMathSymbols = (
    s.match(/[∑∫∮∬∂∇√∞≈≠≤≥≡≢∝±∓×÷∈∉⊂⊃⊆⊇∪∩∀∃⊥∥∠△∏∧∨¬⊕⊗αβγδεζηθικλμνξπρστφχψωΓΔΘΛΞΠΣΦΨΩ]/g) ||
    []
  ).length;

  // Contains LaTeX commands or equation numbering like "(1.2)" / "(3)" at line end with "="
  if (/\\(?:frac|sum|int|sqrt|lim|partial|nabla|infty|begin|matrix|vec|hat|bar|dot)\b/.test(s)) {
    return true;
  }

  // Count natural language characters (Chinese + multi-letter English words)
  const cjkChars = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const engWords = (s.match(/\b[a-zA-Z]{3,}\b/g) || []).length;
  const proseUnits = cjkChars + engWords * 2;

  // Pure or heavily symbolic formula line (e.g., "∫_0^1 f(x)dx = F(1) - F(0)", "ΔG = ΔH - TΔS")
  if (hardMathSymbols >= 2 && proseUnits < 10) return true;
  if (hardMathSymbols >= 4 && hardMathSymbols / Math.max(1, s.length) > 0.08) return true;

  // Equation pattern with '=' (e.g. "y = ax + b", "P(A|B) = P(AB)/P(B)", "F = ma", "E = mc^2", "H2O + CO2 = H2CO3")
  const hasEquals = /[=＝≈≠≤≥<>]/.test(s);
  const mathOps = (s.match(/[=＝+\-*/^_<>≈≠≤≥()[\]{}|]/g) || []).length;
  const digitsAndSingleVars = (s.match(/(?:\b[a-zA-Z]\b|\d+)/g) || []).length;

  if (hasEquals) {
    // Mostly math/variables/numbers with very little real prose explanation
    if (proseUnits < 8) return true;
    if ((mathOps + hardMathSymbols) >= 4 && proseUnits < 16) return true;
    // Chemical / physics equation with arrows or subscripts
    if (/\b[A-Z][a-z]?\d*\s*\+\s*[A-Z][a-z]?\d*/.test(s) && proseUnits < 14) return true;
  }

  // Function/expression fragments without '=' like "f(x, y) + g(x)", "lim (x->0) sin(x)/x", "dx/dt", "a_1 + a_2 + ... + a_n"
  if (
    /\b(?:lim|sin|cos|tan|cot|sec|csc|log|ln|exp|max|min|arg|det|dim|ker|sup|inf)\s*[(_\[]/i.test(s) &&
    proseUnits < 12
  ) {
    return true;
  }

  // Ratio of math/punctuation/digits/single-letter variables to total non-space characters
  const nonSpaceLen = s.replace(/\s+/g, '').length;
  if (nonSpaceLen > 0) {
    const symbolRatio = (mathOps + hardMathSymbols + digitsAndSingleVars) / nonSpaceLen;
    if (symbolRatio > 0.45 && proseUnits < 12) return true;
    if (proseUnits < 5 && nonSpaceLen < 40 && (mathOps >= 2 || hardMathSymbols >= 1)) return true;
  }

  return false;
}

function isPureTitleOrNoise(line: string): boolean {
  const s = line.trim();
  if (!s) return true;
  if (isFigureOrDiagramNoise(s)) return true;
  if (isFormulaOrMathNoise(s)) return true;
  if (HEADING_ONLY_REGEX.test(s)) return true;
  // Short title-like line without sentence punctuation (e.g. "第二节 矛盾的普遍性")
  if (s.length <= 24 && !/[，。；！？,.!?;:]/.test(s) && !/(是指|包括|等于|决定|统一|产生|属于|具有)/.test(s)) {
    return true;
  }
  return false;
}

/**
 * Splits a block cleanly into individual, bite-sized memorizable sentences.
 * Respects inline bullets ((1), ①, 1.), Chinese/English sentence terminators,
 * and splits overly long run-on chunks into separate cards instead of gluing them together.
 */
function splitParagraphToSentences(text: string): string[] {
  const cleaned = sanitizePureText(text);
  const normalized = cleaned.replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
  if (!normalized || isPureTitleOrNoise(normalized)) return [];

  // 1. Insert line breaks before inline list/bullet items so separate points never merge into one giant card
  const bulletSeparated = normalized
    .replace(/(?<=[^\n])\s*(?=[①②③④⑤⑥⑦⑧⑨⑩])/g, '\n')
    .replace(/(?<=[。！？；;:.!?)\s])\s*(?=[（(](?:[1-9]\d?|[一二三四五六七八九十])[）)])/g, '\n')
    .replace(/(?<=[。！？；;!?])\s*(?=(?:\d{1,2}[、.．]\s*[^\d\s]))/g, '\n')
    .replace(/\s*[•·▪●◆■★☆]\s*/g, '\n');

  const segments = bulletSeparated
    .split(/\n+/)
    .map((seg) => seg.trim())
    .filter(Boolean);

  const results: string[] = [];

  for (const seg of segments) {
    if (isPureTitleOrNoise(seg)) continue;

    // 2. Split on Chinese sentence terminators (。！？；) and English sentence endings (. ! ?)
    // Avoid splitting decimals (3.14) or abbreviations (e.g. / Dr. / Fig.)
    const sentenceParts = seg
      .replace(/([。！？；])/g, '$1\n')
      .replace(/(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|Fig|No|Vol|Eq|vs|etc|e\.g|i\.e))([!?])(?=\s|$)/g, '$1\n')
      .replace(/(?<!\d)(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|Fig|No|Vol|Eq|vs|etc|e\.g|i\.e))\.(?=\s+[A-Z\u4e00-\u9fff])/g, '.\n')
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const rawPart of sentenceParts) {
      const s = sanitizePureText(rawPart)
        .replace(/^[•·▪●◆■★☆\-\s]+/, '')
        .trim();

      if (s.length < 10 || isPureTitleOrNoise(s)) continue;

      // 3. If a single sentence is still huge (>145 chars) without a period, break cleanly at a midpoint comma/colon
      if (s.length > 145) {
        const mid = Math.floor(s.length / 2);
        const slice = s.slice(Math.max(20, mid - 30), Math.min(s.length - 20, mid + 30));
        const breakIdx = slice.search(/[；;：:，,]/);
        if (breakIdx >= 0) {
          const cut = Math.max(20, mid - 30) + breakIdx + 1;
          const left = s.slice(0, cut).trim();
          const right = s.slice(cut).trim();
          if (left.length >= 10 && !isPureTitleOrNoise(left)) results.push(left);
          if (right.length >= 10 && !isPureTitleOrNoise(right)) results.push(right);
          continue;
        }
      }

      results.push(s);
    }
  }

  return results;
}

const yieldToUi = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

async function parsePdf(file: File, onProgress?: ParseProgressCallback): Promise<RawBlock[]> {
  onProgress?.('正在读取 PDF 文件数据...', 8);
  const buffer = await file.arrayBuffer();
  await yieldToUi();

  onProgress?.('正在初始化 PDF 文本解析引擎...', 14);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
    }).promise;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (/password/i.test(msg)) {
      throw new Error('该 PDF 文件受密码保护，请先解除密码后再导入。');
    }
    throw new Error(`PDF 解析失败：${msg || '文件可能已损坏或格式不受支持'}`);
  }

  const totalPages = pdf.numPages;
  const blocks: RawBlock[] = [];

  for (let p = 1; p <= totalPages; p++) {
    const pct = 15 + Math.round((p / Math.max(1, totalPages)) * 48);
    onProgress?.(`正在提取第 ${p} / ${totalPages} 页纯文本（自动跳过图片与公式）...`, pct);

    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;
    let lastHeight = 12;

    for (const item of content.items as Array<{
      str?: string;
      hasEOL?: boolean;
      transform?: number[];
      height?: number;
    }>) {
      const str = item.str ?? '';
      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      const h = typeof item.height === 'number' && item.height > 2 ? item.height : lastHeight;

      // Flush line when Y jumps by more than ~0.75 line height (prevents gluing separate visual lines/bullets!)
      if (lastY !== null && y !== null && Math.abs(y - lastY) > Math.max(6, lastHeight * 0.75)) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
      }

      if (str) {
        // Add space between adjacent English tokens if PDF omitted trailing space
        if (
          currentLine &&
          /[A-Za-z0-9]$/.test(currentLine) &&
          /^[A-Za-z0-9]/.test(str)
        ) {
          currentLine += ' ';
        }
        currentLine += str;
      }

      if (y !== null) {
        lastY = y;
        lastHeight = h;
      }

      if (item.hasEOL) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    // Merge wrapped prose lines within the same paragraph ONLY when the previous line clearly continues mid-sentence,
    // and NEVER merge across headings, bullets, captions, or formulas!
    const mergedLines: string[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      const prev = mergedLines[mergedLines.length - 1];
      const startsNewItem =
        CHAPTER_REGEX.test(line) ||
        HEADING_ONLY_REGEX.test(line) ||
        FIGURE_PREFIX_REGEX.test(line) ||
        /^(?:[①②③④⑤⑥⑦⑧⑨⑩•·▪●◆■★☆\-]|[（(][1-9一二三四五六七八九十][）)]|\d{1,2}[、.．]\s*[^\d])/.test(line);

      const prevEndedSentence = !prev || /[。！？；.!?:：]$/.test(prev);
      const prevWasHeaderOrNoise =
        !prev ||
        CHAPTER_REGEX.test(prev) ||
        isPureTitleOrNoise(prev) ||
        prev.length < 18;

      if (
        prev &&
        !startsNewItem &&
        !prevEndedSentence &&
        !prevWasHeaderOrNoise &&
        !isFormulaOrMathNoise(line) &&
        !isFigureOrDiagramNoise(line) &&
        prev.length + line.length <= 140
      ) {
        const joiner = /[A-Za-z0-9]$/.test(prev) && /^[A-Za-z0-9]/.test(line) ? ' ' : '';
        mergedLines[mergedLines.length - 1] = `${prev}${joiner}${line}`;
      } else {
        mergedLines.push(line);
      }
    }

    for (const line of mergedLines) {
      blocks.push({ text: line, pageHint: `P.${String(p).padStart(2, '0')}` });
    }

    if (p % 2 === 0) await yieldToUi();
  }

  return blocks;
}

async function parseDocx(file: File, onProgress?: ParseProgressCallback): Promise<RawBlock[]> {
  onProgress?.('正在解析 Word 文档纯文本...', 25);
  const buffer = await file.arrayBuffer();
  await yieldToUi();
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  onProgress?.('已读取 Word 段落，准备分章拆句...', 60);
  const lines = result.value
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line, idx) => ({
    text: line,
    pageHint: `段 ${idx + 1}`,
  }));
}

async function parsePptx(file: File, onProgress?: ParseProgressCallback): Promise<RawBlock[]> {
  onProgress?.('正在解包 PPT 课件幻灯片...', 20);
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || '0', 10);
      return na - nb;
    });

  const blocks: RawBlock[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const pct = 22 + Math.round(((i + 1) / Math.max(1, slidePaths.length)) * 40);
    onProgress?.(`正在提取第 ${i + 1} / ${slidePaths.length} 页幻灯片（过滤图片/标题/公式）...`, pct);

    const rawXml = await zip.files[slidePaths[i]].async('string');
    // Strip ALL picture elements (<p:pic>), math XML (<a14:m>/<m:oMath>), graphic blobs, and fallback image blocks
    const textOnlyXml = rawXml
      .replace(/<p:pic\b[^>]*>[\s\S]*?<\/p:pic>/gi, '')
      .replace(/<m:oMath\b[^>]*>[\s\S]*?<\/m:oMath>/gi, '')
      .replace(/<a14:m\b[^>]*>[\s\S]*?<\/a14:m>/gi, '')
      .replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/gi, '')
      .replace(/<a:blip\b[^>]*>[\s\S]*?<\/a:blip>/gi, '');

    const shapes = textOnlyXml.match(/<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/gi) || [];
    for (const spXml of shapes) {
      if (/<p:ph\b[^>]*type="(sldNum|dt|ftr|hdr)"/i.test(spXml)) continue;
      const isSlideTitle = /<p:ph\b[^>]*type="(title|ctrTitle|subTitle)"/i.test(spXml);

      const bodyMatch = spXml.match(/<p:txBody\b[^>]*>[\s\S]*?<\/p:txBody>/i);
      if (!bodyMatch) continue;
      const paragraphs = bodyMatch[0].match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];
      for (const pXml of paragraphs) {
        const runs = Array.from(pXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
          m[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
        );
        const text = sanitizePureText(runs.join(''));
        if (!text || isFigureOrDiagramNoise(text) || isFormulaOrMathNoise(text)) continue;
        blocks.push({
          text,
          pageHint: `P.${String(i + 1).padStart(2, '0')}`,
          headingHint: isSlideTitle ? text : undefined,
        });
      }
    }
    if (i % 4 === 0) await yieldToUi();
  }
  return blocks;
}

async function parsePlainText(file: File, onProgress?: ParseProgressCallback): Promise<RawBlock[]> {
  onProgress?.('正在读取纯文本文档...', 35);
  const content = await file.text();
  return content
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, idx) => ({ text: line, pageHint: `L.${idx + 1}` }));
}

export function buildChaptersFromBlocks(
  blocks: RawBlock[],
  subcategory: string
): ExtractedChapter[] {
  const chapters: ExtractedChapter[] = [];
  let currentChapter: ExtractedChapter = {
    id: `ch_${Date.now()}_0`,
    shortTitle: '第1章',
    fullTitle: '第一章 · 核心知识点摘录',
    sentences: [],
  };

  let sentCounter = 0;

  for (const block of blocks) {
    const clean = block.text.trim();
    if (!clean) continue;

    // Detect chapter heading or PPT slide title -> organize chapters, NEVER emit as a memorization card!
    if ((block.headingHint || (clean.length <= 44 && CHAPTER_REGEX.test(clean))) && clean.length <= 50) {
      if (CHAPTER_REGEX.test(clean)) {
        if (currentChapter.sentences.length > 0) {
          chapters.push(currentChapter);
        }
        const nextIdx = chapters.length;
        const fullTitle = clean.replace(/^#+\s*/, '').trim();
        currentChapter = {
          id: `ch_${Date.now()}_${nextIdx}`,
          shortTitle: makeShortChapterTitle(fullTitle, nextIdx),
          fullTitle,
          sentences: [],
        };
      }
      continue;
    }

    if (isPureTitleOrNoise(clean)) continue;

    const sentences = splitParagraphToSentences(clean);
    for (const s of sentences) {
      const { isKeyPoint, tag } = detectTag(s);
      sentCounter += 1;
      currentChapter.sentences.push({
        id: `s_${Date.now()}_${sentCounter}`,
        text: s,
        pageHint: block.pageHint,
        tag,
        subcategory: subcategory === '全部' ? '默认' : subcategory,
        selected: isKeyPoint,
        isKeyPoint,
        chapterId: currentChapter.id,
        chapterTitle: currentChapter.fullTitle,
      });
    }
  }

  if (currentChapter.sentences.length > 0) {
    chapters.push(currentChapter);
  }

  // If a long document had no explicit chapter headings, auto-chunk into chapters of ~12 sentences
  if (chapters.length === 1 && chapters[0].sentences.length > 16) {
    const all = chapters[0].sentences;
    const chunked: ExtractedChapter[] = [];
    const chunkSize = 12;
    for (let i = 0; i < all.length; i += chunkSize) {
      const idx = chunked.length;
      const chId = `ch_auto_${Date.now()}_${idx}`;
      const fullTitle = `第${idx + 1}部分 · 自动分段 (${i + 1}-${Math.min(i + chunkSize, all.length)}句)`;
      chunked.push({
        id: chId,
        shortTitle: `第${idx + 1}章`,
        fullTitle,
        sentences: all.slice(i, i + chunkSize).map((item) => ({
          ...item,
          chapterId: chId,
          chapterTitle: fullTitle,
        })),
      });
    }
    return chunked;
  }

  return chapters;
}

export async function refineChaptersWithAI(
  chapters: ExtractedChapter[],
  aiConfig: AiExtractConfig,
  subcategory: string,
  onProgress?: ParseProgressCallback
): Promise<{ chapters: ExtractedChapter[]; partialNotice?: string }> {
  if (!aiConfig.enabled || !aiConfig.apiUrl.trim() || !aiConfig.apiKey.trim()) {
    return { chapters };
  }

  // Partition chapters into safe chunks (~6,500 chars each) so long 50+ page PDFs/PPTs are NEVER truncated!
  const MAX_CHUNK_CHARS = 6500;
  const batches: ExtractedChapter[][] = [];
  let currentBatch: ExtractedChapter[] = [];
  let currentLen = 0;

  for (const ch of chapters) {
    const chFullText = `【${ch.fullTitle}】\n` + ch.sentences.map((s) => s.text).join('\n');
    if (chFullText.length > MAX_CHUNK_CHARS && ch.sentences.length > 1) {
      // Flush previous batch first
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
        currentBatch = [];
        currentLen = 0;
      }
      // Sub-slice an extra-long single chapter into sentence groups
      let subSents: ExtractedSentence[] = [];
      let subLen = ch.fullTitle.length + 6;
      for (const s of ch.sentences) {
        if (subSents.length > 0 && subLen + s.text.length + 1 > MAX_CHUNK_CHARS) {
          batches.push([{ ...ch, sentences: subSents }]);
          subSents = [];
          subLen = ch.fullTitle.length + 6;
        }
        subSents.push(s);
        subLen += s.text.length + 1;
      }
      if (subSents.length > 0) {
        batches.push([{ ...ch, sentences: subSents }]);
      }
      continue;
    }

    if (currentBatch.length > 0 && currentLen + chFullText.length > MAX_CHUNK_CHARS) {
      batches.push(currentBatch);
      currentBatch = [];
      currentLen = 0;
    }
    currentBatch.push(ch);
    currentLen += chFullText.length + 2;
  }
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  const finalChapters: ExtractedChapter[] = [];
  let failedBatches = 0;
  let succeededBatches = 0;
  let globalIdx = 0;

  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batch = batches[bIdx];
    const pct = 72 + Math.round(((bIdx + 0.5) / Math.max(1, batches.length)) * 24);
    onProgress?.(
      batches.length > 1
        ? `大模型 (${aiConfig.model || '默认'}) 正在分片提炼第 ${bIdx + 1} / ${batches.length} 部分...`
        : `正在调用大模型 (${aiConfig.model || '默认模型'}) 智能提炼必背句...`,
      pct
    );

    const rawText = batch
      .map((c) => `【${c.fullTitle}】\n` + c.sentences.map((s) => s.text).join('\n'))
      .join('\n\n');

    try {
      const res = await callLlmChat(
        aiConfig.apiUrl.trim(),
        aiConfig.apiKey.trim(),
        {
          model: aiConfig.model || 'deepseek-chat',
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content:
                '你是大学生考试复习助手。请从用户提供的课件纯文本中，按原有章节结构只提炼真正需要背诵的核心知识点独立短句（每张卡片只放1条独立知识点，绝不把多个要点堆在一起），同时为每句标出 2~5 个按重要性排序的完整核心考点词（keywords，必须原样出现在句中，绝不截断词语，不选“又称/是指/的是”等虚词）。严格剔除：章节标题、小标题、数学/物理/化学公式、页眉页脚、目录、以及任何图片/图表/图解说明（如“图1”“示意图”“见下图”）。只返回严格 JSON 数组，格式：[{"chapter":"章节名","sentences":[{"text":"单条独立背诵句","tag":"核心定义/高频考点/方法论","keywords":["完整考点词1","完整考点词2"]}]}]。不要输出其他文字。',
            },
            { role: 'user', content: rawText },
          ],
        },
        55000
      );

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = res.data as { choices?: Array<{ message?: { content?: string } }> };
      const content: string = data?.choices?.[0]?.message?.content || '';
      const jsonMatch = content.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        throw new Error('JSON 解析为空');
      }

      const parsed = JSON.parse(jsonMatch[0]) as Array<{
        chapter: string;
        sentences: Array<{ text: string; tag?: string; keywords?: string[] }>;
      }>;

      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error('返回章节为空');
      }

      const batchChapters = parsed
        .map((ch) => {
          const idx = globalIdx++;
          const chId = `ch_ai_${Date.now()}_${bIdx}_${idx}`;
          const fullTitle = ch.chapter || `第${idx + 1}章`;
          const sentences: ExtractedSentence[] = (ch.sentences || [])
            .map((s) => {
              const text = sanitizePureText(s?.text || '');
              const clozeTerms = Array.isArray(s?.keywords)
                ? Array.from(
                    new Set(
                      s.keywords
                        .map((k) => String(k || '').trim())
                        .filter((k) => k.length >= 2 && text.includes(k))
                    )
                  )
                : [];
              return { text, tag: s?.tag || '必背考点', clozeTerms };
            })
            .filter((s) => s.text.length >= 8 && !isPureTitleOrNoise(s.text))
            .map((s, sIdx) => ({
              id: `s_ai_${Date.now()}_${bIdx}_${idx}_${sIdx}`,
              text: s.text,
              pageHint: 'AI提炼',
              tag: s.tag,
              subcategory: subcategory === '全部' ? '默认' : subcategory,
              selected: true,
              isKeyPoint: true,
              chapterId: chId,
              chapterTitle: fullTitle,
              clozeTerms: s.clozeTerms,
            }));
          return {
            id: chId,
            shortTitle: makeShortChapterTitle(fullTitle, idx),
            fullTitle,
            sentences,
          };
        })
        .filter((ch) => ch.sentences.length > 0);

      if (batchChapters.length > 0) {
        // Merge consecutive chapters with the exact same title (from sub-sliced oversized chapters)
        for (const ch of batchChapters) {
          const prev = finalChapters[finalChapters.length - 1];
          if (prev && prev.fullTitle === ch.fullTitle) {
            prev.sentences.push(
              ...ch.sentences.map((s) => ({
                ...s,
                chapterId: prev.id,
                chapterTitle: prev.fullTitle,
              }))
            );
          } else {
            finalChapters.push(ch);
          }
        }
        succeededBatches += 1;
      } else {
        failedBatches += 1;
        finalChapters.push(...batch);
      }
    } catch {
      // Never lose content! Keep local extracted chapters for any failed batch.
      failedBatches += 1;
      finalChapters.push(...batch);
    }
  }

  onProgress?.('正在汇总各分片提炼结果...', 97);

  if (succeededBatches === 0) {
    throw new Error('所有分片 AI 提炼均未返回有效结果');
  }

  const partialNotice =
    failedBatches > 0
      ? `已完成 ${succeededBatches}/${batches.length} 个分片 AI 提炼，其余 ${failedBatches} 个分片已自动保留本地纯文本拆句，零内容丢失。`
      : batches.length > 1
      ? `已分 ${batches.length} 片完整提炼全本课件，无字数截断。`
      : undefined;

  return { chapters: finalChapters, partialNotice };
}

export async function parseUploadedDocument(
  file: File,
  subjectId: string,
  subcategory: string,
  aiConfig?: AiExtractConfig,
  onProgress?: ParseProgressCallback
): Promise<ParseDocumentResult> {
  const ext = (file.name.split('.').pop() || 'txt').toLowerCase();
  let fileType: ImportedDocument['fileType'] = 'txt';
  let blocks: RawBlock[] = [];

  if (ext === 'pdf') {
    fileType = 'pdf';
    blocks = await parsePdf(file, onProgress);
  } else if (ext === 'docx') {
    fileType = 'docx';
    blocks = await parseDocx(file, onProgress);
  } else if (ext === 'pptx') {
    fileType = 'pptx';
    blocks = await parsePptx(file, onProgress);
  } else {
    fileType = 'txt';
    blocks = await parsePlainText(file, onProgress);
  }

  onProgress?.('正在过滤公式、图解与标题，并自动按章拆句...', 68);
  await yieldToUi();

  let chapters = buildChaptersFromBlocks(blocks, subcategory);
  let aiNotice: string | undefined;

  if (blocks.length === 0 || chapters.every((c) => c.sentences.length === 0)) {
    throw new Error(
      `未在《${file.name}》中识别到可背诵的纯文字句子（该文档可能是纯图片扫描件或全为公式/图表）。`
    );
  }

  if (aiConfig?.enabled && aiConfig.apiKey.trim()) {
    try {
      const { chapters: refined, partialNotice } = await refineChaptersWithAI(
        chapters,
        aiConfig,
        subcategory,
        onProgress
      );
      if (refined.length > 0) {
        chapters = refined;
      }
      if (partialNotice) {
        aiNotice = partialNotice;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '连接失败';
      aiNotice = `AI 提炼未成功（${msg}），已自动保留本地纯文本按章拆句结果，可在「大模型 API」重新检测模型。`;
    }
  }

  onProgress?.('拆解完成！', 100);

  return {
    doc: {
      id: `doc_${Date.now()}`,
      subjectId,
      subcategory: subcategory === '全部' ? '默认' : subcategory,
      fileName: file.name,
      fileType,
      importedAt: Date.now(),
      chapters,
    },
    aiNotice,
  };
}

export function parsePastedTextDocument(
  title: string,
  rawText: string,
  subjectId: string,
  subcategory: string
): ImportedDocument {
  const blocks: RawBlock[] = rawText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, idx) => ({ text: line, pageHint: `L.${idx + 1}` }));

  let chapters = buildChaptersFromBlocks(blocks, subcategory);

  // Fallback for short pasted notes: preserve sanitized lines >= 4 chars instead of returning an empty doc
  if (chapters.every((ch) => ch.sentences.length === 0)) {
    const now = Date.now();
    const chId = `ch_paste_${now}`;
    const fullTitle = '第一章 · 粘贴笔记摘录';
    const fallbackSentences: ExtractedSentence[] = blocks
      .map((b) => ({ text: sanitizePureText(b.text), pageHint: b.pageHint }))
      .filter((b) => b.text.length >= 4)
      .map((b, idx) => {
        const { tag } = detectTag(b.text);
        return {
          id: `s_paste_${now}_${idx}`,
          text: b.text,
          pageHint: b.pageHint,
          tag,
          subcategory: subcategory === '全部' ? '默认' : subcategory,
          selected: true,
          isKeyPoint: true,
          chapterId: chId,
          chapterTitle: fullTitle,
        };
      });
    if (fallbackSentences.length > 0) {
      chapters = [
        {
          id: chId,
          shortTitle: '第1章',
          fullTitle,
          sentences: fallbackSentences,
        },
      ];
    }
  }

  return {
    id: `doc_paste_${Date.now()}`,
    subjectId,
    subcategory: subcategory === '全部' ? '默认' : subcategory,
    fileName: title.trim() || '粘贴笔记.txt',
    fileType: 'txt',
    importedAt: Date.now(),
    chapters,
  };
}
