import React, { useMemo, useRef, useState } from 'react';
import type { StudyCard, StudyDeck, SubjectSpace } from '../types';
import { computeScopeRetention, getLocalDayStart, isCardStudied } from '../services/studyTracker';
import { GooeyTabs } from './GooeyTabs';
import {
  IconChevronRight,
  IconMenuList,
  IconPlus,
  IconSearch,
  IconSparkle,
  IconUpload,
  IconX,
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const visibleSubjects = subjects.slice(0, 3);
  const filteredDecks = decks.filter(
    (d) =>
      d.subjectId === activeSubject.id &&
      (activeSubcategory === '全部' || d.subcategory === activeSubcategory)
  );

  // Global quick search across all cards
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const deckMap = new Map(decks.map((d) => [d.id, d]));
    const subjMap = new Map(subjects.map((s) => [s.id, s.name]));
    return cards
      .filter(
        (c) =>
          c.text.toLowerCase().includes(q) ||
          c.note.toLowerCase().includes(q) ||
          c.chapterTitle.toLowerCase().includes(q)
      )
      .slice(0, 20)
      .map((c) => ({
        card: c,
        deckTitle: deckMap.get(c.deckId)?.title || '复习卡组',
        subjectName: subjMap.get(c.subjectId) || '',
      }));
  }, [searchQuery, cards, decks, subjects]);

  // Scope cards strictly to active subject (+ active subcategory if selected)
  const scopedCards = cards.filter(
    (c) =>
      c.subjectId === activeSubject.id &&
      (activeSubcategory === '全部' || c.subcategory === activeSubcategory)
  );
  const now = Date.now();
  const todayStart = getLocalDayStart(now);
  const totalCards = scopedCards.length;
  const studiedCards = scopedCards.filter(isCardStudied);
  const hasStarted = studiedCards.length > 0;
  const scopedDueCount = scopedCards.filter((c) => !c.mastered || c.nextReviewAt <= now).length;
  const masteredCards = scopedCards.filter((c) => c.mastered).length;
  const reviewedToday = scopedCards.filter((c) => (c.lastReviewedAt || 0) >= todayStart).length;

  const retentionPct = computeScopeRetention(scopedCards, now);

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
      ? `已有 ${totalCards} 句 · 挖空或朗读即自动追踪`
      : scopedDueCount > 0
      ? `今日已练 ${reviewedToday} 句 · 还有 ${scopedDueCount} 句待巩固`
      : `今日已练 ${reviewedToday} 句 · 记忆保持良好`;

  const toggleSearch = () => {
    setSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      } else {
        setSearchQuery('');
      }
      return next;
    });
  };

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar px-4 pb-24 space-y-3.5">
      {/* Header: Space title + Collapsible Search Icon + Original Liquid Glass Orb */}
      <div className="flex items-center justify-between pt-2 gap-2">
        <div className="min-w-0">
          <p className="text-xs app-text-2 truncate">
            当前空间 · <span className="app-ice font-medium">{activeSubject.name}</span>
          </p>
          <h1 className="text-lg font-semibold tracking-tight">我的复习书架</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {cards.length > 0 && (
            <button
              type="button"
              onClick={toggleSearch}
              title={searchOpen ? '收起全局搜索' : '全局搜索知识点'}
              className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition ${
                searchOpen || searchQuery.trim()
                  ? 'app-ice-soft'
                  : 'ice-card app-text-2'
              }`}
            >
              <IconSearch className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenMaterials}
            title="自定义自然材质开关"
            className="w-9 h-9 rounded-full liquid-glass-orb flex items-center justify-center app-ice active:scale-95 transition"
          >
            <IconSparkle className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Collapsible Global Search Drawer (Hidden by default -> clean spacious bookshelf) */}
      {(searchOpen || searchQuery.trim()) && cards.length > 0 && (
        <div className="space-y-2 ink-wash-anim">
          <div className="flex items-center gap-2 px-3 py-2 rounded-2xl ice-card">
            <IconSearch className="w-3.5 h-3.5 app-text-3 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="跨学科搜索知识点、批注或章节..."
              className="flex-1 bg-transparent text-xs focus:outline-none min-w-0"
            />
            <button
              type="button"
              onClick={() => {
                if (searchQuery) {
                  setSearchQuery('');
                } else {
                  setSearchOpen(false);
                }
              }}
              className="p-1 rounded-full app-text-3 hover:opacity-80 shrink-0"
              title={searchQuery ? '清空搜索' : '收起搜索'}
            >
              <IconX className="w-3.5 h-3.5" />
            </button>
          </div>
          {searchQuery.trim() && (
            <div className="ice-card rounded-2xl p-2.5 space-y-1.5 max-h-60 overflow-y-auto no-scrollbar text-xs">
              <div className="flex items-center justify-between px-1 text-[11px] app-text-3">
                <span>找到 {searchResults.length} 条匹配句卡</span>
                <span>点击直达卡组</span>
              </div>
              {searchResults.length === 0 ? (
                <div className="py-4 text-center app-text-3">
                  未找到包含「{searchQuery.trim()}」的知识点
                </div>
              ) : (
                searchResults.map(({ card, deckTitle, subjectName }) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchOpen(false);
                      onOpenDeck(card.deckId);
                    }}
                    className="w-full text-left p-2.5 rounded-xl ice-surface-2 hover:opacity-90 transition space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] app-text-3">
                      <span className="truncate">
                        {subjectName} · {deckTitle}
                      </span>
                      <span className="shrink-0 app-ice">
                        {card.mastered
                          ? '已熟记'
                          : (card.practiceCount || 0) > 0
                          ? `已练${card.practiceCount}次`
                          : '未开始'}
                      </span>
                    </div>
                    <div className="line-clamp-2 text-[12px] leading-5 app-text">{card.text}</div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Preserved Hero: Left Square Import + Right Rectangular Ebbinghaus Curve & Tip */}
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
              {!hasStarted ? '未开始' : `${retentionPct}%`}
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
          title="查看全部学科空间"
          className="h-8 px-2.5 rounded-full ice-card text-xs font-medium app-text-2 inline-flex items-center gap-1 shrink-0 hover:opacity-85 transition"
        >
          <IconMenuList className="w-3.5 h-3.5" />
          <span>全部</span>
        </button>
      </div>

      {/* Subcategories Strip */}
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

      {/* Cleaner Layered Deck List */}
      <div key={`${activeSubject.id}_${activeSubcategory}`} className="space-y-2.5 ink-wash-anim">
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
            const deckDueCount = deckCards.filter(
              (c) => !c.mastered || c.nextReviewAt <= now
            ).length;
            const progress =
              deckCards.length > 0 ? Math.round((masteredCount / deckCards.length) * 100) : 0;
            const chaptersCount = new Set(deckCards.map((c) => c.chapterTitle)).size;

            return (
              <div
                key={deck.id}
                onClick={() => onOpenDeck(deck.id)}
                className="cursor-pointer ice-card stage-card rounded-2xl px-4 py-3.5 space-y-2.5 active:scale-[0.99]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-sm font-semibold truncate">{deck.title}</h3>
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium app-ice-soft shrink-0">
                      {deck.subcategory}
                    </span>
                  </div>
                  {deckDueCount > 0 ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold app-amber-soft shrink-0">
                      待复习 {deckDueCount}
                    </span>
                  ) : (
                    <span className="text-[11px] app-text-3 shrink-0">已巩固</span>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] app-text-2">
                  <span>
                    {chaptersCount} 章 · {deckCards.length} 张句卡 · 已熟记 {masteredCount} 张
                  </span>
                  <span className="font-semibold app-ice">{progress}%</span>
                </div>

                <div className="h-1.5 rounded-full ice-surface-2 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${progress}%`, background: 'var(--app-ice)' }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
