import React, { useMemo, useState } from 'react';
import type { StudyCard, StudyDeck, StudyStats, SubjectSpace } from '../types';
import { computeScopeRetention, getLocalDayStart, isCardStudied } from '../services/studyTracker';
import { IconChevronDown, IconPlus, IconSliders, IconTrash, IconX } from './Icons';

interface EbbinghausModalProps {
  subjects: SubjectSpace[];
  decks: StudyDeck[];
  cards: StudyCard[];
  stats: StudyStats;
  initialSubjectId: string;
  initialSubcategory: string;
  defaultIntervals: number[];
  intervalsByScope: Record<string, number[]>;
  onUpdateScopeIntervals: (scopeKey: string, next: number[]) => void;
  onClose: () => void;
  onStartReview: (subjectId?: string, deckId?: string) => void;
}

const PRESETS: Array<{ name: string; desc: string; days: number[] }> = [
  { name: '标准艾宾浩斯', desc: '1·2·4·7·15·30', days: [1, 2, 4, 7, 15, 30] },
  { name: '期末周冲刺', desc: '1·1·2·3·5·7', days: [1, 1, 2, 3, 5, 7] },
  { name: '考研长线', desc: '1·3·7·14·30·60', days: [1, 3, 7, 14, 30, 60] },
];

