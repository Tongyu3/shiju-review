import React, { useState } from 'react';
import type { StudyCard, StudyDeck, SubjectSpace } from '../types';
import { GooeyTabs } from './GooeyTabs';
import {
  IconChevronRight,
  IconMenuList,
  IconPlus,
  IconSparkle,
  IconUpload,
} from './Icons';

interface BookshelfViewProps {
  subjects: SubjectSpace[];
  activeSubject: SubjectSpace;
  activeSubcategory: string;
  decks: StudyDeck[];
  cards: StudyCard[];
  dueCount: number;
  onSelectSubject: (subjectId: string) => void;
  onSelectSubcategory: (subcat: string) => void;
  onDeleteSubcategory: (subjectId: string, subcat: string) => void;
  onOpenAllCats: () => void;
  onOpenAddSubcat: () => void;
  onOpenStats: () => void;
  onOpenMaterials: () => void;
  onGoImport: () => void;
  onOpenDeck: (deckId: string) => void;
}

export const BookshelfView: React.FC<BookshelfViewProps> = ({
  subjects,
  activeSubject,
  activeSubcategory,
  decks,
  cards,
  dueCount,
  onSelectSubject,
  onSelectSubcategory,
  onDeleteSubcategory,
  onOpenAllCats,
  onOpenAddSubcat,
  onOpenStats,
  onOpenMaterials,
  onGoImport,
  onOpenDeck,
}) => {
  const [confirmDelSc, setConfirmDelSc] = useState<string | null>(null);
  const visibleSubjects = subjects.slice(0, 3);
  const filteredDecks = decks.filter(
    (d) =>
      d.subjectId === activeSubject.id &&
      (activeSubcategory === '全部' || d.subcategory === activeSubcategory)
  );

  // Scope cards strictly to active subject (+ active subcategory if selected) so each category tracks independently!
  const scopedCards = cards.filter(
    (c) =>
      c.subjectId === activeSubject.id &&
      (activeSubcategory === '全部' || c.subcategory === activeSubcategory)
  );
  const now = Date.now();
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const totalCards = scopedCards.length;
  const studiedCards = scopedCards.filter((c) => Boolean(c.firstStudiedAt || c.lastReviewedAt || c.mastered));
  const hasStarted = studiedCards.length > 0;
  const scopedDueCount = scopedCards.filter((c) => !c.mastered || c.nextReviewAt <= now).length;
  const masteredCards = scopedCards.filter((c) => c.mastered).length;
  const reviewedToday = scopedCards.filter((c) => (c.lastReviewedAt || 0) >= todayStart).length;

  // Compute accurate real-time retention strictly for cards that have actually started being memorized
  const retentionPct =
    !hasStarted
      ? 0
      : Math.round(
          studiedCards.reduce((sum, c) => {
            const base = c.mastered ? 76 + Math.min(24, c.reviewStage * 5) : 38 + c.reviewStage * 8;
            const overdueHours = Math.max(0, (now - c.nextReviewAt) / (3600 * 1000));
            const decay = overdueHours > 0 ? Math.min(48, Math.round(Math.log1p(overdueHours) * 11)) : 0;
            return sum + Math.max(12, Math.min(100, base - decay));
          }, 0) / studiedCards.length
        );

  const yFromPct = (pct: number) => Math.round(38 - (Math.max(0, Math.min(100, pct)) / 100) * 32);
  const yNow = yFromPct(retentionPct);
  const yDip1 = yFromPct(Math.max(14, retentionPct - 24));
  const yBoost1 = yFromPct(Math.min(98, retentionPct + (reviewedToday > 0 ? 12 : 4)));
  const yDip2 = yFromPct(Math.max(22, retentionPct - 12));
  const yEnd = yFromPct(Math.min(96, retentionPct + (masteredCards > 0 ? 8 : 0)));

  const liveCurvePath = `M 2 ${yFromPct(Math.min(100, retentionPct + 14))} C 28 ${yDip1}, 46 ${yDip1}, 64 ${yBoost1} C 92 ${yDip2}, 116 ${yDip2}, 136 ${yNow} C 154 ${yEnd}, 168 ${yEnd}, 178 ${yEnd}`;
  const liveAreaPath = `${liveCurvePath} L 178 40 L 2 40 Z`;

  const scopeTitle =
    activeSubcategory === '全部' ? activeSubject.name : `${activeSubject.name}·${activeSubcategory}`;

  const curveTip =
    totalCards === 0
      ? `提示：「${scopeTitle}」尚未导入卡片`
      : !hasStarted
      ? `提示：已有 ${totalCards} 句，开始背诵即启动追踪`
      : scopedDueCount > 0
      ? `今日巩固 ${reviewedToday} 句 · 还有 ${scopedDueCount} 句待复习`
      : `今日巩固 ${reviewedToday} 句 · 记忆保持良好`;

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-24 space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between pt-2">
        <div>
          <p className="text-xs app-text-2">
            当前空间 · <span className="app-ice font-medium">{activeSubject.name}</span>
          </p>
          <h1 className="text-lg font-semibold tracking-tight">我的复习书架</h1>
        </div>
        <button
          type="button"
          onClick={onOpenMaterials}
          title="自定义自然材质开关"
          className="w-9 h-9 rounded-full liquid-glass-orb flex items-center justify-center app-ice active:scale-95 transition"
        >
          <IconSparkle className="w-4 h-4" />
        </button>
      </div>

      {/* Top Hero: Left Square Import + Right Rectangular Ebbinghaus Curve & Tip */}
      <div className="grid grid-cols-12 gap-2.5 items-stretch">
        <button
          type="button"
          onClick={onGoImport}
          className="col-span-4 ice-card stage-card rounded-2xl p-3 flex flex-col items-center justify-center gap-2 text-center active:scale-95 transition"
        >
          <div className="w-10 h-10 rounded-xl app-ink-bg flex items-center justify-center shadow-sm">
            <IconUpload className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-semibold">导入文档</div>
            <div className="text-[11px] app-text-3 mt-0.5">PDF/PPT/Word</div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenStats}
          className="col-span-8 text-left ice-card stage-card rounded-2xl p-3 flex flex-col justify-between active:scale-[0.99] transition"
        >
          <div className="flex items-center justify-between w-full gap-1">
            <span className="text-xs font-semibold truncate">{scopeTitle} · 遗忘曲线</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] font-medium shrink-0 ${
                !hasStarted
                  ? 'app-ink-soft'
                  : scopedDueCount > 0
                  ? 'app-amber-soft'
                  : 'app-ice-soft'
              }`}
            >
              {!hasStarted ? '未开始' : `保持率 ${retentionPct}%`}
            </span>
          </div>
          <svg viewBox="0 0 180 42" className="w-full h-10 my-1 overflow-visible">
            <defs>
              <linearGradient id="ebbinghausFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4F7DA6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#4F7DA6" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {!hasStarted ? (
              <path
                d="M2 28 Q 48 28, 90 28 T 178 28"
                fill="none"
                stroke="var(--app-text-3)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
                opacity="0.55"
              />
            ) : (
              <>
                <path d={liveAreaPath} fill="url(#ebbinghausFill)" />
                <path
                  d={liveCurvePath}
                  fill="none"
                  stroke="var(--app-ice)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <circle cx="64" cy={yBoost1} r="2.5" fill="var(--app-ice)" />
                <circle
                  cx="136"
                  cy={yNow}
                  r="3.4"
                  fill={scopedDueCount > 0 ? 'var(--app-amber)' : 'var(--app-ice)'}
                />
              </>
            )}
          </svg>
          <div className="flex items-center justify-between w-full text-[11px] app-text-2 pt-1 border-t app-hairline">
            <span className="truncate">{curveTip}</span>
            <IconChevronRight className="w-3 h-3 shrink-0 app-text-3" />
          </div>
        </button>
      </div>

      {/* Gooey Subject Bar + Expand All Categories Button */}
      <div className="flex items-center gap-2">
        <GooeyTabs
          className="flex-1"
          items={visibleSubjects.map((s) => ({ id: s.id, label: s.name }))}
          activeId={
            visibleSubjects.some((s) => s.id === activeSubject.id)
              ? activeSubject.id
              : visibleSubjects[0]?.id || ''
          }
          onChange={onSelectSubject}
        />
        <button
          type="button"
          onClick={onOpenAllCats}
          className="h-8 px-2.5 rounded-full ice-card text-xs font-medium app-text-2 inline-flex items-center gap-1 shrink-0 hover:opacity-85 transition"
        >
          <IconMenuList className="w-3.5 h-3.5" />
          <span>全部</span>
        </button>
      </div>

      {/* Subcategories Strip (Flex-Wrap: Zero Clipping + Inline Delete for Selected Subcategory) */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {activeSubject.subcategories.map((sc) => {
          const active = sc === activeSubcategory;
          const canDelete = sc !== '全部';
          const confirming = confirmDelSc === sc;
          return (
            <div
              key={sc}
              className={`inline-flex items-center rounded-full overflow-hidden transition ${
                active ? 'app-ice-soft font-medium' : 'ice-card app-text-2'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectSubcategory(sc);
                  setConfirmDelSc(null);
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
                    if (confirming) {
                      onDeleteSubcategory(activeSubject.id, sc);
                      setConfirmDelSc(null);
                    } else {
                      setConfirmDelSc(sc);
                    }
                  }}
                  title={`删除子分类「${sc}」`}
                  className={`pr-2 pl-1 py-1 text-[11px] transition ${
                    confirming ? 'bg-red-500 text-white font-semibold' : 'opacity-75 hover:opacity-100'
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
          onClick={onOpenAddSubcat}
          className="px-2.5 py-1 rounded-full ice-card border-dashed app-text-2 inline-flex items-center gap-1 hover:opacity-85 transition"
        >
          <IconPlus className="w-3 h-3" />
          <span>子分类</span>
        </button>
      </div>

      {/* Stage-Manager Layered Deck List */}
      <div key={`${activeSubject.id}_${activeSubcategory}`} className="space-y-3 ink-wash-anim">
        {filteredDecks.length === 0 ? (
          <div className="ice-card rounded-2xl p-6 text-center space-y-2.5">
            <div className="text-xs app-text-2">
              「{activeSubject.name} · {activeSubcategory}」暂无复习卡组
            </div>
            <button
              type="button"
              onClick={onGoImport}
              className="px-4 py-2 rounded-xl app-ink-bg text-xs font-semibold"
            >
              导入文档并自动拆句
            </button>
          </div>
        ) : (
          filteredDecks.map((deck) => {
            const deckCards = cards.filter((c) => c.deckId === deck.id);
            const masteredCount = deckCards.filter((c) => c.mastered).length;
            const progress = deckCards.length > 0 ? Math.round((masteredCount / deckCards.length) * 100) : 0;
            const chaptersCount = new Set(deckCards.map((c) => c.chapterTitle)).size;
            const clozeCount = deckCards.reduce((sum, c) => sum + c.clozeTerms.length, 0);

            return (
              <div
                key={deck.id}
                onClick={() => onOpenDeck(deck.id)}
                className="cursor-pointer ice-card stage-card rounded-2xl p-4 space-y-3 active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md text-xs font-medium app-ice-soft">
                        {deck.subcategory}
                      </span>
                      <span className="text-xs app-text-3">
                        {chaptersCount} 章 · {deckCards.length} 张句卡
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold truncate">{deck.title}</h3>
                  </div>
                  <span className="text-xs font-semibold app-ice shrink-0">{progress}%</span>
                </div>

                <div className="h-1.5 rounded-full ice-surface-2 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${progress}%`, background: 'var(--app-ice)' }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs app-text-2">
                  <span>{clozeCount} 处挖空 · 已熟记 {masteredCount} 句</span>
                  <span className="app-ink font-medium inline-flex items-center gap-0.5">
                    进入拼卡
                    <IconChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
