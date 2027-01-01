import type { StudyCard, StudyDeck } from '../types';

export interface ExportOptions {
  format: 'docx' | 'md' | 'pdf' | 'txt';
  includeNotes: boolean;
  maskCloze: boolean;
}

function groupByChapter(cards: StudyCard[]): Array<{ chapter: string; items: StudyCard[] }> {
  const map = new Map<string, StudyCard[]>();
  const sorted = [...cards].sort((a, b) => a.order - b.order);
  for (const card of sorted) {
    const ch = card.chapterTitle || '未分章节';
    const arr = map.get(ch) || [];
    arr.push(card);
    map.set(ch, arr);
  }
  return Array.from(map.entries()).map(([chapter, items]) => ({ chapter, items }));
}

function formatCardText(card: StudyCard, maskCloze: boolean): string {
  if (!maskCloze || card.clozeTerms.length === 0) return card.text;
  const uniqueTerms = Array.from(new Set(card.clozeTerms.filter(Boolean))).sort(
    (a, b) => b.length - a.length
  );
  if (uniqueTerms.length === 0) return card.text;
  const pattern = new RegExp(
    uniqueTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'g'
  );
  return card.text.replace(pattern, '（________）');
}

export function buildMarkdownDocument(deck: StudyDeck, cards: StudyCard[], opts: Omit<ExportOptions, 'format'>): string {
  const groups = groupByChapter(cards);
  const lines: string[] = [
    `# ${deck.title}`,
    '',
    `> 分类：${deck.subcategory} ｜ 共 ${cards.length} 条精选背诵句 ｜ 生成于「拾句」`,
    '',
  ];

  groups.forEach((group, gIdx) => {
    lines.push(`## ${gIdx + 1}. ${group.chapter}`, '');
    group.items.forEach((card, idx) => {
      lines.push(`${idx + 1}. ${formatCardText(card, opts.maskCloze)}`);
      if (opts.includeNotes && card.note.trim()) {
        lines.push(`   - *助记批注：${card.note.trim()}*`);
      }
    });
    lines.push('');
  });

  return lines.join('\n');
}

export function buildTypesetHtml(deck: StudyDeck, cards: StudyCard[], opts: Omit<ExportOptions, 'format'>): string {
  const groups = groupByChapter(cards);
  const sections = groups
    .map((group, gIdx) => {
      const listHtml = group.items
        .map((card, idx) => {
          let body: string;
          if (opts.maskCloze || card.clozeTerms.length === 0) {
            body = escapeHtml(formatCardText(card, opts.maskCloze));
          } else {
            // Single-pass longest-first regex highlight so later terms NEVER corrupt previously injected <strong> HTML!
            const uniqueTerms = Array.from(new Set(card.clozeTerms.filter(Boolean))).sort(
              (a, b) => b.length - a.length
            );
            const pattern = new RegExp(
              `(${uniqueTerms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
              'g'
            );
            const termSet = new Set(uniqueTerms);
            body = card.text
              .split(pattern)
              .map((part) => {
                const safe = escapeHtml(part);
                return termSet.has(part)
                  ? `<strong style="color:#2B5A84;background:#EDF4FA;padding:1px 4px;border-radius:3px;">${safe}</strong>`
                  : safe;
              })
              .join('');
          }
          const noteHtml =
            opts.includeNotes && card.note.trim()
              ? `<div style="font-size:12px;color:#6E7680;margin-top:4px;padding-left:10px;border-left:2px solid #D8DFE8;">批注：${escapeHtml(card.note.trim())}</div>`
              : '';
          return `<li style="margin-bottom:10px;line-height:1.8;">${idx + 1}. ${body}${noteHtml}</li>`;
        })
        .join('');
      return `
        <section style="margin-top:22px;">
          <h2 style="font-size:16px;color:#1F262E;border-bottom:1px solid #E4E8EE;padding-bottom:6px;margin-bottom:12px;">${gIdx + 1}、${escapeHtml(group.chapter)}</h2>
          <ol style="list-style:none;padding-left:0;margin:0;font-size:14px;color:#262C33;">${listHtml}</ol>
        </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(deck.title)}</title>
<style>
  @page { margin: 20mm; }
  body { font-family: "PingFang SC", "Microsoft YaHei", sans-serif; color: #1F262E; max-width: 740px; margin: 0 auto; padding: 28px 24px; background: #FFFFFF; }
</style>
</head>
<body>
  <header style="text-align:center;margin-bottom:24px;padding-bottom:14px;border-bottom:2px solid #1F262E;">
    <h1 style="font-size:22px;margin:0 0 8px 0;">${escapeHtml(deck.title)}</h1>
    <div style="font-size:12px;color:#6E7680;">分类：${escapeHtml(deck.subcategory)} &nbsp;|&nbsp; 共 ${cards.length} 条背诵句 &nbsp;|&nbsp; 自动排版导出</div>
  </header>
  ${sections}
</body>
</html>`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface NativeExportBridge {
  shareTextFile?: (filename: string, mimeType: string, content: string) => boolean;
  printHtmlDocument?: (jobName: string, htmlContent: string) => boolean;
}

function getNativeExportBridge(): NativeExportBridge | undefined {
  return (window as unknown as { ShijuNative?: NativeExportBridge }).ShijuNative;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function saveOrShareTextFile(filename: string, mimeType: string, content: string): void {
  const bridge = getNativeExportBridge();
  if (bridge?.shareTextFile) {
    const ok = bridge.shareTextFile(filename, mimeType, content);
    if (ok) return;
  }
  triggerDownload(new Blob([content], { type: mimeType }), filename);
}

export function exportDeckDocument(deck: StudyDeck, cards: StudyCard[], opts: ExportOptions): void {
  const safeName = deck.title.replace(/[\\/:*?"<>|]/g, '_') || '拾句复习资料';

  if (opts.format === 'md') {
    const md = buildMarkdownDocument(deck, cards, opts);
    saveOrShareTextFile(`${safeName}.md`, 'text/markdown;charset=utf-8', md);
    return;
  }

  if (opts.format === 'txt') {
    const txt = buildMarkdownDocument(deck, cards, opts).replace(/[#>*_`]/g, '');
    saveOrShareTextFile(`${safeName}.txt`, 'text/plain;charset=utf-8', txt);
    return;
  }

  const html = buildTypesetHtml(deck, cards, opts);

  if (opts.format === 'docx') {
    // Word-compatible HTML document (.doc opens cleanly in MS Word & WPS with full formatting)
    const wordHtml = `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">${html.slice(html.indexOf('<head>'))}`;
    saveOrShareTextFile(`${safeName}.doc`, 'application/msword;charset=utf-8', wordHtml);
    return;
  }

  // PDF: Prefer Android native PrintManager inside APK; fall back to browser print dialog on web
  const bridge = getNativeExportBridge();
  if (bridge?.printHtmlDocument) {
    const ok = bridge.printHtmlDocument(safeName, html);
    if (ok) return;
  }

  const win = window.open('', '_blank');
  if (win) {
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
  } else {
    saveOrShareTextFile(`${safeName}_打印版.html`, 'text/html;charset=utf-8', html);
  }
}
