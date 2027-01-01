import React, { useRef, useState } from 'react';
import type {
  AiExtractConfig,
  AnalyzingTask,
  ExtractedSentence,
  ImportedDocument,
  SubjectSpace,
} from '../types';
import { GooeyTabs } from './GooeyTabs';
import { pickDefaultSplitIndex } from '../services/cardSplitter';
import {
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconClipboard,
  IconDoc,
  IconEdit,
  IconMenuList,
  IconPlus,
  IconSliders,
  IconSparkle,
  IconSplit,
  IconTrash,
  IconUpload,
  IconX,
} from './Icons';

export const ANALYZING_SUBCAT_KEY = '__analyzing__';

const SENTENCE_TAGS = ['核心定义', '高频考点', '方法论', '核心条文', '高分句型', '重点句'];

interface ExtractViewProps {
  activeSubject: SubjectSpace;
  activeSubcategory: string;
  documents: ImportedDocument[];
  analyzingTasks: AnalyzingTask[];
  aiConfig: AiExtractConfig;
  parseError: string | null;
  parseNotice: string | null;
  onDismissNotice: () => void;
  onDismissTask: (taskId: string) => void;
  onSetAiMode: (enabled: boolean) => void;
  onOpenAiConfig: () => void;
  onOpenAllCats: () => void;
  onOpenAddSubcat: () => void;
  onSelectSubcategory: (sc: string) => void;
  onDeleteSubcategory: (subjectId: string, subcat: string) => void;
  onDeleteDocument: (docId: string) => void;
  onDeleteChapter: (docId: string, chapterId: string) => void;
  onUploadFile: (file: File) => void;
  onPasteText: (title: string, text: string) => void;
  onToggleSentence: (docId: string, chapterId: string, sentenceId: string) => void;
  onUpdateSentence: (
    docId: string,
    chapterId: string,
    sentenceId: string,
    text: string,
    tag: string
  ) => void;
  onSplitSentence: (
    docId: string,
    chapterId: string,
    sentenceId: string,
    parts: [string, string],
    tag: string
  ) => void;
  onDeleteSentence: (docId: string, chapterId: string, sentenceId: string) => void;
  onSelectAllInChapter: (docId: string, chapterId: string, selected: boolean) => void;
  onCommitToDeck: (doc: ImportedDocument) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExtractView: React.FC<ExtractViewProps> = ({
  activeSubject,
  activeSubcategory,
  documents,
  analyzingTasks,
  aiConfig,
  parseError,
  parseNotice,
  onDismissNotice,
  onDismissTask,
  onSetAiMode,
  onOpenAiConfig,
  onOpenAllCats,
  onOpenAddSubcat,
  onSelectSubcategory,
  onDeleteSubcategory,
  onDeleteDocument,
  onDeleteChapter,
  onUploadFile,
  onPasteText,
  onToggleSentence,
  onUpdateSentence,
  onSplitSentence,
  onDeleteSentence,
  onSelectAllInChapter,
  onCommitToDeck,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const scopedDocs = documents.filter((d) => d.subjectId === activeSubject.id);
  const scopedTasks = analyzingTasks.filter((t) => t.subjectId === activeSubject.id);
  const isAnalyzingView = activeSubcategory === ANALYZING_SUBCAT_KEY && scopedTasks.length > 0;
  const isParsing = scopedTasks.some((t) => t.status === 'analyzing');

  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const activeDoc = scopedDocs.find((d) => d.id === selectedDocId) || scopedDocs[0] || null;

  const [activeChapterId, setActiveChapterId] = useState<string>('');
  const [showAllChapters, setShowAllChapters] = useState(false);
  const [showDocSheet, setShowDocSheet] = useState(false);
  const [showAiSheet, setShowAiSheet] = useState(false);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteBody, setPasteBody] = useState('');

  // Two-tap confirm key for safe inline deletion of docs, subcategories, or chapters
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Long-press card editor state
  const [editingSent, setEditingSent] = useState<{
    docId: string;
    chapterId: string;
    sentence: ExtractedSentence;
  } | null>(null);
  const [editSentText, setEditSentText] = useState('');
  const [editSentTag, setEditSentTag] = useState('重点句');

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);

