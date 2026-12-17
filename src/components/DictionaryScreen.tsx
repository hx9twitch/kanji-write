import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import { AppView } from '../types/flashcard';
import {
  DictionaryKanjiSummary,
  DictionaryWordEntry,
  getDictionaryKanjiDetail,
  getDictionaryMissingLevelWords,
  getDictionarySections,
  getDictionaryStats,
  getDictionaryWordExamples,
  getLevelLabel,
  searchDictionary,
} from '../utils/datasetBuilder';

interface DictionaryScreenProps {
  headerLeft: React.ReactNode;
  initialKanji?: string | null;
  onNavigate: (view: AppView) => void;
}

function formatWordLevels(word: DictionaryWordEntry): {
  label: string;
  isMissing: boolean;
} {
  const parts: string[] = [];
  if (word.wkLevel !== null) {
    parts.push(getLevelLabel(word.wkLevel));
  }
  if (word.bunproLevel !== null) {
    parts.push(`Bunpro N${word.bunproLevel}`);
  }
  if (parts.length === 0) {
    return { label: 'NOT FOUND', isMissing: true };
  }
  return { label: parts.join(' · '), isMissing: false };
}

interface WordCardProps {
  word: DictionaryWordEntry;
  activeKanji?: string;
  onSelectKanji: (kanji: string) => void;
}

