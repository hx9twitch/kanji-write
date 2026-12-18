import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ActiveSessionStats,
  SRSCardState,
  SRSStage,
  SessionSummary,
  SessionSummaryMode,
} from '../src/types/flashcard.ts';
import type { SavePreferences } from '../src/utils/saveData.ts';

export interface DbSessionPayload {
  srsById: Record<string, SRSCardState>;
  activeReviewId: string | null;
  learningQueueIds: string[];
  learningInitialCount: number;
  cramQueueIds: string[];
  cramInitialCount: number;
  cramSourceIds: string[];
  cramStats: ActiveSessionStats;
  reviewStats: ActiveSessionStats;
  summaries: SessionSummary[];
  lastCramSummaryId: string | null;
  lastReviewSummaryId: string | null;
}

export interface DbFullState extends DbSessionPayload {
  preferences: SavePreferences;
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

const DEFAULT_PREFERENCES: SavePreferences = {
  showFurigana: true,
  showStrokeNumbers: true,
  highlightTargetYellow: false,
};

function emptyStats(): ActiveSessionStats {
  return {
    startedAt: null,
    totalAttempts: 0,
    correctAttempts: 0,
    incorrectCardIds: [],
  };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'kotonoha.db');

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS srs_cards (
      id TEXT PRIMARY KEY,
      stage TEXT NOT NULL,
      completed_at INTEGER,
      next_review_at INTEGER NOT NULL,
      last_reviewed_at INTEGER,
      correct_count INTEGER NOT NULL DEFAULT 0,
      incorrect_count INTEGER NOT NULL DEFAULT 0,
      unlocked_readings_json TEXT,
      paused_readings_json TEXT,
      focused_reading TEXT,
      focus_until_stage TEXT
    );

    CREATE TABLE IF NOT EXISTS study_queues (
      queue_name TEXT NOT NULL,
      position INTEGER NOT NULL,
      card_id TEXT NOT NULL,
      PRIMARY KEY (queue_name, position)
    );

