import { ReviewRating, SRSCardState, SRSStage } from '../types/flashcard';

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export const SRS_STAGE_LABELS: Record<SRSStage, string> = {
  learn: 'Learn',
  beginner_1: 'Beginner 1',
  beginner_2: 'Beginner 2',
  beginner_3: 'Beginner 3',
  beginner_4: 'Beginner 4',
  intermediate_1: 'Intermediate 1',
  intermediate_2: 'Intermediate 2',
  expert: 'Expert',
  mastered: 'Mastered',
};

export const SRS_STAGE_ORDER: Record<SRSStage, number> = {
  learn: 0,
  beginner_1: 1,
  beginner_2: 2,
  beginner_3: 3,
  beginner_4: 4,
  intermediate_1: 5,
  intermediate_2: 6,
  expert: 7,
  mastered: 8,
};

export function shuffleArray<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createShuffledRankMap(ids: readonly string[]): Record<string, number> {
  const shuffled = shuffleArray(ids);
  const ranks: Record<string, number> = {};
  shuffled.forEach((id, idx) => {
    ranks[id] = idx;
  });
  return ranks;
}

export const TEST_REVIEWABLE_STAGES: SRSStage[] = [
  'beginner_1',
  'beginner_2',
  'beginner_3',
  'beginner_4',
  'intermediate_1',
  'intermediate_2',
  'expert',
];

function getStageIntervalMs(stage: SRSStage): number {
  switch (stage) {
    case 'learn':
      return 0;
    case 'beginner_1':
      return 4 * HOUR_MS;
    case 'beginner_2':
      return 8 * HOUR_MS;
    case 'beginner_3':
      return 1 * DAY_MS;
    case 'beginner_4':
      return 2 * DAY_MS;
    case 'intermediate_1':
      return 1 * WEEK_MS;
    case 'intermediate_2':
      return 2 * WEEK_MS;
    case 'expert':
      return 4 * WEEK_MS;
    case 'mastered':
      return 0;
  }
}

/**
 * Graduates a kanji reading card out of Learning Mode into its canonical SRS card
 * at Beginner 1 (4 hours later).
 *
 * When unlocking a new reading for a kanji already in SRS:
 * - Resets the kanji's SRS back to Beginner 1.
 * - If the original card was Intermediate 1 or higher, pauses all prior readings
 *   until the kanji returns to Intermediate 1.
 * - If the original card was Beginner (1-4), tests only the new reading through
 *   Beginner 2, then returns to randomization at Beginner 3.
 */
export function graduateFromLearningToQueue(
  canonicalId: string,
  now = Date.now(),
  existing?: SRSCardState,
  unlockedReading?: string
): SRSCardState {
  if (!existing) {
    return {
      id: canonicalId,
      stage: 'beginner_1',
      completedAt: now,
      nextReviewAt: now + 4 * HOUR_MS,
      lastReviewedAt: now,
      correctCount: 1,
      incorrectCount: 0,
      unlockedReadings: unlockedReading ? [unlockedReading] : undefined,
      pausedReadings: [],
      focusedReading: null,
      focusUntilStage: null,
    };
  }

  const prevReadings = existing.unlockedReadings ?? [];
  const nextReadings =
    unlockedReading && !prevReadings.includes(unlockedReading)
      ? [...prevReadings, unlockedReading]
      : [...prevReadings];

  // Re-learning a reading that was already unlocked leaves existing unlock/pause set intact
  if (!unlockedReading || prevReadings.includes(unlockedReading)) {
    return {
      ...existing,
      id: canonicalId,
      stage: 'beginner_1',
      completedAt: now,
      nextReviewAt: now + 4 * HOUR_MS,
      lastReviewedAt: now,
      correctCount: existing.correctCount + 1,
      unlockedReadings: nextReadings.length > 0 ? nextReadings : undefined,
    };
  }

  const wasIntermediateOrHigher =
    SRS_STAGE_ORDER[existing.stage] >= SRS_STAGE_ORDER['intermediate_1'];

  if (wasIntermediateOrHigher) {
    // Pause all prior readings until the kanji returns to Intermediate 1
    const paused = Array.from(
      new Set([...(existing.pausedReadings ?? []), ...prevReadings])
    ).filter((r) => r !== unlockedReading);

    return {
      ...existing,
      id: canonicalId,
      stage: 'beginner_1',
      completedAt: now,
      nextReviewAt: now + 4 * HOUR_MS,
      lastReviewedAt: now,
      correctCount: existing.correctCount + 1,
      unlockedReadings: nextReadings,
      pausedReadings: paused,
      focusedReading: unlockedReading,
      focusUntilStage: 'intermediate_1',
    };
  }

  // Original card was Beginner (or Learn): focus new reading through Beginner 2, then randomize at Beginner 3
  const preservedPaused = (existing.pausedReadings ?? []).filter((r) => r !== unlockedReading);
  return {
    ...existing,
    id: canonicalId,
    stage: 'beginner_1',
    completedAt: now,
    nextReviewAt: now + 4 * HOUR_MS,
    lastReviewedAt: now,
    correctCount: existing.correctCount + 1,
    unlockedReadings: nextReadings,
    pausedReadings: preservedPaused,
    focusedReading: unlockedReading,
    focusUntilStage:
      existing.focusUntilStage === 'intermediate_1' ? 'intermediate_1' : 'beginner_3',
  };
}