  const extractBackRef = useRef({ editingSent, showAllChapters, showPasteModal });
  extractBackRef.current = { editingSent, showAllChapters, showPasteModal };

  React.useEffect(() => {
    const onBack = (e: Event) => {
      const cur = extractBackRef.current;
      if (cur.editingSent) {
        setEditingSent(null);
        e.preventDefault();
      } else if (cur.showAllChapters) {
        setShowAllChapters(false);
        e.preventDefault();
      } else if (cur.showPasteModal) {
        setShowPasteModal(false);
        e.preventDefault();
      }
    };
    window.addEventListener('shiju-back-child', onBack);
    return () => window.removeEventListener('shiju-back-child', onBack);
  }, []);

  const openSentenceEditor = (docId: string, chapterId: string, sentence: ExtractedSentence) => {
    setEditingSent({ docId, chapterId, sentence });
    setEditSentText(sentence.text);
    setEditSentTag(sentence.tag || '重点句');
  };

  const startCardLongPress = (
    e: React.PointerEvent,
    docId: string,
    chapterId: string,
    sentence: ExtractedSentence
  ) => {
    longPressTriggeredRef.current = false;
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(18);
        } catch {
          // ignore
        }
      }
      openSentenceEditor(docId, chapterId, sentence);
    }, 440);
  };

  const moveCardLongPress = (e: React.PointerEvent) => {
    if (!pressStartPosRef.current || !longPressTimerRef.current) return;
    const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
    const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const cancelCardLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPosRef.current = null;
  };

  const requestInlineDelete = (key: string, action: () => void) => {
    if (confirmDeleteKey === key) {
      action();
      setConfirmDeleteKey(null);
    } else {
      setConfirmDeleteKey(key);
    }
  };

  const chapters = activeDoc?.chapters || [];
  const activeChapter =
    chapters.find((c) => c.id === activeChapterId) || chapters[0] || null;

  const visibleChapterTabs = chapters.slice(0, 3);
  const totalSelected = activeDoc
    ? activeDoc.chapters.reduce(
        (sum, ch) => sum + ch.sentences.filter((s) => s.selected).length,
        0
      )
    : 0;

  const tagStyle = (tag: string) => {
    if (tag.includes('定义') || tag.includes('条文')) return 'app-ice-soft';
    if (tag.includes('高频') || tag.includes('高分')) return 'app-amber-soft';
    if (tag.includes('方法')) return 'app-plum-soft';
    return 'app-ink-soft';
  };

  const handleSplitEditingSentence = () => {
    if (!editingSent) return;
    const raw = editSentText.trim();
    if (raw.length < 6) return;

    // 1) Explicit newline split; 2) Cursor position split; 3) Smart punctuation boundary split
    const lines = raw
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    let parts: [string, string];
    if (lines.length >= 2) {
      parts = [lines[0], lines.slice(1).join(' ')];
    } else {
      const selStart = editTextareaRef.current?.selectionStart ?? 0;
      const cursorValid = selStart > 0 && selStart < editSentText.length;
      if (cursorValid) {
        const leftByCursor = editSentText.slice(0, selStart).trim();
        const rightByCursor = editSentText.slice(selStart).trim();
        if (leftByCursor && rightByCursor) {
          parts = [leftByCursor, rightByCursor];
        } else {
          const cut = pickDefaultSplitIndex(raw, editingSent.sentence.clozeTerms || []);
          parts = [raw.slice(0, cut).trim(), raw.slice(cut).trim()];
        }
      } else {
        const cut = pickDefaultSplitIndex(raw, editingSent.sentence.clozeTerms || []);
        parts = [raw.slice(0, cut).trim(), raw.slice(cut).trim()];
      }
    }

    if (!parts[0] || !parts[1]) return;
    onSplitSentence(
      editingSent.docId,
      editingSent.chapterId,
      editingSent.sentence.id,
      parts,
      editSentTag
    );
    setEditingSent(null);
  };

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-28 space-y-3 relative">
      {/* Hidden File Input (supports both extensions & MIME types for Android OEM file pickers) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.pptx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onUploadFile(file);
            setSelectedDocId('');
            setActiveChapterId('');
          }
          e.target.value = '';
        }}
      />

      {/* ROW 1: Unified Document Selector Capsule + 3 Minimal Action Icons (Replaces 5 old header rows!) */}
      <div className="pt-2">
        <div className="rounded-2xl px-2.5 py-2 ice-card flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowDocSheet(true)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left active:opacity-80 transition"
          >
            <div className="w-8 h-8 rounded-xl app-ice-soft flex items-center justify-center shrink-0">
              {isParsing ? (
                <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
              ) : (
                <IconDoc className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-xs font-semibold truncate">
                  {isParsing
                    ? `正在分析：${scopedTasks.find((t) => t.status === 'analyzing')?.fileName || '文档'}`
                    : activeDoc?.fileName || '尚未导入文档'}
                </span>
                <IconChevronDown className="w-3 h-3 app-text-3 shrink-0" />
              </div>
              <div className="text-[11px] app-text-3 truncate mt-0.5">
                {activeSubject.name} ·{' '}
                {activeSubcategory === ANALYZING_SUBCAT_KEY ? '分析中' : activeSubcategory}
                {scopedDocs.length > 0 ? ` · ${scopedDocs.length} 份文档` : ''} ·{' '}
                {aiConfig.enabled
                  ? aiConfig.apiKey.trim()
                    ? 'AI精炼已开'
                    : 'AI待配置'
                  : '本地拆句'}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="上传 PDF / Word / PPT / TXT"
              className="w-8 h-8 rounded-full ice-surface-2 flex items-center justify-center app-text-2 hover:opacity-85 active:scale-95 transition"
            >
              <IconUpload className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowPasteModal(true)}
              title="粘贴文本拆句"
              className="w-8 h-8 rounded-full ice-surface-2 flex items-center justify-center app-text-2 hover:opacity-85 active:scale-95 transition"
            >
              <IconClipboard className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowAiSheet(true)}
              title="切换本地拆句 / AI 提炼与大模型配置"
              className={`w-8 h-8 rounded-full flex items-center justify-center active:scale-95 transition ${
                aiConfig.enabled ? 'app-ice-soft' : 'ice-surface-2 app-text-2'
              }`}
            >
              <IconSparkle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live Analyzing Task Pill (Only appears while tasks exist) */}
      {scopedTasks.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl app-amber-soft text-xs">
          <button
            type="button"
            onClick={() =>
              onSelectSubcategory(
                isAnalyzingView ? '全部' : ANALYZING_SUBCAT_KEY
              )
            }
            className="flex items-center gap-2 min-w-0 flex-1 text-left font-medium"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isParsing ? 'animate-pulse bg-emerald-400' : 'bg-amber-500'
              }`}
            />
            <span className="truncate">
              {isAnalyzingView
                ? `正在查看 ${scopedTasks.length} 项分析任务（点击返回文档）`
                : `有 ${scopedTasks.length} 项文档分析记录（点击查看进度）`}
            </span>
          </button>
        </div>
      )}

      {parseError && (
        <div className="px-3 py-2 rounded-xl app-amber-soft text-xs flex items-center justify-between gap-2">
          <span>{parseError}</span>
        </div>
      )}

      {parseNotice && (
        <div className="px-3 py-2 rounded-xl app-ice-soft text-xs flex items-center justify-between gap-2">
          <span className="leading-5">{parseNotice}</span>
          <button
            type="button"
            onClick={onDismissNotice}
            className="px-2 py-0.5 rounded-md ice-card app-text-2 shrink-0"
          >
            知道了
          </button>
        </div>
      )}

      {/* ================= ANALYZING VIEW ("正在分析" Category) ================= */}
      {isAnalyzingView ? (
        <div className="space-y-3 ink-wash-anim">
          {scopedTasks.map((task) => (
            <div key={task.id} className="ice-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      task.status === 'error' ? 'app-amber-soft' : 'app-ice-soft'
                    }`}
                  >
                    {task.status === 'analyzing' ? (
                      <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
                    ) : (
                      <IconDoc className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{task.fileName}</div>
                    <div className="text-[11px] app-text-3 mt-0.5">
                      {formatFileSize(task.fileSize)} ·{' '}
                      {task.status === 'analyzing' ? '正在分析中' : '分析未完成'}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                    task.status === 'error' ? 'app-amber-soft' : 'app-ice-soft'
                  }`}
                >
                  {task.status === 'analyzing' ? `${task.progress}%` : '失败'}
                </span>
              </div>

              {task.status === 'analyzing' ? (
                <>
                  <div className="w-full h-2 rounded-full ice-surface-2 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(8, task.progress)}%`,
                        background: 'var(--app-ice)',
                      }}
                    />
                  </div>
                  <div className="text-xs app-text-2 leading-5">{task.stage}</div>
                  <div className="text-[11px] app-text-3">
                    文件已上传成功，正在本机提取纯文字并自动过滤图片说明、公式与标题，请稍候...
                  </div>
                </>
              ) : (
                <div className="space-y-2.5">
                  <div className="p-2.5 rounded-xl app-amber-soft text-xs leading-5">
                    {task.errorMessage || '文档解析失败，请检查文件是否为纯图片扫描件或已加密。'}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => onDismissTask(task.id)}
                      className="px-3 py-1.5 rounded-xl ice-surface-2 text-xs font-medium app-text"
                    >
                      清除记录
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Chapter Gooey Bar + Expand All Chapters Button */}
          {chapters.length > 0 && activeChapter && (
            <div className="flex items-center gap-2">
              <GooeyTabs
                className="flex-1"
                items={visibleChapterTabs.map((c) => ({ id: c.id, label: c.shortTitle }))}
                activeId={
                  visibleChapterTabs.some((c) => c.id === activeChapter.id)
                    ? activeChapter.id
                    : visibleChapterTabs[0].id
                }
                onChange={(id) => setActiveChapterId(id)}
              />
              <button
                type="button"
                onClick={() => setShowAllChapters(true)}
                className="h-8 px-2.5 rounded-full ice-card text-xs font-medium app-text-2 inline-flex items-center gap-1 shrink-0"
              >
                <IconMenuList className="w-3.5 h-3.5" />
                <span>全章 ({chapters.length})</span>
              </button>
            </div>
          )}

          {/* Compact Meta Row: Selection count + Long-press hint + Quick Select All */}
          {activeDoc && activeChapter && (
            <div className="flex items-center justify-between px-1 text-[11px] gap-2">
              <span className="app-text-2 truncate">
                长按卡片编辑/拆分 · 已选 <b className="app-ice">{totalSelected}</b> 句
              </span>
              <button
                type="button"
                onClick={() => {
                  const allSel = activeChapter.sentences.every((s) => s.selected);
                  onSelectAllInChapter(activeDoc.id, activeChapter.id, !allSel);
                }}
                className="app-ice font-semibold shrink-0"
              >
                {activeChapter.sentences.every((s) => s.selected) ? '取消本章' : '本章全选'}
              </button>
            </div>
          )}

          {/* 2-Column Left-Right Compact Small Cards Grid (Tap = toggle, Long Press = edit/split/delete!) */}
          {activeDoc && activeChapter ? (
            <div key={activeChapter.id} className="grid grid-cols-2 gap-2.5 ink-wash-anim">
              {activeChapter.sentences.map((sent) => (
                <div
                  key={sent.id}
                  onPointerDown={(e) => startCardLongPress(e, activeDoc.id, activeChapter.id, sent)}
                  onPointerMove={moveCardLongPress}
                  onPointerUp={cancelCardLongPress}
                  onPointerCancel={cancelCardLongPress}
                  onPointerLeave={cancelCardLongPress}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openSentenceEditor(activeDoc.id, activeChapter.id, sent);
                  }}
                  onClick={() => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    onToggleSentence(activeDoc.id, activeChapter.id, sent.id);
                  }}
                  className={`ice-card stage-card cursor-pointer select-none rounded-2xl p-3 flex flex-col justify-between gap-2.5 transition active:scale-[0.98] ${
                    sent.selected ? 'border-2' : 'opacity-75'
                  }`}
                  style={sent.selected ? { borderColor: 'var(--app-ice)' } : undefined}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium truncate ${tagStyle(sent.tag)}`}
                    >
                      {sent.tag}
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                        sent.selected ? 'app-ink-bg' : 'border app-hairline text-transparent'
                      }`}
                    >
                      <IconCheck className="w-3 h-3" />
                    </span>
                  </div>
                  <p className="text-xs leading-5 break-words">{sent.text}</p>
                  <div className="flex items-center justify-between text-[11px] app-text-3">
                    <span>{sent.pageHint}</span>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openSentenceEditor(activeDoc.id, activeChapter.id, sent);
                      }}
                      title="编辑或拆分此卡"
                      className="p-0.5 opacity-65 hover:opacity-100"
                    >
                      <IconEdit className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="ice-card rounded-2xl p-8 text-center space-y-3">
              <div className="text-xs app-text-2 leading-5">
                上传 PDF / Word / PPT / TXT，系统将自动识别章节、过滤图解与公式并拆成独立小卡片
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2 rounded-xl app-ink-bg text-xs font-semibold"
              >
                选择文档导入
              </button>
            </div>
          )}

          {/* Commit Selected Sentences into Deck */}
          {activeDoc && totalSelected > 0 && (
            <button
              type="button"
              onClick={() => onCommitToDeck(activeDoc)}
              className="w-full py-3 rounded-2xl app-ink-bg text-xs font-semibold shadow-sm active:scale-[0.99] transition flex items-center justify-center gap-1.5"
            >
              <span>将已选 {totalSelected} 句拼入「{activeSubject.name}」卡组</span>
              <IconArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </>
      )}

      {/* ================= DOCUMENT & SUBCATEGORY SWITCHER SHEET ================= */}
      {showDocSheet && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowDocSheet(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[80vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">切换文档与分类</h3>
                <p className="text-[11px] app-text-3 mt-0.5">当前学科：{activeSubject.name}</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowDocSheet(false);
                    onOpenAllCats();
                  }}
                  className="px-2.5 py-1 rounded-full app-ice-soft text-[11px] font-medium"
                >
                  切换学科
                </button>
                <button
                  type="button"
                  onClick={() => setShowDocSheet(false)}
                  className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2"
                >
                  <IconX className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Subcategories inside sheet */}
            <div className="space-y-2">
              <div className="text-[11px] app-text-3">归属子分类</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {scopedTasks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSubcategory(ANALYZING_SUBCAT_KEY);
                      setShowDocSheet(false);
                    }}
                    className={`px-2.5 py-1 rounded-full font-medium inline-flex items-center gap-1.5 ${
                      activeSubcategory === ANALYZING_SUBCAT_KEY ? 'app-ink-bg' : 'app-amber-soft'
                    }`}
                  >
                    <span>正在分析 ({scopedTasks.length})</span>
                  </button>
                )}
                {activeSubject.subcategories.map((sc) => {
                  const active = sc === activeSubcategory;
                  const canDelete = sc !== '全部';
                  const delKey = `subcat_${activeSubject.id}_${sc}`;
                  const confirming = confirmDeleteKey === delKey;
                  return (
                    <div
                      key={sc}
                      className={`inline-flex items-center rounded-full overflow-hidden ${
                        active ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text-2'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSubcategory(sc);
                          setConfirmDeleteKey(null);
                        }}
                        className={`py-1 ${canDelete && active ? 'pl-2.5 pr-1' : 'px-2.5'}`}
                      >
                        {sc}
                      </button>
                      {canDelete && active && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            requestInlineDelete(delKey, () =>
                              onDeleteSubcategory(activeSubject.id, sc)
                            );
                          }}
                          className={`pr-2 pl-1 py-1 text-[11px] ${
                            confirming ? 'bg-red-500 text-white font-semibold' : 'opacity-75'
                          }`}
                        >
                          {confirming ? '删?' : '×'}
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setShowDocSheet(false);
                    onOpenAddSubcat();
                  }}
                  className="px-2.5 py-1 rounded-full ice-card border-dashed app-text-2 inline-flex items-center gap-1"
                >
                  <IconPlus className="w-3 h-3" />
                  <span>新建</span>
                </button>
              </div>
            </div>

            {/* Uploaded Documents List */}
            <div className="space-y-2">
              <div className="text-[11px] app-text-3">已导入文档（{scopedDocs.length} 份）</div>
              {scopedDocs.length === 0 ? (
                <div className="p-4 rounded-2xl ice-surface-2 text-center app-text-3">
                  当前学科尚未导入文档
                </div>
              ) : (
                <div className="space-y-1.5">
                  {scopedDocs.map((doc) => {
                    const isSelected = activeDoc?.id === doc.id && !isAnalyzingView;
                    const delKey = `doc_${doc.id}`;
                    const confirming = confirmDeleteKey === delKey;
                    const docSentCount = doc.chapters.reduce(
                      (acc, ch) => acc + ch.sentences.length,
                      0
                    );
                    return (
                      <div
                        key={doc.id}
                        className={`p-2.5 rounded-2xl flex items-center justify-between gap-2 transition ${
                          isSelected ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (activeSubcategory === ANALYZING_SUBCAT_KEY) {
                              onSelectSubcategory('全部');
                            }
                            setSelectedDocId(doc.id);
                            setActiveChapterId(doc.chapters[0]?.id || '');
                            setConfirmDeleteKey(null);
                            setShowDocSheet(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <IconDoc className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{doc.fileName}</span>
                          <span className="text-[10px] app-text-3 shrink-0">
                            {doc.chapters.length}章 · {docSentCount}句
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            requestInlineDelete(delKey, () => {
                              onDeleteDocument(doc.id);
                              if (selectedDocId === doc.id) {
                                setSelectedDocId('');
                                setActiveChapterId('');
                              }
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
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= AI / LOCAL EXTRACTION MODE SHEET ================= */}
      {showAiSheet && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowAiSheet(false)}
        >
          <div
            className="w-full max-w-[430px] rounded-t-3xl sheet-surface p-5 space-y-4 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 24px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">文档拆句引擎设置</h3>
              <button
                type="button"
                onClick={() => setShowAiSheet(false)}
                className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetAiMode(false)}
                className={`p-3 rounded-2xl text-left space-y-1 transition ${
                  !aiConfig.enabled ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                }`}
              >
                <div className="font-semibold">本地规则拆句</div>
                <div className="text-[10.5px] opacity-75">完全离线零费用，即时分章</div>
              </button>
              <button
                type="button"
                onClick={() => onSetAiMode(true)}
                className={`p-3 rounded-2xl text-left space-y-1 transition ${
                  aiConfig.enabled ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                }`}
              >
                <div className="font-semibold">AI 考点精炼</div>
                <div className="text-[10.5px] opacity-75">自动提炼核心句并标出考点词</div>
              </button>
            </div>

            <div className="p-3 rounded-2xl ice-surface-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    background: aiConfig.apiKey.trim() ? '#4CAF50' : 'var(--app-amber)',
                  }}
                />
                <span className="truncate app-text-2">
                  {aiConfig.apiKey.trim()
                    ? `已连接 · ${aiConfig.model || '默认模型'}`
                    : '尚未配置大模型 API Key'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAiSheet(false);
                  onOpenAiConfig();
                }}
                className="px-2.5 py-1.5 rounded-xl app-ice-soft font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <IconSliders className="w-3 h-3" />
                <span>配置 API</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ALL CHAPTERS SHEET (z-[60] ABOVE Bottom Nav, Crisp Surface) ================= */}
      {showAllChapters && activeDoc && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowAllChapters(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[78vh] rounded-t-3xl sheet-surface flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b app-hairline shrink-0">
              <div>
                <h3 className="text-sm font-semibold">完整章节目录（共 {chapters.length} 章）</h3>
                <p className="text-[11px] app-text-3 mt-0.5">点击切换章节，可点击右侧按钮删除不需要的章节</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllChapters(false)}
                className="px-2.5 py-1 rounded-lg ice-surface-2 text-xs app-text-2 shrink-0"
              >
                关闭
              </button>
            </div>
            <div
              className="flex-1 overflow-y-auto no-scrollbar px-5 pt-3 space-y-2 text-xs"
              style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)' }}
            >
              {chapters.map((ch) => {
                const isAct = ch.id === activeChapter?.id;
                const selCount = ch.sentences.filter((s) => s.selected).length;
                const chDelKey = `ch_${activeDoc.id}_${ch.id}`;
                const confirming = confirmDeleteKey === chDelKey;
                return (
                  <div
                    key={ch.id}
                    className={`w-full p-2.5 rounded-2xl flex items-center justify-between gap-2 transition ${
                      isAct ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveChapterId(ch.id);
                        setShowAllChapters(false);
                      }}
                      className="flex-1 text-left min-w-0 flex items-center justify-between gap-2 py-0.5"
                    >
                      <span className="truncate">{ch.fullTitle}</span>
                      <span className="app-text-3 shrink-0">
                        已选 {selCount}/{ch.sentences.length}
                      </span>
                    </button>
                    {chapters.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          requestInlineDelete(chDelKey, () => {
                            onDeleteChapter(activeDoc.id, ch.id);
                            if (activeChapterId === ch.id) setActiveChapterId('');
                          })
                        }
                        title="删除此章节"
                        className={`px-2 py-1 rounded-lg shrink-0 text-[11px] inline-flex items-center gap-0.5 transition ${
                          confirming ? 'bg-red-500 text-white font-semibold' : 'ice-card app-amber'
                        }`}
                      >
                        <IconTrash className="w-3 h-3" />
                        {confirming && <span>确认</span>}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= LONG-PRESS EXTRACTED CARD EDITOR SHEET ================= */}
      {editingSent && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setEditingSent(null)}
        >
          <div
            className="w-full max-w-[430px] max-h-[82vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5 text-xs"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">编辑拆句卡片</h3>
                <p className="text-[11px] app-text-3 mt-0.5">
                  把光标点在想分开的位置或换行，再点「拆成两卡」（关键词自动保留）
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onDeleteSentence(
                    editingSent.docId,
                    editingSent.chapterId,
                    editingSent.sentence.id
                  );
                  setEditingSent(null);
                }}
                className="px-2.5 py-1 rounded-lg ice-surface-2 app-amber inline-flex items-center gap-1 shrink-0"
              >
                <IconTrash className="w-3.5 h-3.5" />
                <span>删除</span>
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="app-text-2 font-medium">卡片标签</div>
              <div className="flex flex-wrap gap-1.5">
                {SENTENCE_TAGS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setEditSentTag(t)}
                    className={`px-2.5 py-1 rounded-lg font-medium transition ${
                      editSentTag === t ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="app-text-2 font-medium">背诵句子内容</div>
              <textarea
                ref={editTextareaRef}
                rows={5}
                value={editSentText}
                onChange={(e) => setEditSentText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl ice-surface-2 border app-hairline text-xs leading-5 focus:outline-none resize-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={handleSplitEditingSentence}
                className="py-2.5 rounded-xl app-ice-soft font-medium inline-flex items-center justify-center gap-1"
              >
                <IconSplit className="w-3.5 h-3.5" />
                <span>拆成两卡</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingSent(null)}
                className="py-2.5 rounded-xl ice-surface-2 font-medium"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editSentText.trim()) return;
                  onUpdateSentence(
                    editingSent.docId,
                    editingSent.chapterId,
                    editingSent.sentence.id,
                    editSentText.trim(),
                    editSentTag
                  );
                  setEditingSent(null);
                }}
                className="py-2.5 rounded-xl app-ink-bg font-semibold"
              >
                保存修改
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= QUICK PASTE TEXT MODAL ================= */}
      {showPasteModal && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
          onClick={() => setShowPasteModal(false)}
        >
          <div
            className="w-full max-w-[430px] max-h-[82vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">粘贴课堂笔记快速拆句</h3>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="text-xs app-text-2"
              >
                取消
              </button>
            </div>
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="文档标题（如：近代史重点整理）"
              className="w-full px-3.5 py-2.5 rounded-xl ice-surface-2 border app-hairline text-xs focus:outline-none"
            />
            <textarea
              rows={6}
              value={pasteBody}
              onChange={(e) => setPasteBody(e.target.value)}
              placeholder="粘贴整段笔记或讲义内容，包含「第一章」「Unit 1」等标题会自动分章..."
              className="w-full px-3.5 py-2.5 rounded-xl ice-surface-2 border app-hairline text-xs leading-5 focus:outline-none resize-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!pasteBody.trim()) return;
                onPasteText(pasteTitle, pasteBody);
                setPasteTitle('');
                setPasteBody('');
                setShowPasteModal(false);
              }}
              className="w-full py-2.5 rounded-xl app-ink-bg text-xs font-semibold"
            >
              立即自动分章拆句
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