    CREATE TABLE IF NOT EXISTS session_summaries (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      completed_at INTEGER NOT NULL,
      ended_early INTEGER NOT NULL DEFAULT 0,
      total_attempts INTEGER NOT NULL,
      correct_attempts INTEGER NOT NULL,
      percent_correct INTEGER NOT NULL,
      incorrect_card_ids_json TEXT NOT NULL
    );
  `);

  // Migrate existing SQLite databases missing multi-reading columns on srs_cards
  const existingCols = new Set(
    (db.prepare('PRAGMA table_info(srs_cards)').all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  if (!existingCols.has('unlocked_readings_json')) {
    db.exec('ALTER TABLE srs_cards ADD COLUMN unlocked_readings_json TEXT');
  }
  if (!existingCols.has('paused_readings_json')) {
    db.exec('ALTER TABLE srs_cards ADD COLUMN paused_readings_json TEXT');
  }
  if (!existingCols.has('focused_reading')) {
    db.exec('ALTER TABLE srs_cards ADD COLUMN focused_reading TEXT');
  }
  if (!existingCols.has('focus_until_stage')) {
    db.exec('ALTER TABLE srs_cards ADD COLUMN focus_until_stage TEXT');
  }

  dbInstance = db;
  return db;
}

function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failures
    }
    throw err;
  }
}

function asFiniteInt(val: unknown, fallback: number, min = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.floor(val));
}

function asNullableTimestamp(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Math.floor(val);
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 128);
}

export function sanitizePreferences(raw: unknown): SavePreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    showFurigana:
      typeof obj.showFurigana === 'boolean' ? obj.showFurigana : DEFAULT_PREFERENCES.showFurigana,
    showStrokeNumbers:
      typeof obj.showStrokeNumbers === 'boolean'
        ? obj.showStrokeNumbers
        : DEFAULT_PREFERENCES.showStrokeNumbers,
    highlightTargetYellow:
      typeof obj.highlightTargetYellow === 'boolean'
        ? obj.highlightTargetYellow
        : DEFAULT_PREFERENCES.highlightTargetYellow,
  };
}

function sanitizeStats(raw: unknown): ActiveSessionStats {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyStats();
  }
  const obj = raw as Record<string, unknown>;
  const totalAttempts = asFiniteInt(obj.totalAttempts, 0, 0);
  const correctAttempts = Math.min(totalAttempts, asFiniteInt(obj.correctAttempts, 0, 0));
  const incorrectCardIds = Array.from(new Set(asStringArray(obj.incorrectCardIds)));
  return {
    startedAt: asNullableTimestamp(obj.startedAt),
    totalAttempts,
    correctAttempts,
    incorrectCardIds,
  };
}

function sanitizeSummaries(raw: unknown): SessionSummary[] {
  if (!Array.isArray(raw)) return [];
  const out: SessionSummary[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const mode: SessionSummaryMode | null =
      obj.mode === 'review' || obj.mode === 'cram' ? obj.mode : null;
    if (!mode) continue;

    const id =
      typeof obj.id === 'string' && obj.id.length > 0 && obj.id.length <= 128 ? obj.id : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const completedAt = asFiniteInt(obj.completedAt, Date.now(), 0);
    const startedAt = asFiniteInt(obj.startedAt, completedAt, 0);
    const totalAttempts = asFiniteInt(obj.totalAttempts, 0, 0);
    const correctAttempts = Math.min(totalAttempts, asFiniteInt(obj.correctAttempts, 0, 0));
    const percentCorrect =
      totalAttempts > 0 ? Math.round((correctAttempts / totalAttempts) * 100) : 0;
    const incorrectCardIds = Array.from(new Set(asStringArray(obj.incorrectCardIds)));

    out.push({
      id,
      mode,
      startedAt,
      completedAt,
      endedEarly: obj.endedEarly === true ? true : undefined,
      totalAttempts,
      correctAttempts,
      percentCorrect,
      incorrectCardIds,
    });
  }

  return out;
}

export function sanitizeSessionPayload(raw: unknown): DbSessionPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Session payload must be an object.');
  }

  const obj = raw as Record<string, unknown>;
  const srsById: Record<string, SRSCardState> = {};

  if (obj.srsById && typeof obj.srsById === 'object' && !Array.isArray(obj.srsById)) {
    for (const [key, val] of Object.entries(obj.srsById as Record<string, unknown>)) {
      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
      const entry = val as Record<string, unknown>;
      const id =
        typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 128
          ? entry.id
          : key;
      if (!id || id.length > 128) continue;
      if (typeof entry.stage !== 'string' || !VALID_STAGES.has(entry.stage as SRSStage)) continue;

      const unlockedReadings = asStringArray(entry.unlockedReadings);
      const pausedReadings = asStringArray(entry.pausedReadings);
      const focusedReading =
        typeof entry.focusedReading === 'string' && entry.focusedReading.length > 0
          ? entry.focusedReading
          : null;
      const focusUntilStage =
        typeof entry.focusUntilStage === 'string' && VALID_STAGES.has(entry.focusUntilStage as SRSStage)
          ? (entry.focusUntilStage as SRSStage)
          : null;

      srsById[id] = {
        id,
        stage: entry.stage as SRSStage,
        completedAt: asNullableTimestamp(entry.completedAt),
        nextReviewAt: asFiniteInt(entry.nextReviewAt, Date.now(), 0),
        lastReviewedAt: asNullableTimestamp(entry.lastReviewedAt),
        correctCount: asFiniteInt(entry.correctCount, 0, 0),
        incorrectCount: asFiniteInt(entry.incorrectCount, 0, 0),
        unlockedReadings: unlockedReadings.length > 0 ? unlockedReadings : undefined,
        pausedReadings: pausedReadings.length > 0 ? pausedReadings : undefined,
        focusedReading,
        focusUntilStage,
      };
    }
  }

  const learningQueueIds = asStringArray(obj.learningQueueIds);
  const cramQueueIds = asStringArray(obj.cramQueueIds);
  const cramSourceIds = asStringArray(obj.cramSourceIds);

  return {
    srsById,
    activeReviewId:
      typeof obj.activeReviewId === 'string' && obj.activeReviewId.length > 0
        ? obj.activeReviewId
        : null,
    learningQueueIds,
    learningInitialCount: Math.max(
      learningQueueIds.length,
      asFiniteInt(obj.learningInitialCount, learningQueueIds.length, 0)
    ),
    cramQueueIds,
    cramInitialCount: Math.max(
      cramQueueIds.length,
      asFiniteInt(obj.cramInitialCount, cramQueueIds.length, 0)
    ),
    cramSourceIds,
    cramStats: sanitizeStats(obj.cramStats),
    reviewStats: sanitizeStats(obj.reviewStats),
    summaries: sanitizeSummaries(obj.summaries),
    lastCramSummaryId:
      typeof obj.lastCramSummaryId === 'string' && obj.lastCramSummaryId.length > 0
        ? obj.lastCramSummaryId
        : null,
    lastReviewSummaryId:
      typeof obj.lastReviewSummaryId === 'string' && obj.lastReviewSummaryId.length > 0
        ? obj.lastReviewSummaryId
        : null,
  };
}

function readMetaMap(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare('SELECT key, value_json FROM app_state').all() as Array<{
    key: string;
    value_json: string;
  }>;
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.key, row.value_json);
  }
  return map;
}

function parseMetaJson<T>(map: Map<string, string>, key: string, fallback: T): T {
  const raw = map.get(key);
  if (raw === undefined) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function readFullState(): DbFullState {
  const db = getDb();
  const meta = readMetaMap(db);

  const srsRows = db
    .prepare(
      'SELECT id, stage, completed_at, next_review_at, last_reviewed_at, correct_count, incorrect_count, unlocked_readings_json, paused_readings_json, focused_reading, focus_until_stage FROM srs_cards'
    )
    .all() as Array<{
    id: string;
    stage: string;
    completed_at: number | null;
    next_review_at: number;
    last_reviewed_at: number | null;
    correct_count: number;
    incorrect_count: number;
    unlocked_readings_json: string | null;
    paused_readings_json: string | null;
    focused_reading: string | null;
    focus_until_stage: string | null;
  }>;

  const srsById: Record<string, SRSCardState> = {};
  for (const row of srsRows) {
    if (!VALID_STAGES.has(row.stage as SRSStage)) continue;
    let unlockedReadings: string[] = [];
    let pausedReadings: string[] = [];
    try {
      if (row.unlocked_readings_json) {
        unlockedReadings = asStringArray(JSON.parse(row.unlocked_readings_json));
      }
    } catch {
      unlockedReadings = [];
    }
    try {
      if (row.paused_readings_json) {
        pausedReadings = asStringArray(JSON.parse(row.paused_readings_json));
      }
    } catch {
      pausedReadings = [];
    }
    const focusUntilStage =
      row.focus_until_stage && VALID_STAGES.has(row.focus_until_stage as SRSStage)
        ? (row.focus_until_stage as SRSStage)
        : null;

    srsById[row.id] = {
      id: row.id,
      stage: row.stage as SRSStage,
      completedAt: row.completed_at,
      nextReviewAt: row.next_review_at,
      lastReviewedAt: row.last_reviewed_at,
      correctCount: row.correct_count,
      incorrectCount: row.incorrect_count,
      unlockedReadings: unlockedReadings.length > 0 ? unlockedReadings : undefined,
      pausedReadings: pausedReadings.length > 0 ? pausedReadings : undefined,
      focusedReading: row.focused_reading ?? null,
      focusUntilStage,
    };
  }

  const queueRows = db
    .prepare('SELECT queue_name, card_id FROM study_queues ORDER BY queue_name ASC, position ASC')
    .all() as Array<{ queue_name: string; card_id: string }>;

  const learningQueueIds: string[] = [];
  const cramQueueIds: string[] = [];
  const cramSourceIds: string[] = [];
  for (const row of queueRows) {
    if (row.queue_name === 'learning') learningQueueIds.push(row.card_id);
    else if (row.queue_name === 'cram') cramQueueIds.push(row.card_id);
    else if (row.queue_name === 'cram_source') cramSourceIds.push(row.card_id);
  }

  const summaryRows = db
    .prepare(
      'SELECT id, mode, started_at, completed_at, ended_early, total_attempts, correct_attempts, percent_correct, incorrect_card_ids_json FROM session_summaries ORDER BY completed_at DESC'
    )
    .all() as Array<{
    id: string;
    mode: string;
    started_at: number;
    completed_at: number;
    ended_early: number;
    total_attempts: number;
    correct_attempts: number;
    percent_correct: number;
    incorrect_card_ids_json: string;
  }>;

  const summaries: SessionSummary[] = [];
  for (const row of summaryRows) {
    const mode: SessionSummaryMode | null =
      row.mode === 'review' || row.mode === 'cram' ? row.mode : null;
    if (!mode) continue;
    let incorrectCardIds: string[] = [];
    try {
      incorrectCardIds = asStringArray(JSON.parse(row.incorrect_card_ids_json));
    } catch {
      incorrectCardIds = [];
    }
    summaries.push({
      id: row.id,
      mode,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      endedEarly: row.ended_early === 1 ? true : undefined,
      totalAttempts: row.total_attempts,
      correctAttempts: row.correct_attempts,
      percentCorrect: row.percent_correct,
      incorrectCardIds,
    });
  }

  const preferences = sanitizePreferences(
    parseMetaJson<unknown>(meta, 'preferences', DEFAULT_PREFERENCES)
  );
  const activeReviewId = parseMetaJson<string | null>(meta, 'activeReviewId', null);
  const learningInitialCount = asFiniteInt(
    parseMetaJson<number>(meta, 'learningInitialCount', learningQueueIds.length),
    learningQueueIds.length,
    learningQueueIds.length
  );
  const cramInitialCount = asFiniteInt(
    parseMetaJson<number>(meta, 'cramInitialCount', cramQueueIds.length),
    cramQueueIds.length,
    cramQueueIds.length
  );
  const cramStats = sanitizeStats(parseMetaJson<unknown>(meta, 'cramStats', emptyStats()));
  const reviewStats = sanitizeStats(parseMetaJson<unknown>(meta, 'reviewStats', emptyStats()));
  const lastCramSummaryId = parseMetaJson<string | null>(meta, 'lastCramSummaryId', null);
  const lastReviewSummaryId = parseMetaJson<string | null>(meta, 'lastReviewSummaryId', null);

  return {
    srsById,
    activeReviewId,
    learningQueueIds,
    learningInitialCount,
    cramQueueIds,
    cramInitialCount,
    cramSourceIds,
    cramStats,
    reviewStats,
    summaries,
    lastCramSummaryId,
    lastReviewSummaryId,
    preferences,
  };
}

function writeSessionInsideTx(db: DatabaseSync, payload: DbSessionPayload): void {
  const upsertMeta = db.prepare(
    'INSERT INTO app_state (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json'
  );

  upsertMeta.run('activeReviewId', JSON.stringify(payload.activeReviewId));
  upsertMeta.run('learningInitialCount', JSON.stringify(payload.learningInitialCount));
  upsertMeta.run('cramInitialCount', JSON.stringify(payload.cramInitialCount));
  upsertMeta.run('cramStats', JSON.stringify(payload.cramStats));
  upsertMeta.run('reviewStats', JSON.stringify(payload.reviewStats));
  upsertMeta.run('lastCramSummaryId', JSON.stringify(payload.lastCramSummaryId));
  upsertMeta.run('lastReviewSummaryId', JSON.stringify(payload.lastReviewSummaryId));

  db.exec('DELETE FROM srs_cards');
  const insertSrs = db.prepare(
    'INSERT INTO srs_cards (id, stage, completed_at, next_review_at, last_reviewed_at, correct_count, incorrect_count, unlocked_readings_json, paused_readings_json, focused_reading, focus_until_stage) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const srs of Object.values(payload.srsById)) {
    insertSrs.run(
      srs.id,
      srs.stage,
      srs.completedAt,
      srs.nextReviewAt,
      srs.lastReviewedAt,
      srs.correctCount,
      srs.incorrectCount,
      srs.unlockedReadings ? JSON.stringify(srs.unlockedReadings) : null,
      srs.pausedReadings && srs.pausedReadings.length > 0
        ? JSON.stringify(srs.pausedReadings)
        : null,
      srs.focusedReading ?? null,
      srs.focusUntilStage ?? null
    );
  }

  db.exec('DELETE FROM study_queues');
  const insertQueue = db.prepare(
    'INSERT INTO study_queues (queue_name, position, card_id) VALUES (?, ?, ?)'
  );
  payload.learningQueueIds.forEach((cardId, idx) => {
    insertQueue.run('learning', idx, cardId);
  });
  payload.cramQueueIds.forEach((cardId, idx) => {
    insertQueue.run('cram', idx, cardId);
  });
  payload.cramSourceIds.forEach((cardId, idx) => {
    insertQueue.run('cram_source', idx, cardId);
  });

  db.exec('DELETE FROM session_summaries');
  const insertSummary = db.prepare(
    'INSERT INTO session_summaries (id, mode, started_at, completed_at, ended_early, total_attempts, correct_attempts, percent_correct, incorrect_card_ids_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const summary of payload.summaries) {
    insertSummary.run(
      summary.id,
      summary.mode,
      summary.startedAt,
      summary.completedAt,
      summary.endedEarly ? 1 : 0,
      summary.totalAttempts,
      summary.correctAttempts,
      summary.percentCorrect,
      JSON.stringify(summary.incorrectCardIds)
    );
  }
}

export function writeSessionPayload(rawPayload: unknown): DbSessionPayload {
  const payload = sanitizeSessionPayload(rawPayload);
  const db = getDb();
  withTransaction(db, () => {
    writeSessionInsideTx(db, payload);
  });
  return payload;
}

export function writePreferences(rawPreferences: unknown): SavePreferences {
  const preferences = sanitizePreferences(rawPreferences);
  const db = getDb();
  withTransaction(db, () => {
    db.prepare(
      'INSERT INTO app_state (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json'
    ).run('preferences', JSON.stringify(preferences));
  });
  return preferences;
}

export function writeImportedState(rawPayload: unknown): DbFullState {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new Error('Import payload must be an object.');
  }
  const obj = rawPayload as Record<string, unknown>;
  const session = sanitizeSessionPayload(obj);
  const preferences = obj.preferences !== undefined ? sanitizePreferences(obj.preferences) : null;

  const db = getDb();
  withTransaction(db, () => {
    writeSessionInsideTx(db, session);
    if (preferences) {
      db.prepare(
        'INSERT INTO app_state (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json'
      ).run('preferences', JSON.stringify(preferences));
    }
  });

  return readFullState();
}

export function resetAllDatabaseState(): DbFullState {
  const db = getDb();
  withTransaction(db, () => {
    db.exec('DELETE FROM srs_cards');
    db.exec('DELETE FROM study_queues');
    db.exec('DELETE FROM session_summaries');
    db.exec('DELETE FROM app_state');
    db.prepare(
      'INSERT INTO app_state (key, value_json) VALUES (?, ?)'
    ).run('preferences', JSON.stringify(DEFAULT_PREFERENCES));
  });
  return readFullState();
}
