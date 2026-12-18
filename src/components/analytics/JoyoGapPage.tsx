import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import {
  JoyoAnalyticsData,
  JoyoKanjiItem,
  JoyoNonJoyoItem,
} from '../../utils/datasetBuilder';

interface JoyoGapPageProps {
  data: JoyoAnalyticsData;
  onOpenKanjiInDictionary: (kanji: string) => void;
}

type JoyoViewMode = 'missing' | 'covered' | 'non_joyo';
type MissingReasonFilter = 'all' | 'raw_vocab_only' | 'yoji_only' | 'not_in_vocab' | 'freq_ranked';
type GradeFilter = 'all' | '1' | '2' | '3' | '4' | '5' | '6' | '8';
type JlptFilter = 'all' | '1' | '2' | '3' | '4' | '5' | 'none';
type SortMode = 'freq' | 'grade_strokes' | 'wk' | 'strokes';

function getStatusText(item: JoyoKanjiItem): {
  label: string;
  toneClass: string;
} {
  if (item.status === 'active') {
    return { label: 'In active deck', toneClass: 'text-emerald-700' };
  }
  if (item.status === 'raw_vocab_only') {
    return { label: 'In raw vocab (unmatched)', toneClass: 'text-amber-700' };
  }
  if (item.status === 'yoji_only') {
    return { label: 'In Yoji only', toneClass: 'text-slate-700' };
  }
  return { label: 'Not in bundled vocab', toneClass: 'text-slate-500' };
}

