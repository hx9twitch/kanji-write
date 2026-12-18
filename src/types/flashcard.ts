export interface SentenceUnit {
  /** Surface character(s), e.g. "入", "り", "口", or irregular "今日" */
  text: string;
  /** Hiragana reading for this unit in this word, e.g. "い", "り", "ぐち", "きょう" */
  reading: string;
  /** Canonical flashcard ID if this unit represents a kanji/irregular flashcard, e.g. "口・くち" */
  cardId?: string;
  /** True if this unit contains kanji */
  isKanji: boolean;
}

export interface SentenceSegment {
  text: string;
  reading?: string;
  isTarget?: boolean;
  units?: SentenceUnit[];
}

export interface TranslationSegment {
  text: string;
  isTarget?: boolean;
}

export interface CardSentence {
  targetWord: string;
  targetReading: string;
  gloss: string;
  sentence: string;
  segments: SentenceSegment[];
  translation: TranslationSegment[];
  attribution?: string;
  /** Canonical reading key this sentence tests (e.g. "にち", "じつ") */
  sourceReading?: string;
  /** Canonical per-reading card ID this sentence came from (e.g. "日・にち") */
  sourceCardId?: string;
}

export type SRSStage =
  | 'learn'
  | 'beginner_1'
  | 'beginner_2'
  | 'beginner_3'
  | 'beginner_4'
  | 'intermediate_1'
  | 'intermediate_2'
  | 'expert'
  | 'mastered';

export interface FlashcardData {
  /** Unique card key, e.g. "入・い" or irregular "今日・きょう" */
  id: string;
  /** Kanji character (e.g. "入") or irregular word (e.g. "今日", "大人") */
  displayTerm: string;
  /** Full reading shown to the right (e.g. "い", "きょう", "おとな") */
  displayReading: string;
  isIrregular: boolean;
  wkLevel: number | string;
  /** Pool of at least 2 sentences (1 sentence per word where multiple words exist) */
  sentences: CardSentence[];
}

export interface WKKanjiEntry {
  c: string;
  wk: number;
  on: string[];
  kun: string[];
  m: string[];
  st: string;
}

export interface WKBunproVocabEntry {
  id: number;
  w: string;
  r: string;
  wk: number | string;
  bv: number;
  pos: string;
  g: string;
}

export interface SRSCardState {
  id: string;
  stage: SRSStage;
  completedAt: number | null;
  nextReviewAt: number;
  lastReviewedAt: number | null;
  correctCount: number;
  incorrectCount: number;
  /** Unlocked readings for a canonical kanji SRS card (e.g. ["にち", "じつ"]) */
  unlockedReadings?: string[];
  /** Existing readings temporarily paused after unlocking a new reading while Intermediate 1+ */
  pausedReadings?: string[];
  /** Newly learned reading currently prioritized in review sentences */
  focusedReading?: string | null;
  /** Stage threshold where focus/pause ends and randomization resumes ('beginner_3' | 'intermediate_1') */
  focusUntilStage?: SRSStage | null;
}

export type ReviewRating = 'correct' | 'incorrect';

export type AppView =
  | 'review'
  | 'learning_select'
  | 'learning'
  | 'cram_select'
  | 'cram'
  | 'dictionary'
  | 'analytics'
  | 'summaries'
  | 'instructions'
  | 'credits'
  | 'gaps';

export type LearningFilter = 'all' | 'learned' | 'not_learned';

export type SessionSummaryMode = 'review' | 'cram';

export interface ActiveSessionStats {
  startedAt: number | null;
  totalAttempts: number;
  correctAttempts: number;
  incorrectCardIds: string[];
}

export interface SessionSummary {
  id: string;
  mode: SessionSummaryMode;
  startedAt: number;
  completedAt: number;
  endedEarly?: boolean;
  totalAttempts: number;
  correctAttempts: number;
  percentCorrect: number;
  incorrectCardIds: string[];
}

