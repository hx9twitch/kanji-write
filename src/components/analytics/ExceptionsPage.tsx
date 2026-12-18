import { useMemo, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import {
  ExceptionAnalyticsItem,
  getExceptionsAnalytics,
} from '../../utils/datasetBuilder';

interface ExceptionsPageProps {
  onOpenKanjiInDictionary: (kanji: string) => void;
}

type ExceptionTab = 'exceptions' | 'rare_readings' | 'merged_pairs';
type StatusFilter = 'all' | 'removed' | 'kept_only_kanji';
type LevelFilter = 'all' | 'wk' | 'extra' | 'bunpro';

function matchesLevel(item: ExceptionAnalyticsItem, filter: LevelFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'wk') return typeof item.wkLevel === 'number';
  if (filter === 'extra')
    return typeof item.wkLevel === 'string' && item.wkLevel.startsWith('extra_');
  if (filter === 'bunpro')
    return typeof item.wkLevel === 'string' && /^n[1-5]$/.test(item.wkLevel);
  return true;
}

export function ExceptionsPage({ onOpenKanjiInDictionary }: ExceptionsPageProps) {
  const data = useMemo(() => getExceptionsAnalytics(), []);

  const [activeTab, setActiveTab] = useState<ExceptionTab>('exceptions');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredItems = useMemo(() => {
    const source = activeTab === 'exceptions' ? data.exceptions : data.rareReadings;
    const q = searchQuery.trim().toLowerCase();
    return source.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!matchesLevel(item, levelFilter)) return false;
      if (!q) return true;
      return (
        item.displayTerm.toLowerCase().includes(q) ||
        item.displayReading.toLowerCase().includes(q) ||
        item.levelLabel.toLowerCase().includes(q) ||
        item.words.some(
          (w) =>
            w.w.toLowerCase().includes(q) ||
            w.r.toLowerCase().includes(q) ||
            w.g.toLowerCase().includes(q)
        )
      );
    });
  }, [activeTab, data.exceptions, data.rareReadings, levelFilter, searchQuery, statusFilter]);

  const filteredPairs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.mergedPairs;
    return data.mergedPairs.filter(
      (p) =>
        p.displayTerm.toLowerCase().includes(q) ||
        p.displayReading.toLowerCase().includes(q) ||
        p.words.some(
          (w) =>
            w.w.toLowerCase().includes(q) ||
            w.r.toLowerCase().includes(q) ||
            w.g.toLowerCase().includes(q)
        )
    );
  }, [data.mergedPairs, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Exceptions &amp; Rare Readings
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Irregular jukujikun words and rare Extra/Bunpro readings (&lt; 3 words) separated from
            the main study deck while preserving full kanji coverage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{data.counts.exceptionsRemoved} exceptions removed</span>
          <span aria-hidden="true">·</span>
          <span>{data.counts.rareRemoved} rare readings removed</span>
          <span aria-hidden="true">·</span>
          <span>{data.counts.totalCardsSaved} total cards saved</span>
        </div>
      </div>

      {/* Planned Feature Note */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600 flex items-start gap-2.5">
        <BookOpen className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="font-semibold text-slate-900">Future Exceptions Trainer:</strong>{' '}
          Irregular words and rare bonus readings moved out of the regular kanji deck are staged
          here for a dedicated exceptions training mode in a later build. Any item whose kanji has
          no other active card stays in the main deck so every kanji remains represented.
        </p>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Exceptions Removed</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.counts.exceptionsRemoved}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.counts.exceptionsKept} kept for sole kanji coverage
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Rare Readings Removed</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.counts.rareRemoved}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.counts.rareKept} kept for sole kanji coverage
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Exclusive Pairs Merged</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.counts.pairsMergedCount}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            2 kanji cards collapsed to 1
          </div>
        </div>

        <div className="p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Total Deck Reduction</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-700">
            -{data.counts.totalCardsSaved}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            100% kanji coverage retained
          </div>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('exceptions')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'exceptions'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Exceptions ({data.counts.exceptionsTotal})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rare_readings')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'rare_readings'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rare Readings &lt; 3 Words ({data.counts.rareTotal})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('merged_pairs')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'merged_pairs'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Merged Pairs ({data.counts.pairsMergedCount})
            </button>
          </div>

          {activeTab !== 'merged_pairs' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('removed')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === 'removed'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Removed
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('kept_only_kanji')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === 'kept_only_kanji'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kept (Coverage)
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          {activeTab !== 'merged_pairs' && (
            <select
              aria-label="Filter by level group"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as LevelFilter)}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
            >
              <option value="all">All levels</option>
              <option value="wk">WaniKani 1–60</option>
              <option value="extra">WK Extra</option>
              <option value="bunpro">Bunpro N5–N1</option>
            </select>
          )}

          <div className="relative flex-1 sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search exceptions"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter kanji, reading, meaning..."
              className="w-full h-9 pl-8 pr-7 text-xs rounded-lg border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-4 h-4 flex items-center justify-center text-slate-400 hover:text-slate-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      {activeTab === 'merged_pairs' ? (
        filteredPairs.length === 0 ? (
          <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
            <p className="text-sm font-medium text-slate-700">
              No merged exclusive pairs match the current filter.
            </p>
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
            <div className="grid grid-cols-[180px_minmax(220px,1.3fr)_150px_130px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <span>Merged Pair Card</span>
              <span>Words Covered</span>
              <span>Replaced Cards</span>
              <span className="text-right">Kanji</span>
            </div>
            <div className="divide-y divide-slate-100">
              {filteredPairs.map((pair) => (
                <div
                  key={pair.id}
                  className="grid grid-cols-[180px_minmax(220px,1.3fr)_150px_130px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                >
                  <div className="min-w-0">
                    <span
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-base font-bold text-slate-900"
                    >
                      {pair.displayTerm}
                    </span>{' '}
                    <span
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-xs text-slate-500"
                    >
                      {pair.displayReading}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-xs">
                    {pair.words.map((w) => (
                      <span
                        key={w.w}
                        className="inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200/80"
                      >
                        <span
                          lang="ja"
                          style={{ fontFamily: 'var(--font-serif-jp)' }}
                          className="font-semibold text-slate-900"
                        >
                          {w.w}
                        </span>
                        <span className="text-slate-500">{w.g}</span>
                      </span>
                    ))}
                  </div>

                  <div className="text-xs font-mono text-slate-500">
                    {pair.replacedCardIds.join(', ')}
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    {Array.from(pair.displayTerm).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => onOpenKanjiInDictionary(ch)}
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="px-2 py-0.5 rounded border border-slate-200 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:border-slate-400 transition-colors"
                        title={`Open ${ch} in Dictionary`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : filteredItems.length === 0 ? (
        <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
          <p className="text-sm font-medium text-slate-700">
            No items match the current filters.
          </p>
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="grid grid-cols-[175px_minmax(220px,1.2fr)_minmax(180px,1fr)_105px_150px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
            <span>Term &amp; Reading</span>
            <span>Vocabulary &amp; Gloss</span>
            <span>Kanji</span>
            <span>Level</span>
            <span className="text-right">Deck Status</span>
          </div>

          <div className="divide-y divide-slate-100">
            {filteredItems.map((item) => (
              <div
                key={`${item.kind}-${item.id}`}
                className="grid grid-cols-[175px_minmax(220px,1.2fr)_minmax(180px,1fr)_105px_150px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
              >
                <div className="min-w-0">
                  <span
                    lang="ja"
                    style={{ fontFamily: 'var(--font-serif-jp)' }}
                    className="text-base font-bold text-slate-900"
                  >
                    {item.displayTerm}
                  </span>{' '}
                  <span
                    lang="ja"
                    style={{ fontFamily: 'var(--font-serif-jp)' }}
                    className="text-xs text-slate-500"
                  >
                    {item.displayReading}
                  </span>
                </div>

                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
                    {item.words.slice(0, 3).map((w) => (
                      <span
                        key={w.w}
                        lang="ja"
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="font-medium text-slate-800"
                      >
                        {w.w}
                      </span>
                    ))}
                    {item.words.length > 3 && (
                      <span className="text-[11px] font-mono text-slate-400">
                        +{item.words.length - 3} more
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 truncate">
                    {item.words[0]?.g || '—'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {item.kanjis.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => onOpenKanjiInDictionary(ch)}
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="px-1.5 py-0.5 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:text-slate-900 hover:border-slate-400 transition-colors"
                      title={`Open ${ch} in Dictionary`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>

                <span className="text-[11px] font-mono tabular-nums text-slate-600 whitespace-nowrap">
                  {item.levelLabel}
                </span>

                <div className="text-right text-[11px] font-mono whitespace-nowrap">
                  {item.status === 'kept_only_kanji' ? (
                    <span
                      className="font-semibold text-emerald-700"
                      title={`Kept in deck as sole card for: ${item.soleKanjiReasons.join(', ')}`}
                    >
                      Kept ({item.soleKanjiReasons.join(', ')})
                    </span>
                  ) : (
                    <span className="text-slate-400">Moved out</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