export function JoyoGapPage({ data, onOpenKanjiInDictionary }: JoyoGapPageProps) {
  const [viewMode, setViewMode] = useState<JoyoViewMode>(
    data.missingCount === 0 ? 'covered' : 'missing'
  );
  const [reasonFilter, setReasonFilter] = useState<MissingReasonFilter>('all');
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('all');
  const [jlptFilter, setJlptFilter] = useState<JlptFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('freq');
  const [searchQuery, setSearchQuery] = useState('');
  const [showGradeTable, setShowGradeTable] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(120);

  const filteredJoyoItems = useMemo(() => {
    if (viewMode === 'non_joyo') return [];
    const base = viewMode === 'missing' ? data.missingItems : data.coveredItems;
    const q = searchQuery.trim().toLowerCase();

    const filtered = base.filter((item) => {
      if (viewMode === 'missing') {
        if (reasonFilter === 'freq_ranked') {
          if (item.freq === null) return false;
        } else if (reasonFilter !== 'all' && item.status !== reasonFilter) {
          return false;
        }
      }

      if (gradeFilter !== 'all' && String(item.grade) !== gradeFilter) {
        return false;
      }

      if (jlptFilter !== 'all') {
        if (jlptFilter === 'none') {
          if (item.jlpt !== null) return false;
        } else if (String(item.jlpt) !== jlptFilter) {
          return false;
        }
      }

      if (q) {
        const hay = [
          item.kanji,
          item.gradeLabel,
          ...item.meanings,
          ...item.onReadings,
          ...item.kunReadings,
          ...item.sampleRawWords.map((w) => `${w.w} ${w.r} ${w.g}`),
          ...item.sampleYojiWords.map((y) => `${y.w} ${y.r} ${y.g}`),
          ...item.activeCardIds,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = filtered.slice();
    sorted.sort((a, b) => {
      if (sortMode === 'freq') {
        const fA = a.freq ?? Number.MAX_SAFE_INTEGER;
        const fB = b.freq ?? Number.MAX_SAFE_INTEGER;
        if (fA !== fB) return fA - fB;
        return a.grade - b.grade || a.strokes - b.strokes;
      }
      if (sortMode === 'grade_strokes') {
        if (a.grade !== b.grade) return a.grade - b.grade;
        if (a.strokes !== b.strokes) return a.strokes - b.strokes;
        return (a.freq ?? 99999) - (b.freq ?? 99999);
      }
      if (sortMode === 'wk') {
        const wA = a.wkKanjiLevel ?? 999;
        const wB = b.wkKanjiLevel ?? 999;
        if (wA !== wB) return wA - wB;
        return (a.freq ?? 99999) - (b.freq ?? 99999);
      }
      if (a.strokes !== b.strokes) return a.strokes - b.strokes;
      return (a.freq ?? 99999) - (b.freq ?? 99999);
    });

    return sorted;
  }, [
    viewMode,
    data.missingItems,
    data.coveredItems,
    reasonFilter,
    gradeFilter,
    jlptFilter,
    sortMode,
    searchQuery,
  ]);

  const filteredNonJoyoItems = useMemo(() => {
    if (viewMode !== 'non_joyo') return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.nonJoyoActiveItems;
    return data.nonJoyoActiveItems.filter((item) => {
      const hay = [
        item.kanji,
        ...item.meanings,
        ...item.onReadings,
        ...item.kunReadings,
        ...item.activeCardIds,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [viewMode, data.nonJoyoActiveItems, searchQuery]);

  const activeListLength =
    viewMode === 'non_joyo' ? filteredNonJoyoItems.length : filteredJoyoItems.length;
  const visibleJoyo = filteredJoyoItems.slice(0, visibleLimit);
  const visibleNonJoyo = filteredNonJoyoItems.slice(0, visibleLimit);

  const resetFilters = () => {
    setReasonFilter('all');
    setGradeFilter('all');
    setJlptFilter('all');
    setSearchQuery('');
    setVisibleLimit(120);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Jōyō Kanji Coverage
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Audit of all {data.totalJoyo.toLocaleString()} official MEXT Jōyō kanji against active
            study cards, raw vocabulary, and 四字熟語 idioms.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{data.coveragePct.toFixed(1)}% covered</span>
          <span aria-hidden="true">·</span>
          <span>
            {data.missingCount.toLocaleString()} / {data.totalJoyo.toLocaleString()} missing
          </span>
          <span aria-hidden="true">·</span>
          <span>{data.nonJoyoActiveCount.toLocaleString()} non-Jōyō studied</span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Jōyō Covered in Deck</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.coveredCount.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.kyoikuCovered.toLocaleString()} / {data.kyoikuTotal.toLocaleString()} Kyōiku (G1–6)
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Missing Jōyō Kanji</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums ${
              data.missingCount === 0 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {data.missingCount.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.kyoikuMissing} Kyōiku G6 · {data.secondaryMissing} Secondary G8
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Missing Availability</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.missingBreakdown.rawVocabOnly + data.missingBreakdown.yojiOnly} staged
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.missingBreakdown.rawVocabOnly} raw vocab · {data.missingBreakdown.yojiOnly} Yoji ·{' '}
            {data.missingBreakdown.notInVocab} absent
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Non-Jōyō Studied</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.nonJoyoActiveCount.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.missingBreakdown.jlptN1} N1 · {data.missingBreakdown.jlptNone} ungraded among missing
          </div>
        </div>
      </div>

      {/* Grade Breakdown Table */}
      <section className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-sm font-semibold text-slate-900">Coverage by School Grade</h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Missing JLPT breakdown: N1 ({data.missingBreakdown.jlptN1}) · Ungraded (
              {data.missingBreakdown.jlptNone}) · N2–N5 (0)
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowGradeTable((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <span>{showGradeTable ? 'Hide' : 'Show'}</span>
            {showGradeTable ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showGradeTable && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                  <th className="py-2.5 px-4">Grade</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4 text-right">Covered</th>
                  <th className="py-2.5 px-4 text-right">Missing</th>
                  <th className="py-2.5 px-4 text-right">Coverage</th>
                  <th className="py-2.5 px-4 text-right">In Raw Vocab</th>
                  <th className="py-2.5 px-4 text-right">Yoji Only</th>
                  <th className="py-2.5 px-4 text-right">Absent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                {data.gradeBreakdown.map((row) => (
                  <tr
                    key={row.gradeKey}
                    onClick={() => {
                      if (row.missingCount > 0) {
                        setViewMode('missing');
                        setGradeFilter(row.gradeKey as GradeFilter);
                        setVisibleLimit(120);
                      } else {
                        setViewMode('covered');
                        setGradeFilter(row.gradeKey as GradeFilter);
                        setVisibleLimit(120);
                      }
                    }}
                    className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-4 font-sans text-sm font-medium text-slate-900 whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-700">
                      {row.totalCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-700">
                      {row.coveredCount.toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-semibold ${
                        row.missingCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {row.missingCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-900 font-semibold">
                      {row.coveragePct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-500">
                      {row.rawVocabMissing}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-500">
                      {row.yojiOnlyMissing}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-500">
                      {row.notInVocabMissing}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50/70 font-semibold border-t border-slate-200">
                  <td className="py-2.5 px-4 font-sans text-sm text-slate-900 whitespace-nowrap">
                    All Jōyō Kanji
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.totalJoyo.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.coveredCount.toLocaleString()}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right ${
                      data.missingCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {data.missingCount.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.coveragePct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-600">
                    {data.missingBreakdown.rawVocabOnly}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-600">
                    {data.missingBreakdown.yojiOnly}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-600">
                    {data.missingBreakdown.notInVocab}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setViewMode('missing');
                  setGradeFilter('all');
                  setJlptFilter('all');
                  setVisibleLimit(120);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  viewMode === 'missing'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Missing Jōyō ({data.missingCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('covered');
                  setReasonFilter('all');
                  setVisibleLimit(120);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  viewMode === 'covered'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Covered ({data.coveredCount.toLocaleString()})
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('non_joyo');
                  setVisibleLimit(120);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  viewMode === 'non_joyo'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Non-Jōyō in Deck ({data.nonJoyoActiveCount})
              </button>
            </div>

            {viewMode === 'missing' && (
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    ['all', `All (${data.missingCount})`],
                    ['raw_vocab_only', `Raw Vocab (${data.missingBreakdown.rawVocabOnly})`],
                    ['yoji_only', `Yoji Only (${data.missingBreakdown.yojiOnly})`],
                    ['not_in_vocab', `Absent (${data.missingBreakdown.notInVocab})`],
                    ['freq_ranked', 'News Top 2500'],
                  ] as [MissingReasonFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setReasonFilter(key);
                      setVisibleLimit(120);
                    }}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      reasonFilter === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {viewMode !== 'non_joyo' && (
              <>
                <select
                  aria-label="Filter by Jōyō school grade"
                  value={gradeFilter}
                  onChange={(e) => {
                    setGradeFilter(e.target.value as GradeFilter);
                    setVisibleLimit(120);
                  }}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
                >
                  <option value="all">All Grades</option>
                  <option value="1">Grade 1</option>
                  <option value="2">Grade 2</option>
                  <option value="3">Grade 3</option>
                  <option value="4">Grade 4</option>
                  <option value="5">Grade 5</option>
                  <option value="6">Grade 6</option>
                  <option value="8">Secondary (Jōyō)</option>
                </select>

                <select
                  aria-label="Filter by JLPT level"
                  value={jlptFilter}
                  onChange={(e) => {
                    setJlptFilter(e.target.value as JlptFilter);
                    setVisibleLimit(120);
                  }}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
                >
                  <option value="all">All JLPT</option>
                  <option value="1">JLPT N1</option>
                  {viewMode === 'covered' && (
                    <>
                      <option value="2">JLPT N2</option>
                      <option value="3">JLPT N3</option>
                      <option value="4">JLPT N4</option>
                      <option value="5">JLPT N5</option>
                    </>
                  )}
                  <option value="none">No JLPT Tag</option>
                </select>

                <select
                  aria-label="Sort kanji"
                  value={sortMode}
                  onChange={(e) => {
                    setSortMode(e.target.value as SortMode);
                    setVisibleLimit(120);
                  }}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
                >
                  <option value="freq">Sort: Newspaper Freq</option>
                  <option value="grade_strokes">Sort: Grade &amp; Strokes</option>
                  <option value="strokes">Sort: Stroke Count</option>
                  <option value="wk">Sort: WaniKani Level</option>
                </select>
              </>
            )}

            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search Jōyō kanji"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleLimit(120);
                }}
                placeholder="Search kanji, reading, meaning..."
                className="w-full h-9 pl-8 pr-7 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 flex items-center justify-center text-slate-400 hover:text-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Results List */}
      {activeListLength === 0 ? (
        <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50 space-y-3">
          <p className="text-sm font-medium text-slate-700">
            No kanji match the current filters.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors"
          >
            Reset filters
          </button>
        </div>
      ) : viewMode === 'non_joyo' ? (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="overflow-x-auto">
            <div className="min-w-[780px]">
              <div className="grid grid-cols-[72px_minmax(190px,1.2fr)_minmax(190px,1.1fr)_minmax(150px,1fr)_120px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <span>Kanji</span>
                <span>On / Kun Readings</span>
                <span>Meanings</span>
                <span>Active Cards</span>
                <span className="text-right">WK Kanji Level</span>
              </div>

              <div className="divide-y divide-slate-100">
                {visibleNonJoyo.map((item: JoyoNonJoyoItem) => (
                  <div
                    key={item.kanji}
                    className="grid grid-cols-[72px_minmax(190px,1.2fr)_minmax(190px,1.1fr)_minmax(150px,1fr)_120px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                  >
                    {item.inDictionary ? (
                      <button
                        type="button"
                        onClick={() => onOpenKanjiInDictionary(item.kanji)}
                        title={`Open ${item.kanji} in Dictionary`}
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="w-10 h-10 rounded-lg border border-slate-200 bg-white hover:border-slate-400 text-xl font-bold text-slate-900 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        {item.kanji}
                      </button>
                    ) : (
                      <span
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50/50 text-xl font-bold text-slate-900 flex items-center justify-center"
                      >
                        {item.kanji}
                      </span>
                    )}

                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div
                        lang="ja"
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="text-slate-800 truncate"
                      >
                        {item.onReadings.slice(0, 3).join('・') || '—'}
                      </div>
                      <div
                        lang="ja"
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="text-slate-500 truncate"
                      >
                        {item.kunReadings.slice(0, 3).join('・') || '—'}
                      </div>
                    </div>

                    <div className="text-xs text-slate-700 truncate">
                      {item.meanings.slice(0, 4).join(', ') || '—'}
                    </div>

                    <div className="text-xs font-mono tabular-nums text-slate-600 truncate">
                      {item.activeCardCount} {item.activeCardCount === 1 ? 'card' : 'cards'} ·{' '}
                      {item.activeCardIds.slice(0, 2).join(', ')}
                    </div>

                    <div className="text-right text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {item.wkKanjiLevel > 0 ? `WK ${item.wkKanjiLevel}` : 'Non-WK'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {visibleNonJoyo.length < filteredNonJoyoItems.length && (
            <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-4">
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Showing {visibleNonJoyo.length.toLocaleString()} of{' '}
                {filteredNonJoyoItems.length.toLocaleString()} items
              </span>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 120)}
                className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors"
              >
                Show 120 more
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="overflow-x-auto">
            <div className="min-w-[820px]">
              <div className="grid grid-cols-[64px_minmax(150px,0.9fr)_minmax(180px,1.1fr)_minmax(190px,1.2fr)_minmax(175px,1fr)] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <span>Kanji</span>
                <span>Grade &amp; Metrics</span>
                <span>Meanings</span>
                <span>On / Kun Readings</span>
                <span className="text-right">Deck Status &amp; Words</span>
              </div>

              <div className="divide-y divide-slate-100">
            {visibleJoyo.map((item) => {
              const statusInfo = getStatusText(item);
              const metaParts: string[] = [item.gradeLabel];
              if (item.jlpt !== null) metaParts.push(`N${item.jlpt}`);
              if (item.wkKanjiLevel !== null) metaParts.push(`WK ${item.wkKanjiLevel}`);

              const subParts: string[] = [`${item.strokes} str`];
              if (item.freq !== null) subParts.push(`#${item.freq.toLocaleString()} freq`);

              return (
                <div
                  key={item.kanji}
                  className="grid grid-cols-[64px_minmax(150px,0.9fr)_minmax(180px,1.1fr)_minmax(190px,1.2fr)_minmax(175px,1fr)] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                >
                  {item.inDictionary ? (
                    <button
                      type="button"
                      onClick={() => onOpenKanjiInDictionary(item.kanji)}
                      title={`Open ${item.kanji} in Dictionary`}
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="w-10 h-10 rounded-lg border border-slate-200 bg-white hover:border-slate-400 text-xl font-bold text-slate-900 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                    >
                      {item.kanji}
                    </button>
                  ) : (
                    <span
                      title="Not in dictionary word index"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50/70 text-xl font-bold text-slate-800 flex items-center justify-center"
                    >
                      {item.kanji}
                    </span>
                  )}

                  <div className="min-w-0 space-y-0.5 text-xs font-mono tabular-nums">
                    <div className="text-slate-800 truncate">{metaParts.join(' · ')}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {subParts.join(' · ')}
                    </div>
                  </div>

                  <div className="min-w-0 text-xs text-slate-700 leading-relaxed line-clamp-2">
                    {item.meanings.slice(0, 4).join(', ') || '—'}
                  </div>

                  <div className="min-w-0 space-y-0.5 text-xs">
                    <div
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-slate-800 truncate"
                    >
                      {item.onReadings.length > 0 ? item.onReadings.slice(0, 4).join('・') : '—'}
                    </div>
                    <div
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-slate-500 truncate"
                    >
                      {item.kunReadings.length > 0 ? item.kunReadings.slice(0, 4).join('・') : '—'}
                    </div>
                  </div>

                  <div className="min-w-0 text-right space-y-0.5">
                    <div className={`text-xs font-medium ${statusInfo.toneClass} truncate`}>
                      {statusInfo.label}
                    </div>
                    <div
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-[11px] text-slate-500 truncate"
                    >
                      {item.status === 'active'
                        ? `${item.activeCardCount} ${item.activeCardCount === 1 ? 'card' : 'cards'} (${item.activeCardIds.slice(0, 2).join(', ')})`
                        : item.status === 'raw_vocab_only'
                          ? item.sampleRawWords.map((w) => `${w.w} [${w.levelLabel}]`).join(' · ')
                          : item.status === 'yoji_only'
                            ? item.sampleYojiWords.slice(0, 2).map((y) => y.w).join(' · ')
                            : 'No words in dataset'}
                    </div>
                  </div>
                </div>
              );
            })}
              </div>
            </div>
          </div>

          {visibleJoyo.length < filteredJoyoItems.length && (
            <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-4">
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Showing {visibleJoyo.length.toLocaleString()} of{' '}
                {filteredJoyoItems.length.toLocaleString()} Jōyō kanji
              </span>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 120)}
                className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors"
              >
                Show 120 more
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