function WordCard({ word, activeKanji, onSelectKanji }: WordCardProps) {
  const [showExamples, setShowExamples] = useState(false);
  const levelInfo = formatWordLevels(word);

  const examples = useMemo(
    () => (showExamples ? getDictionaryWordExamples(word.w, word.r) : []),
    [showExamples, word.w, word.r]
  );

  const hasAvailableExamples = useMemo(
    () => getDictionaryWordExamples(word.w, word.r).length > 0,
    [word.w, word.r]
  );

  return (
    <div
      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
        levelInfo.isMissing
          ? 'border-red-200 bg-red-50/30'
          : 'border-slate-200 bg-white hover:border-slate-300'
      }`}
    >
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span
                lang="ja"
                style={{ fontFamily: 'var(--font-serif-jp)' }}
                className="text-xl font-bold text-slate-900 leading-tight"
              >
                {word.w}
              </span>
              <span
                lang="ja"
                style={{ fontFamily: 'var(--font-serif-jp)' }}
                className="text-sm text-slate-600"
              >
                {word.r}
              </span>
            </div>
          </div>

          {levelInfo.isMissing ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-red-700 whitespace-nowrap shrink-0 mt-0.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>NOT FOUND</span>
            </span>
          ) : (
            <span className="text-[11px] font-mono tabular-nums font-medium text-slate-500 whitespace-nowrap shrink-0 mt-0.5">
              {levelInfo.label}
            </span>
          )}
        </div>

        <p className="text-xs text-slate-700 leading-relaxed line-clamp-2">
          {word.g || '—'}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {word.kanjis.length > 0 && (
            <>
              <span className="text-slate-400">Kanji:</span>
              {word.kanjis.map((ch) => {
                const isCurrent = ch === activeKanji;
                return (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => onSelectKanji(ch)}
                    disabled={isCurrent}
                    style={{ fontFamily: 'var(--font-serif-jp)' }}
                    className={`px-1.5 py-0.5 rounded text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900 ${
                      isCurrent
                        ? 'text-slate-400 cursor-default font-semibold'
                        : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100 font-medium'
                    }`}
                    title={isCurrent ? `Viewing ${ch}` : `Inspect kanji ${ch}`}
                  >
                    {ch}
                  </button>
                );
              })}
            </>
          )}
        </div>

        {hasAvailableExamples && (
          <button
            type="button"
            onClick={() => setShowExamples((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <BookOpen className="w-3 h-3" />
            <span>{showExamples ? 'Hide sentence' : 'Sentence'}</span>
          </button>
        )}
      </div>

      {showExamples && examples.length > 0 && (
        <div className="pt-2 border-t border-slate-100 space-y-2">
          {examples.map((ex, idx) => (
            <div key={idx} className="text-xs space-y-0.5">
              <p
                lang="ja"
                style={{ fontFamily: 'var(--font-serif-jp)' }}
                className="text-slate-800 leading-relaxed"
              >
                {ex.sentence}
              </p>
              <p className="text-slate-500 leading-relaxed">{ex.translation}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DictionaryScreen({
  headerLeft,
  initialKanji,
  onNavigate,
}: DictionaryScreenProps) {
  const sections = useMemo(() => getDictionarySections(), []);
  const stats = useMemo(() => getDictionaryStats(), []);
  const missingLevelWords = useMemo(() => getDictionaryMissingLevelWords(), []);

  const firstKanji = sections[0]?.kanjis[0]?.kanji ?? '一';
  const [selectedKanji, setSelectedKanji] = useState<string>(initialKanji || firstKanji);
  const [searchQuery, setSearchQuery] = useState('');
  const [previousSearchQuery, setPreviousSearchQuery] = useState('');
  const [showMissingOnly, setShowMissingOnly] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [jumpLevel, setJumpLevel] = useState<string>('');

  const sidebarRef = useRef<HTMLElement>(null);
  const sectionRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const kanjiBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const contentScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialKanji) return;
    setSelectedKanji(initialKanji);
    setShowMissingOnly(false);
    setSearchQuery('');
    setPreviousSearchQuery('');
    const btn = kanjiBtnRefs.current.get(initialKanji);
    if (btn) {
      btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [initialKanji]);

  const kanjiDetail = useMemo(
    () => getDictionaryKanjiDetail(selectedKanji),
    [selectedKanji]
  );

  const trimmedQuery = searchQuery.trim();
  const searchResults = useMemo(
    () => (trimmedQuery ? searchDictionary(trimmedQuery) : { kanjis: [], words: [] }),
    [trimmedQuery]
  );

  useEffect(() => {
    setCollapsedGroups(new Set());
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [selectedKanji]);

  const handleSelectKanji = (kanji: string, fromSearch = false) => {
    if (fromSearch && trimmedQuery) {
      setPreviousSearchQuery(trimmedQuery);
    } else if (!fromSearch) {
      setPreviousSearchQuery('');
    }
    setSelectedKanji(kanji);
    setShowMissingOnly(false);
    setSearchQuery('');

    const btn = kanjiBtnRefs.current.get(kanji);
    if (btn) {
      btn.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  };

  const handleJumpToSection = (levelKey: string) => {
    setJumpLevel(levelKey);
    if (!levelKey) return;
    const el = sectionRefs.current.get(levelKey);
    if (el) {
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  };

  const toggleReadingGroup = (readingKey: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(readingKey)) next.delete(readingKey);
      else next.add(readingKey);
      return next;
    });
  };

  const handleExpandAll = () => setCollapsedGroups(new Set());
  const handleCollapseAll = () => {
    if (!kanjiDetail) return;
    setCollapsedGroups(new Set(kanjiDetail.readingGroups.map((g) => g.reading)));
  };

  const isSearching = trimmedQuery.length > 0;

  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col p-4 sm:p-6 lg:p-8 xl:p-10">
      <div className="flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 overflow-hidden">
        {/* Top Heading & Search Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
          {headerLeft}

          <div className="flex flex-1 items-center justify-end gap-2.5 min-w-[260px]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search dictionary by kanji, word, reading, or meaning"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (showMissingOnly && e.target.value.trim()) {
                    setShowMissingOnly(false);
                  }
                }}
                placeholder="Search kanji, word, reading, or meaning..."
                className="w-full h-9 pl-9 pr-8 text-xs sm:text-sm rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded text-slate-400 hover:text-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              aria-pressed={showMissingOnly}
              onClick={() => {
                setShowMissingOnly((prev) => !prev);
                setSearchQuery('');
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                showMissingOnly
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50'
              }`}
              title="Inspect dictionary words with no WK or Bunpro level assigned"
            >
              NOT FOUND ({stats.missingLevelCount})
            </button>

            <button
              type="button"
              onClick={() => onNavigate('learning_select')}
              className="hidden sm:inline-flex px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Learning Select
            </button>
          </div>
        </div>

        {/* Main Split: Scrollable Kanji Sidebar (Left) + Detail / Search Results (Right) */}
        <div className="flex-1 grid grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[276px_minmax(0,1fr)] min-h-0">
          {/* Left Sidebar: Scrollable Kanji grouped by first level/category */}
          <aside
            ref={sidebarRef}
            aria-label="Kanji index grouped by first appearance level"
            className="border-r border-slate-200 flex flex-col min-h-0 bg-slate-50/40"
          >
            <div className="p-3 border-b border-slate-200 bg-white shrink-0 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 px-0.5">
                <span>{stats.totalKanji} Kanji</span>
                <span>{stats.totalWords} Words</span>
              </div>
              <select
                aria-label="Jump to kanji level section"
                value={jumpLevel}
                onChange={(e) => handleJumpToSection(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-slate-300 focus:outline-none focus:border-slate-900"
              >
                <option value="">Jump to level...</option>
                {sections.map((sec) => (
                  <option key={String(sec.level)} value={String(sec.level)}>
                    {sec.label} ({sec.kanjis.length})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-5">
              {sections.map((sec) => (
                <div
                  key={String(sec.level)}
                  ref={(el) => {
                    if (el) sectionRefs.current.set(String(sec.level), el);
                    else sectionRefs.current.delete(String(sec.level));
                  }}
                >
                  <div className="flex items-center justify-between px-1 pb-1.5 mb-2 border-b border-slate-200/80">
                    <span className="text-[11px] font-mono font-semibold text-slate-600">
                      {sec.label}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {sec.kanjis.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {sec.kanjis.map((item) => {
                      const isActive =
                        !isSearching && !showMissingOnly && item.kanji === selectedKanji;
                      return (
                        <button
                          key={item.kanji}
                          ref={(el) => {
                            if (el) kanjiBtnRefs.current.set(item.kanji, el);
                            else kanjiBtnRefs.current.delete(item.kanji);
                          }}
                          type="button"
                          onClick={() => handleSelectKanji(item.kanji, false)}
                          title={`${item.kanji} · ${item.meanings.slice(0, 2).join(', ') || item.firstLevelLabel} (${item.wordCount} words)`}
                          aria-label={`Kanji ${item.kanji}, ${item.meanings[0] || ''}, first appears in ${item.firstLevelLabel}`}
                          className={`h-11 rounded-lg border flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                            isActive
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-200 text-slate-900 hover:border-slate-300 hover:bg-slate-100/70'
                          }`}
                        >
                          <span
                            lang="ja"
                            style={{ fontFamily: 'var(--font-serif-jp)' }}
                            className="text-xl font-bold leading-none"
                          >
                            {item.kanji}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </aside>

          {/* Right Panel: Missing Level Check / Search Results / Selected Kanji Detail */}
          <div ref={contentScrollRef} className="overflow-y-auto p-6 sm:p-8 lg:p-10">
            {showMissingOnly ? (
              <div className="max-w-5xl mx-auto space-y-6">
                <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
                  <div>
                    <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                      Words Without a WK or Bunpro Level
                    </h1>
                    <p className="mt-1.5 text-sm text-slate-600">
                      Dictionary hygiene check — these entries currently report{' '}
                      <span className="font-mono font-semibold text-red-700">NOT FOUND</span> because
                      no WaniKani 1–60 or Bunpro N5–N1 level is assigned.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMissingOnly(false)}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Back to Kanji View
                  </button>
                </div>

                {missingLevelWords.length === 0 ? (
                  <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
                    <p className="text-sm font-medium text-slate-700">
                      Every word in the dictionary has a WaniKani or Bunpro level assigned.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {missingLevelWords.map((word) => (
                      <WordCard
                        key={word.key}
                        word={word}
                        onSelectKanji={(ch) => handleSelectKanji(ch, false)}
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : isSearching ? (
              <div className="max-w-5xl mx-auto space-y-8">
                <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
                  <div>
                    <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                      Search Results for &ldquo;{trimmedQuery}&rdquo;
                    </h1>
                    <p className="mt-1.5 text-xs font-mono tabular-nums text-slate-500">
                      {searchResults.kanjis.length} matching{' '}
                      {searchResults.kanjis.length === 1 ? 'kanji' : 'kanji'} ·{' '}
                      {searchResults.words.length}{' '}
                      {searchResults.words.length === 1 ? 'word' : 'words'}
                      {searchResults.words.length === 250 ? ' (showing first 250)' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    Clear Search
                  </button>
                </div>

                {searchResults.kanjis.length === 0 && searchResults.words.length === 0 ? (
                  <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
                    <p className="text-sm font-medium text-slate-700">
                      No matching kanji or words found for &ldquo;{trimmedQuery}&rdquo;.
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Try searching a kanji character, Japanese word, hiragana reading, or English meaning.
                    </p>
                  </div>
                ) : (
                  <>
                    {searchResults.kanjis.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="text-sm font-semibold text-slate-900">
                          Kanji ({searchResults.kanjis.length})
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                          {searchResults.kanjis.map((k: DictionaryKanjiSummary) => (
                            <button
                              key={k.kanji}
                              type="button"
                              onClick={() => handleSelectKanji(k.kanji, true)}
                              className="text-left p-4 rounded-xl border border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 transition-colors flex items-center gap-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                            >
                              <span
                                lang="ja"
                                style={{ fontFamily: 'var(--font-serif-jp)' }}
                                className="text-3xl font-bold text-slate-900 shrink-0 leading-none"
                              >
                                {k.kanji}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-900 truncate">
                                  {k.meanings.slice(0, 3).join(', ') || '—'}
                                </p>
                                <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 truncate">
                                  {k.firstLevelLabel} · {k.wordCount} words
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {searchResults.words.length > 0 && (
                      <section className="space-y-3">
                        <h2 className="text-sm font-semibold text-slate-900">
                          Words ({searchResults.words.length})
                        </h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                          {searchResults.words.map((word) => (
                            <WordCard
                              key={word.key}
                              word={word}
                              onSelectKanji={(ch) => handleSelectKanji(ch, true)}
                            />
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            ) : kanjiDetail ? (
              <div className="max-w-5xl mx-auto space-y-6">
                {previousSearchQuery && (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery(previousSearchQuery);
                        setPreviousSearchQuery('');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to search &ldquo;{previousSearchQuery}&rdquo;</span>
                    </button>
                  </div>
                )}

                {/* Kanji Header */}
                <div className="flex flex-wrap items-end justify-between gap-6 border-b border-slate-200 pb-6">
                  <div className="flex items-start gap-6">
                    <div className="w-24 h-24 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-center shrink-0">
                      <span
                        lang="ja"
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="text-6xl font-bold text-slate-900 leading-none"
                      >
                        {kanjiDetail.summary.kanji}
                      </span>
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h1 className="text-2xl font-semibold text-slate-900 tracking-tight">
                          {kanjiDetail.summary.meanings.slice(0, 4).join(', ') ||
                            kanjiDetail.summary.kanji}
                        </h1>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500">
                        <span>First appears: {kanjiDetail.summary.firstLevelLabel}</span>
                        {kanjiDetail.summary.wkKanjiLevel > 0 &&
                          kanjiDetail.summary.firstLevel !== kanjiDetail.summary.wkKanjiLevel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>WK Kanji Level {kanjiDetail.summary.wkKanjiLevel}</span>
                            </>
                          )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {kanjiDetail.summary.readingCount}{' '}
                          {kanjiDetail.summary.readingCount === 1
                            ? 'reading group'
                            : 'reading groups'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {kanjiDetail.summary.wordCount}{' '}
                          {kanjiDetail.summary.wordCount === 1 ? 'word' : 'words'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 pt-0.5">
                        {kanjiDetail.summary.onReadings.length > 0 && (
                          <span>
                            <span className="text-slate-400 mr-1.5">On:</span>
                            <span lang="ja" style={{ fontFamily: 'var(--font-serif-jp)' }}>
                              {kanjiDetail.summary.onReadings.join('、')}
                            </span>
                          </span>
                        )}
                        {kanjiDetail.summary.kunReadings.length > 0 && (
                          <span>
                            <span className="text-slate-400 mr-1.5">Kun:</span>
                            <span lang="ja" style={{ fontFamily: 'var(--font-serif-jp)' }}>
                              {kanjiDetail.summary.kunReadings.join('、')}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleExpandAll}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      Expand All
                    </button>
                    <button
                      type="button"
                      onClick={handleCollapseAll}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      Collapse All
                    </button>
                  </div>
                </div>

                {/* Collapsible Horizontal Reading Categories */}
                <div className="space-y-4">
                  {kanjiDetail.readingGroups.map((group) => {
                    const isCollapsed = collapsedGroups.has(group.reading);
                    return (
                      <section key={group.reading} className="space-y-3">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleReadingGroup(group.reading)}
                          className="w-full flex items-center justify-between gap-4 px-4 py-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 transition-colors text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isCollapsed ? (
                              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                            )}
                            <span
                              lang="ja"
                              style={
                                group.isIrregular
                                  ? undefined
                                  : { fontFamily: 'var(--font-serif-jp)' }
                              }
                              className={`text-base font-bold text-slate-900 truncate ${
                                group.isIrregular ? 'font-sans text-sm font-semibold' : ''
                              }`}
                            >
                              {group.isIrregular
                                ? group.label
                                : `${kanjiDetail.summary.kanji}・${group.reading}`}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                            <span>
                              {group.cardLevel !== null
                                ? getLevelLabel(group.cardLevel)
                                : 'No flashcard'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {group.words.length}{' '}
                              {group.words.length === 1 ? 'word' : 'words'}
                            </span>
                          </div>
                        </button>

                        {!isCollapsed && (
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                            {group.words.map((word) => (
                              <WordCard
                                key={`${group.reading}-${word.key}`}
                                word={word}
                                activeKanji={kanjiDetail.summary.kanji}
                                onSelectKanji={(ch) => handleSelectKanji(ch, false)}
                              />
                            ))}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
