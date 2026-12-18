import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import {
  KanjiReadingCoverageEntry,
  ReadingCoverageAnalyticsData,
} from '../../utils/datasetBuilder';

interface ReadingCoveragePageProps {
  data: ReadingCoverageAnalyticsData;
  onOpenKanjiInDictionary: (kanji: string) => void;
}

type ViewTab = 'by_kanji' | 'missing_readings';
type CompletenessFilter = 'all' | 'partial' | 'none' | 'full' | 'has_vocab_gap';
type MissingReadingFilter = 'all' | 'has_vocab' | 'rare_removed' | 'not_covered';
type ReadingTypeFilter = 'all' | 'on' | 'kun';
type TierFilter =
  | 'all'
  | 'wk_all'
  | 'wk_1_10'
  | 'wk_11_20'
  | 'wk_21_30'
  | 'wk_31_40'
  | 'wk_41_50'
  | 'wk_51_60'
  | 'bunpro'
  | 'joyo';
type KanjiSortMode = 'level' | 'lowest_pct' | 'most_missing' | 'most_covered';

function formatReadingWithHint(r: KanjiReadingCoverageEntry): string {
  const firstRaw = r.rawNotations[0] || r.stem;
  const dotIdx = firstRaw.indexOf('.');
  if (dotIdx > 0) {
    return `${r.stem} (${firstRaw.slice(dotIdx)})`;
  }
  return r.stem;
}

function matchesTier(tierKey: string, filter: TierFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'wk_all') return tierKey !== 'bunpro' && tierKey !== 'joyo';
  return tierKey === filter;
}

