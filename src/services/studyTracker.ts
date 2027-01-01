import type { ReviewRating, StudyCard, StudyStats } from '../types';

export function getLocalDateStr(ts = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalDayStart(ts = Date.now()): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function computeNextStreak(stats: StudyStats, nowTs = Date.now()): StudyStats {
  const todayStr = getLocalDateStr(nowTs);
  if (stats.lastStudyDate === todayStr) {
    return stats;
  }
  const yesterdayStr = getLocalDateStr(nowTs - 86400 * 1000);
  const nextDays =
    stats.lastStudyDate === yesterdayStr ? Math.max(1, stats.streakDays + 1) : 1;
  return {
    ...stats,
    streakDays: nextDays,
    lastStudyDate: todayStr,
  };
}

export function resolveCardIntervals(
  card: StudyCard,
  ebbinghausByScope: Record<string, number[]> | undefined,
  defaultIntervals: number[]
): number[] {
  const fallback = defaultIntervals.length > 0 ? defaultIntervals : [1, 2, 4, 7, 15, 30];
  if (!ebbinghausByScope) return fallback;
  const byDeck = ebbinghausByScope[`deck:${card.deckId}`];
  if (byDeck && byDeck.length > 0) return byDeck;
  const bySubcat = ebbinghausByScope[`subcat:${card.subjectId}:${card.subcategory}`];
  if (bySubcat && bySubcat.length > 0) return bySubcat;
  const bySubj = ebbinghausByScope[`subj:${card.subjectId}`];
  if (bySubj && bySubj.length > 0) return bySubj;
  return fallback;
}

export function isCardStudied(card: StudyCard): boolean {
  return Boolean(
    card.firstStudiedAt ||
      card.lastReviewedAt ||
      card.mastered ||
      (card.practiceCount || 0) > 0
  );
}

/**
 * Unified, realistic Ebbinghaus retention percentage (0..100) for any studied card.
 * Distinguishes passive exposure (cloze peek / audio listen) from explicit fuzzy/mastered consolidation.
 */
export function computeCardRetention(card: StudyCard, nowTs = Date.now()): number {
  const count = Math.max(1, card.practiceCount || card.reviewHistory?.length || 1);
  if (card.mastered) {
    const base = 78 + Math.min(22, card.reviewStage * 5);
    const overdueHours = Math.max(0, (nowTs - card.nextReviewAt) / (3600 * 1000));
    const decay = overdueHours > 0 ? Math.min(48, Math.round(Math.log1p(overdueHours) * 11)) : 0;
    return Math.max(16, Math.min(100, base - decay));
  }

  const lastTs = card.lastReviewedAt || card.firstStudiedAt || nowTs;
  const elapsedHours = Math.max(0, (nowTs - lastTs) / (3600 * 1000));
  const base =
    card.lastRating === 'fuzzy'
      ? 56 + Math.min(20, count * 4)
      : card.lastRating === 'forgot'
      ? 36 + Math.min(18, count * 3)
      : 44 + Math.min(26, count * 5); // passive cloze peek or audio listen
  const decay = Math.min(36, Math.round(Math.log1p(elapsedHours) * 7.5));
  return Math.max(14, Math.min(86, base - decay));
}

export function computeScopeRetention(cards: StudyCard[], nowTs = Date.now()): number {
  const studied = cards.filter(isCardStudied);
  if (studied.length === 0) return 0;
  const total = studied.reduce((sum, c) => sum + computeCardRetention(c, nowTs), 0);
  return Math.round(total / studied.length);
}

/**
 * Applies an explicit memory recall rating (forgot / fuzzy / mastered) from Studio or Focus mode.
 * Always logs a valid review timestamp so revisiting an already-mastered card advances its Ebbinghaus stage smoothly.
 */
export function applyReviewRating(
  card: StudyCard,
  rating: ReviewRating,
  intervals: number[],
  nowTs = Date.now()
): StudyCard {
  const safeIntervals = intervals.length > 0 ? intervals : [1, 2, 4, 7, 15, 30];
  const history = [...(card.reviewHistory || []), nowTs].slice(-60);
  const practiceCount = (card.practiceCount || card.reviewHistory?.length || 0) + 1;
  const firstStudiedAt = card.firstStudiedAt || card.lastReviewedAt || nowTs;

  if (rating === 'forgot') {
    return {
      ...card,
      mastered: false,
      reviewStage: 0,
      lastRating: 'forgot',
      firstStudiedAt,
      lastReviewedAt: nowTs,
      reviewHistory: history,
      practiceCount,
      nextReviewAt: nowTs, // immediately due for reinforcement
    };
  }

  if (rating === 'fuzzy') {
    const nextStage = Math.max(0, Math.min(safeIntervals.length - 1, card.reviewStage));
    const hours = Math.max(12, Math.min(24, safeIntervals[0] * 12));
    return {
      ...card,
      mastered: false,
      reviewStage: nextStage,
      lastRating: 'fuzzy',
      firstStudiedAt,
      lastReviewedAt: nowTs,
      reviewHistory: history,
      practiceCount,
      nextReviewAt: nowTs + hours * 3600 * 1000,
    };
  }

  // 'mastered': advance stage if previously mastered (consolidating again) or enter stage 0/1
  const nextStage = card.mastered
    ? Math.min(safeIntervals.length - 1, card.reviewStage + 1)
    : Math.min(safeIntervals.length - 1, Math.max(0, card.reviewStage));
  const waitDays = safeIntervals[nextStage] || 1;
  return {
    ...card,
    mastered: true,
    reviewStage: nextStage,
    lastRating: 'mastered',
    firstStudiedAt,
    lastReviewedAt: nowTs,
    reviewHistory: history,
    practiceCount,
    nextReviewAt: nowTs + waitDays * 86400 * 1000,
  };
}

/**
 * Applies a passive study touch (revealing cloze blanks in Studio or completing audio playback in Player/ASMR).
 * Uses a cooldown window so repeated clicks/loops within a few minutes don't artificially inflate counts.
 */
export function applyPassivePractice(
  card: StudyCard,
  nowTs = Date.now(),
  cooldownMs = 5 * 60 * 1000
): { card: StudyCard; recorded: boolean } {
  const alreadyStarted = isCardStudied(card);
  if (alreadyStarted && card.lastReviewedAt && nowTs - card.lastReviewedAt < cooldownMs) {
    return { card, recorded: false };
  }

  const history = [...(card.reviewHistory || []), nowTs].slice(-60);
  const practiceCount = (card.practiceCount || card.reviewHistory?.length || 0) + 1;
  return {
    recorded: true,
    card: {
      ...card,
      firstStudiedAt: card.firstStudiedAt || card.lastReviewedAt || nowTs,
      lastReviewedAt: nowTs,
      reviewHistory: history,
      practiceCount,
    },
  };
}
