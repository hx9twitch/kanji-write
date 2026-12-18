import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { FlashcardData } from '../../types/flashcard';
import {
  ALL_LEVELS,
  SentenceAnalyticsData,
  getFlashcardsByLevel,
  getLevelLabel,
  isBunproLevel,
  isJoyoLevel,
  isWaniKaniLevel,
} from '../../utils/datasetBuilder';

interface SentenceGapsPageProps {
  analytics: SentenceAnalyticsData;
  onOpenKanjiInDictionary: (kanji: string) => void;
}

type GapMode = 'no_real' | 'under_two' | 'under_target';
type CategoryGroup = 'all' | 'wk' | 'bunpro' | 'joyo' | 'other';

const EXACT_KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf]/;

interface GapCardItem {
  card: FlashcardData;
  categoryLabel: string;
  categoryKey: number | string;
  isBunpro: boolean;
  isJoyo: boolean;
  isWk: boolean;
  tatoebaCount: number;
  wikiCount: number;
  curatedCount: number;
  aiCount: number;
  nonAiCount: number;
  embeddedKanjiCount: number;
  sampleVocabs: string[];
  sampleGlosses: string[];
  kanjis: string[];
  gapKindLabel: string;
}

function classifyGapKind(
  card: FlashcardData,
  isWk: boolean,
  isBunpro: boolean,
  isJoyo: boolean
): string {
  if (card.isIrregular) return isBunpro ? 'Bunpro Irregular / Compound' : 'Irregular / Compound';
  if (isWk) {
    return typeof card.wkLevel === 'string' ? 'WK Extra Kanji Reading' : 'WK Kanji Reading';
  }
  if (isBunpro) return 'Bunpro Kanji Reading';
  if (isJoyo) return 'Jōyō Word / Pair';
  return 'Other Kanji / Vocab';
}

