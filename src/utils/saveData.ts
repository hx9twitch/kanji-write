import { FlashcardData, SRSCardState, SRSStage } from '../types/flashcard';
import { getFlashcardById } from './datasetBuilder';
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
}

export interface HydratedSaveState {
  cardsById: Record<string, FlashcardData>;
  srsById: Record<string, SRSCardState>;
  activeReviewId: string | null;
  learningQueue: FlashcardData[];
  learningInitialCount: number;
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

  const srsById: Record<string, SRSCardState> = {};
  const cardsById: Record<string, FlashcardData> = {};

  for (const [key, val] of Object.entries(rawSrs)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const item = val as Record<string, unknown>;
    const id = typeof item.id === 'string' && item.id ? item.id : key;
    const stage = normalizeStage(item.stage);
    if (!stage) continue;

    const card = getFlashcardById(id) ?? rawCardsById[id];
    if (!card) continue;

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

    cardsById[id] = card;
    srsById[id] = {
      id,
      stage,
      completedAt,
      nextReviewAt,
      lastReviewedAt,
      correctCount,
      incorrectCount,
    };
  }

  const learningQueue: FlashcardData[] = [];
  if (Array.isArray(record.learningQueueIds)) {
    for (const rawId of record.learningQueueIds) {
      if (typeof rawId !== 'string') continue;
      const card = getFlashcardById(rawId);
      if (card) learningQueue.push(card);
    }
  } else if (Array.isArray(record.learningQueue)) {
    for (const item of record.learningQueue) {
      if (item && typeof item === 'object' && typeof (item as FlashcardData).id === 'string') {
        const card = getFlashcardById((item as FlashcardData).id) ?? (item as FlashcardData);
        learningQueue.push(card);
      }
    }
  }

  const learningInitialCount =
    typeof record.learningInitialCount === 'number' && Number.isFinite(record.learningInitialCount)
      ? Math.max(learningQueue.length, Math.floor(record.learningInitialCount))
      : learningQueue.length;

  const now = Date.now();
  const rawActiveId = typeof record.activeReviewId === 'string' ? record.activeReviewId : null;
  const activeReviewId =
    rawActiveId && srsById[rawActiveId] && isCardDueForReview(srsById[rawActiveId], now)
      ? rawActiveId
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

  return {
    cardsById,
    srsById,
    activeReviewId,
    learningQueue,
    learningInitialCount,
    preferences,
  };
}
