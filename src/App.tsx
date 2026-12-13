/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Play } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AppView,
  CardSentence,
  FlashcardData,
  ReviewRating,
  SRSCardState,
} from './types/flashcard';
import {
  SRS_STAGE_LABELS,
  computeNextSRSState,
  formatTimeUntil,
  getNextUpcomingReviewAt,
  graduateFromLearningToQueue,
  isCardDueForReview,
  selectNextReviewCardId,
} from './utils/srs';
import {
  ensureSegmentUnits,
  pickRandomSentence,
} from './utils/datasetBuilder';
import { VerticalSentence } from './components/VerticalSentence';
import { AnimatedKanjiWord } from './components/AnimatedKanjiWord';
import { LearningSelectScreen } from './components/LearningSelectScreen';
import { InstructionsScreen } from './components/InstructionsScreen';
import { CreditsScreen } from './components/CreditsScreen';
import { SentenceGapsScreen } from './components/SentenceGapsScreen';
import {
  SavePreferences,
  parseAndHydrateSaveData,
  serializeSaveData,
} from './utils/saveData';

const STORAGE_KEY = 'kotonoha_wk_srs_v9';
const PREFS_STORAGE_KEY = 'kotonoha_prefs_v1';

function loadPreferences(): SavePreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        showFurigana: true,
        showStrokeNumbers: true,
        highlightTargetYellow: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SavePreferences>;
    return {
      showFurigana: typeof parsed.showFurigana === 'boolean' ? parsed.showFurigana : true,
      showStrokeNumbers:
        typeof parsed.showStrokeNumbers === 'boolean' ? parsed.showStrokeNumbers : true,
      highlightTargetYellow:
        typeof parsed.highlightTargetYellow === 'boolean' ? parsed.highlightTargetYellow : false,
    };
  } catch {
    return {
      showFurigana: true,
      showStrokeNumbers: true,
      highlightTargetYellow: false,
    };
  }
}

interface PersistedSession {
  cardsById: Record<string, FlashcardData>;
  srsById: Record<string, SRSCardState>;
  activeReviewId: string | null;
  learningQueue: FlashcardData[];
  learningInitialCount: number;
  cramQueue: FlashcardData[];
  cramInitialCount: number;
  cramSourceCards: FlashcardData[];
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
  };
}

function loadSession(): PersistedSession {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildEmptySession();
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    const cardsById = parsed.cardsById ?? {};
    const rawSrsById = parsed.srsById ?? {};
    const srsById: Record<string, SRSCardState> = {};

    for (const [id, entry] of Object.entries(rawSrsById)) {
      if (!entry) continue;
      srsById[id] = {
        ...entry,
        completedAt: entry.completedAt ?? entry.lastReviewedAt ?? null,
      };
    }

    const learningQueue = Array.isArray(parsed.learningQueue) ? parsed.learningQueue : [];
    const cramQueue = Array.isArray(parsed.cramQueue) ? parsed.cramQueue : [];
    const cramSourceCards = Array.isArray(parsed.cramSourceCards) ? parsed.cramSourceCards : [];
    const now = Date.now();
    const activeValid =
      parsed.activeReviewId &&
      srsById[parsed.activeReviewId] &&
      isCardDueForReview(srsById[parsed.activeReviewId], now)
        ? parsed.activeReviewId
        : selectNextReviewCardId(srsById, undefined, now);

    return {
      cardsById,
      srsById,
      activeReviewId: activeValid,
      learningQueue,
      learningInitialCount:
        typeof parsed.learningInitialCount === 'number'
          ? parsed.learningInitialCount
          : learningQueue.length,
      cramQueue,
      cramInitialCount:
        typeof parsed.cramInitialCount === 'number'
          ? parsed.cramInitialCount
          : cramQueue.length,
      cramSourceCards,
    };
  } catch {
    return buildEmptySession();
  }
}