export function ReadingCoveragePage({
  data,
  onOpenKanjiInDictionary,
}: ReadingCoveragePageProps) {
  const [viewTab, setViewTab] = useState<ViewTab>('by_kanji');
  const [completenessFilter, setCompletenessFilter] = useState<CompletenessFilter>('all');
  const [missingFilter, setMissingFilter] = useState<MissingReadingFilter>('all');
  const [readingTypeFilter, setReadingTypeFilter] = useState<ReadingTypeFilter>('all');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [sortMode, setSortMode] = useState<KanjiSortMode>('level');
  const [searchQuery, setSearchQuery] = useState('');
  const [showTierTable, setShowTierTable] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(120);

  const filteredKanji = useMemo(() => {
    if (viewTab !== 'by_kanji') return [];
    const q = searchQuery.trim().toLowerCase();

    const list = data.kanjiItems.filter((item) => {
      if (!matchesTier(item.tierKey, tierFilter)) return false;

      if (completenessFilter === 'has_vocab_gap') {
        if (!item.hasUncoveredInRawVocab) return false;
      } else if (completenessFilter !== 'all' && item.completeness !== completenessFilter) {
        return false;
      }

      if (readingTypeFilter === 'on' && item.onTotal === 0) return false;
      if (readingTypeFilter === 'kun' && item.kunTotal === 0) return false;

      if (q) {
        const hay = [
          item.kanji,
          item.sourceLabel,
          ...item.meanings,
          ...item.readings.map((r) => `${r.stem} ${r.rawNotations.join(' ')}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = list.slice();
    sorted.sort((a, b) => {
      if (sortMode === 'lowest_pct') {
        if (a.coveragePct !== b.coveragePct) return a.coveragePct - b.coveragePct;
        if (b.missingReadings !== a.missingReadings) return b.missingReadings - a.missingReadings;
      } else if (sortMode === 'most_missing') {
        const aUncovered = a.missingReadings + a.rareReadings;
        const bUncovered = b.missingReadings + b.rareReadings;
        if (bUncovered !== aUncovered) return bUncovered - aUncovered;
        if (a.coveragePct !== b.coveragePct) return a.coveragePct - b.coveragePct;
      } else if (sortMode === 'most_covered') {
        if (b.activeReadings !== a.activeReadings) return b.activeReadings - a.activeReadings;
        if (b.coveragePct !== a.coveragePct) return b.coveragePct - a.coveragePct;
      }
      const wkA = a.wkLevel > 0 ? a.wkLevel : 999;
      const wkB = b.wkLevel > 0 ? b.wkLevel : 999;
      if (wkA !== wkB) return wkA - wkB;
      return a.kanji.localeCompare(b.kanji, 'ja');
    });

    return sorted;
  }, [
    viewTab,
    data.kanjiItems,
    tierFilter,
    completenessFilter,
    readingTypeFilter,
    sortMode,
    searchQuery,
  ]);

  const filteredMissingReadings = useMemo(() => {
    if (viewTab !== 'missing_readings') return [];
    const q = searchQuery.trim().toLowerCase();

    return data.missingReadingItems.filter((item) => {
      if (!matchesTier(item.tierKey, tierFilter)) return false;
      if (readingTypeFilter !== 'all' && item.type !== readingTypeFilter) return false;

      if (missingFilter === 'has_vocab' && item.rawVocabCount === 0) return false;
      if (missingFilter === 'rare_removed' && item.status !== 'rare_removed') return false;
      if (missingFilter === 'not_covered' && item.status !== 'not_covered') return false;

      if (q) {
        const hay = [
          item.kanji,
          item.stem,
          item.sourceLabel,
          ...item.rawNotations,
          ...item.kanjiMeanings,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [viewTab, data.missingReadingItems, tierFilter, readingTypeFilter, missingFilter, searchQuery]);

  const activeCount =
    viewTab === 'by_kanji' ? filteredKanji.length : filteredMissingReadings.length;
  const visibleKanji = filteredKanji.slice(0, visibleLimit);
  const visibleMissingReadings = filteredMissingReadings.slice(0, visibleLimit);

  const resetFilters = () => {
    setCompletenessFilter('all');
    setMissingFilter('all');
    setReadingTypeFilter('all');
    setTierFilter('all');
    setSearchQuery('');
    setVisibleLimit(120);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            WaniKani &amp; Bunpro Reading Coverage
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            KANJIDIC2 on&apos;yomi and kun&apos;yomi coverage (excluding name readings / nanori)
            across all {data.totalKanji.toLocaleString()} WaniKani and Bunpro study kanji.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{data.coveragePct.toFixed(1)}% covered</span>
          <span aria-hidden="true">·</span>
          <span>
            {data.activeReadings.toLocaleString()} / {data.totalReadings.toLocaleString()} readings
          </span>
          <span aria-hidden="true">·</span>
          <span>{data.fullCoveredKanji.toLocaleString()} complete kanji</span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Readings Covered</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.coveragePct.toFixed(1)}%
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.activeReadings.toLocaleString()} / {data.totalReadings.toLocaleString()} stems
            active
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">On&apos;yomi vs Kun&apos;yomi</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.onCoveragePct.toFixed(1)}% / {data.kunCoveragePct.toFixed(1)}%
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            On {data.onActive.toLocaleString()}/{data.onTotal.toLocaleString()} · Kun{' '}
            {data.kunActive.toLocaleString()}/{data.kunTotal.toLocaleString()}
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Kanji Completeness</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.fullCoveredKanji.toLocaleString()} full
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.partialCoveredKanji.toLocaleString()} partial · {data.zeroRegularReadingKanji}{' '}
            zero regular
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Uncovered Readings</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-700">
            {(data.rareStagedReadings + data.missingReadings).toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.rareStagedReadings} rare staged · {data.missingReadings.toLocaleString()} absent
            ({data.uncoveredWithRawVocab} in raw vocab)
          </div>
        </div>
      </div>

      {/* Curriculum Tier Coverage Table */}
      <section className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-sm font-semibold text-slate-900">
              Reading Coverage by Curriculum Tier
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {data.wkKanjiCount.toLocaleString()} WK + {data.bunproKanjiCount.toLocaleString()}{' '}
              Bunpro + {data.joyoKanjiCount.toLocaleString()} Jōyō kanji
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowTierTable((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <span>{showTierTable ? 'Hide' : 'Show'}</span>
            {showTierTable ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showTierTable && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                  <th className="py-2.5 px-4">Tier</th>
                  <th className="py-2.5 px-4 text-right">Kanji</th>
                  <th className="py-2.5 px-4 text-right">Full Kanji</th>
                  <th className="py-2.5 px-4 text-right">Readings</th>
                  <th className="py-2.5 px-4 text-right">Covered</th>
                  <th className="py-2.5 px-4 text-right">On&apos;yomi</th>
                  <th className="py-2.5 px-4 text-right">Kun&apos;yomi</th>
                  <th className="py-2.5 px-4 text-right">Rare Staged</th>
                  <th className="py-2.5 px-4 text-right">Absent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                {data.tierBreakdown.map((tier) => {
                  const onPct =
                    tier.onTotal > 0 ? (tier.onActive / tier.onTotal) * 100 : 100;
                  const kunPct =
                    tier.kunTotal > 0 ? (tier.kunActive / tier.kunTotal) * 100 : 100;
                  return (
                    <tr
                      key={tier.key}
                      onClick={() => {
                        setTierFilter(tier.key as TierFilter);
                        setVisibleLimit(120);
                      }}
                      className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-sans text-sm font-medium text-slate-900 whitespace-nowrap">
                        {tier.label}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-700">
                        {tier.kanjiCount.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-700">
                        {tier.fullKanjiCount.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-700">
                        {tier.activeReadings.toLocaleString()}/{tier.totalReadings.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                        {tier.coveragePct.toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-600">
                        {onPct.toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-600">
                        {kunPct.toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-4 text-right text-amber-700">
                        {tier.rareReadings}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-500">
                        {tier.missingReadings.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-slate-50/70 font-semibold border-t border-slate-200">
                  <td className="py-2.5 px-4 font-sans text-sm text-slate-900 whitespace-nowrap">
                    All Study Kanji
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.totalKanji.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.fullCoveredKanji.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.activeReadings.toLocaleString()}/{data.totalReadings.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-900">
                    {data.coveragePct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-700">
                    {data.onCoveragePct.toFixed(0)}%
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-700">
                    {data.kunCoveragePct.toFixed(0)}%
                  </td>
                  <td className="py-2.5 px-4 text-right text-amber-700">
                    {data.rareStagedReadings}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-600">
                    {data.missingReadings.toLocaleString()}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setViewTab('by_kanji');
                setVisibleLimit(120);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                viewTab === 'by_kanji'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              By Kanji ({data.totalKanji.toLocaleString()})
            </button>
            <button
              type="button"
              onClick={() => {
                setViewTab('missing_readings');
                setVisibleLimit(120);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                viewTab === 'missing_readings'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Missing Readings ({data.missingReadingItems.length.toLocaleString()})
            </button>
          </div>

          {viewTab === 'by_kanji' ? (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'All'],
                  ['partial', `Partial (${data.partialCoveredKanji})`],
                  ['none', `0 Regular (${data.zeroRegularReadingKanji})`],
                  ['full', `Full (${data.fullCoveredKanji})`],
                  ['has_vocab_gap', 'Has Vocab Gap'],
                ] as [CompletenessFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setCompletenessFilter(key);
                    setVisibleLimit(120);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    completenessFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'All Uncovered'],
                  ['has_vocab', `In Raw Vocab (${data.uncoveredWithRawVocab})`],
                  ['rare_removed', `Rare Staged (${data.rareStagedReadings})`],
                  ['not_covered', `Absent (${data.missingReadings})`],
                ] as [MissingReadingFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setMissingFilter(key);
                    setVisibleLimit(120);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    missingFilter === key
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
          <select
            aria-label="Filter by reading type"
            value={readingTypeFilter}
            onChange={(e) => {
              setReadingTypeFilter(e.target.value as ReadingTypeFilter);
              setVisibleLimit(120);
            }}
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="all">On + Kun</option>
            <option value="on">On&apos;yomi only</option>
            <option value="kun">Kun&apos;yomi only</option>
          </select>

          <select
            aria-label="Filter by curriculum tier"
            value={tierFilter}
            onChange={(e) => {
              setTierFilter(e.target.value as TierFilter);
              setVisibleLimit(120);
            }}
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="all">All Tiers</option>
            <option value="wk_all">All WaniKani (1–60)</option>
            {data.tierBreakdown.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>

          {viewTab === 'by_kanji' && (
            <select
              aria-label="Sort kanji"
              value={sortMode}
              onChange={(e) => {
                setSortMode(e.target.value as KanjiSortMode);
                setVisibleLimit(120);
              }}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
            >
              <option value="level">Sort: WK / Source Level</option>
              <option value="lowest_pct">Sort: Lowest Coverage %</option>
              <option value="most_missing">Sort: Most Uncovered</option>
              <option value="most_covered">Sort: Most Covered</option>
            </select>
          )}

          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search kanji or reading"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(120);
              }}
              placeholder="Search kanji, kana, meaning..."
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

      {/* Results List */}
      {activeCount === 0 ? (
        <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50 space-y-3">
          <p className="text-sm font-medium text-slate-700">
            No kanji or readings match the current filters.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors"
          >
            Reset filters
          </button>
        </div>
      ) : viewTab === 'by_kanji' ? (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="overflow-x-auto">
            <div className="min-w-[820px]">
              <div className="grid grid-cols-[64px_125px_minmax(190px,1fr)_minmax(210px,1.25fr)_120px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <span>Kanji</span>
                <span>Source &amp; Meaning</span>
                <span>Covered Readings</span>
                <span>Uncovered / Staged Readings</span>
                <span className="text-right">Coverage</span>
              </div>

              <div className="divide-y divide-slate-100">
                {visibleKanji.map((item) => {
                  const relevantReadings = item.readings.filter(
                    (r) => readingTypeFilter === 'all' || r.type === readingTypeFilter
                  );
                  const covered = relevantReadings.filter((r) => r.status === 'active');
                  const rare = relevantReadings.filter((r) => r.status === 'rare_removed');
                  const missing = relevantReadings.filter((r) => r.status === 'not_covered');

                  return (
                    <div
                      key={item.kanji}
                      className="grid grid-cols-[64px_125px_minmax(190px,1fr)_minmax(210px,1.25fr)_120px] gap-4 px-4 py-3 items-start text-sm hover:bg-slate-50/60 transition-colors"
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
                          title="No active or dictionary words for this kanji"
                          style={{ fontFamily: 'var(--font-serif-jp)' }}
                          className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50/70 text-xl font-bold text-slate-800 flex items-center justify-center"
                        >
                          {item.kanji}
                        </span>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-mono tabular-nums text-slate-700 truncate">
                          {item.sourceLabel}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {item.meanings.slice(0, 2).join(', ') || '—'}
                        </div>
                      </div>

                      <div
                        lang="ja"
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="min-w-0 text-xs leading-relaxed text-slate-900"
                      >
                        {covered.length > 0 ? (
                          covered.map((r) => formatReadingWithHint(r)).join(' · ')
                        ) : (
                          <span className="font-sans text-slate-400">
                            {item.hasIrregularActiveCard
                              ? 'Irregular / ateji card only'
                              : 'No active reading cards'}
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1 text-xs leading-relaxed">
                        {rare.length > 0 && (
                          <div
                            lang="ja"
                            style={{ fontFamily: 'var(--font-serif-jp)' }}
                            className="text-amber-700"
                          >
                            <span className="font-sans font-medium text-amber-800 mr-1.5">
                              Rare:
                            </span>
                            {rare.map((r) => formatReadingWithHint(r)).join(' · ')}
                          </div>
                        )}
                        {missing.length > 0 ? (
                          <div
                            lang="ja"
                            style={{ fontFamily: 'var(--font-serif-jp)' }}
                            className="text-slate-600"
                          >
                            {missing
                              .map((r) =>
                                r.rawVocabCount > 0
                                  ? `${formatReadingWithHint(r)} [${r.rawVocabCount}w]`
                                  : formatReadingWithHint(r)
                              )
                              .join(' · ')}
                          </div>
                        ) : (
                          rare.length === 0 && (
                            <span className="text-emerald-700 font-medium">All readings covered</span>
                          )
                        )}
                      </div>

                      <div className="text-right font-mono tabular-nums whitespace-nowrap space-y-0.5">
                        <div
                          className={`text-xs font-semibold ${
                            item.completeness === 'full'
                              ? 'text-emerald-700'
                              : item.completeness === 'partial'
                                ? 'text-slate-900'
                                : 'text-amber-700'
                          }`}
                        >
                          {item.activeReadings}/{item.totalReadings} ({item.coveragePct.toFixed(0)}%)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          On {item.onActive}/{item.onTotal} · Kun {item.kunActive}/{item.kunTotal}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {visibleKanji.length < filteredKanji.length && (
            <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-4">
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Showing {visibleKanji.length.toLocaleString()} of{' '}
                {filteredKanji.length.toLocaleString()} kanji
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
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[64px_125px_minmax(170px,1fr)_minmax(170px,1fr)_165px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <span>Kanji</span>
                <span>Source &amp; Meaning</span>
                <span>Uncovered Reading</span>
                <span>KANJIDIC2 Forms</span>
                <span className="text-right">Status &amp; Raw Vocab</span>
              </div>

              <div className="divide-y divide-slate-100">
                {visibleMissingReadings.map((item) => (
                  <div
                    key={item.key}
                    className="grid grid-cols-[64px_125px_minmax(170px,1fr)_minmax(170px,1fr)_165px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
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
                        className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50/70 text-xl font-bold text-slate-800 flex items-center justify-center"
                      >
                        {item.kanji}
                      </span>
                    )}

                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-mono tabular-nums text-slate-700 truncate">
                        {item.sourceLabel}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {item.kanjiMeanings.slice(0, 2).join(', ') || '—'}
                      </div>
                    </div>

                    <div className="flex items-baseline gap-2 min-w-0">
                      <span
                        lang="ja"
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="text-base font-semibold text-slate-900"
                      >
                        {item.stem}
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        {item.type === 'on' ? "on'yomi" : "kun'yomi"}
                      </span>
                    </div>

                    <div
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-xs text-slate-600 truncate"
                    >
                      {item.rawNotations.join(' · ')}
                    </div>

                    <div className="text-right text-xs font-mono tabular-nums whitespace-nowrap space-y-0.5">
                      <div
                        className={
                          item.status === 'rare_removed'
                            ? 'text-amber-700 font-medium'
                            : 'text-slate-600'
                        }
                      >
                        {item.status === 'rare_removed' ? 'Rare (< 3 words)' : 'Not in active deck'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.rawVocabCount > 0
                          ? `${item.rawVocabCount} raw vocab match${item.rawVocabCount === 1 ? '' : 'es'}`
                          : '0 raw vocab matches'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {visibleMissingReadings.length < filteredMissingReadings.length && (
            <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-4">
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Showing {visibleMissingReadings.length.toLocaleString()} of{' '}
                {filteredMissingReadings.length.toLocaleString()} uncovered readings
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
