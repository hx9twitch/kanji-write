/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Play, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ActiveSessionStats,
  AppView,
  CardSentence,
  FlashcardData,
  ReviewRating,
  SRSCardState,
  SessionSummary,
  SessionSummaryMode,
} from './types/flashcard';
import {
  SRS_STAGE_LABELS,
  SRS_STAGE_ORDER,
  computeNextSRSState,
  createShuffledRankMap,
  formatTimeUntil,
  getNextUpcomingReviewAt,
  graduateFromLearningToQueue,
  isCardDueForReview,
  selectNextReviewCardId,
  shuffleArray,
} from './utils/srs';
import {
  ensureSegmentUnits,
  getCanonicalSrsId,
  getFlashcardById,
  migrateSrsMapToCanonical,
  pickRandomSentence,
  resolveReviewCard,
} from './utils/datasetBuilder';
import { VerticalSentence } from './components/VerticalSentence';
import { AnimatedKanjiWord } from './components/AnimatedKanjiWord';
import { LearningSelectScreen } from './components/LearningSelectScreen';
import { SummariesScreen } from './components/SummariesScreen';
import { InstructionsScreen } from './components/InstructionsScreen';
import { CreditsScreen } from './components/CreditsScreen';
import { DictionaryScreen } from './components/DictionaryScreen';
import { AnalyticsScreen } from './components/AnalyticsScreen';
import {
  SavePreferences,
  parseAndHydrateSaveData,
  serializeSaveData,
} from './utils/saveData';

interface PersistedSession {
  cardsById: Record<string, FlashcardData>;
  srsById: Record<string, SRSCardState>;
  activeReviewId: string | null;
  learningQueue: FlashcardData[];
  learningInitialCount: number;
  cramQueue: FlashcardData[];
  cramInitialCount: number;
  cramSourceCards: FlashcardData[];
  cramStats: ActiveSessionStats;
  reviewStats: ActiveSessionStats;
  summaries: SessionSummary[];
  lastCramSummaryId: string | null;
  lastReviewSummaryId: string | null;
}

interface DbSessionPayload {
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

interface DbFullStateResponse extends DbSessionPayload {
  preferences: SavePreferences;
}

const DEFAULT_PREFERENCES: SavePreferences = {
  showFurigana: true,
  showStrokeNumbers: true,
  highlightTargetYellow: false,
};

function buildEmptySessionStats(): ActiveSessionStats {
  return {
    startedAt: null,
    totalAttempts: 0,
    correctAttempts: 0,
    incorrectCardIds: [],
  };
}

function normalizeSessionStats(raw: unknown): ActiveSessionStats {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return buildEmptySessionStats();
  }
  const item = raw as Partial<ActiveSessionStats>;
  const totalAttempts =
    typeof item.totalAttempts === 'number' && Number.isFinite(item.totalAttempts)
      ? Math.max(0, Math.floor(item.totalAttempts))
      : 0;
  const correctAttempts =
    typeof item.correctAttempts === 'number' && Number.isFinite(item.correctAttempts)
      ? Math.min(totalAttempts, Math.max(0, Math.floor(item.correctAttempts)))
      : 0;
  const incorrectCardIds = Array.isArray(item.incorrectCardIds)
    ? Array.from(new Set(item.incorrectCardIds.filter((id): id is string => typeof id === 'string')))
    : [];
  const startedAt =
    typeof item.startedAt === 'number' && Number.isFinite(item.startedAt)
      ? item.startedAt
      : null;

  return {
    startedAt,
    totalAttempts,
    correctAttempts,
    incorrectCardIds,
  };
}

function recordSessionAttempt(
  stats: ActiveSessionStats,
  cardId: string,
  rating: ReviewRating,
  timestamp: number
): ActiveSessionStats {
  const incorrectCardIds =
    rating === 'incorrect' && !stats.incorrectCardIds.includes(cardId)
      ? [...stats.incorrectCardIds, cardId]
      : stats.incorrectCardIds;

  return {
    startedAt: stats.startedAt ?? timestamp,
    totalAttempts: stats.totalAttempts + 1,
    correctAttempts: stats.correctAttempts + (rating === 'correct' ? 1 : 0),
    incorrectCardIds,
  };
}

function buildSessionSummary(
  mode: SessionSummaryMode,
  stats: ActiveSessionStats,
  completedAt: number,
  endedEarly: boolean,
  id: string
): SessionSummary {
  const percentCorrect =
    stats.totalAttempts > 0 ? Math.round((stats.correctAttempts / stats.totalAttempts) * 100) : 0;
  return {
    id,
    mode,
    startedAt: stats.startedAt ?? completedAt,
    completedAt,
    endedEarly: endedEarly ? true : undefined,
    totalAttempts: stats.totalAttempts,
    correctAttempts: stats.correctAttempts,
    percentCorrect,
    incorrectCardIds: stats.incorrectCardIds,
  };
}

function buildEmptySession(): PersistedSession {
  return {
    cardsById: {},
    srsById: {},
    activeReviewId: null,
    learningQueue: [],
    learningInitialCount: 0,
    cramQueue: [],
    cramInitialCount: 0,
    cramSourceCards: [],
    cramStats: buildEmptySessionStats(),
    reviewStats: buildEmptySessionStats(),
    summaries: [],
    lastCramSummaryId: null,
    lastReviewSummaryId: null,
  };
}

function toDbSessionPayload(session: PersistedSession): DbSessionPayload {
  return {
    srsById: session.srsById,
    activeReviewId: session.activeReviewId,
    learningQueueIds: session.learningQueue.map((c) => c.id),
    learningInitialCount: session.learningInitialCount,
    cramQueueIds: session.cramQueue.map((c) => c.id),
    cramInitialCount: session.cramInitialCount,
    cramSourceIds: session.cramSourceCards.map((c) => c.id),
    cramStats: session.cramStats,
    reviewStats: session.reviewStats,
    summaries: session.summaries,
    lastCramSummaryId: session.lastCramSummaryId,
    lastReviewSummaryId: session.lastReviewSummaryId,
  };
}

function hydrateSessionFromDb(
  raw: DbFullStateResponse,
  extraCardsById: Record<string, FlashcardData> = {}
): {
  session: PersistedSession;
  preferences: SavePreferences;
  initialView: AppView;
} {
  const now = Date.now();
  const { srsById, cardsById } = migrateSrsMapToCanonical(
    raw.srsById ?? {},
    extraCardsById,
    now
  );

  const resolveList = (ids: string[] | undefined): FlashcardData[] => {
    if (!Array.isArray(ids)) return [];
    const list: FlashcardData[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const card = getFlashcardById(id) ?? extraCardsById[id];
      if (card && !seen.has(card.id)) {
        seen.add(card.id);
        list.push(card);
      }
    }
    return list;
  };

  const learningQueue = resolveList(raw.learningQueueIds);
  const cramQueue = resolveList(raw.cramQueueIds);
  const cramSourceCards = resolveList(raw.cramSourceIds);
  const summaries = Array.isArray(raw.summaries) ? raw.summaries : [];

  const resolvedActiveId = raw.activeReviewId
    ? getCanonicalSrsId(raw.activeReviewId)
    : null;
  const activeValid =
    resolvedActiveId &&
    srsById[resolvedActiveId] &&
    isCardDueForReview(srsById[resolvedActiveId], now)
      ? resolvedActiveId
      : selectNextReviewCardId(srsById, undefined, now);

  const session: PersistedSession = {
    cardsById,
    srsById,
    activeReviewId: activeValid,
    learningQueue,
    learningInitialCount:
      typeof raw.learningInitialCount === 'number'
        ? Math.max(learningQueue.length, raw.learningInitialCount)
        : learningQueue.length,
    cramQueue,
    cramInitialCount:
      typeof raw.cramInitialCount === 'number'
        ? Math.max(cramQueue.length, raw.cramInitialCount)
        : cramQueue.length,
    cramSourceCards,
    cramStats: normalizeSessionStats(raw.cramStats),
    reviewStats: normalizeSessionStats(raw.reviewStats),
    summaries,
    lastCramSummaryId:
      typeof raw.lastCramSummaryId === 'string' ? raw.lastCramSummaryId : null,
    lastReviewSummaryId:
      typeof raw.lastReviewSummaryId === 'string' ? raw.lastReviewSummaryId : null,
  };

  const prefsRaw = raw.preferences ?? DEFAULT_PREFERENCES;
  const preferences: SavePreferences = {
    showFurigana:
      typeof prefsRaw.showFurigana === 'boolean'
        ? prefsRaw.showFurigana
        : DEFAULT_PREFERENCES.showFurigana,
    showStrokeNumbers:
      typeof prefsRaw.showStrokeNumbers === 'boolean'
        ? prefsRaw.showStrokeNumbers
        : DEFAULT_PREFERENCES.showStrokeNumbers,
    highlightTargetYellow:
      typeof prefsRaw.highlightTargetYellow === 'boolean'
        ? prefsRaw.highlightTargetYellow
        : DEFAULT_PREFERENCES.highlightTargetYellow,
  };

  let initialView: AppView = 'learning_select';
  if (session.learningQueue.length > 0) initialView = 'learning';
  else if (Object.keys(session.srsById).length > 0) initialView = 'review';

  return { session, preferences, initialView };
}