export default function App() {
  const [session, setSession] = useState<PersistedSession>(() => loadSession());
  const [view, setView] = useState<AppView>(() => {
    const initial = loadSession();
    if (initial.learningQueue.length > 0) return 'learning';
    if (Object.keys(initial.srsById).length > 0) return 'review';
    return 'learning_select';
  });

  const [now, setNow] = useState<number>(() => Date.now());
  const [isRevealed, setIsRevealed] = useState(false);
  const [showFurigana, setShowFurigana] = useState(() => loadPreferences().showFurigana);
  const [showStrokeNumbers, setShowStrokeNumbers] = useState(
    () => loadPreferences().showStrokeNumbers
  );
  const [highlightTargetYellow, setHighlightTargetYellow] = useState(
    () => loadPreferences().highlightTargetYellow
  );
  const [replayCount, setReplayCount] = useState(0);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isResetAllModalOpen, setIsResetAllModalOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [turnToken, setTurnToken] = useState(0);
  const [lastSentenceByCard, setLastSentenceByCard] = useState<Record<string, string>>({});
  const [revealedSentenceUnits, setRevealedSentenceUnits] = useState<Set<string>>(
    () => new Set()
  );
  const [revealedAnswerKanji, setRevealedAnswerKanji] = useState<Set<number>>(
    () => new Set()
  );
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const importFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage write failures in restricted environments
    }
  }, [session]);

  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({
          showFurigana,
          showStrokeNumbers,
          highlightTargetYellow,
        })
      );
    } catch {
      // Ignore storage write failures in restricted environments
    }
  }, [showFurigana, showStrokeNumbers, highlightTargetYellow]);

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
        .map((s) => session.cardsById[s.id])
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
        .sort((a, b) => session.srsById[a.id].nextReviewAt - session.srsById[b.id].nextReviewAt),
    [activeNonMasteredCards, session.srsById, now]
  );

  const nextUpcomingReviewAt = useMemo(
    () => getNextUpcomingReviewAt(session.srsById, now),
    [session.srsById, now]
  );

  const totalLearnedCount = Object.keys(session.srsById).length;

  const currentReviewCard =
    session.activeReviewId &&
    dueReviewCards.some((c) => c.id === session.activeReviewId)
      ? session.cardsById[session.activeReviewId] ?? null
      : dueReviewCards[0] ?? null;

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

  // Pick a random sentence whenever a card is newly shown (stable while flipping/toggling)
  const activeSentence: CardSentence | null = useMemo(() => {
    if (!activeFlashcard) return null;
    const prevText = lastSentenceByCard[activeFlashcard.id];
    return pickRandomSentence(activeFlashcard, prevText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFlashcard?.id, turnToken]);

  const otherReviewCardIds = useMemo(() => {
    if (!activeFlashcard) return new Set<string>();
    const set = new Set<string>();
    if (view === 'review') {
      for (const c of dueReviewCards) {
        if (c.id !== activeFlashcard.id) {
          set.add(c.id);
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
  }, [view, activeFlashcard, dueReviewCards, session.cramQueue]);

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
      setIsRevealed(false);
      setReplayCount(0);
      setRevealedSentenceUnits(new Set());
      setRevealedAnswerKanji(new Set());
    },
    []
  );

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

        const nextCardsById = {
          ...prev.cardsById,
          [current.id]: current,
        };
        const nextSrsById = {
          ...prev.srsById,
          [current.id]: graduateFromLearningToQueue(current.id, answerTime),
        };
        const nextActiveReviewId =
          prev.activeReviewId &&
          nextSrsById[prev.activeReviewId] &&
          isCardDueForReview(nextSrsById[prev.activeReviewId], answerTime)
            ? prev.activeReviewId
            : selectNextReviewCardId(nextSrsById, undefined, answerTime);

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
    [currentLearningCard, activeSentence, advanceTurn]
  );

  const handleStartCram = useCallback((cards: FlashcardData[]) => {
    if (cards.length === 0) return;
    setSession((prev) => ({
      ...prev,
      cramQueue: cards,
      cramInitialCount: cards.length,
      cramSourceCards: cards,
    }));
    setView('cram');
    setNow(Date.now());
    setTurnToken((t) => t + 1);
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
      setSession((prev) => {
        const current = prev.cramQueue[0];
        if (!current) return prev;
        const remaining = prev.cramQueue.slice(1);

        if (rating === 'incorrect') {
          return {
            ...prev,
            cramQueue: [...remaining, current],
          };
        }

        // Cramming never touches SRS state or review schedule
        return {
          ...prev,
          cramQueue: remaining,
        };
      });
      advanceTurn(shownCard, shownSentence);
    },
    [currentCramCard, activeSentence, advanceTurn]
  );

  const handleReviewAnswer = useCallback(
    (rating: ReviewRating) => {
      const shownCard = currentReviewCard;
      const shownSentence = activeSentence;
      const answerTime = Date.now();
      setSession((prev) => {
        const targetId =
          prev.activeReviewId &&
          prev.srsById[prev.activeReviewId] &&
          isCardDueForReview(prev.srsById[prev.activeReviewId], answerTime)
            ? prev.activeReviewId
            : selectNextReviewCardId(prev.srsById, undefined, answerTime);

        if (!targetId) return prev;
        const prevCardSRS = prev.srsById[targetId];
        if (!prevCardSRS) return prev;

        const nextCardSRS = computeNextSRSState(prevCardSRS, rating, answerTime);
        const nextSrsById = {
          ...prev.srsById,
          [targetId]: nextCardSRS,
        };

        const nextActiveId = selectNextReviewCardId(nextSrsById, targetId, answerTime);

        return {
          ...prev,
          srsById: nextSrsById,
          activeReviewId: nextActiveId,
        };
      });
      advanceTurn(shownCard, shownSentence);
    },
    [currentReviewCard, activeSentence, advanceTurn]
  );

  const handleResetCard = useCallback((cardId: string) => {
    const currentNow = Date.now();
    setNow(currentNow);
    setSession((prev) => {
      const nextCardsById = { ...prev.cardsById };
      const nextSrsById = { ...prev.srsById };
      delete nextCardsById[cardId];
      delete nextSrsById[cardId];

      const nextActiveReviewId =
        prev.activeReviewId &&
        prev.activeReviewId !== cardId &&
        nextSrsById[prev.activeReviewId] &&
        isCardDueForReview(nextSrsById[prev.activeReviewId], currentNow)
          ? prev.activeReviewId
          : selectNextReviewCardId(nextSrsById, undefined, currentNow);

      return {
        ...prev,
        cardsById: nextCardsById,
        srsById: nextSrsById,
        activeReviewId: nextActiveReviewId,
      };
    });
  }, []);

  const handleOpenResetAllModal = useCallback(() => {
    setIsMenuOpen(false);
    setIsResetAllModalOpen(true);
  }, []);

  const handleConfirmResetAll = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(PREFS_STORAGE_KEY);
    } catch {
      // Ignore storage removal failures in restricted environments
    }
    setSession(buildEmptySession());
    setShowFurigana(true);
    setShowStrokeNumbers(true);
    setHighlightTargetYellow(false);
    setView('learning_select');
    setLastSentenceByCard({});
    setNow(Date.now());
    setTurnToken((t) => t + 1);
    setIsRevealed(false);
    setReplayCount(0);
    setRevealedSentenceUnits(new Set());
    setRevealedAnswerKanji(new Set());
    setIsResetAllModalOpen(false);
    setIsMenuOpen(false);
  }, []);

  const switchView = useCallback((nextView: AppView) => {
    setView(nextView);
    setNow(Date.now());
    setTurnToken((t) => t + 1);
    setIsRevealed(false);
    setReplayCount(0);
    setRevealedSentenceUnits(new Set());
    setRevealedAnswerKanji(new Set());
    setIsMenuOpen(false);
  }, []);

  const handleExportSaveData = useCallback(() => {
    const json = serializeSaveData({
      srsById: session.srsById,
      learningQueue: session.learningQueue,
      learningInitialCount: session.learningInitialCount,
      activeReviewId: session.activeReviewId,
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

  const handleApplyImportSaveData = useCallback(() => {
    try {
      const hydrated = parseAndHydrateSaveData(importJsonText);
      setSession({
        cardsById: hydrated.cardsById,
        srsById: hydrated.srsById,
        activeReviewId: hydrated.activeReviewId,
        learningQueue: hydrated.learningQueue,
        learningInitialCount: hydrated.learningInitialCount,
        cramQueue: [],
        cramInitialCount: 0,
        cramSourceCards: [],
      });

      if (hydrated.preferences) {
        if (typeof hydrated.preferences.showFurigana === 'boolean') {
          setShowFurigana(hydrated.preferences.showFurigana);
        }
        if (typeof hydrated.preferences.showStrokeNumbers === 'boolean') {
          setShowStrokeNumbers(hydrated.preferences.showStrokeNumbers);
        }
        if (typeof hydrated.preferences.highlightTargetYellow === 'boolean') {
          setHighlightTargetYellow(hydrated.preferences.highlightTargetYellow);
        }
      }

      setLastSentenceByCard({});
      setNow(Date.now());
      setTurnToken((t) => t + 1);
      setIsRevealed(false);
      setReplayCount(0);
      setRevealedSentenceUnits(new Set());
      setRevealedAnswerKanji(new Set());

      if (hydrated.learningQueue.length > 0) {
        setView('learning');
      } else if (Object.keys(hydrated.srsById).length > 0) {
        setView('review');
      } else {
        setView('learning_select');
      }

      setIsImportModalOpen(false);
      setImportJsonText('');
      setImportError(null);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Unable to import the provided JSON.'
      );
    }
  }, [importJsonText]);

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
      } else if (event.key === '1' || event.key === 'ArrowLeft') {
        event.preventDefault();
        if (view === 'learning') handleLearningAnswer('incorrect');
        else if (view === 'cram') handleCramAnswer('incorrect');
        else handleReviewAnswer('incorrect');
      } else if (event.key === '2' || event.key === 'ArrowRight') {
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
    if (view === 'instructions') return 'Instructions';
    if (view === 'credits') return 'Credits';
    if (view === 'gaps') return 'Sentence Gaps';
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

          <button
            type="button"
            role="menuitem"
            onClick={() => switchView('gaps')}
            className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              view === 'gaps'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            Sentence Gaps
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
              onClick={() => setIsImportModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!importJsonText.trim()}
              onClick={handleApplyImportSaveData}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Import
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
              onClick={() => setIsResetAllModalOpen(false)}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmResetAll}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
            >
              Reset All
            </button>
          </div>
        </div>
      </div>
    ) : null;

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

  if (view === 'gaps') {
    return (
      <>
        <SentenceGapsScreen
          headerLeft={renderHeadingBar()}
          onNavigate={switchView}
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

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-6 lg:p-8 xl:p-10">
      {/* Main 1080p Flashcard Canvas (shared layout for Review Mode and Learning Mode) */}
      <main className="relative flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 lg:p-10 xl:p-12 grid grid-cols-[180px_minmax(0,1fr)_auto] lg:grid-cols-[220px_minmax(0,1fr)_minmax(220px,auto)] grid-rows-[minmax(0,1fr)] items-stretch gap-4 sm:gap-6 min-h-0">
        {/* Left Zone: Heading Bar */}
        <header className="self-start z-20">{renderHeadingBar()}</header>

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
                  className="flex flex-col items-center max-w-3xl w-full"
                >
                  <p className="text-xs font-mono text-slate-400 mb-2">{stageLabel}</p>

                  <AnimatedKanjiWord
                    displayTerm={activeFlashcard.displayTerm}
                    displayReading={activeFlashcard.displayReading}
                    activeCardId={activeFlashcard.id}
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
                  <button
                    type="button"
                    onClick={() => setIsRevealed(true)}
                    className="px-6 py-3 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Reveal Answer
                  </button>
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
              <div className="flex flex-col items-center gap-4 max-w-md">
                <h2 className="text-2xl font-semibold text-slate-900">
                  Cram Session Complete
                </h2>
                <p className="text-sm text-slate-500 leading-relaxed">
                  {session.cramInitialCount} kanji{' '}
                  {session.cramInitialCount === 1 ? 'reading' : 'readings'} reviewed without
                  changing any SRS levels or review timers.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
                  <button
                    type="button"
                    onClick={() => handleStartCram(session.cramSourceCards)}
                    className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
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
            <div className="flex flex-col items-center gap-4 max-w-md">
              <h2 className="text-2xl font-semibold text-slate-900">
                All Queued Readings Mastered
              </h2>
              <p className="text-sm text-slate-500">
                All {totalLearnedCount} learned kanji readings have been mastered. Select more from
                WaniKani levels to keep studying.
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => switchView('learning_select')}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  Open Learning Select
                </button>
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
            <div className="flex flex-col items-center gap-4 max-w-md">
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
              <button
                type="button"
                onClick={() => switchView('learning_select')}
                className="px-6 py-3 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Open Learning Select
              </button>
            </div>
          )}

          {activeFlashcard && activeSentence && isRevealed && (
            <div className="absolute bottom-0 left-0 right-0 flex items-center justify-center gap-3 pointer-events-auto">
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
            className="justify-self-end self-stretch flex justify-end items-start min-h-0 cursor-pointer rounded-xl py-2 hover:bg-slate-50/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-900"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={`${activeFlashcard.id}-${turnToken}`}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="h-full max-h-full"
              >
                <VerticalSentence
                  segments={activeSentence.segments}
                  showFurigana={showFurigana}
                  highlightTargetYellow={highlightTargetYellow}
                  activeCardId={activeFlashcard.id}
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

      {/* Bottom Zone: Incorrect / Correct */}
      {activeFlashcard && (
        <footer className="w-full max-w-[1720px] mx-auto pt-4 sm:pt-5 shrink-0 flex items-center justify-center gap-4 sm:gap-6">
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
        </footer>
      )}
      {renderImportModal()}
      {renderResetAllModal()}
    </div>
  );
}
