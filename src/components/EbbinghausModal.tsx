import React, { useMemo, useState } from 'react';
import type { StudyCard, StudyDeck, StudyStats, SubjectSpace } from '../types';
import { IconPlus, IconTrash } from './Icons';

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
  { name: '标准艾宾浩斯', desc: '均衡长效', days: [1, 2, 4, 7, 15, 30] },
  { name: '期末周冲刺', desc: '7天高频强化', days: [1, 1, 2, 3, 5, 7] },
  { name: '考研长线', desc: '60天抗遗忘', days: [1, 3, 7, 14, 30, 60] },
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
  // Multi-level independent scope selector: Subject -> Subcategory OR Individual Study Deck Task
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(initialSubjectId || 'all');
  const [selectedSubcat, setSelectedSubcat] = useState<string>(initialSubcategory || '全部');
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');

  const [selectedNodeIdx, setSelectedNodeIdx] = useState<number>(0);
  const [editing, setEditing] = useState<boolean>(false);
  const [newDayInput, setNewDayInput] = useState<string>('');

  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || null;

  // Filter decks available for the selected subject + subcategory
  const availableDecks = useMemo(() => {
    return decks.filter((d) => {
      if (selectedSubjectId !== 'all' && d.subjectId !== selectedSubjectId) return false;
      if (selectedSubcat !== '全部' && d.subcategory !== selectedSubcat) return false;
      return true;
    });
  }, [decks, selectedSubjectId, selectedSubcat]);

  // Unique scope key so each subject / subcategory / individual deck task has its OWN editable Ebbinghaus schedule!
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

  // Strictly isolated cards belonging to THIS selected subject / category / task
  const scopedCards = useMemo(() => {
    return cards.filter((c) => {
      if (selectedDeckId !== 'all') return c.deckId === selectedDeckId;
      if (selectedSubjectId !== 'all' && c.subjectId !== selectedSubjectId) return false;
      if (selectedSubcat !== '全部' && c.subcategory !== selectedSubcat) return false;
      return true;
    });
  }, [cards, selectedSubjectId, selectedSubcat, selectedDeckId]);

  // Real-time tracking strictly from cards that have ACTUALLY started being memorized in this scope
  const now = Date.now();
  const todayStart = new Date().setHours(0, 0, 0, 0);
  const studiedCards = useMemo(
    () => scopedCards.filter((c) => Boolean(c.firstStudiedAt || c.lastReviewedAt || c.mastered)),
    [scopedCards]
  );
  const hasStarted = studiedCards.length > 0;
  const dueCount = scopedCards.filter((c) => !c.mastered || c.nextReviewAt <= now).length;
  const masteredCount = scopedCards.filter((c) => c.mastered).length;
  const reviewedToday = scopedCards.filter((c) => (c.lastReviewedAt || 0) >= todayStart).length;

  // Earliest start timestamp for THIS scope (determines real elapsed days on X-axis!)
  const earliestStartTs = useMemo(() => {
    if (!hasStarted) return null;
    return Math.min(
      ...studiedCards.map((c) => c.firstStudiedAt || c.lastReviewedAt || now)
    );
  }, [hasStarted, studiedCards, now]);

  const elapsedDays = earliestStartTs
    ? Math.max(0.05, (now - earliestStartTs) / (86400 * 1000))
    : 0;

  const currentRetentionPct = !hasStarted
    ? 0
    : Math.round(
        studiedCards.reduce((sum, c) => {
          const base = c.mastered ? 76 + Math.min(24, c.reviewStage * 5) : 38 + c.reviewStage * 8;
          const overdueHours = Math.max(0, (now - c.nextReviewAt) / (3600 * 1000));
          const decay = overdueHours > 0 ? Math.min(48, Math.round(Math.log1p(overdueHours) * 11)) : 0;
          return sum + Math.max(12, Math.min(100, base - decay));
        }, 0) / studiedCards.length
      );

  const activeScopeLabel = useMemo(() => {
    if (selectedDeckId !== 'all') {
      const dk = decks.find((d) => d.id === selectedDeckId);
      return dk ? `任务「${dk.title}」` : '指定任务';
    }
    if (selectedSubjectId === 'all') return '全部学科汇总';
    return selectedSubcat === '全部'
      ? `${activeSubject?.name || ''}（全部）`
      : `${activeSubject?.name || ''} · ${selectedSubcat}`;
  }, [selectedDeckId, decks, selectedSubjectId, selectedSubcat, activeSubject]);

  // Build exact Ebbinghaus coordinate chart
  const chart = useMemo(() => {
    const padL = 34;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const W = 330;
    const H = 182;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxDay = Math.max(30, ...activeIntervals, Math.ceil(elapsedDays));
    const mapX = (day: number) =>
      padL + (Math.log1p(Math.max(0, day) * 1.6) / Math.log1p(maxDay * 1.6)) * plotW;
    const mapY = (pct: number) => padT + (1 - Math.max(0, Math.min(100, pct)) / 100) * plotH;

    // Natural unreviewed Ebbinghaus decay curve
    const naturalPts: string[] = [];
    for (let i = 0; i <= 48; i++) {
      const u = i / 48;
      const day = (Math.exp(u * Math.log1p(maxDay * 1.6)) - 1) / 1.6;
      const ret = 20 + 80 * Math.exp(-1.18 * Math.pow(day, 0.44));
      naturalPts.push(`${i === 0 ? 'M' : 'L'} ${mapX(day).toFixed(1)} ${mapY(ret).toFixed(1)}`);
    }

    // Planned sawtooth reinforcement curve for this scope's intervals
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
    });

    if (prevDay < maxDay) {
      const tailEnd = mapX(maxDay);
      const tailY = mapY(Math.max(82, prevPct - 7));
      reinforcedPath += ` Q ${((mapX(prevDay) + tailEnd) / 2).toFixed(1)} ${mapY(prevPct - 2).toFixed(1)}, ${tailEnd.toFixed(1)} ${tailY.toFixed(1)}`;
    }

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
      nodes,
      nowX,
      nowY,
    };
  }, [activeIntervals, studiedCards, elapsedDays, earliestStartTs, hasStarted, currentRetentionPct]);

  const activeNode = chart.nodes[Math.min(selectedNodeIdx, chart.nodes.length - 1)] || null;

  const updateSingleDay = (idx: number, raw: string) => {
    const val = Math.max(1, Math.min(180, parseInt(raw, 10) || 1));
    const next = [...activeIntervals];
    next[idx] = val;
    onUpdateScopeIntervals(scopeKey, next.sort((a, b) => a - b));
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
        className="w-full max-w-[412px] max-h-[88vh] overflow-y-auto no-scrollbar rounded-t-3xl sheet-surface p-5 space-y-3.5"
        style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 22px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold truncate">艾宾浩斯遗忘曲线</h3>
            <p className="text-[11px] app-text-3 mt-0.5 truncate">
              当前追踪：{activeScopeLabel}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                editing ? 'app-ice-soft' : 'ice-surface-2 app-text-2'
              }`}
            >
              {editing ? '完成编辑' : '编辑曲线'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-1 text-xs app-text-2"
            >
              关闭
            </button>
          </div>
        </div>

        {/* Multi-Scope Switcher: Subject -> Subcategory -> Specific Day/Deck Task */}
        <div className="space-y-2 text-xs">
          {/* Row 1: Subject Switcher */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setSelectedSubjectId('all');
                setSelectedSubcat('全部');
                setSelectedDeckId('all');
              }}
              className={`px-2.5 py-1 rounded-full font-medium transition ${
                selectedSubjectId === 'all' ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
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
                className={`px-2.5 py-1 rounded-full font-medium transition ${
                  selectedSubjectId === s.id ? 'app-ink-bg' : 'ice-surface-2 app-text-2'
                }`}
              >
                {s.name}
              </button>
            ))}
          </div>

          {/* Row 2: Subcategory & Individual Deck Task Picker */}
          {(activeSubject && activeSubject.subcategories.length > 1) || availableDecks.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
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
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-medium transition ${
                      selectedDeckId === 'all' && selectedSubcat === sc
                        ? 'app-ice-soft'
                        : 'ice-surface-2 app-text-3'
                    }`}
                  >
                    {sc === '全部' ? '全部分类' : sc}
                  </button>
                ))}
              {availableDecks.map((dk) => (
                <button
                  key={dk.id}
                  type="button"
                  onClick={() => setSelectedDeckId(dk.id)}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-medium transition max-w-[160px] truncate ${
                    selectedDeckId === dk.id ? 'app-amber-soft' : 'ice-surface-2 app-text-3'
                  }`}
                >
                  {formatDateBadge(dk.createdAt)} · {dk.title}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* TOP: Detailed Coordinate Ebbinghaus Chart (X = Time, Y = Memory Retention %) */}
        <div className="p-3 rounded-2xl ice-surface-2 space-y-2">
          <div className="flex items-center justify-between text-[11px] app-text-2 px-0.5">
            <span>纵轴：记忆保持率 (%)</span>
            <span
              className={`px-2 py-0.5 rounded-md font-medium ${
                !hasStarted ? 'ice-card app-text-3' : 'app-ice-soft'
              }`}
            >
              {!hasStarted
                ? '尚未开始记忆（待首次启动）'
                : `已追踪 ${elapsedDays < 1 ? '今天' : `第 ${Math.ceil(elapsedDays)} 天`} · 保持 ${currentRetentionPct}%`}
            </span>
          </div>

          <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="w-full h-auto overflow-visible select-none">
            {[0, 25, 50, 75, 100].map((pct) => {
              const y = chart.mapY(pct);
              return (
                <g key={pct}>
                  <line
                    x1={chart.padL}
                    y1={y}
                    x2={chart.W - chart.padR}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={pct === 0 ? 0.2 : 0.08}
                    strokeWidth={1}
                  />
                  <text
                    x={chart.padL - 5}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="9"
                    fill="var(--app-text-3)"
                  >
                    {pct}%
                  </text>
                </g>
              );
            })}

            {/* Natural Unreviewed Forgetting Curve (Dashed) */}
            <path
              d={chart.naturalPath}
              fill="none"
              stroke="var(--app-text-3)"
              strokeWidth={1.4}
              strokeDasharray="4 4"
              opacity={0.7}
            />

            {/* Reinforced Sawtooth Curve (subtle guide when unstarted, solid vivid once started!) */}
            <path
              d={chart.reinforcedPath}
              fill="none"
              stroke="var(--app-ice)"
              strokeWidth={hasStarted ? 2.2 : 1.5}
              strokeDasharray={hasStarted ? undefined : '3 3'}
              opacity={hasStarted ? 1 : 0.55}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Real-Time Current Position Anchor ("今") strictly when this scope has started */}
            {hasStarted && chart.nowX !== null && chart.nowY !== null && (
              <g>
                <line
                  x1={chart.nowX}
                  y1={chart.nowY}
                  x2={chart.nowX}
                  y2={chart.mapY(0)}
                  stroke="var(--app-ice)"
                  strokeWidth={1.2}
                  opacity={0.45}
                />
                <circle cx={chart.nowX} cy={chart.nowY} r={7} fill="var(--app-ice)" opacity={0.22} />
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

            {/* Tappable Key Memory Checkpoints */}
            {chart.nodes.map((node) => {
              const active = node.idx === selectedNodeIdx;
              return (
                <g
                  key={node.idx}
                  onClick={() => setSelectedNodeIdx(node.idx)}
                  className="cursor-pointer"
                >
                  {active && (
                    <line
                      x1={node.x}
                      y1={node.yBoost}
                      x2={node.x}
                      y2={chart.mapY(0)}
                      stroke="var(--app-amber)"
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.75}
                    />
                  )}
                  <circle
                    cx={node.x}
                    cy={node.yDrop}
                    r={active ? 4.4 : 2.8}
                    fill={active ? 'var(--app-amber)' : 'var(--app-surface-solid)'}
                    stroke="var(--app-amber)"
                    strokeWidth={1.6}
                  />
                  <circle
                    cx={node.x}
                    cy={node.yBoost}
                    r={active ? 4.8 : 3}
                    fill={active ? 'var(--app-ice)' : 'var(--app-surface-solid)'}
                    stroke="var(--app-ice)"
                    strokeWidth={1.8}
                  />
                  <text
                    x={node.x}
                    y={chart.H - 6}
                    textAnchor="middle"
                    fontSize="9"
                    fontWeight={active ? 700 : 500}
                    fill={active ? 'var(--app-ice)' : 'var(--app-text-3)'}
                  >
                    {node.day}天
                  </text>
                </g>
              );
            })}

            <text x={chart.padL} y={chart.H - 6} textAnchor="middle" fontSize="9" fill="var(--app-text-3)">
              初记
            </text>
          </svg>

          <div className="flex items-center justify-between text-[10px] app-text-3 px-0.5">
            <span>横轴：自首次记忆起经过的时间（天）</span>
            <span>{hasStarted ? '蓝点 = 当前真实保持率' : '虚线 = 预设记忆曲线模板'}</span>
          </div>
        </div>

        {/* Selected Node Key Details */}
        {activeNode && (
          <div className="p-3.5 rounded-2xl ice-surface-2 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                节点 #{activeNode.idx + 1} · 第 {activeNode.day} 天复习
                {activeNode.targetDateStr ? `（${activeNode.targetDateStr}）` : ''}
              </span>
              <span className="px-2 py-0.5 rounded-md app-ice-soft font-medium shrink-0">
                {activeNode.stageCards} 张卡在此节点
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl ice-card">
                <div className="text-[11px] app-text-3">复习前遗忘临界</div>
                <div className="text-sm font-bold app-amber mt-0.5">约 {activeNode.dropPct}%</div>
              </div>
              <div className="p-2.5 rounded-xl ice-card">
                <div className="text-[11px] app-text-3">巩固后记忆拉升</div>
                <div className="text-sm font-bold app-ice mt-0.5">约 {activeNode.boostPct}%</div>
              </div>
            </div>
            {!hasStarted && (
              <p className="text-[11px] app-text-2 leading-5">
                「{activeScopeLabel}」当前还没有背诵记录。在你开始背诵并标记第一张卡片后，系统将从那一刻精确计时并实时追踪这条曲线。
              </p>
            )}
          </div>
        )}

        {/* Independent Editable Intervals for THIS Selected Scope */}
        {editing && (
          <div className="p-3.5 rounded-2xl ice-surface-2 space-y-3 text-xs border app-hairline">
            <div className="font-semibold">
              单独编辑「{activeScopeLabel}」的复习节点（天）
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
                  className="p-2 rounded-xl ice-card text-left hover:opacity-90 transition"
                >
                  <div className="font-semibold text-[11px]">{p.name}</div>
                  <div className="text-[10px] app-text-3 mt-0.5">{p.desc}</div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {activeIntervals.map((day, idx) => (
                <div
                  key={`${scopeKey}_${idx}_${day}`}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-xl ice-card"
                >
                  <span className="text-[11px] app-text-3">#{idx + 1}</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    defaultValue={day}
                    onBlur={(e) => updateSingleDay(idx, e.target.value)}
                    className="w-10 text-center bg-transparent font-semibold focus:outline-none"
                  />
                  <span className="text-[11px] app-text-3">天</span>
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

        {/* Scoped Summary Stats */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-2.5 rounded-2xl ice-surface-2">
            <div className="text-sm font-bold app-ice">{scopedCards.length} 句</div>
            <div className="text-[11px] app-text-2 mt-0.5">本分类总卡</div>
          </div>
          <div className="p-2.5 rounded-2xl ice-surface-2">
            <div className="text-sm font-bold app-amber">{dueCount} 句</div>
            <div className="text-[11px] app-text-2 mt-0.5">当前待巩固</div>
          </div>
          <div className="p-2.5 rounded-2xl ice-surface-2">
            <div className="text-sm font-bold">
              {reviewedToday} / {masteredCount}
            </div>
            <div className="text-[11px] app-text-2 mt-0.5">今日/已掌握</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onStartReview(
              selectedSubjectId !== 'all' ? selectedSubjectId : undefined,
              selectedDeckId !== 'all' ? selectedDeckId : undefined
            )
          }
          className="w-full py-2.5 rounded-xl app-ink-bg text-xs font-semibold"
        >
          {scopedCards.length === 0
            ? '去导入文档开启本分类记忆'
            : dueCount > 0
            ? `开始巩固「${activeScopeLabel}」(${dueCount} 句)`
            : `前往「${activeScopeLabel}」拼卡页`}
        </button>

        <div className="text-center text-[11px] app-text-3">
          全局累计连续打卡 {stats.streakDays} 天 · 不同学科与任务独立计时互不干扰
        </div>
      </div>
    </div>
  );
};
