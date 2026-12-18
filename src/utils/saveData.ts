import { FlashcardData, SRSCardState, SRSStage, SessionSummary } from '../types/flashcard';
import {
  getCanonicalSrsId,
  getFlashcardById,
  migrateSrsMapToCanonical,
} from './datasetBuilder';
import { isCardDueForReview, selectNextReviewCardId } from './srs';

export interface SavePreferences {
  showFurigana: boolean;
  showStrokeNumbers: boolean;
  highlightTargetYellow: boolean;
}

export interface SaveDataPayload {
  app: 'kotonoha-flashcards';
  version: 1;
  exportedAt: string;
  preferences: SavePreferences;
  srs: Record<string, SRSCardState>;
  learningQueueIds: string[];
  learningInitialCount: number;
  activeReviewId: string | null;
  summaries?: SessionSummary[];
}

export interface HydratedSaveState {
  cardsById: Record<string, FlashcardData>;
  srsById: Record<string, SRSCardState>;
  activeReviewId: string | null;
  learningQueue: FlashcardData[];
  learningInitialCount: number;
  summaries?: SessionSummary[];
  preferences?: Partial<SavePreferences>;
}

const VALID_STAGES = new Set<SRSStage>([
  'learn',
  'beginner_1',
  'beginner_2',
  'beginner_3',
  'beginner_4',
  'intermediate_1',
  'intermediate_2',
  'expert',
  'mastered',
]);

function normalizeStage(raw: unknown): SRSStage | null {
  if (raw === 'practice') return 'intermediate_1';
  if (typeof raw === 'string' && VALID_STAGES.has(raw as SRSStage)) {
    return raw as SRSStage;
  }
  return null;
}