function formatDateBadge(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export const EbbinghausModal: React.FC<EbbinghausModalProps> = ({
  subjects,
  decks,
  cards,
  stats,
  initialSubjectId,
  initialSubcategory,
  defaultIntervals,
  intervalsByScope,
  onUpdateScopeIntervals,
  onClose,
  onStartReview,
}) => {
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(initialSubjectId || 'all');
  const [selectedSubcat, setSelectedSubcat] = useState<string>(initialSubcategory || '全部');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');

  const [scopeOpen, setScopeOpen] = useState<boolean>(false);
  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number>(0);
  const [editing, setEditing] = useState<boolean>(false);
  const [newDayInput, setNewDayInput] = useState<string>('');

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || null;

  const availableDecks = useMemo(() => {
    return decks.filter((d) => {
      if (selectedSubjectId !== 'all' && d.subjectId !== selectedSubjectId) return false;
      if (selectedSubcat !== '全部' && d.subcategory !== selectedSubcat) return false;
      return true;
    });
  }, [decks, selectedSubjectId, selectedSubcat]);

  const scopeKey =
    selectedDeckId !== 'all'
      ? `deck:${selectedDeckId}`
      : selectedSubjectId === 'all'
      ? 'global'
      : selectedSubcat === '全部'
      ? `subj:${selectedSubjectId}`
      : `subcat:${selectedSubjectId}:${selectedSubcat}`;

  const activeIntervals =
    intervalsByScope[scopeKey] && intervalsByScope[scopeKey].length > 0
      ? intervalsByScope[scopeKey]
      : defaultIntervals.length > 0
      ? defaultIntervals
      : [1, 2, 4, 7, 15, 30];

  const matchedPresetName = useMemo(() => {
    const key = activeIntervals.join(',');
    const found = PRESETS.find((p) => p.days.join(',') === key);
    return found ? found.name : '自定义节奏';
  }, [activeIntervals]);

  const scopedCards = useMemo(() => {
    return cards.filter((c) => {
      if (selectedDeckId !== 'all') return c.deckId === selectedDeckId;
      if (selectedSubjectId !== 'all' && c.subjectId !== selectedSubjectId) return false;
      if (selectedSubcat !== '全部' && c.subcategory !== selectedSubcat) return false;
      return true;
    });
  }, [cards, selectedSubjectId, selectedSubcat, selectedDeckId]);

  const now = Date.now();
  const todayStart = getLocalDayStart(now);
  const studiedCards = useMemo(() => scopedCards.filter(isCardStudied), [scopedCards]);
  const hasStarted = studiedCards.length > 0;
  const dueCount = scopedCards.filter((c) => !c.mastered || c.nextReviewAt <= now).length;
  const reviewedToday = scopedCards.filter((c) => (c.lastReviewedAt || 0) >= todayStart).length;
  const totalPractices = scopedCards.reduce(
    (sum, c) => sum + (c.practiceCount || c.reviewHistory?.length || (c.mastered ? 1 : 0)),
    0
  );

  const earliestStartTs = useMemo(() => {
    if (!hasStarted) return null;
    return Math.min(...studiedCards.map((c) => c.firstStudiedAt || c.lastReviewedAt || now));
  }, [hasStarted, studiedCards, now]);

  const elapsedDays = earliestStartTs
    ? Math.max(0.05, (now - earliestStartTs) / (86400 * 1000))
    : 0;

  const currentRetentionPct = computeScopeRetention(scopedCards, now);

  const activeScopeLabel = useMemo(() => {
    if (selectedDeckId !== 'all') {
      const dk = decks.find((d) => d.id === selectedDeckId);
      return dk ? `卡组「${dk.title}」` : '指定卡组';
    }
    if (selectedSubjectId === 'all') return '全部学科汇总';
    return selectedSubcat === '全部'
      ? `${activeSubject?.name || ''}（全部）`
      : `${activeSubject?.name || ''} · ${selectedSubcat}`;
  }, [selectedDeckId, decks, selectedSubjectId, selectedSubcat, activeSubject]);

  const chart = useMemo(() => {
    const padL = 32;
    const padR = 12;
    const padT = 14;
    const padB = 22;
    const W = 320;
    const H = 152;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxDay = Math.max(30, ...activeIntervals, Math.ceil(elapsedDays));
    const mapX = (day: number) =>
      padL + (Math.log1p(Math.max(0, day) * 1.6) / Math.log1p(maxDay * 1.6)) * plotW;
    const mapY = (pct: number) => padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH;

    const naturalPts: string[] = [];
    for (let i = 0; i <= 48; i++) {
      const u = i / 48;
      const day = (Math.exp(u * Math.log1p(maxDay * 1.6)) - 1) / 1.6;
      const ret = 20 + 80 * Math.exp(-1.18 * Math.pow(day, 0.44));
      naturalPts.push(`${i === 0 ? 'M' : 'L'} ${mapX(day).toFixed(1)} ${mapY(ret).toFixed(1)}`);
    }

    const nodes: Array<{
      idx: number;
      day: number;
      dropPct: number;
      boostPct: number;
      x: number;
      yDrop: number;
      yBoost: number;
      stageCards: number;
      targetDateStr: string | null;
    }> = [];

    let reinforcedPath = `M ${mapX(0).toFixed(1)} ${mapY(100).toFixed(1)}`;
    let prevDay = 0;
    let prevPct = 100;
    let lastX = mapX(0);

    activeIntervals.forEach((day, idx) => {
      const targetDay = Math.max(prevDay + 0.25, day);
      const dt = targetDay - prevDay;
      const stability = 1.6 * Math.pow(1.85, idx);
      const dropPct = Math.max(36, Math.round(prevPct * Math.exp(-dt / stability)));
      const boostPct = Math.min(99, 92 + idx * 1.2);

      const x0 = mapX(prevDay);
      const x1 = mapX(targetDay);
      const y0 = mapY(prevPct);
      const yDrop = mapY(dropPct);
      const yBoost = mapY(boostPct);

      const c1x = x0 + (x1 - x0) * 0.35;
      const c1y = y0 + (yDrop - y0) * 0.72;
      reinforcedPath += ` Q ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${x1.toFixed(1)} ${yDrop.toFixed(1)}`;
      reinforcedPath += ` L ${x1.toFixed(1)} ${yBoost.toFixed(1)}`;

      const stageCards = studiedCards.filter((c) => c.reviewStage === idx).length;
      const targetDateStr = earliestStartTs
        ? formatDateBadge(earliestStartTs + day * 86400 * 1000)
        : null;

      nodes.push({
        idx,
        day,
        dropPct,
        boostPct: Math.round(boostPct),
        x: x1,
        yDrop,
        yBoost,
        stageCards,
        targetDateStr,
      });

      prevDay = targetDay;
      prevPct = boostPct;
      lastX = x1;
    });

    if (prevDay < maxDay) {
      const tailEnd = mapX(maxDay);
      const tailY = mapY(Math.max(82, prevPct - 7));
      reinforcedPath += ` Q ${((mapX(prevDay) + tailEnd) / 2).toFixed(1)} ${mapY(prevPct - 2).toFixed(1)}, ${tailEnd.toFixed(1)} ${tailY.toFixed(1)}`;
      lastX = tailEnd;
    }

    const reinforcedAreaPath = `${reinforcedPath} L ${lastX.toFixed(1)} ${mapY(0).toFixed(1)} L ${mapX(0).toFixed(1)} ${mapY(0).toFixed(1)} Z`;

    const nowX = hasStarted ? mapX(elapsedDays) : null;
    const nowY = hasStarted ? mapY(currentRetentionPct) : null;

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      mapX,
      mapY,
      naturalPath: naturalPts.join(' '),
      reinforcedPath,
      reinforcedAreaPath,
      nodes,
      nowX,
      nowY,
    };
  }, [activeIntervals, studiedCards, elapsedDays, earliestStartTs, hasStarted, currentRetentionPct]);

  const safeNodeIdx = Math.min(selectedNodeIdx, Math.max(0, chart.nodes.length - 1));
  const activeNode = chart.nodes[safeNodeIdx] || null;

  const updateSingleDay = (idx: number, raw: string) => {
    const val = Math.max(1, Math.min(180, parseInt(raw, 10) || 1));
    const next = [...activeIntervals];
    next[idx] = val;
    onUpdateScopeIntervals(
      scopeKey,
      next.sort((a, b) => a - b)
    );
  };

  const removeDay = (idx: number) => {
    if (activeIntervals.length <= 2) return;
    const next = activeIntervals.filter((_, i) => i !== idx);
    onUpdateScopeIntervals(scopeKey, next);
    setSelectedNodeIdx((prev) => Math.min(prev, next.length - 1));
  };

  const addDay = () => {
    const val = parseInt(newDayInput, 10);
    if (!val || val < 1 || val > 180) return;
    const next = [...activeIntervals, val].sort((a, b) => a - b);
    onUpdateScopeIntervals(scopeKey, next);
    setNewDayInput('');
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[412px] max-h-[88vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface px-4 pt-3 space-y-3"
        style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 20px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle Sheet Handle */}
        <div className="w-9 h-1 rounded-full mx-auto opacity-30" style={{ background: 'var(--app-text-3)' }} />

        {/* Clean Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold truncate">艾宾浩斯遗忘曲线</h3>
            <p className="text-[11px] app-text-3 mt-0.5 truncate">
              独立追踪各学科与卡组的真实记忆衰减
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 transition ${
                editing ? 'app-ice-soft font-semibold' : 'ice-card app-text-2'
              }`}
            >
              <IconSliders className="w-3 h-3" />
              <span>{editing ? '完成' : '调节奏'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              title="关闭"
              className="w-7 h-7 rounded-full ice-card flex items-center justify-center app-text-2"
            >
              <IconX className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 1-Line Collapsible Scope Selector Capsule (Replaces 15+ wrapped scope chips!) */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setScopeOpen((v) => !v)}
            className="w-full px-3 py-2 rounded-2xl ice-card flex items-center justify-between gap-2 text-left transition active:scale-[0.99]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold app-ice-soft shrink-0">
                追踪范围
              </span>
              <span className="text-xs font-semibold truncate">{activeScopeLabel}</span>
            </div>
            <IconChevronDown
              className={`w-3.5 h-3.5 app-text-3 shrink-0 transition-transform ${
                scopeOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {scopeOpen && (
            <div className="p-3 rounded-2xl ice-surface-2 space-y-2.5 text-xs ink-wash-anim">
              <div className="space-y-1.5">
                <div className="text-[10px] app-text-3">学科空间</div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSubjectId('all');
                      setSelectedSubcat('全部');
                      setSelectedDeckId('all');
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                      selectedSubjectId === 'all' ? 'app-ink-bg' : 'ice-card app-text-2'
                    }`}
                  >
                    全部学科
                  </button>
                  {subjects.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedSubjectId(s.id);
                        setSelectedSubcat('全部');
                        setSelectedDeckId('all');
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                        selectedSubjectId === s.id ? 'app-ink-bg' : 'ice-card app-text-2'
                      }`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>

              {((activeSubject && activeSubject.subcategories.length > 1) ||
                availableDecks.length > 0) && (
                <div className="space-y-1.5 pt-1 border-t app-hairline">
                  <div className="text-[10px] app-text-3">细分 / 单卡组任务</div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeSubject &&
                      activeSubject.subcategories.length > 1 &&
                      activeSubject.subcategories.map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => {
                            setSelectedSubcat(sc);
                            setSelectedDeckId('all');
                          }}
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition ${
                            selectedDeckId === 'all' && selectedSubcat === sc
                              ? 'app-ice-soft'
                              : 'ice-card app-text-2'
                          }`}
                        >
                          {sc === '全部' ? '全部分类' : sc}
                        </button>
                      ))}
                    {availableDecks.map((dk) => (
                      <button
                        key={dk.id}
                        type="button"
                        onClick={() => {
                          setSelectedDeckId(dk.id);
                          setScopeOpen(false);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition max-w-[165px] truncate ${
                          selectedDeckId === dk.id ? 'app-amber-soft' : 'ice-card app-text-2'
                        }`}
                      >
                        {formatDateBadge(dk.createdAt)} · {dk.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Hero Retention Summary Strip */}
        <div className="px-3.5 py-3 rounded-2xl ice-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] app-text-3">当前记忆保持率</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-2xl font-bold leading-none app-ice">
                {hasStarted ? `${currentRetentionPct}%` : '--'}
              </span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold app-ice-soft">
                {!hasStarted
                  ? '待启动'
                  : elapsedDays < 1
                  ? '今天'
                  : `第 ${Math.ceil(elapsedDays)} 天`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-right shrink-0">
            <div>
              <div className="text-sm font-bold app-amber">{dueCount}</div>
              <div className="text-[10px] app-text-3">待巩固</div>
            </div>
            <div className="w-px h-6 app-hairline border-l" />
            <div>
              <div className="text-sm font-bold">
                {studiedCards.length}/{scopedCards.length}
              </div>
              <div className="text-[10px] app-text-3">已练/总句</div>
            </div>
            <div className="w-px h-6 app-hairline border-l" />
            <div>
              <div className="text-sm font-bold">{stats.streakDays} 天</div>
              <div className="text-[10px] app-text-3">连续打卡</div>
            </div>
          </div>
        </div>

        {/* Upgraded Precision Ebbinghaus Area Chart */}
        <div className="p-3 rounded-2xl ice-card space-y-1.5">
          <div className="flex items-center justify-between text-[10px] app-text-3 px-0.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block w-2.5 h-0.5 rounded-full"
                  style={{ background: 'var(--app-ice)' }}
                />
                巩固曲线
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block w-2.5 border-t border-dashed"
                  style={{ borderColor: 'var(--app-text-3)' }}
                />
                自然遗忘
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-medium app-ice">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: 'var(--app-ice)' }}
              />
              {hasStarted ? `今日已练 ${reviewedToday} 句` : '预设模板'}
            </span>
          </div>

          <svg
            viewBox={`0 0 ${chart.W} ${chart.H}`}
            className="w-full h-auto overflow-visible select-none"
          >
            <defs>
              <linearGradient id="ebbModalAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--app-ice)"
                  stopOpacity={hasStarted ? 0.25 : 0.1}
                />
                <stop offset="100%" stopColor="var(--app-ice)" stopOpacity={0.01} />
              </linearGradient>
            </defs>

            {[0, 50, 100].map((pct) => {
              const y = chart.mapY(pct);
              return (
                <g key={pct}>
                  <line
                    x1={chart.padL}
                    y1={y}
                    x2={chart.W - chart.padR}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={pct === 0 ? 0.16 : 0.08}
                    strokeDasharray={pct === 50 ? '3 3' : undefined}
                    strokeWidth={1}
                  />
                  <text
                    x={chart.padL - 5}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="8.5"
                    fill="var(--app-text-3)"
                  >
                    {pct}%
                  </text>
                </g>
              );
            })}

            {/* Natural Decay Curve */}
            <path
              d={chart.naturalPath}
              fill="none"
              stroke="var(--app-text-3)"
              strokeWidth={1.3}
              strokeDasharray="4 4"
              opacity={0.6}
            />

            {/* Soft Area Fill Under Reinforced Curve */}
            <path d={chart.reinforcedAreaPath} fill="url(#ebbModalAreaGrad)" />

            {/* Reinforced Sawtooth Curve */}
            <path
              d={chart.reinforcedPath}
              fill="none"
              stroke="var(--app-ice)"
              strokeWidth={hasStarted ? 2.1 : 1.5}
              strokeDasharray={hasStarted ? undefined : '3 3'}
              opacity={hasStarted ? 1 : 0.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Current Real-Time Position Anchor */}
            {hasStarted && chart.nowX !== null && chart.nowY !== null && (
              <g>
                <circle cx={chart.nowX} cy={chart.nowY} r={7.5} fill="var(--app-ice)" opacity={0.22} />
                <circle
                  cx={chart.nowX}
                  cy={chart.nowY}
                  r={3.8}
                  fill="var(--app-ice)"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              </g>
            )}

            {/* Tappable Checkpoints */}
            {chart.nodes.map((node) => {
              const active = node.idx === safeNodeIdx;
              return (
                <g
                  key={node.idx}
                  onClick={() => setSelectedNodeIdx(node.idx)}
                  className="cursor-pointer"
                >
                  {active && (
                    <>
                      <line
                        x1={node.x}
                        y1={node.yBoost}
                        x2={node.x}
                        y2={chart.mapY(0)}
                        stroke="var(--app-amber)"
                        strokeWidth={1}
                        strokeDasharray="2 2"
                        opacity={0.7}
                      />
                      <circle cx={node.x} cy={node.yDrop} r={3.4} fill="var(--app-amber)" />
                    </>
                  )}
                  <circle
                    cx={node.x}
                    cy={node.yBoost}
                    r={active ? 4.5 : 2.8}
                    fill={active ? 'var(--app-ice)' : 'var(--app-surface-solid)'}
                    stroke="var(--app-ice)"
                    strokeWidth={1.6}
                  />
                  <text
                    x={node.x}
                    y={chart.H - 4}
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight={active ? 700 : 500}
                    fill={active ? 'var(--app-ice)' : 'var(--app-text-3)'}
                  >
                    {node.day}天
                  </text>
                </g>
              );
            })}

            <text
              x={chart.padL}
              y={chart.H - 4}
              textAnchor="middle"
              fontSize="8.5"
              fill="var(--app-text-3)"
            >
              初记
            </text>
          </svg>
        </div>

        {/* Synced Horizontal Node Timeline + Compact Single-Row Detail */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-0.5 text-[11px]">
            <span className="font-semibold">复习节点节奏（点选查看）</span>
            <span className="app-text-3 text-[10px]">{matchedPresetName}</span>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {chart.nodes.map((node) => {
              const active = node.idx === safeNodeIdx;
              return (
                <button
                  key={node.idx}
                  type="button"
                  onClick={() => setSelectedNodeIdx(node.idx)}
                  className={`flex-1 min-w-[44px] py-1.5 px-1 rounded-xl text-[11px] font-medium transition text-center ${
                    active ? 'app-ice-soft font-semibold' : 'ice-surface-2 app-text-2'
                  }`}
                >
                  {node.day}天
                </button>
              );
            })}
          </div>

          {activeNode && (
            <div className="px-3.5 py-2.5 rounded-2xl ice-card flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-semibold truncate">
                  节点 #{activeNode.idx + 1} · 第 {activeNode.day} 天巩固
                  {activeNode.targetDateStr ? `（${activeNode.targetDateStr}）` : ''}
                </div>
                <div className="text-[11px] app-text-2 mt-0.5">
                  临界 <span className="font-semibold app-amber">{activeNode.dropPct}%</span> → 巩固后{' '}
                  <span className="font-semibold app-ice">{activeNode.boostPct}%</span>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold app-ice-soft shrink-0">
                {activeNode.stageCards} 张卡在此
              </span>
            </div>
          )}

          {!hasStarted && (
            <p className="text-[11px] app-text-3 px-1 leading-5">
              在拼卡里点开挖空核对、用朗读/ASMR 听完，或点击「忘了 / 模糊 / 记牢」都会立刻启动精准追踪。
            </p>
          )}
        </div>

        {/* Collapsible Rhythm Preset & Custom Node Editor */}
        {editing && (
          <div className="p-3.5 rounded-2xl ice-surface-2 space-y-3 text-xs border app-hairline ink-wash-anim">
            <div className="font-semibold">
              单独调整「{activeScopeLabel}」的复习节奏
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    onUpdateScopeIntervals(scopeKey, p.days);
                    setSelectedNodeIdx(0);
                  }}
                  className="p-2 rounded-xl ice-card text-center hover:opacity-90 transition"
                >
                  <div className="font-semibold text-[11px]">{p.name}</div>
                  <div className="text-[10px] app-text-3 mt-0.5">{p.desc}</div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {activeIntervals.map((day, idx) => (
                <div
                  key={`${scopeKey}_${idx}_${day}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-xl ice-card"
                >
                  <span className="text-[10px] app-text-3">#{idx + 1}</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    defaultValue={day}
                    onBlur={(e) => updateSingleDay(idx, e.target.value)}
                    className="w-9 text-center bg-transparent font-semibold focus:outline-none"
                  />
                  <span className="text-[10px] app-text-3">天</span>
                  {activeIntervals.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeDay(idx)}
                      className="app-amber pl-0.5"
                      title="删除节点"
                    >
                      <IconTrash className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="number"
                min={1}
                max={180}
                value={newDayInput}
                onChange={(e) => setNewDayInput(e.target.value)}
                placeholder="新增复习天数（如 10）"
                className="flex-1 px-3 py-2 rounded-xl ice-card focus:outline-none"
              />
              <button
                type="button"
                onClick={addDay}
                className="px-3 py-2 rounded-xl app-ink-bg font-medium inline-flex items-center gap-1"
              >
                <IconPlus className="w-3 h-3" />
                <span>添加</span>
              </button>
            </div>
          </div>
        )}

        {/* Primary CTA */}
        <button
          type="button"
          onClick={() =>
            onStartReview(
              selectedSubjectId !== 'all' ? selectedSubjectId : undefined,
              selectedDeckId !== 'all' ? selectedDeckId : undefined
            )
          }
          className="w-full py-2.5 rounded-2xl app-ink-bg text-xs font-semibold"
        >
          {scopedCards.length === 0
            ? '去导入文档开启本分类记忆'
            : dueCount > 0
            ? `开始巩固「${activeScopeLabel}」(${dueCount} 句)`
            : `前往「${activeScopeLabel}」拼卡页`}
        </button>

        {totalPractices > 0 && (
          <div className="text-center text-[10.5px] app-text-3">
            本范围累计有效练习 {totalPractices} 次 · 学科与卡组独立计时
          </div>
        )}
      </div>
    </div>
  );
};