export default function App() {
  const [dbStatus, setDbStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [dbError, setDbError] = useState<string | null>(null);
  const [session, setSession] = useState<PersistedSession>(() => buildEmptySession());
  const [view, setView] = useState<AppView>('learning_select');

  const [now, setNow] = useState<number>(() => Date.now());
  const [isRevealed, setIsRevealed] = useState(false);
  const [showFurigana, setShowFurigana] = useState(DEFAULT_PREFERENCES.showFurigana);
  const [showStrokeNumbers, setShowStrokeNumbers] = useState(
    DEFAULT_PREFERENCES.showStrokeNumbers
  );
  const [highlightTargetYellow, setHighlightTargetYellow] = useState(
    DEFAULT_PREFERENCES.highlightTargetYellow
  );
  const [replayCount, setReplayCount] = useState(0);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isResetAllModalOpen, setIsResetAllModalOpen] = useState(false);
  const [isMutatingDb, setIsMutatingDb] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [turnToken, setTurnToken] = useState(0);
  const [sentenceRotateToken, setSentenceRotateToken] = useState(0);
  const [sentenceOverride, setSentenceOverride] = useState<{
    key: string;
    sentence: CardSentence;
  } | null>(null);
  const [reviewRanks, setReviewRanks] = useState<Record<string, number>>({});
  const [lastSentenceByCard, setLastSentenceByCard] = useState<Record<string, string>>({});
  const [revealedSentenceUnits, setRevealedSentenceUnits] = useState<Set<string>>(
    () => new Set()
  );
  const [revealedAnswerKanji, setRevealedAnswerKanji] = useState<Set<number>>(
    () => new Set()
  );
  const [dictionaryInitialKanji, setDictionaryInitialKanji] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);
  const lastSyncedSessionJsonRef = useRef<string>('');
  const lastSyncedPrefsJsonRef = useRef<string>('');
  const dbWriteQueueRef = useRef<Promise<void>>(Promise.resolve());

  const loadInitialState = useCallback(async () => {
    setDbStatus('loading');
    setDbError(null);
    try {
      const response = await fetch('/api/state');
      if (!response.ok) {
        throw new Error(`Database request failed (${response.status}).`);
      }
      const raw = (await response.json()) as DbFullStateResponse;
      const hydrated = hydrateSessionFromDb(raw);
      const ranks = createShuffledRankMap(Object.keys(hydrated.session.srsById));
      const nextSession: PersistedSession =
        hydrated.initialView === 'review'
          ? {
              ...hydrated.session,
              activeReviewId: selectNextReviewCardId(
                hydrated.session.srsById,
                undefined,
                Date.now(),
                ranks
              ),
            }
          : hydrated.session;

      lastSyncedSessionJsonRef.current = JSON.stringify(toDbSessionPayload(nextSession));
      lastSyncedPrefsJsonRef.current = JSON.stringify(hydrated.preferences);

      setReviewRanks(ranks);
      setSession(nextSession);
      setShowFurigana(hydrated.preferences.showFurigana);
      setShowStrokeNumbers(hydrated.preferences.showStrokeNumbers);
      setHighlightTargetYellow(hydrated.preferences.highlightTargetYellow);
      setView(hydrated.initialView);
      setNow(Date.now());
      setDbStatus('ready');
    } catch (err) {
      setDbError(err instanceof Error ? err.message : 'Unable to connect to local database.');
      setDbStatus('error');
    }
  }, []);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (dbStatus !== 'ready') return;
    const payload = toDbSessionPayload(session);
    const body = JSON.stringify(payload);
    if (body === lastSyncedSessionJsonRef.current) return;
    lastSyncedSessionJsonRef.current = body;

    dbWriteQueueRef.current = dbWriteQueueRef.current.then(async () => {
      try {
        await fetch('/api/session', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
      } catch {
        // Keep queued writes moving without crashing UI
      }
    });
  }, [session, dbStatus]);

  useEffect(() => {
    if (dbStatus !== 'ready') return;
    const body = JSON.stringify({
      showFurigana,
      showStrokeNumbers,
      highlightTargetYellow,
    });
    if (body === lastSyncedPrefsJsonRef.current) return;
    lastSyncedPrefsJsonRef.current = body;

    dbWriteQueueRef.current = dbWriteQueueRef.current.then(async () => {
      try {
        await fetch('/api/preferences', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
      } catch {
        // Keep queued writes moving without crashing UI
      }
    });
  }, [showFurigana, showStrokeNumbers, highlightTargetYellow, dbStatus]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMenuOpen]);

  const activeNonMasteredCards = useMemo(
    () =>
      Object.values(session.srsById)
        .filter((s) => s.stage !== 'mastered')
        .map((s) => session.cardsById[s.id] ?? resolveReviewCard(s.id, s, session.cardsById))
        .filter((c): c is FlashcardData => Boolean(c)),
    [session.srsById, session.cardsById]
  );

  const dueReviewCards = useMemo(
    () =>
      activeNonMasteredCards
        .filter((c) => {
          const srs = session.srsById[c.id];
          return srs ? isCardDueForReview(srs, now) : false;
        })
        .sort((a, b) => {
          const srsA = session.srsById[a.id];
          const srsB = session.srsById[b.id];
          const stageDiff = SRS_STAGE_ORDER[srsA.stage] - SRS_STAGE_ORDER[srsB.stage];
          if (stageDiff !== 0) return stageDiff;
          const rankA = reviewRanks[a.id] ?? Number.MAX_SAFE_INTEGER;
          const rankB = reviewRanks[b.id] ?? Number.MAX_SAFE_INTEGER;
          if (rankA !== rankB) return rankA - rankB;
          return srsA.nextReviewAt - srsB.nextReviewAt;
        }),
    [activeNonMasteredCards, session.srsById, now, reviewRanks]
  );

  const nextUpcomingReviewAt = useMemo(
    () => getNextUpcomingReviewAt(session.srsById, now),
    [session.srsById, now]
  );

  const totalLearnedCount = Object.keys(session.srsById).length;

  const currentReviewCard = dueReviewCards[0] ?? null;

  const currentReviewSRS = currentReviewCard
    ? session.srsById[currentReviewCard.id] ?? null
    : null;

  const currentLearningCard = session.learningQueue[0] ?? null;
  const currentCramCard = session.cramQueue[0] ?? null;

  const activeFlashcard =
    view === 'learning'
      ? currentLearningCard
      : view === 'cram'
        ? currentCramCard
        : view === 'review'
          ? currentReviewCard
          : null;

  const currentTurnKey = `${activeFlashcard?.id ?? ''}-${turnToken}`;

  // Pick a random sentence whenever a card is newly shown (stable while flipping/toggling)
  const baseSentence: CardSentence | null = useMemo(() => {
    if (!activeFlashcard) return null;
    const prevText = lastSentenceByCard[activeFlashcard.id];
    return pickRandomSentence(activeFlashcard, prevText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFlashcard?.id, turnToken]);

  const activeSentence: CardSentence | null =
    sentenceOverride && sentenceOverride.key === currentTurnKey
      ? sentenceOverride.sentence
      : baseSentence;

  const otherReviewCardIds = useMemo(() => {
    if (!activeFlashcard) return new Set<string>();
    const set = new Set<string>();
    if (view === 'review') {
      for (const c of dueReviewCards) {
        if (c.id !== activeFlashcard.id) {
          set.add(c.id);
          const srs = session.srsById[c.id];
          if (!c.isIrregular && srs?.unlockedReadings && srs.unlockedReadings.length > 0) {
            for (const reading of srs.unlockedReadings) {
              set.add(`${c.displayTerm}・${reading}`);
            }
          } else if (
            !c.isIrregular &&
            Array.from(c.displayTerm).length === 1 &&
            c.displayReading
          ) {
            set.add(`${c.displayTerm}・${c.displayReading}`);
          }
        }
      }
    } else if (view === 'cram') {
      for (const c of session.cramQueue) {
        if (c.id !== activeFlashcard.id) {
          set.add(c.id);
        }
      }
    }
    return set;
  }, [view, activeFlashcard, dueReviewCards, session.srsById, session.cramQueue]);

  const targetUnits = useMemo(() => {
    if (!activeSentence) return [];
    const targetSeg = activeSentence.segments.find((s) => s.isTarget);
    return targetSeg ? ensureSegmentUnits(targetSeg) : [];
  }, [activeSentence]);

  const handleRevealSentenceUnit = useCallback((unitKey: string) => {
    setRevealedSentenceUnits((prev) => {
      if (prev.has(unitKey)) return prev;
      const next = new Set(prev);
      next.add(unitKey);
      return next;
    });
  }, []);

  const handleRevealAnswerKanji = useCallback((idx: number) => {
    setRevealedAnswerKanji((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  }, []);

  const advanceTurn = useCallback(
    (shownCard?: FlashcardData | null, shownSentence?: CardSentence | null) => {
      if (shownCard && shownSentence) {
        setLastSentenceByCard((prev) => ({
          ...prev,
          [shownCard.id]: shownSentence.sentence,
        }));
      }
      setNow(Date.now());
      setTurnToken((t) => t + 1);
      setSentenceRotateToken(0);
      setSentenceOverride(null);
      setIsRevealed(false);
      setReplayCount(0);
      setRevealedSentenceUnits(new Set());
      setRevealedAnswerKanji(new Set());
    },
    []
  );

  const handleRotateSentence = useCallback(() => {
    if (!activeFlashcard || !activeSentence || activeFlashcard.sentences.length <= 1) return;
    const pool = activeFlashcard.sentences;
    const currentIdx = pool.findIndex((s) => s.sentence === activeSentence.sentence);
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % pool.length : 0;
    const nextSentence = pool[nextIdx];
    const key = `${activeFlashcard.id}-${turnToken}`;

    setSentenceOverride({ key, sentence: nextSentence });
    setLastSentenceByCard((prev) => ({
      ...prev,
      [activeFlashcard.id]: nextSentence.sentence,
    }));
    setSentenceRotateToken((t) => t + 1);
    setRevealedSentenceUnits(new Set());
    setRevealedAnswerKanji(new Set());
  }, [activeFlashcard, activeSentence, turnToken]);

  const handleStartLearning = useCallback((cards: FlashcardData[]) => {
    if (cards.length === 0) return;
    setSession((prev) => ({
      ...prev,
      learningQueue: cards,
      learningInitialCount: cards.length,
    }));
    setView('learning');
    setNow(Date.now());
    setTurnToken((t) => t + 1);
    setSentenceRotateToken(0);
    setSentenceOverride(null);
    setIsRevealed(false);
    setReplayCount(0);
    setRevealedSentenceUnits(new Set());
    setRevealedAnswerKanji(new Set());
    setIsMenuOpen(false);
  }, []);

  const handleLearningAnswer = useCallback(
    (rating: 'correct' | 'incorrect') => {
      const shownCard = currentLearningCard;
      const shownSentence = activeSentence;
      const answerTime = Date.now();
      setSession((prev) => {
        const current = prev.learningQueue[0];
        if (!current) return prev;
        const remaining = prev.learningQueue.slice(1);

        if (rating === 'incorrect') {
          return {
            ...prev,
            learningQueue: [...remaining, current],
          };
        }

        const canonicalId = getCanonicalSrsId(current);
        const unlockedReading = current.isIrregular ? undefined : current.displayReading;
        const nextSrs = graduateFromLearningToQueue(
          canonicalId,
          answerTime,
          prev.srsById[canonicalId],
          unlockedReading
        );
        const resolvedCard =
          resolveReviewCard(canonicalId, nextSrs, prev.cardsById) ?? current;
        const nextCardsById = {
          ...prev.cardsById,
          [canonicalId]: resolvedCard,
        };
        const nextSrsById = {
          ...prev.srsById,
          [canonicalId]: nextSrs,
        };
        const nextActiveReviewId =
          prev.activeReviewId &&
          nextSrsById[prev.activeReviewId] &&
          isCardDueForReview(nextSrsById[prev.activeReviewId], answerTime)
            ? prev.activeReviewId
            : selectNextReviewCardId(nextSrsById, undefined, answerTime, reviewRanks);

        return {
          ...prev,
          cardsById: nextCardsById,
          srsById: nextSrsById,
          activeReviewId: nextActiveReviewId,
          learningQueue: remaining,
        };
      });
      advanceTurn(shownCard, shownSentence);
    },
    [currentLearningCard, activeSentence, advanceTurn, reviewRanks]
  );

  const handleStartCram = useCallback((cards: FlashcardData[]) => {
    if (cards.length === 0) return;
    const startedAt = Date.now();
    const shuffledCards = shuffleArray(cards);
    setSession((prev) => ({
      ...prev,
      cramQueue: shuffledCards,
      cramInitialCount: shuffledCards.length,
      cramSourceCards: cards,
      cramStats: {
        startedAt,
        totalAttempts: 0,
        correctAttempts: 0,
        incorrectCardIds: [],
      },
      lastCramSummaryId: null,
    }));
    setView('cram');
    setNow(startedAt);
    setTurnToken((t) => t + 1);
    setSentenceRotateToken(0);
    setSentenceOverride(null);
    setIsRevealed(false);
    setReplayCount(0);
    setRevealedSentenceUnits(new Set());
    setRevealedAnswerKanji(new Set());
    setIsMenuOpen(false);
  }, []);

  const handleCramAnswer = useCallback(
    (rating: 'correct' | 'incorrect') => {
      const shownCard = currentCramCard;
      const shownSentence = activeSentence;
      const answerTime = Date.now();
      const summaryId = `cram-${answerTime}-${Math.random().toString(36).slice(2, 7)}`;

      setSession((prev) => {
        const current = prev.cramQueue[0];
        if (!current) return prev;
        const remaining = prev.cramQueue.slice(1);
        const nextStats = recordSessionAttempt(prev.cramStats, current.id, rating, answerTime);

        if (rating === 'incorrect') {
          return {
            ...prev,
            cramQueue: [...remaining, current],
            cramStats: nextStats,
          };
        }

        if (remaining.length === 0) {
          const summary = buildSessionSummary('cram', nextStats, answerTime, false, summaryId);
          return {
            ...prev,
            cramQueue: [],
            cramStats: buildEmptySessionStats(),
            summaries: [summary, ...prev.summaries],
            lastCramSummaryId: summary.id,
          };
        }

        // Cramming never touches SRS state or review schedule
        return {
          ...prev,
          cramQueue: remaining,
          cramStats: nextStats,
        };
      });
      advanceTurn(shownCard, shownSentence);
    },
    [currentCramCard, activeSentence, advanceTurn]
  );

  const handleCutCram = useCallback(() => {
    if (session.cramQueue.length === 0) return;
    const cutTime = Date.now();
    const summaryId = `cram-${cutTime}-${Math.random().toString(36).slice(2, 7)}`;

    setSession((prev) => {
      if (prev.cramQueue.length === 0) return prev;
      const summary = buildSessionSummary('cram', prev.cramStats, cutTime, true, summaryId);
      return {
        ...prev,
        cramQueue: [],
        cramStats: buildEmptySessionStats(),
        summaries: [summary, ...prev.summaries],
        lastCramSummaryId: summary.id,
      };
    });
    setNow(cutTime);
    setTurnToken((t) => t + 1);
    setSentenceRotateToken(0);
    setSentenceOverride(null);
    setIsRevealed(false);
    setReplayCount(0);
    setRevealedSentenceUnits(new Set());
    setRevealedAnswerKanji(new Set());
  }, [session.cramQueue.length]);

  const handleAugmentCram = useCallback(
    (cardsToAdd: FlashcardData[]): { addedCount: number; totalQueueCount: number } => {
      if (session.cramQueue.length === 0 || cardsToAdd.length === 0) {
        return { addedCount: 0, totalQueueCount: session.cramQueue.length };
      }

      const existingIds = new Set(session.cramQueue.map((c) => c.id));
      const newCards = cardsToAdd.filter((c) => !existingIds.has(c.id));
      if (newCards.length === 0) {
        return { addedCount: 0, totalQueueCount: session.cramQueue.length };
      }

      setSession((prev) => {
        if (prev.cramQueue.length === 0) return prev;
        const prevExistingIds = new Set(prev.cramQueue.map((c) => c.id));
        const prevNewCards = cardsToAdd.filter((c) => !prevExistingIds.has(c.id));
        if (prevNewCards.length === 0) return prev;

        const sourceIds = new Set(prev.cramSourceCards.map((c) => c.id));
        const addedSources = prevNewCards.filter((c) => !sourceIds.has(c.id));

        return {
          ...prev,
          cramQueue: [...prev.cramQueue, ...prevNewCards],
          cramInitialCount: prev.cramInitialCount + prevNewCards.length,
          cramSourceCards: [...prev.cramSourceCards, ...addedSources],
        };
      });

      return {
        addedCount: newCards.length,
        totalQueueCount: session.cramQueue.length + newCards.length,
      };
    },
    [session.cramQueue]
  );

  const handleDeleteSummary = useCallback((summaryId: string) => {
    setSession((prev) => ({
      ...prev,
      summaries: prev.summaries.filter((s) => s.id !== summaryId),
      lastCramSummaryId: prev.lastCramSummaryId === summaryId ? null : prev.lastCramSummaryId,
      lastReviewSummaryId: prev.lastReviewSummaryId === summaryId ? null : prev.lastReviewSummaryId,
    }));
  }, []);

  const handleClearAllSummaries = useCallback(() => {
    setSession((prev) => ({
      ...prev,
      summaries: [],
      lastCramSummaryId: null,
      lastReviewSummaryId: null,
    }));
  }, []);

  const handleReviewAnswer = useCallback(
    (rating: ReviewRating) => {
      const shownCard = currentReviewCard;
      const shownSentence = activeSentence;
      const answerTime = Date.now();
      const summaryId = `review-${answerTime}-${Math.random().toString(36).slice(2, 7)}`;

      setSession((prev) => {
        const targetId =
          shownCard &&
          prev.srsById[shownCard.id] &&
          isCardDueForReview(prev.srsById[shownCard.id], answerTime)
            ? shownCard.id
            : prev.activeReviewId &&
                prev.srsById[prev.activeReviewId] &&
                isCardDueForReview(prev.srsById[prev.activeReviewId], answerTime)
              ? prev.activeReviewId
              : selectNextReviewCardId(prev.srsById, undefined, answerTime, reviewRanks);

        if (!targetId) return prev;
        const prevCardSRS = prev.srsById[targetId];
        if (!prevCardSRS) return prev;

        const nextCardSRS = computeNextSRSState(prevCardSRS, rating, answerTime);
        const nextSrsById = {
          ...prev.srsById,
          [targetId]: nextCardSRS,
        };
        const resolvedCard = resolveReviewCard(targetId, nextCardSRS, prev.cardsById);
        const nextCardsById = resolvedCard
          ? {
              ...prev.cardsById,
              [targetId]: resolvedCard,
            }
          : prev.cardsById;

        const nextActiveId = selectNextReviewCardId(
          nextSrsById,
          targetId,
          answerTime,
          reviewRanks
        );
        const nextStats = recordSessionAttempt(prev.reviewStats, targetId, rating, answerTime);

        if (nextActiveId === null) {
          const summary = buildSessionSummary('review', nextStats, answerTime, false, summaryId);
          return {
            ...prev,
            cardsById: nextCardsById,
            srsById: nextSrsById,
            activeReviewId: null,
            reviewStats: buildEmptySessionStats(),
            summaries: [summary, ...prev.summaries],
            lastReviewSummaryId: summary.id,
          };
        }

        return {
          ...prev,
          cardsById: nextCardsById,
          srsById: nextSrsById,
          activeReviewId: nextActiveId,
          reviewStats: nextStats,
          lastReviewSummaryId: null,
        };
      });
      advanceTurn(shownCard, shownSentence);
    },
    [currentReviewCard, activeSentence, advanceTurn, reviewRanks]
  );

  const handleResetCard = useCallback(
    (cardId: string) => {
      const currentNow = Date.now();
      setNow(currentNow);
      setSession((prev) => {
        const nextCardsById = { ...prev.cardsById };
        const nextSrsById = { ...prev.srsById };
        const canonicalId = getCanonicalSrsId(cardId);
        const targetTileCard = getFlashcardById(cardId);
        const existing = nextSrsById[canonicalId];

        if (
          existing &&
          targetTileCard &&
          !targetTileCard.isIrregular &&
          canonicalId !== targetTileCard.id &&
          existing.unlockedReadings &&
          existing.unlockedReadings.length > 1
        ) {
          const remainingReadings = existing.unlockedReadings.filter(
            (r) => r !== targetTileCard.displayReading
          );
          if (remainingReadings.length > 0) {
            const updatedSrs: SRSCardState = {
              ...existing,
              unlockedReadings: remainingReadings,
              pausedReadings: (existing.pausedReadings ?? []).filter(
                (r) => r !== targetTileCard.displayReading
              ),
              focusedReading:
                existing.focusedReading === targetTileCard.displayReading
                  ? null
                  : existing.focusedReading ?? null,
              focusUntilStage:
                existing.focusedReading === targetTileCard.displayReading
                  ? null
                  : existing.focusUntilStage ?? null,
            };
            nextSrsById[canonicalId] = updatedSrs;
            const resolved = resolveReviewCard(canonicalId, updatedSrs, nextCardsById);
            if (resolved) {
              nextCardsById[canonicalId] = resolved;
            }
          } else {
            delete nextCardsById[canonicalId];
            delete nextSrsById[canonicalId];
          }
        } else {
          delete nextCardsById[canonicalId];
          delete nextSrsById[canonicalId];
          delete nextCardsById[cardId];
          delete nextSrsById[cardId];
        }

        const nextActiveReviewId =
          prev.activeReviewId &&
          nextSrsById[prev.activeReviewId] &&
          isCardDueForReview(nextSrsById[prev.activeReviewId], currentNow)
            ? prev.activeReviewId
            : selectNextReviewCardId(nextSrsById, undefined, currentNow, reviewRanks);

        return {
          ...prev,
          cardsById: nextCardsById,
          srsById: nextSrsById,
          activeReviewId: nextActiveReviewId,
        };
      });
    },
    [reviewRanks]
  );

  const handleOpenResetAllModal = useCallback(() => {
    setIsMenuOpen(false);
    setIsResetAllModalOpen(true);
  }, []);

  const handleConfirmResetAll = useCallback(async () => {
    setIsMutatingDb(true);
    try {
      const response = await fetch('/api/reset', { method: 'POST' });
      if (!response.ok) {
        throw new Error('Failed to reset database.');
      }
      const raw = (await response.json()) as DbFullStateResponse;
      const hydrated = hydrateSessionFromDb(raw);
      lastSyncedSessionJsonRef.current = JSON.stringify(toDbSessionPayload(hydrated.session));
      lastSyncedPrefsJsonRef.current = JSON.stringify(hydrated.preferences);

      setReviewRanks({});
      setSession(hydrated.session);
      setShowFurigana(hydrated.preferences.showFurigana);
      setShowStrokeNumbers(hydrated.preferences.showStrokeNumbers);
      setHighlightTargetYellow(hydrated.preferences.highlightTargetYellow);
      setView('learning_select');
      setLastSentenceByCard({});
      setNow(Date.now());
      setTurnToken((t) => t + 1);
      setSentenceRotateToken(0);
      setSentenceOverride(null);
      setIsRevealed(false);
      setReplayCount(0);
      setRevealedSentenceUnits(new Set());
      setRevealedAnswerKanji(new Set());
      setIsResetAllModalOpen(false);
      setIsMenuOpen(false);
    } catch {
      setIsResetAllModalOpen(false);
    } finally {
      setIsMutatingDb(false);
    }
  }, []);

  const switchView = useCallback(
    (nextView: AppView) => {
      const enterTime = Date.now();
      if (nextView === 'review') {
        const ranks = createShuffledRankMap(Object.keys(session.srsById));
        setReviewRanks(ranks);
        setSession((prev) => ({
          ...prev,
          activeReviewId: selectNextReviewCardId(prev.srsById, undefined, enterTime, ranks),
        }));
      } else if (nextView === 'cram') {
        setSession((prev) =>
          prev.cramQueue.length > 1
            ? {
                ...prev,
                cramQueue: shuffleArray(prev.cramQueue),
              }
            : prev
        );
      }

      setView(nextView);
      setNow(enterTime);
      setTurnToken((t) => t + 1);
      setSentenceRotateToken(0);
      setSentenceOverride(null);
      setIsRevealed(false);
      setReplayCount(0);
      setRevealedSentenceUnits(new Set());
      setRevealedAnswerKanji(new Set());
      setIsMenuOpen(false);
    },
    [session.srsById]
  );

  const handleExportSaveData = useCallback(() => {
    const json = serializeSaveData({
      srsById: session.srsById,
      learningQueue: session.learningQueue,
      learningInitialCount: session.learningInitialCount,
      activeReviewId: session.activeReviewId,
      summaries: session.summaries,
      preferences: {
        showFurigana,
        showStrokeNumbers,
        highlightTargetYellow,
      },
    });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `kotonoha-save-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setIsMenuOpen(false);
  }, [
    session.srsById,
    session.learningQueue,
    session.learningInitialCount,
    session.activeReviewId,
    session.summaries,
    showFurigana,
    showStrokeNumbers,
    highlightTargetYellow,
  ]);

  const handleOpenImportModal = useCallback(() => {
    setImportJsonText('');
    setImportError(null);
    setIsImportModalOpen(true);
    setIsMenuOpen(false);
  }, []);

  const handleImportFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setImportJsonText(reader.result);
          setImportError(null);
        }
      };
      reader.onerror = () => {
        setImportError('Failed to read the selected file.');
      };
      reader.readAsText(file);
      event.target.value = '';
    },
    []
  );

  const handleApplyImportSaveData = useCallback(async () => {
    setIsMutatingDb(true);
    setImportError(null);
    try {
      const hydrated = parseAndHydrateSaveData(importJsonText);
      const importBody = {
        srsById: hydrated.srsById,
        activeReviewId: hydrated.activeReviewId,
        learningQueueIds: hydrated.learningQueue.map((c) => c.id),
        learningInitialCount: hydrated.learningInitialCount,
        cramQueueIds: [],
        cramInitialCount: 0,
        cramSourceIds: [],
        cramStats: buildEmptySessionStats(),
        reviewStats: buildEmptySessionStats(),
        summaries: hydrated.summaries ?? [],
        lastCramSummaryId: null,
        lastReviewSummaryId: null,
        preferences: hydrated.preferences
          ? {
              showFurigana:
                typeof hydrated.preferences.showFurigana === 'boolean'
                  ? hydrated.preferences.showFurigana
                  : showFurigana,
              showStrokeNumbers:
                typeof hydrated.preferences.showStrokeNumbers === 'boolean'
                  ? hydrated.preferences.showStrokeNumbers
                  : showStrokeNumbers,
              highlightTargetYellow:
                typeof hydrated.preferences.highlightTargetYellow === 'boolean'
                  ? hydrated.preferences.highlightTargetYellow
                  : highlightTargetYellow,
            }
          : undefined,
      };

      const response = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(importBody),
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errPayload?.error || `Failed to save imported data (${response.status}).`);
      }

      const dbState = (await response.json()) as DbFullStateResponse;
      const synced = hydrateSessionFromDb(dbState, hydrated.cardsById);
      const ranks = createShuffledRankMap(Object.keys(synced.session.srsById));
      const finalSession: PersistedSession =
        synced.initialView === 'review'
          ? {
              ...synced.session,
              activeReviewId: selectNextReviewCardId(
                synced.session.srsById,
                undefined,
                Date.now(),
                ranks
              ),
            }
          : synced.session;

      lastSyncedSessionJsonRef.current = JSON.stringify(toDbSessionPayload(finalSession));
      lastSyncedPrefsJsonRef.current = JSON.stringify(synced.preferences);

      setReviewRanks(ranks);
      setSession(finalSession);
      setShowFurigana(synced.preferences.showFurigana);
      setShowStrokeNumbers(synced.preferences.showStrokeNumbers);
      setHighlightTargetYellow(synced.preferences.highlightTargetYellow);

      setLastSentenceByCard({});
      setNow(Date.now());
      setTurnToken((t) => t + 1);
      setSentenceRotateToken(0);
      setSentenceOverride(null);
      setIsRevealed(false);
      setReplayCount(0);
      setRevealedSentenceUnits(new Set());
      setRevealedAnswerKanji(new Set());

      setView(synced.initialView);
      setIsImportModalOpen(false);
      setImportJsonText('');
      setImportError(null);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Unable to import the provided JSON.'
      );
    } finally {
      setIsMutatingDb(false);
    }
  }, [importJsonText, showFurigana, showStrokeNumbers, highlightTargetYellow]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isResetAllModalOpen) {
        if (event.key === 'Escape') {
          setIsResetAllModalOpen(false);
        }
        return;
      }

      if (isImportModalOpen) {
        if (event.key === 'Escape') {
          setIsImportModalOpen(false);
        }
        return;
      }

      if (isMenuOpen && event.key === 'Escape') {
        setIsMenuOpen(false);
        return;
      }

      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (
        view === 'learning_select' ||
        view === 'cram_select' ||
        view === 'dictionary' ||
        view === 'analytics' ||
        view === 'summaries' ||
        view === 'instructions' ||
        view === 'credits' ||
        view === 'gaps' ||
        !activeFlashcard
      ) {
        return;
      }

      if (event.code === 'Space' || event.key === 'Enter') {
        event.preventDefault();
        setIsRevealed((prev) => !prev);
      } else if ((event.key === '1' || event.key === 'ArrowLeft') && isRevealed) {
        event.preventDefault();
        if (view === 'learning') handleLearningAnswer('incorrect');
        else if (view === 'cram') handleCramAnswer('incorrect');
        else handleReviewAnswer('incorrect');
      } else if ((event.key === '2' || event.key === 'ArrowRight') && isRevealed) {
        event.preventDefault();
        if (view === 'learning') handleLearningAnswer('correct');
        else if (view === 'cram') handleCramAnswer('correct');
        else handleReviewAnswer('correct');
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        setShowFurigana((prev) => !prev);
      } else if ((event.key === 'p' || event.key === 'P') && isRevealed) {
        event.preventDefault();
        setReplayCount((prev) => prev + 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    view,
    activeFlashcard,
    isResetAllModalOpen,
    isImportModalOpen,
    isMenuOpen,
    isRevealed,
    handleLearningAnswer,
    handleCramAnswer,
    handleReviewAnswer,
  ]);

  const headingLabel = useMemo(() => {
    if (view === 'learning_select') return 'Learning Select';
    if (view === 'cram_select') return 'Cram Select';
    if (view === 'dictionary') return 'Dictionary';
    if (view === 'analytics' || view === 'gaps') return 'Analytics';
    if (view === 'summaries') return 'Summaries';
    if (view === 'instructions') return 'Instructions';
    if (view === 'credits') return 'Credits';
    if (view === 'learning') {
      const done = Math.max(0, session.learningInitialCount - session.learningQueue.length);
      const total = session.learningInitialCount;
      const currentPos = session.learningQueue.length > 0 ? done + 1 : total;
      return `Learn ${currentPos} / ${total}`;
    }
    if (view === 'cram') {
      const done = Math.max(0, session.cramInitialCount - session.cramQueue.length);
      const total = session.cramInitialCount;
      const currentPos = session.cramQueue.length > 0 ? done + 1 : total;
      return `Cram ${currentPos} / ${total}`;
    }
    const reviewIdx = currentReviewCard
      ? dueReviewCards.findIndex((c) => c.id === currentReviewCard.id) + 1
      : 0;
    return `Card ${reviewIdx} / ${dueReviewCards.length}`;
  }, [
    view,
    session.learningInitialCount,
    session.learningQueue.length,
    session.cramInitialCount,
    session.cramQueue.length,
    currentReviewCard,
    dueReviewCards,
  ]);

  const renderHeadingBar = () => (
    <div ref={menuContainerRef} className="relative inline-flex items-center gap-3.5 z-30">
      <button
        type="button"
        onClick={() => setIsMenuOpen((prev) => !prev)}
        aria-expanded={isMenuOpen}
        aria-haspopup="menu"
        aria-label="Open menu"
        className="w-10 h-10 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      >
        <Menu className="w-5 h-5" />
      </button>

      <span className="text-sm font-medium text-slate-700 font-mono tabular-nums whitespace-nowrap shrink-0">
        {headingLabel}
      </span>

      {isMenuOpen && (
        <div
          role="menu"
          aria-label="Navigation and study options"
          className="absolute left-0 top-full mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-40"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('learning_select')}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'learning_select'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span>Learning Select</span>
            <span className="text-xs font-mono text-slate-400">WK 1–60</span>
          </button>

          {session.learningQueue.length > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => switchView('learning')}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                view === 'learning'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span>Learning Mode</span>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {session.learningQueue.length} left
              </span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('review')}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'review'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span>Review Mode</span>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {dueReviewCards.length} ready
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() =>
              switchView(session.cramQueue.length > 0 ? 'cram' : 'cram_select')
            }
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'cram' || view === 'cram_select'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span>Cram Mode</span>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {session.cramQueue.length > 0
                ? `${session.cramQueue.length} left`
                : 'Pick cards'}
            </span>
          </button>

          {session.cramQueue.length > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => switchView('cram_select')}
              className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                view === 'cram_select'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span>Select New Cram Cards</span>
              <span className="font-mono text-slate-400">WK 1–60</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('dictionary')}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'dictionary'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span>Dictionary</span>
            <span className="text-xs font-mono text-slate-400">Kanji &amp; Words</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('analytics')}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'analytics' || view === 'gaps'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span>Analytics</span>
            <span className="text-xs font-mono text-slate-400">Sentences &amp; Gaps</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('summaries')}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'summaries'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span>Review &amp; Cram Summaries</span>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {session.summaries.length}
            </span>
          </button>

          <div className="my-1.5 border-t border-slate-100" />

          <button
            type="button"
            role="switch"
            aria-checked={showFurigana}
            onClick={() => setShowFurigana((prev) => !prev)}
            className="w-full flex items-center justify-between gap-4 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <span className="whitespace-nowrap">Sentence Furigana</span>
            <span
              aria-hidden="true"
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                showFurigana ? 'bg-slate-900 justify-end' : 'bg-slate-200 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={showStrokeNumbers}
            onClick={() => setShowStrokeNumbers((prev) => !prev)}
            className="w-full flex items-center justify-between gap-4 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <span className="whitespace-nowrap">Show Stroke Numbers</span>
            <span
              aria-hidden="true"
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                showStrokeNumbers ? 'bg-slate-900 justify-end' : 'bg-slate-200 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={highlightTargetYellow}
            onClick={() => setHighlightTargetYellow((prev) => !prev)}
            className="w-full flex items-center justify-between gap-4 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <span className="whitespace-nowrap">Yellow Highlighter</span>
            <span
              aria-hidden="true"
              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                highlightTargetYellow ? 'bg-slate-900 justify-end' : 'bg-slate-200 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <div className="my-1.5 border-t border-slate-100" />

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('instructions')}
            className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'instructions'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            Instructions
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('credits')}
            className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'credits'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            Credits
          </button>

          <div className="my-1.5 border-t border-slate-100" />

          <button
            type="button"
            role="menuitem"
            onClick={handleExportSaveData}
            className="w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Export Save Data
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={handleOpenImportModal}
            className="w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Import Save Data
          </button>

          <div className="my-1.5 border-t border-slate-100" />

          <button
            type="button"
            role="menuitem"
            onClick={handleOpenResetAllModal}
            className="w-full text-left px-3 py-2.5 text-sm font-medium text-red-600 hover:bg-red-50 hover:text-red-700 rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            Reset All
          </button>
        </div>
      )}
    </div>
  );

  const renderImportModal = () =>
    isImportModalOpen ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-save-dialog-title"
        className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
        onClick={() => setIsImportModalOpen(false)}
      >
        <div
          className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <h3
            id="import-save-dialog-title"
            className="text-base font-semibold text-slate-900"
          >
            Import Save Data (JSON)
          </h3>
          <p className="mt-1.5 text-sm text-slate-600">
            Select an exported JSON save file or paste your JSON below. Importing replaces your
            current progress.
          </p>

          <div className="mt-4">
            <input
              ref={importFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importFileInputRef.current?.click()}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Choose JSON File
            </button>
          </div>

          <textarea
            aria-label="JSON save data"
            value={importJsonText}
            onChange={(e) => {
              setImportJsonText(e.target.value);
              if (importError) setImportError(null);
            }}
            placeholder='{"app": "kotonoha-flashcards", "version": 1, ...}'
            rows={7}
            className="mt-3 w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
          />

          {importError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-600">
              {importError}
            </p>
          )}

          <div className="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isMutatingDb}
              onClick={() => setIsImportModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!importJsonText.trim() || isMutatingDb}
              onClick={handleApplyImportSaveData}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {isMutatingDb ? 'Importing...' : 'Import'}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const renderResetAllModal = () =>
    isResetAllModalOpen ? (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-all-dialog-title"
        className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
        onClick={() => setIsResetAllModalOpen(false)}
      >
        <div
          className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl p-6"
          onClick={(e) => e.stopPropagation()}
        >
          <h3
            id="reset-all-dialog-title"
            className="text-base font-semibold text-slate-900"
          >
            Reset All Data?
          </h3>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            This will permanently clear all learned cards, SRS levels, review timers, queued
            sessions, and preferences, returning the app to a blank state.
          </p>
          <div className="mt-5 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isMutatingDb}
              onClick={() => setIsResetAllModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isMutatingDb}
              onClick={handleConfirmResetAll}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              {isMutatingDb ? 'Resetting...' : 'Reset All'}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const activeCramQueueIds = useMemo(
    () => new Set(session.cramQueue.map((c) => c.id)),
    [session.cramQueue]
  );

  const latestCramSummary = useMemo(
    () =>
      session.lastCramSummaryId
        ? session.summaries.find((s) => s.id === session.lastCramSummaryId) ?? null
        : null,
    [session.lastCramSummaryId, session.summaries]
  );

  const latestReviewSummary = useMemo(
    () =>
      session.lastReviewSummaryId
        ? session.summaries.find((s) => s.id === session.lastReviewSummaryId) ?? null
        : null,
    [session.lastReviewSummaryId, session.summaries]
  );

  const resolveSummaryMissedCards = useCallback(
    (summary: SessionSummary | null): FlashcardData[] => {
      if (!summary) return [];
      return summary.incorrectCardIds
        .map(
          (id) =>
            resolveReviewCard(id, session.srsById[id], session.cardsById) ??
            getFlashcardById(id) ??
            session.cardsById[id] ??
            null
        )
        .filter((c): c is FlashcardData => Boolean(c));
    },
    [session.cardsById, session.srsById]
  );

  if (dbStatus === 'loading') {
    return (
      <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl px-8 py-6 text-center">
          <p className="text-sm font-medium text-slate-700">Loading study database...</p>
        </div>
      </div>
    );
  }

  if (dbStatus === 'error') {
    return (
      <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-4">
          <h1 className="text-lg font-semibold text-slate-900">Database Unavailable</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {dbError ?? 'Unable to connect to the local SQLite database.'}
          </p>
          <button
            type="button"
            onClick={() => void loadInitialState()}
            className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (view === 'learning_select' || view === 'cram_select') {
    return (
      <>
        <LearningSelectScreen
          headerLeft={renderHeadingBar()}
          mode={view === 'cram_select' ? 'cram' : 'learning'}
          srsById={session.srsById}
          onStartLearning={handleStartLearning}
          onStartCram={handleStartCram}
          onResetCard={handleResetCard}
        />
        {renderImportModal()}
        {renderResetAllModal()}
      </>
    );
  }

  if (view === 'summaries') {
    return (
      <>
        <SummariesScreen
          headerLeft={renderHeadingBar()}
          summaries={session.summaries}
          cardsById={session.cardsById}
          srsById={session.srsById}
          activeCramQueueIds={activeCramQueueIds}
          activeCramQueueCount={session.cramQueue.length}
          onNavigate={switchView}
          onCramCards={handleStartCram}
          onAugmentCram={handleAugmentCram}
          onDeleteSummary={handleDeleteSummary}
          onClearAllSummaries={handleClearAllSummaries}
        />
        {renderImportModal()}
        {renderResetAllModal()}
      </>
    );
  }

  if (view === 'instructions') {
    return (
      <>
        <InstructionsScreen
          headerLeft={renderHeadingBar()}
          onNavigate={switchView}
        />
        {renderImportModal()}
        {renderResetAllModal()}
      </>
    );
  }

  if (view === 'credits') {
    return (
      <>
        <CreditsScreen
          headerLeft={renderHeadingBar()}
          onNavigate={switchView}
        />
        {renderImportModal()}
        {renderResetAllModal()}
      </>
    );
  }

  if (view === 'dictionary') {
    return (
      <>
        <DictionaryScreen
          headerLeft={renderHeadingBar()}
          initialKanji={dictionaryInitialKanji}
          onNavigate={switchView}
        />
        {renderImportModal()}
        {renderResetAllModal()}
      </>
    );
  }

  if (view === 'analytics' || view === 'gaps') {
    return (
      <>
        <AnalyticsScreen
          headerLeft={renderHeadingBar()}
          initialSubPage={view === 'gaps' ? 'gaps' : 'overview'}
          onNavigate={switchView}
          onOpenKanjiInDictionary={(kanji) => {
            setDictionaryInitialKanji(kanji);
            switchView('dictionary');
          }}
        />
        {renderImportModal()}
        {renderResetAllModal()}
      </>
    );
  }

  const stageLabel =
    view === 'learning'
      ? 'Learning Mode'
      : view === 'cram'
        ? 'Cram Mode'
        : currentReviewSRS
          ? SRS_STAGE_LABELS[currentReviewSRS.stage]
          : '';

  const latestCramMissedCards = resolveSummaryMissedCards(latestCramSummary);
  const latestReviewMissedCards = resolveSummaryMissedCards(latestReviewSummary);

  return (
    <div className="h-screen w-screen overflow-y-hidden overflow-x-auto bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-6 lg:p-8 xl:p-10">
      {/* Main 1080p Flashcard Canvas (shared layout for Review Mode and Learning Mode) */}
      <main className="relative flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 lg:p-10 xl:p-12 grid grid-cols-[auto_minmax(0,1fr)_minmax(0,45vw)] sm:grid-cols-[180px_minmax(0,1fr)_minmax(180px,42vw)] lg:grid-cols-[220px_minmax(0,1fr)_minmax(220px,42vw)] grid-rows-[minmax(0,1fr)] items-stretch gap-4 sm:gap-6 min-h-0">
        {/* Left Zone: Heading Bar */}
        <header className="self-start z-20 flex flex-col items-start gap-2.5">
          {renderHeadingBar()}
          {(view === 'learning' || view === 'review' || view === 'cram') &&
            activeFlashcard &&
            activeSentence && (
            <button
              type="button"
              onClick={handleRotateSentence}
              disabled={activeFlashcard.sentences.length <= 1}
              title={
                activeFlashcard.sentences.length <= 1
                  ? 'Only 1 sentence available for this card'
                  : 'Rotate to a different example sentence'
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>New Sentence</span>
            </button>
          )}
          {view === 'cram' && activeFlashcard && (
            <button
              type="button"
              onClick={handleCutCram}
              aria-label="End cram early and generate summary"
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              End &amp; Summarize
            </button>
          )}
        </header>

        {/* Center Stage: Horizontally Centered Large Animated Kanji + Translation Below */}
        <div className="relative self-stretch flex flex-col items-center justify-center text-center min-w-0 px-2">
          {activeFlashcard && activeSentence ? (
            <AnimatePresence mode="wait">
              {isRevealed ? (
                <motion.div
                  key={`${activeFlashcard.id}-${turnToken}-revealed`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-col items-center max-w-3xl w-full pb-12"
                >
                  <p className="text-xs font-mono text-slate-400 mb-2">{stageLabel}</p>

                  <AnimatedKanjiWord
                    displayTerm={activeFlashcard.displayTerm}
                    displayReading={activeSentence.sourceReading ?? activeFlashcard.displayReading}
                    activeCardId={activeSentence.sourceCardId ?? activeFlashcard.id}
                    isIrregularActive={activeFlashcard.isIrregular}
                    targetUnits={targetUnits}
                    otherReviewCardIds={otherReviewCardIds}
                    revealedKanjiIndices={revealedAnswerKanji}
                    onRevealKanjiIndex={handleRevealAnswerKanji}
                    replayCount={replayCount}
                    showStrokeNumbers={showStrokeNumbers}
                  />

                  <button
                    type="button"
                    onClick={() => setReplayCount((prev) => prev + 1)}
                    className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Replay Strokes</span>
                  </button>

                  <p className="mt-6 text-xl sm:text-2xl lg:text-[26px] font-normal text-slate-700 leading-relaxed text-balance max-w-2xl">
                    {activeSentence.translation.map((part, idx) =>
                      part.isTarget ? (
                        <strong key={idx} className="font-bold text-slate-950">
                          {part.text}
                        </strong>
                      ) : (
                        <span key={idx}>{part.text}</span>
                      )
                    )}
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key={`${activeFlashcard.id}-${turnToken}-hidden`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.12 }}
                  className="flex flex-col items-center gap-3 max-w-md"
                >
                  <p className="text-xs font-mono text-slate-400">{stageLabel}</p>
                </motion.div>
              )}
            </AnimatePresence>
          ) : view === 'learning' ? (
            <div className="flex flex-col items-center gap-4 max-w-md">
              <h2 className="text-2xl font-semibold text-slate-900">
                Learning Session Complete
              </h2>
              <p className="text-sm text-slate-500 leading-relaxed">
                {session.learningInitialCount} kanji{' '}
                {session.learningInitialCount === 1 ? 'reading has' : 'readings have'} been
                scheduled for review in 4 hours at Beginner 1.
              </p>
              <div className="flex items-center gap-3 mt-1">
                <button
                  type="button"
                  onClick={() => switchView('learning_select')}
                  className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Learning Select
                </button>
                <button
                  type="button"
                  onClick={() => switchView('review')}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Go to Review Mode
                </button>
              </div>
            </div>
          ) : view === 'cram' ? (
            session.cramSourceCards.length > 0 ? (
              <div className="flex flex-col items-center gap-4 max-w-lg w-full">
                <h2 className="text-2xl font-semibold text-slate-900">
                  {latestCramSummary?.endedEarly
                    ? 'Cram Session Ended Early'
                    : 'Cram Session Complete'}
                </h2>
                {latestCramSummary ? (
                  <div className="w-full space-y-3">
                    <p className="text-sm font-mono tabular-nums text-slate-600">
                      {latestCramSummary.percentCorrect}% correct ·{' '}
                      {latestCramSummary.correctAttempts} / {latestCramSummary.totalAttempts}{' '}
                      {latestCramSummary.totalAttempts === 1 ? 'answer' : 'answers'} ·{' '}
                      {latestCramMissedCards.length} missed{' '}
                      {latestCramMissedCards.length === 1 ? 'card' : 'cards'}
                    </p>
                    {latestCramMissedCards.length > 0 && (
                      <div className="w-full max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left">
                        <p className="text-xs font-medium text-slate-500 mb-2">
                          Missed Cards ({latestCramMissedCards.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {latestCramMissedCards.map((card) => (
                            <span
                              key={card.id}
                              className="px-2.5 py-1 text-xs rounded-md border border-slate-200 bg-white text-slate-800"
                            >
                              <span className="font-medium">{card.displayTerm}</span>{' '}
                              <span className="text-slate-500">{card.displayReading}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 leading-relaxed">
                    {session.cramInitialCount} kanji{' '}
                    {session.cramInitialCount === 1 ? 'reading' : 'readings'} reviewed without
                    changing any SRS levels or review timers.
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
                  {latestCramMissedCards.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleStartCram(latestCramMissedCards)}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      Cram Missed Cards
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleStartCram(session.cramSourceCards)}
                    className={`px-5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                      latestCramMissedCards.length > 0
                        ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                        : 'text-white bg-slate-900 hover:bg-slate-800'
                    }`}
                  >
                    Cram Again
                  </button>
                  <button
                    type="button"
                    onClick={() => switchView('cram_select')}
                    className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Select New Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => switchView('summaries')}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    View Summaries
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4 max-w-md">
                <h2 className="text-2xl font-semibold text-slate-900">
                  No Cram Cards Selected
                </h2>
                <p className="text-sm text-slate-500 leading-relaxed">
                  Pick any kanji readings or irregular words across levels to review them freely
                  without affecting your SRS progress.
                </p>
                <button
                  type="button"
                  onClick={() => switchView('cram_select')}
                  className="px-6 py-3 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Select Cards to Cram
                </button>
              </div>
            )
          ) : totalLearnedCount === 0 ? (
            <div className="flex flex-col items-center gap-4 max-w-md">
              <h2 className="text-2xl font-semibold text-slate-900">
                Review Queue Is Empty
              </h2>
              <p className="text-sm text-slate-500 leading-relaxed">
                Kanji readings must pass through Learning Mode before entering your Review Queue.
              </p>
              <button
                type="button"
                onClick={() => switchView('learning_select')}
                className="px-6 py-3 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Open Learning Select
              </button>
            </div>
          ) : activeNonMasteredCards.length === 0 ? (
            <div className="flex flex-col items-center gap-4 max-w-lg w-full">
              <h2 className="text-2xl font-semibold text-slate-900">
                All Queued Readings Mastered
              </h2>
              <p className="text-sm text-slate-500">
                All {totalLearnedCount} learned kanji readings have been mastered. Select more from
                WaniKani levels to keep studying.
              </p>
              {latestReviewSummary && (
                <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                  <p className="text-xs font-mono tabular-nums text-slate-600">
                    Review Summary · {latestReviewSummary.percentCorrect}% correct (
                    {latestReviewSummary.correctAttempts} / {latestReviewSummary.totalAttempts})
                  </p>
                  {latestReviewMissedCards.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5">
                      {latestReviewMissedCards.map((card) => (
                        <span
                          key={card.id}
                          className="px-2.5 py-1 text-xs rounded-md border border-slate-200 bg-white text-slate-800"
                        >
                          <span className="font-medium">{card.displayTerm}</span>{' '}
                          <span className="text-slate-500">{card.displayReading}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {latestReviewMissedCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStartCram(latestReviewMissedCards)}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Cram Missed Cards
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchView('learning_select')}
                  className={`px-5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    latestReviewMissedCards.length > 0
                      ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                      : 'text-white bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  Open Learning Select
                </button>
                {latestReviewSummary && (
                  <button
                    type="button"
                    onClick={() => switchView('summaries')}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    View Summaries
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleOpenResetAllModal}
                  className="px-5 py-2.5 text-sm font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                >
                  Reset All
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 max-w-lg w-full">
              <h2 className="text-2xl font-semibold text-slate-900">
                No Cards Ready for Review
              </h2>
              <p className="text-sm text-slate-500 leading-relaxed">
                Your queued kanji readings aren&apos;t ready for review yet. They follow the SRS
                schedule from when they were completed.
              </p>
              {nextUpcomingReviewAt !== null && (
                <p className="text-xs font-mono tabular-nums text-slate-500">
                  {activeNonMasteredCards.length} waiting · Next card ready in{' '}
                  {formatTimeUntil(nextUpcomingReviewAt, now)}
                </p>
              )}
              {latestReviewSummary && (
                <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                  <p className="text-xs font-mono tabular-nums text-slate-600">
                    Review Summary · {latestReviewSummary.percentCorrect}% correct (
                    {latestReviewSummary.correctAttempts} / {latestReviewSummary.totalAttempts}) ·{' '}
                    {latestReviewMissedCards.length} missed
                  </p>
                  {latestReviewMissedCards.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5 max-h-32 overflow-y-auto">
                      {latestReviewMissedCards.map((card) => (
                        <span
                          key={card.id}
                          className="px-2.5 py-1 text-xs rounded-md border border-slate-200 bg-white text-slate-800"
                        >
                          <span className="font-medium">{card.displayTerm}</span>{' '}
                          <span className="text-slate-500">{card.displayReading}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {latestReviewMissedCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStartCram(latestReviewMissedCards)}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Cram Missed Cards
                  </button>
                )}
                {latestReviewMissedCards.length > 0 && session.cramQueue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      handleAugmentCram(latestReviewMissedCards);
                      switchView('cram');
                    }}
                    className="px-5 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Add to Current Cram
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => switchView('learning_select')}
                  className={`px-5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    latestReviewMissedCards.length > 0
                      ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                      : 'text-white bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  Open Learning Select
                </button>
                {latestReviewSummary && (
                  <button
                    type="button"
                    onClick={() => switchView('summaries')}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    View Summaries
                  </button>
                )}
              </div>
            </div>
          )}

          {activeFlashcard && activeSentence && isRevealed && (
            <div className="absolute bottom-0 left-0 right-0 flex items-center justify-center gap-3 pointer-events-auto">
              {activeFlashcard.wkLevel === 'yoji' || activeFlashcard.wkLevel === 'joyo' ? (
                <a
                  href={`https://jisho.org/word/${encodeURIComponent(
                    activeFlashcard.displayTerm
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Jisho
                </a>
              ) : (
                <a
                  href={`https://www.wanikani.com/kanji/${encodeURIComponent(
                    activeFlashcard.displayTerm
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Wanikani
                </a>
              )}
              <a
                href={`https://bunpro.jp/vocabs/${encodeURIComponent(
                  activeSentence.targetWord
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Bunpro
              </a>
              <button
                type="button"
                disabled
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 cursor-default transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                {activeSentence.attribution ?? 'AI Generated'}
              </button>
            </div>
          )}
        </div>

        {/* Right Zone: Full Vertical Height Japanese Sentence in Top-Right Corner */}
        {activeFlashcard && activeSentence ? (
          <div
            onClick={() => setIsRevealed((prev) => !prev)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsRevealed((prev) => !prev);
              }
            }}
            aria-label="Japanese flashcard sentence. Click to reveal or hide answer."
            className="relative z-40 justify-self-end self-stretch flex flex-row-reverse items-start h-full max-w-full overflow-visible min-h-0 cursor-pointer rounded-xl py-2 hover:bg-slate-50/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-900"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={`${activeFlashcard.id}-${turnToken}-${sentenceRotateToken}`}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="h-full max-h-full shrink-0"
              >
                <VerticalSentence
                  segments={activeSentence.segments}
                  showFurigana={showFurigana}
                  highlightTargetYellow={highlightTargetYellow}
                  activeCardId={activeSentence.sourceCardId ?? activeFlashcard.id}
                  isIrregularActive={activeFlashcard.isIrregular}
                  otherReviewCardIds={otherReviewCardIds}
                  revealedUnitKeys={revealedSentenceUnits}
                  onRevealUnit={handleRevealSentenceUnit}
                />
              </motion.div>
            </AnimatePresence>
          </div>
        ) : (
          <div />
        )}
      </main>

      {/* Bottom Zone: Reveal Answer / Incorrect / Correct */}
      {activeFlashcard && (
        <footer className="relative z-30 w-full max-w-[1720px] mx-auto pt-4 sm:pt-5 shrink-0 flex items-center justify-center gap-4 sm:gap-6">
          {!isRevealed ? (
            <button
              type="button"
              onClick={() => setIsRevealed(true)}
              className="flex-1 sm:flex-initial sm:min-w-[464px] h-14 lg:h-16 px-8 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white text-base font-semibold transition-all flex items-center justify-center whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Reveal Answer
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() =>
                  view === 'learning'
                    ? handleLearningAnswer('incorrect')
                    : view === 'cram'
                      ? handleCramAnswer('incorrect')
                      : handleReviewAnswer('incorrect')
                }
                className="flex-1 sm:flex-initial sm:min-w-[220px] h-14 lg:h-16 px-8 rounded-xl border border-red-200 bg-red-50/80 hover:bg-red-100 active:scale-[0.99] text-red-700 text-base font-semibold transition-all flex items-center justify-center whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
              >
                Incorrect
              </button>

              <button
                type="button"
                onClick={() =>
                  view === 'learning'
                    ? handleLearningAnswer('correct')
                    : view === 'cram'
                      ? handleCramAnswer('correct')
                      : handleReviewAnswer('correct')
                }
                className="flex-1 sm:flex-initial sm:min-w-[220px] h-14 lg:h-16 px-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-base font-semibold transition-all flex items-center justify-center whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                Correct
              </button>
            </>
          )}
        </footer>
      )}
      {renderImportModal()}
      {renderResetAllModal()}
    </div>
  );
}
