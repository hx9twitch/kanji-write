import { useMemo, useState } from 'react';
import { AlertTriangle, Search, X } from 'lucide-react';
import {
  DictionaryWordEntry,
  getKanjiAnalytics,
  getLevelLabel,
} from '../../utils/datasetBuilder';

interface KanjiPatternsPageProps {
  onOpenKanjiInDictionary: (kanji: string) => void;
}

type PatternTab = 'exclusive' | 'mixed' | 'dependent';
type ExclusiveFilter = 'all' | 'pair' | 'single';
type LevelGroupFilter = 'all' | 'wk' | 'extra' | 'bunpro' | 'missing';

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

function matchesLevelFilter(word: DictionaryWordEntry, filter: LevelGroupFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'wk') return typeof word.wkLevel === 'number';
  if (filter === 'extra') return typeof word.wkLevel === 'string' && word.wkLevel.startsWith('extra_');
  if (filter === 'bunpro') return word.bunproLevel !== null;
  if (filter === 'missing') return word.wkLevel === null && word.bunproLevel === null;
  return true;
}

export function KanjiPatternsPage({ onOpenKanjiInDictionary }: KanjiPatternsPageProps) {
  const analytics = useMemo(() => getKanjiAnalytics(), []);

  const [activeTab, setActiveTab] = useState<PatternTab>('exclusive');
  const [exclusiveFilter, setExclusiveFilter] = useState<ExclusiveFilter>('all');
  const [levelFilter, setLevelFilter] = useState<LevelGroupFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const { singlesCount, pairsCount } = useMemo(() => {
    let singles = 0;
    let pairs = 0;
    for (const item of analytics.exclusiveSinglesAndPairs) {
      if (item.kind === 'single') singles++;
      else pairs++;
    }
    return { singlesCount: singles, pairsCount: pairs };
  }, [analytics.exclusiveSinglesAndPairs]);

  const filteredExclusive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analytics.exclusiveSinglesAndPairs.filter((item) => {
      if (exclusiveFilter !== 'all' && item.kind !== exclusiveFilter) return false;
      const itemWords = item.words.length > 0 ? item.words : [item.word];
      if (!itemWords.some((w) => matchesLevelFilter(w, levelFilter))) return false;
      if (!q) return true;
      return (
        itemWords.some(
          (w) =>
            w.w.toLowerCase().includes(q) ||
            w.r.toLowerCase().includes(q) ||
            w.g.toLowerCase().includes(q)
        ) || item.kanjis.some((k) => k === q)
      );
    });
  }, [analytics.exclusiveSinglesAndPairs, exclusiveFilter, levelFilter, searchQuery]);

  const filteredMixed = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analytics.uniqueKanjiWithSharedOthers.filter((item) => {
      if (!matchesLevelFilter(item.word, levelFilter)) return false;
      if (!q) return true;
      return (
        item.kanji === q ||
        item.word.w.toLowerCase().includes(q) ||
        item.word.r.toLowerCase().includes(q) ||
        item.word.g.toLowerCase().includes(q) ||
        item.otherKanjis.some((o) => o.kanji === q)
      );
    });
  }, [analytics.uniqueKanjiWithSharedOthers, levelFilter, searchQuery]);

  const filteredDependent = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analytics.oneSidedDependencies.filter((item) => {
      if (!item.words.some((w) => matchesLevelFilter(w, levelFilter))) return false;
      if (!q) return true;
      return (
        item.kanji === q ||
        item.words.some(
          (w) =>
            w.w.toLowerCase().includes(q) ||
            w.r.toLowerCase().includes(q) ||
            w.g.toLowerCase().includes(q)
        ) ||
        item.requiredPartners.some((p) => p.kanji === q)
      );
    });
  }, [analytics.oneSidedDependencies, levelFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Page Header & Tabular Summary */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Unique Kanji Patterns
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Kanji singles, exclusive pairs, and single-appearance kanji paired alongside kanji that
            appear in other words.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{analytics.totalDistinctKanji.toLocaleString()} kanji</span>
          <span aria-hidden="true">·</span>
          <span>{pairsCount} exclusive pairs</span>
          <span aria-hidden="true">·</span>
          <span>{singlesCount} exclusive singles</span>
          <span aria-hidden="true">·</span>
          <span>{analytics.uniqueKanjiWithSharedOthers.length} mixed single-word</span>
          <span aria-hidden="true">·</span>
          <span>{analytics.oneSidedDependencies.length} one-sided multi-word</span>
        </div>
      </div>

      {/* Tabs + Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('exclusive')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'exclusive'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Exclusive Singles &amp; Pairs ({analytics.exclusiveSinglesAndPairs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mixed')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'mixed'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single-Word + Shared ({analytics.uniqueKanjiWithSharedOthers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dependent')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                activeTab === 'dependent'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              One-Sided Multi-Word ({analytics.oneSidedDependencies.length})
            </button>
          </div>

          {activeTab === 'exclusive' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setExclusiveFilter('all')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  exclusiveFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({analytics.exclusiveSinglesAndPairs.length})
              </button>
              <button
                type="button"
                onClick={() => setExclusiveFilter('pair')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  exclusiveFilter === 'pair'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pairs ({pairsCount})
              </button>
              <button
                type="button"
                onClick={() => setExclusiveFilter('single')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  exclusiveFilter === 'single'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Singles ({singlesCount})
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <select
            aria-label="Filter by level group"
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value as LevelGroupFilter)}
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="all">All levels</option>
            <option value="wk">WaniKani 1–60</option>
            <option value="extra">WK Extra</option>
            <option value="bunpro">Bunpro N5–N1</option>
            <option value="missing">NOT FOUND</option>
          </select>

          <div className="relative flex-1 sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search analytics entries"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter kanji, word, reading..."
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

      {/* Active Tab Body */}
      {activeTab === 'exclusive' ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Kanji that appear exclusively in a single word (for example 珈琲, 檸檬, 苺, 綺麗) or only
            ever appear paired together across words (for example 岐阜 / 岐阜県, 無沙汰 / ご無沙汰),
            excluding idioms.
          </p>

          {filteredExclusive.length === 0 ? (
            <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
              <p className="text-sm font-medium text-slate-700">
                No exclusive kanji singles or pairs match the current filter.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredExclusive.map((item) => {
                const levelInfo = formatWordLevels(item.word);
                const extraWords = item.words.slice(1);
                return (
                  <div
                    key={item.word.key}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                      levelInfo.isMissing
                        ? 'border-red-200 bg-red-50/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                          <span
                            lang="ja"
                            style={{ fontFamily: 'var(--font-serif-jp)' }}
                            className="text-xl font-bold text-slate-900 leading-tight"
                          >
                            {item.word.w}
                          </span>
                          <span
                            lang="ja"
                            style={{ fontFamily: 'var(--font-serif-jp)' }}
                            className="text-sm text-slate-600"
                          >
                            {item.word.r}
                          </span>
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
                        {item.word.g || '—'}
                      </p>

                      {extraWords.length > 0 && (
                        <div className="pt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          <span className="text-slate-400">Also in:</span>
                          {extraWords.map((extra) => {
                            const extraLevel = formatWordLevels(extra);
                            return (
                              <span
                                key={extra.key}
                                className="inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200/80"
                              >
                                <span
                                  lang="ja"
                                  style={{ fontFamily: 'var(--font-serif-jp)' }}
                                  className="font-medium text-slate-800"
                                >
                                  {extra.w}
                                </span>
                                <span
                                  lang="ja"
                                  style={{ fontFamily: 'var(--font-serif-jp)' }}
                                  className="text-slate-500"
                                >
                                  {extra.r}
                                </span>
                                {!extraLevel.isMissing && (
                                  <span className="font-mono text-[10px] text-slate-400">
                                    {extraLevel.label}
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                      <span className="font-mono text-slate-400">
                        {item.kind === 'pair'
                          ? item.words.length > 1
                            ? `Exclusive pair · ${item.kanjis.length} kanji · ${item.words.length} words`
                            : `Exclusive pair · ${item.kanjis.length} kanji`
                          : 'Exclusive single · 1 kanji'}
                      </span>

                      <div className="flex items-center gap-1">
                        {item.kanjis.map((ch) => (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => onOpenKanjiInDictionary(ch)}
                            style={{ fontFamily: 'var(--font-serif-jp)' }}
                            className="px-1.5 py-0.5 rounded text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                            title={`Open ${ch} in Dictionary`}
                          >
                            {ch}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'mixed' ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Kanji that appear in only 1 word, combined inside that word with other kanji that appear
            elsewhere in the dictionary.
          </p>

          {filteredMixed.length === 0 ? (
            <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
              <p className="text-sm font-medium text-slate-700">
                No single-word kanji in mixed compounds match the current filter.
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
              <div className="grid grid-cols-[72px_minmax(150px,1.1fr)_minmax(180px,1.2fr)_minmax(160px,1fr)_130px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <span>Unique</span>
                <span>Word &amp; Reading</span>
                <span>Meaning</span>
                <span>Other Kanji in Word</span>
                <span className="text-right">Level</span>
              </div>

              <div className="divide-y divide-slate-100">
                {filteredMixed.map((item) => {
                  const levelInfo = formatWordLevels(item.word);
                  return (
                    <div
                      key={`${item.kanji}-${item.word.key}`}
                      className="grid grid-cols-[72px_minmax(150px,1.1fr)_minmax(180px,1.2fr)_minmax(160px,1fr)_130px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenKanjiInDictionary(item.kanji)}
                        title={`Open ${item.kanji} in Dictionary (1 word)`}
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="w-10 h-10 rounded-lg border border-slate-200 bg-white hover:border-slate-400 text-xl font-bold text-slate-900 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        {item.kanji}
                      </button>

                      <div className="min-w-0">
                        <span
                          lang="ja"
                          style={{ fontFamily: 'var(--font-serif-jp)' }}
                          className="font-semibold text-slate-900"
                        >
                          {item.word.w}
                        </span>{' '}
                        <span
                          lang="ja"
                          style={{ fontFamily: 'var(--font-serif-jp)' }}
                          className="text-xs text-slate-500"
                        >
                          {item.word.r}
                        </span>
                      </div>

                      <span className="text-xs text-slate-600 truncate">
                        {item.word.g || '—'}
                      </span>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        {item.otherKanjis.map((other) => (
                          <button
                            key={other.kanji}
                            type="button"
                            onClick={() => onOpenKanjiInDictionary(other.kanji)}
                            className="inline-flex items-baseline gap-1 text-slate-700 hover:text-slate-900 hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                            title={`Open ${other.kanji} in Dictionary (${other.totalWords} words)`}
                          >
                            <span
                              lang="ja"
                              style={{ fontFamily: 'var(--font-serif-jp)' }}
                              className="font-semibold"
                            >
                              {other.kanji}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400">
                              ({other.totalWords})
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="text-right text-[11px] font-mono tabular-nums whitespace-nowrap">
                        {levelInfo.isMissing ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>NOT FOUND</span>
                          </span>
                        ) : (
                          <span className="text-slate-600">{levelInfo.label}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Kanji that appear in 2 or more words (often base compound plus 〜する or affix
            variants), yet never appear without a partner kanji that appears in other words.
          </p>

          {filteredDependent.length === 0 ? (
            <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
              <p className="text-sm font-medium text-slate-700">
                No one-sided multi-word kanji dependencies match the current filter.
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
              <div className="grid grid-cols-[72px_minmax(220px,1.4fr)_minmax(160px,1fr)_minmax(130px,0.7fr)_130px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                <span>Dependent</span>
                <span>All Words Containing Kanji</span>
                <span>Base Meaning</span>
                <span>Always With</span>
                <span className="text-right">Base Level</span>
              </div>

              <div className="divide-y divide-slate-100">
                {filteredDependent.map((item) => {
                  const levelInfo = formatWordLevels(item.primaryWord);
                  return (
                    <div
                      key={item.kanji}
                      className="grid grid-cols-[72px_minmax(220px,1.4fr)_minmax(160px,1fr)_minmax(130px,0.7fr)_130px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenKanjiInDictionary(item.kanji)}
                        title={`Open ${item.kanji} in Dictionary (${item.words.length} words)`}
                        style={{ fontFamily: 'var(--font-serif-jp)' }}
                        className="w-10 h-10 rounded-lg border border-slate-200 bg-white hover:border-slate-400 text-xl font-bold text-slate-900 flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        {item.kanji}
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {item.words.map((w, idx) => (
                          <span
                            key={w.key}
                            className={`inline-flex items-baseline gap-1 px-1.5 py-0.5 rounded border text-xs ${
                              idx === 0
                                ? 'bg-slate-100/80 border-slate-300/80'
                                : 'bg-slate-50 border-slate-200/70'
                            }`}
                          >
                            <span
                              lang="ja"
                              style={{ fontFamily: 'var(--font-serif-jp)' }}
                              className="font-semibold text-slate-900"
                            >
                              {w.w}
                            </span>
                            <span
                              lang="ja"
                              style={{ fontFamily: 'var(--font-serif-jp)' }}
                              className="text-[11px] text-slate-500"
                            >
                              {w.r}
                            </span>
                          </span>
                        ))}
                      </div>

                      <span className="text-xs text-slate-600 truncate">
                        {item.primaryWord.g || '—'}
                      </span>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        {item.requiredPartners.map((partner) => (
                          <button
                            key={partner.kanji}
                            type="button"
                            onClick={() => onOpenKanjiInDictionary(partner.kanji)}
                            className="inline-flex items-baseline gap-1 text-slate-700 hover:text-slate-900 hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                            title={`Open ${partner.kanji} in Dictionary (${partner.totalWords} words)`}
                          >
                            <span
                              lang="ja"
                              style={{ fontFamily: 'var(--font-serif-jp)' }}
                              className="font-semibold"
                            >
                              {partner.kanji}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-slate-400">
                              ({partner.totalWords})
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="text-right text-[11px] font-mono tabular-nums whitespace-nowrap">
                        {levelInfo.isMissing ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>NOT FOUND</span>
                          </span>
                        ) : (
                          <span className="text-slate-600">{levelInfo.label}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