/**
 * Creates a ready-for-review SRS state at a given stage for test seeding,
 * with `completedAt` backdated so `nextReviewAt <= now`.
 */
export function createSeededReviewState(
  id: string,
  stage: SRSStage,
  now = Date.now(),
  extraPastMs = 60 * 1000
): SRSCardState {
  const interval = getStageIntervalMs(stage);
  const completedAt = now - interval - extraPastMs;
  return {
    id,
    stage,
    completedAt,
    nextReviewAt: completedAt + interval,
    lastReviewedAt: completedAt,
    correctCount:
      stage === 'expert'
        ? 7
        : stage === 'intermediate_2'
          ? 6
          : stage === 'intermediate_1'
            ? 5
            : 1,
    incorrectCount: 0,
  };
}

function getNextStageOnCorrect(stage: SRSStage): { stage: SRSStage; intervalMs: number } {
  switch (stage) {
    case 'learn':
      return { stage: 'beginner_1', intervalMs: 4 * HOUR_MS };
    case 'beginner_1':
      return { stage: 'beginner_2', intervalMs: 8 * HOUR_MS };
    case 'beginner_2':
      return { stage: 'beginner_3', intervalMs: 1 * DAY_MS };
    case 'beginner_3':
      return { stage: 'beginner_4', intervalMs: 2 * DAY_MS };
    case 'beginner_4':
      return { stage: 'intermediate_1', intervalMs: 1 * WEEK_MS };
    case 'intermediate_1':
      return { stage: 'intermediate_2', intervalMs: 2 * WEEK_MS };
    case 'intermediate_2':
      return { stage: 'expert', intervalMs: 4 * WEEK_MS };
    case 'expert':
      return { stage: 'mastered', intervalMs: 0 };
    case 'mastered':
      return { stage: 'mastered', intervalMs: 0 };
  }
}

function getNextStageOnIncorrect(stage: SRSStage): { stage: SRSStage; intervalMs: number } {
  switch (stage) {
    case 'learn':
      return { stage: 'learn', intervalMs: 60 * 1000 };
    case 'beginner_1':
      return { stage: 'beginner_1', intervalMs: 4 * HOUR_MS };
    case 'beginner_2':
      return { stage: 'beginner_1', intervalMs: 4 * HOUR_MS };
    case 'beginner_3':
      return { stage: 'beginner_2', intervalMs: 8 * HOUR_MS };
    case 'beginner_4':
      return { stage: 'beginner_3', intervalMs: 1 * DAY_MS };
    case 'intermediate_1':
      return { stage: 'beginner_4', intervalMs: 2 * DAY_MS };
    case 'intermediate_2':
      return { stage: 'intermediate_1', intervalMs: 1 * WEEK_MS };
    case 'expert':
      return { stage: 'intermediate_2', intervalMs: 2 * WEEK_MS };
    case 'mastered':
      return { stage: 'mastered', intervalMs: 0 };
  }
}