export function serializeSaveData(params: {
  srsById: Record<string, SRSCardState>;
  learningQueue: FlashcardData[];
  learningInitialCount: number;
  activeReviewId: string | null;
  summaries?: SessionSummary[];
  preferences: SavePreferences;
}): string {
  const payload: SaveDataPayload = {
    app: 'kotonoha-flashcards',
    version: 1,
    exportedAt: new Date().toISOString(),
    preferences: params.preferences,
    srs: params.srsById,
    learningQueueIds: params.learningQueue.map((c) => c.id),
    learningInitialCount: params.learningInitialCount,
    activeReviewId: params.activeReviewId,
    summaries: params.summaries,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAndHydrateSaveData(rawJson: string): HydratedSaveState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON format. Please check the file or pasted text.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Save data must be a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  const rawSrs =
    record.srs && typeof record.srs === 'object' && !Array.isArray(record.srs)
      ? (record.srs as Record<string, unknown>)
      : record.srsById && typeof record.srsById === 'object' && !Array.isArray(record.srsById)
        ? (record.srsById as Record<string, unknown>)
        : null;

  if (!rawSrs) {
    throw new Error('Missing "srs" save records in JSON.');
  }

  const rawCardsById =
    record.cardsById && typeof record.cardsById === 'object' && !Array.isArray(record.cardsById)
      ? (record.cardsById as Record<string, FlashcardData>)
      : {};

  const rawNormalizedSrs: Record<string, SRSCardState> = {};

  for (const [key, val] of Object.entries(rawSrs)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const id = typeof item.id === 'string' && item.id ? item.id : key;
    const stage = normalizeStage(item.stage);
    if (!stage) continue;

    const nextReviewAt =
      typeof item.nextReviewAt === 'number' && Number.isFinite(item.nextReviewAt)
        ? item.nextReviewAt
        : Date.now();
    const lastReviewedAt =
      typeof item.lastReviewedAt === 'number' && Number.isFinite(item.lastReviewedAt)
        ? item.lastReviewedAt
        : null;
    const completedAt =
      typeof item.completedAt === 'number' && Number.isFinite(item.completedAt)
        ? item.completedAt
        : lastReviewedAt;
    const correctCount =
      typeof item.correctCount === 'number' && Number.isFinite(item.correctCount)
        ? Math.max(0, Math.floor(item.correctCount))
        : 0;
    const incorrectCount =
      typeof item.incorrectCount === 'number' && Number.isFinite(item.incorrectCount)
        ? Math.max(0, Math.floor(item.incorrectCount))
        : 0;
    const unlockedReadings = Array.isArray(item.unlockedReadings)
      ? item.unlockedReadings.filter((r): r is string => typeof r === 'string' && r.length > 0)
      : undefined;
    const pausedReadings = Array.isArray(item.pausedReadings)
      ? item.pausedReadings.filter((r): r is string => typeof r === 'string' && r.length > 0)
      : undefined;
    const focusedReading =
      typeof item.focusedReading === 'string' && item.focusedReading.length > 0
        ? item.focusedReading
        : null;
    const focusUntilStage = normalizeStage(item.focusUntilStage);

    rawNormalizedSrs[id] = {
      id,
      stage,
      completedAt,
      nextReviewAt,
      lastReviewedAt,
      correctCount,
      incorrectCount,
      unlockedReadings,
      pausedReadings,
      focusedReading,
      focusUntilStage,
    };
  }

  const now = Date.now();
  const { srsById, cardsById } = migrateSrsMapToCanonical(rawNormalizedSrs, rawCardsById, now);

  const learningQueue: FlashcardData[] = [];
  const seenLearningIds = new Set<string>();
  if (Array.isArray(record.learningQueueIds)) {
    for (const rawId of record.learningQueueIds) {
      if (typeof rawId !== 'string') continue;
      const card = getFlashcardById(rawId);
      if (card && !seenLearningIds.has(card.id)) {
        seenLearningIds.add(card.id);
        learningQueue.push(card);
      }
    }
  } else if (Array.isArray(record.learningQueue)) {
    for (const item of record.learningQueue) {
      if (item && typeof item === 'object' && typeof (item as FlashcardData).id === 'string') {
        const card = getFlashcardById((item as FlashcardData).id) ?? (item as FlashcardData);
        if (!seenLearningIds.has(card.id)) {
          seenLearningIds.add(card.id);
          learningQueue.push(card);
        }
      }
    }
  }

  const learningInitialCount =
    typeof record.learningInitialCount === 'number' && Number.isFinite(record.learningInitialCount)
      ? Math.max(learningQueue.length, Math.floor(record.learningInitialCount))
      : learningQueue.length;

  const rawActiveId = typeof record.activeReviewId === 'string' ? record.activeReviewId : null;
  const resolvedActiveId = rawActiveId ? getCanonicalSrsId(rawActiveId) : null;
  const activeReviewId =
    resolvedActiveId && srsById[resolvedActiveId] && isCardDueForReview(srsById[resolvedActiveId], now)
      ? resolvedActiveId
      : selectNextReviewCardId(srsById, undefined, now);

  let preferences: Partial<SavePreferences> | undefined;
  if (
    record.preferences &&
    typeof record.preferences === 'object' &&
    !Array.isArray(record.preferences)
  ) {
    const p = record.preferences as Record<string, unknown>;
    preferences = {};
    if (typeof p.showFurigana === 'boolean') preferences.showFurigana = p.showFurigana;
    if (typeof p.showStrokeNumbers === 'boolean') {
      preferences.showStrokeNumbers = p.showStrokeNumbers;
    }
    if (typeof p.highlightTargetYellow === 'boolean') {
      preferences.highlightTargetYellow = p.highlightTargetYellow;
    }
  }

  const summaries: SessionSummary[] = [];
  if (Array.isArray(record.summaries)) {
    for (const rawSummary of record.summaries) {
      if (!rawSummary || typeof rawSummary !== 'object' || Array.isArray(rawSummary)) continue;
      const item = rawSummary as Record<string, unknown>;
      const mode = item.mode === 'review' || item.mode === 'cram' ? item.mode : null;
      if (!mode) continue;
      const completedAt =
        typeof item.completedAt === 'number' && Number.isFinite(item.completedAt)
          ? item.completedAt
          : Date.now();
      const startedAt =
        typeof item.startedAt === 'number' && Number.isFinite(item.startedAt)
          ? item.startedAt
          : completedAt;
      const totalAttempts =
        typeof item.totalAttempts === 'number' && Number.isFinite(item.totalAttempts)
          ? Math.max(0, Math.floor(item.totalAttempts))
          : 0;
      const correctAttempts =
        typeof item.correctAttempts === 'number' && Number.isFinite(item.correctAttempts)
          ? Math.min(totalAttempts, Math.max(0, Math.floor(item.correctAttempts)))
          : 0;
      const percentCorrect =
        totalAttempts > 0 ? Math.round((correctAttempts / totalAttempts) * 100) : 0;
      const incorrectCardIds = Array.isArray(item.incorrectCardIds)
        ? Array.from(
            new Set(item.incorrectCardIds.filter((id): id is string => typeof id === 'string'))
          )
        : [];
      const id =
        typeof item.id === 'string' && item.id
          ? item.id
          : `${mode}-${completedAt}-${summaries.length}`;
      summaries.push({
        id,
        mode,
        startedAt,
        completedAt,
        endedEarly: item.endedEarly === true ? true : undefined,
        totalAttempts,
        correctAttempts,
        percentCorrect,
        incorrectCardIds,
      });
    }
  }

  return {
    cardsById,
    srsById,
    activeReviewId,
    learningQueue,
    learningInitialCount,
    summaries,
    preferences,
  };
}