export function SentenceGapsPage({
  analytics,
  onOpenKanjiInDictionary,
}: SentenceGapsPageProps) {
  const [gapMode, setGapMode] = useState<GapMode>('no_real');
  const [categoryGroup, setCategoryGroup] = useState<CategoryGroup>('all');
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(120);

  const { allItems, orderedLevels } = useMemo(() => {
    const ordered = ALL_LEVELS;
    const items: GapCardItem[] = [];

    for (const lvl of ordered) {
      const categoryLabel = getLevelLabel(lvl);
      const isBunpro = isBunproLevel(lvl);
      const isJoyo = isJoyoLevel(lvl);
      const isWk = isWaniKaniLevel(lvl);

      for (const card of getFlashcardsByLevel(lvl)) {
        let tatoebaCount = 0;
        let wikiCount = 0;
        let curatedCount = 0;
        let aiCount = 0;
        const vocabSet = new Set<string>();
        const glossSet = new Set<string>();
        const kanjiUnitIds = new Set<string>();

        for (const s of card.sentences) {
          if (s.targetWord) vocabSet.add(s.targetWord);
          if (s.gloss) glossSet.add(s.gloss);
          if (s.attribution === 'Tatoeba') tatoebaCount++;
          else if (s.attribution === 'Wikipedia') wikiCount++;
          else if (s.attribution === 'Curated') curatedCount++;
          else if (
            s.attribution === 'Nadeshiko' ||
            s.attribution === 'ImmersionKit' ||
            s.attribution === 'Wiktionary' ||
            s.attribution === 'TED2020' ||
            s.attribution === 'KFTT'
          ) {
            tatoebaCount++;
          } else {
            aiCount++;
          }

          for (const seg of s.segments) {
            for (const unit of seg.units ?? []) {
              if (unit.isKanji && unit.cardId) kanjiUnitIds.add(unit.cardId);
            }
          }
        }

        const nonAiCount = tatoebaCount + wikiCount + curatedCount;
        const kanjis = Array.from(
          new Set(Array.from(card.displayTerm).filter((ch) => EXACT_KANJI_REGEX.test(ch)))
        );

        items.push({
          card,
          categoryLabel,
          categoryKey: lvl,
          isBunpro,
          isJoyo,
          isWk,
          tatoebaCount,
          wikiCount,
          curatedCount,
          aiCount,
          nonAiCount,
          embeddedKanjiCount: kanjiUnitIds.size,
          sampleVocabs: Array.from(vocabSet),
          sampleGlosses: Array.from(glossSet),
          kanjis,
          gapKindLabel: classifyGapKind(card, isWk, isBunpro, isJoyo),
        });
      }
    }

    return { allItems: items, orderedLevels: ordered };
  }, []);

  const stats = useMemo(() => {
    let noRealTotal = 0;
    let underTwoTotal = 0;
    let underTargetTotal = 0;
    let noRealWkCore = 0;
    let noRealWkExtra = 0;
    let noRealBp = 0;
    let noRealOther = 0;
    let wkTotal = 0;
    let bpTotal = 0;
    let otherTotal = 0;
    let irregularNoReal = 0;

    for (const item of allItems) {
      if (item.isWk) wkTotal++;
      else if (item.isBunpro) bpTotal++;
      else otherTotal++;

      if (item.nonAiCount < 2) underTwoTotal++;
      if (item.nonAiCount < 5) underTargetTotal++;
      if (item.nonAiCount === 0) {
        noRealTotal++;
        if (item.card.isIrregular) irregularNoReal++;
        if (item.isWk) {
          if (typeof item.categoryKey === 'number') noRealWkCore++;
          else noRealWkExtra++;
        } else if (item.isBunpro) {
          noRealBp++;
        } else {
          noRealOther++;
        }
      }
    }

    const coveragePct =
      allItems.length > 0 ? ((allItems.length - noRealTotal) / allItems.length) * 100 : 0;

    return {
      totalCards: allItems.length,
      coveragePct,
      noRealTotal,
      underTwoTotal,
      underTargetTotal,
      noRealWk: noRealWkCore + noRealWkExtra,
      noRealWkCore,
      noRealWkExtra,
      noRealBp,
      noRealOther,
      wkTotal,
      bpTotal,
      otherTotal,
      irregularNoReal,
    };
  }, [allItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return allItems.filter((item) => {
      if (gapMode === 'no_real') {
        if (item.nonAiCount > 0) return false;
      } else if (gapMode === 'under_two') {
        if (item.nonAiCount >= 2) return false;
      } else {
        if (item.nonAiCount >= 5) {
          return false;
        }
      }

      if (categoryGroup === 'wk' && !item.isWk) return false;
      if (categoryGroup === 'bunpro' && !item.isBunpro) return false;
      if (categoryGroup === 'joyo' && !item.isJoyo) return false;
      if (categoryGroup === 'other' && (item.isWk || item.isBunpro || item.isJoyo)) return false;

      if (selectedLevelFilter !== 'all' && String(item.categoryKey) !== selectedLevelFilter) {
        return false;
      }

      if (q) {
        const hay = [
          item.card.id,
          item.card.displayTerm,
          item.card.displayReading,
          item.categoryLabel,
          item.gapKindLabel,
          ...item.sampleVocabs,
          ...item.sampleGlosses,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [allItems, gapMode, categoryGroup, selectedLevelFilter, searchQuery]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const item of filteredItems) {
      const key = String(item.categoryKey);
      const existing = counts.get(key);
      if (existing) {
        existing.count++;
      } else {
        counts.set(key, { label: item.categoryLabel, count: 1 });
      }
    }
    return Array.from(counts.entries());
  }, [filteredItems]);

  const availableLevelsForSelect = useMemo(
    () =>
      orderedLevels.filter((lvl) => {
        if (categoryGroup === 'wk') return isWaniKaniLevel(lvl);
        if (categoryGroup === 'bunpro') return isBunproLevel(lvl);
        if (categoryGroup === 'joyo') return isJoyoLevel(lvl);
        if (categoryGroup === 'other') {
          return !isWaniKaniLevel(lvl) && !isBunproLevel(lvl) && !isJoyoLevel(lvl);
        }
        return true;
      }),
    [orderedLevels, categoryGroup]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Sentence Coverage Gaps
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Cards relying on AI fallback templates or still under target real sentence counts, with
            meaning, classification, and source density.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{stats.coveragePct.toFixed(1)}% covered</span>
          <span aria-hidden="true">·</span>
          <span>
            {stats.noRealTotal} / {stats.totalCards} with 0 real
          </span>
          <span aria-hidden="true">·</span>
          <span>{analytics.totalAiAssignments.toLocaleString()} AI slots</span>
        </div>
      </div>

      {/* Gap Data Points Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">WaniKani Core + Extra Gaps</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.noRealWk}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            WK 1–60: {stats.noRealWkCore} · Extra: {stats.noRealWkExtra} (of{' '}
            {stats.wkTotal.toLocaleString()})
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Bunpro N5–N1 Gaps</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.noRealBp}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {stats.bpTotal > 0 ? ((stats.noRealBp / stats.bpTotal) * 100).toFixed(1) : '0.0'}% of{' '}
            {stats.bpTotal.toLocaleString()} Bunpro cards
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Other Common Gaps</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.noRealOther}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {stats.otherTotal > 0
              ? ((stats.noRealOther / stats.otherTotal) * 100).toFixed(1)
              : '0.0'}
            % of {stats.otherTotal.toLocaleString()} Other cards
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-1">
          <div className="text-xs font-medium text-slate-500">Gap Card Profile</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
            {stats.irregularNoReal} irreg.
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {stats.underTwoTotal.toLocaleString()} total cards under 2 real sentences
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setGapMode('no_real');
                setVisibleLimit(120);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                gapMode === 'no_real'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              0 Real ({stats.noRealTotal})
            </button>
            <button
              type="button"
              onClick={() => {
                setGapMode('under_two');
                setVisibleLimit(120);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                gapMode === 'under_two'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Under 2 Real ({stats.underTwoTotal})
            </button>
            <button
              type="button"
              onClick={() => {
                setGapMode('under_target');
                setVisibleLimit(120);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                gapMode === 'under_target'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Under 5 Real ({stats.underTargetTotal})
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['all', 'All'],
                ['wk', 'WaniKani'],
                ['bunpro', 'Bunpro'],
                ['joyo', 'Jōyō'],
                ['other', 'Other'],
              ] as [CategoryGroup, string][]
            ).map(([grp, label]) => (
              <button
                key={grp}
                type="button"
                onClick={() => {
                  setCategoryGroup(grp);
                  setSelectedLevelFilter('all');
                  setVisibleLimit(120);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  categoryGroup === grp
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <select
            aria-label="Filter by category level"
            value={selectedLevelFilter}
            onChange={(e) => {
              setSelectedLevelFilter(e.target.value);
              setVisibleLimit(120);
            }}
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
          >
            <option value="all">All levels ({filteredItems.length})</option>
            {availableLevelsForSelect.map((lvl) => (
              <option key={String(lvl)} value={String(lvl)}>
                {getLevelLabel(lvl)}
              </option>
            ))}
          </select>

          <div className="relative flex-1 sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="Search gap items"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(120);
              }}
              placeholder="Search kanji, word, meaning..."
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

      {/* Category Quick Summary */}
      {categoryBreakdown.length > 0 && selectedLevelFilter === 'all' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 border-b border-slate-100 pb-4">
          <span className="font-medium text-slate-500">By category:</span>
          {categoryBreakdown.map(([key, info]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSelectedLevelFilter(key);
                setVisibleLimit(120);
              }}
              className="font-mono tabular-nums text-slate-600 hover:text-slate-900 hover:underline underline-offset-2 transition-colors"
            >
              {info.label} ({info.count})
            </button>
          ))}
        </div>
      )}

      {/* Items Table */}
      {filteredItems.length === 0 ? (
        <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
          <p className="text-sm font-medium text-slate-700">
            No gap items match the current filter.
          </p>
        </div>
      ) : (
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="grid grid-cols-[115px_minmax(160px,1fr)_minmax(210px,1.4fr)_185px] gap-4 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
            <span>Category</span>
            <span>Card &amp; Classification</span>
            <span>Target Words &amp; Gloss</span>
            <span className="text-right">Real vs AI Sources</span>
          </div>

          <div className="divide-y divide-slate-100">
            {visibleItems.map((item) => {
              const sourceParts: string[] = [];
              if (item.tatoebaCount > 0) sourceParts.push(`T ${item.tatoebaCount}`);
              if (item.wikiCount > 0) sourceParts.push(`W ${item.wikiCount}`);
              if (item.curatedCount > 0) sourceParts.push(`C ${item.curatedCount}`);
              if (item.aiCount > 0) sourceParts.push(`AI ${item.aiCount}`);

              return (
                <div
                  key={`${item.categoryKey}-${item.card.id}`}
                  className="grid grid-cols-[115px_minmax(160px,1fr)_minmax(210px,1.4fr)_185px] gap-4 px-4 py-3 items-center text-sm hover:bg-slate-50/60 transition-colors"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-mono text-slate-700 whitespace-nowrap">
                      {item.categoryLabel}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {item.embeddedKanjiCount} kanji links
                    </div>
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-baseline gap-2 min-w-0">
                      {item.kanjis.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => onOpenKanjiInDictionary(item.kanjis[0])}
                          title={`Open ${item.kanjis[0]} in Dictionary`}
                          lang="ja"
                          style={{ fontFamily: 'var(--font-serif-jp)' }}
                          className="font-semibold text-slate-900 hover:underline underline-offset-2 truncate text-left"
                        >
                          {item.card.displayTerm}
                        </button>
                      ) : (
                        <span className="font-semibold text-slate-900 truncate">
                          {item.card.displayTerm}
                        </span>
                      )}
                      <span className="text-xs text-slate-500 shrink-0">
                        {item.card.displayReading}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {item.gapKindLabel}
                    </div>
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div
                      lang="ja"
                      style={{ fontFamily: 'var(--font-serif-jp)' }}
                      className="text-xs font-medium text-slate-800 truncate"
                    >
                      {item.sampleVocabs.slice(0, 3).join(' · ') || '—'}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      {item.sampleGlosses.slice(0, 2).join('; ') || '—'}
                    </div>
                  </div>

                  <div className="text-right text-xs font-mono tabular-nums whitespace-nowrap space-y-0.5">
                    {item.nonAiCount === 0 ? (
                      <div className="text-amber-700 font-medium">
                        0 real · {item.aiCount} AI
                      </div>
                    ) : (
                      <div className="text-slate-700">
                        {item.nonAiCount} real
                        {item.aiCount > 0 ? ` · ${item.aiCount} AI` : ''}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400">
                      {sourceParts.join(' · ') || '—'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {visibleItems.length < filteredItems.length && (
            <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-4">
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Showing {visibleItems.length.toLocaleString()} of{' '}
                {filteredItems.length.toLocaleString()} items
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