export function computeNextSRSState(
  current: SRSCardState,
  rating: ReviewRating,
  now = Date.now()
): SRSCardState {
  if (rating === 'incorrect') {
    const { stage, intervalMs } = getNextStageOnIncorrect(current.stage);
    return {
      ...current,
      stage,
      completedAt: now,
      nextReviewAt: now + intervalMs,
      lastReviewedAt: now,
      incorrectCount: current.incorrectCount + 1,
    };
  }

  const { stage, intervalMs } = getNextStageOnCorrect(current.stage);

  // Resume randomization / unpause readings once the target stage is reached
  let nextPaused = current.pausedReadings;
  let nextFocused = current.focusedReading ?? null;
  let nextFocusUntil = current.focusUntilStage ?? null;

  if (SRS_STAGE_ORDER[stage] >= SRS_STAGE_ORDER['intermediate_1']) {
    nextPaused = [];
    nextFocused = null;
    nextFocusUntil = null;
  } else if (
    nextFocusUntil === 'beginner_3' &&
    SRS_STAGE_ORDER[stage] >= SRS_STAGE_ORDER['beginner_3']
  ) {
    nextFocused = null;
    nextFocusUntil = null;
  }

  if (stage === 'mastered') {
    return {
      ...current,
      stage: 'mastered',
      completedAt: now,
      nextReviewAt: Number.MAX_SAFE_INTEGER,
      lastReviewedAt: now,
      correctCount: current.correctCount + 1,
      pausedReadings: nextPaused,
      focusedReading: nextFocused,
      focusUntilStage: nextFocusUntil,
    };
  }

  return {
    ...current,
    stage,
    completedAt: now,
    nextReviewAt: now + intervalMs,
    lastReviewedAt: now,
    correctCount: current.correctCount + 1,
    pausedReadings: nextPaused,
    focusedReading: nextFocused,
    focusUntilStage: nextFocusUntil,
  };
}

export function isCardDueForReview(srs: SRSCardState, now = Date.now()): boolean {
  return srs.stage !== 'mastered' && srs.nextReviewAt <= now;
}

export function getDueReviewStates(
  srsById: Record<string, SRSCardState>,
  now = Date.now(),
  rankById?: Record<string, number>
): SRSCardState[] {
  return Object.values(srsById)
    .filter((s) => isCardDueForReview(s, now))
    .sort((a, b) => {
      const stageDiff = SRS_STAGE_ORDER[a.stage] - SRS_STAGE_ORDER[b.stage];
      if (stageDiff !== 0) return stageDiff;
      if (rankById) {
        const rankA = rankById[a.id] ?? Number.MAX_SAFE_INTEGER;
        const rankB = rankById[b.id] ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
      }
      return a.nextReviewAt - b.nextReviewAt;
    });
}

export function getNextUpcomingReviewAt(
  srsById: Record<string, SRSCardState>,
  now = Date.now()
): number | null {
  let earliest: number | null = null;
  for (const s of Object.values(srsById)) {
    if (s.stage === 'mastered') continue;
    if (s.nextReviewAt > now && (earliest === null || s.nextReviewAt < earliest)) {
      earliest = s.nextReviewAt;
    }
  }
  return earliest;
}

export function formatTimeUntil(targetTimestamp: number, now = Date.now()): string {
  const diffMs = Math.max(0, targetTimestamp - now);
  if (diffMs < 60 * 1000) return 'less than a minute';

  const totalMinutes = Math.ceil(diffMs / (60 * 1000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

/**
 * Strictly selects the next card that is currently due for review (`nextReviewAt <= now`),
 * sorted by SRS stage and randomized rank within each stage.
 * Returns `null` when no cards are ready for review yet.
 */
export function selectNextReviewCardId(
  srsById: Record<string, SRSCardState>,
  justReviewedId?: string,
  now = Date.now(),
  rankById?: Record<string, number>
): string | null {
  const due = getDueReviewStates(srsById, now, rankById);

  if (due.length === 0) {
    return null;
  }

  if (justReviewedId && due[0].id === justReviewedId && due.length > 1) {
    return due[1].id;
  }

  return due[0].id;
}
