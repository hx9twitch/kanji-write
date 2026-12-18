import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { SentenceAnalyticsData } from '../../utils/datasetBuilder';

interface SentenceOverlapPageProps {
  data: SentenceAnalyticsData;
  onOpenKanjiInDictionary: (kanji: string) => void;
}

type OverlapSourceFilter =
  | 'all'
  | 'Tatoeba'
  | 'Nadeshiko'
  | 'ImmersionKit'
  | 'Wiktionary'
  | 'TED2020'
  | 'KFTT'
  | 'Wikipedia'
  | 'Curated';
type MinCardsFilter = '2' | '3' | '4' | '6';

const EXACT_KANJI_REGEX = /[\u4e00-\u9faf\u3400-\u4dbf]/;

function firstKanjiIn(term: string): string | null {
  for (const ch of Array.from(term)) {
    if (EXACT_KANJI_REGEX.test(ch)) return ch;
  }
  return null;
}

export function SentenceOverlapPage({
  data,
  onOpenKanjiInDictionary,
}: SentenceOverlapPageProps) {
  const [sourceFilter, setSourceFilter] = useState<OverlapSourceFilter>('all');
  const [minCardsFilter, setMinCardsFilter] = useState<MinCardsFilter>('2');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(80);

  const sharedSlotCount = useMemo(
    () =>
      data.overlapDistribution
        .filter((b) => b.key !== '1')
        .reduce((acc, b) => acc + b.assignments, 0),
    [data.overlapDistribution]
  );

  const sharedUniquePct =
    data.uniqueRealSentences > 0
      ? (data.sharedSentences.length / data.uniqueRealSentences) * 100
      : 0;

  const filteredShared = useMemo(() => {
    const minCount = parseInt(minCardsFilter, 10) || 2;
    const q = searchQuery.trim().toLowerCase();

    return data.sharedSentences.filter((item) => {
      if (item.cardRefs.length < minCount) return false;
      if (sourceFilter !== 'all' && item.attribution !== sourceFilter) return false;
      if (!q) return true;

      if (item.sentence.toLowerCase().includes(q)) return true;
      if (item.english.toLowerCase().includes(q)) return true;
      if (item.targetWords.some((w) => w.toLowerCase().includes(q))) return true;
      return item.cardRefs.some(
        (c) =>
          c.displayTerm.toLowerCase().includes(q) ||
          c.displayReading.toLowerCase().includes(q) ||
          c.gloss.toLowerCase().includes(q) ||
          c.levelLabel.toLowerCase().includes(q)
      );
    });
  }, [data.sharedSentences, minCardsFilter, sourceFilter, searchQuery]);

  const visibleShared = useMemo(
    () => filteredShared.slice(0, visibleLimit),
    [filteredShared, visibleLimit]
  );

  const mixRows = [
    {
      label: 'Tatoeba Only',
      count: data.cardSourceMix.tatoebaOnly,
      hint: 'Cards whose real sentences come exclusively from Tatoeba / JMdict',
    },
    {
      label: 'Mixed Real Sources',
      count: data.cardSourceMix.mixedReal,
      hint: 'Cards combining 2+ real corpora (e.g. Tatoeba + Wikipedia or Curated)',
    },
    {
      label: 'Wikipedia Only',
      count: data.cardSourceMix.wikipediaOnly,
      hint: 'Cards powered exclusively by Japanese Wikipedia excerpts',
    },
    {
      label: 'Curated Only',
      count: data.cardSourceMix.curatedOnly,
      hint: 'Cards using curated starter sentences without external pool matches',
    },
    {
      label: 'AI Fallback Only',
      count: data.cardSourceMix.aiOnly,
      hint: 'Remaining gap cards with zero external corpus matches',
    },
  ];

  const handleBucketClick = (bucketKey: string) => {
    setVisibleLimit(80);
    if (bucketKey === '2') setMinCardsFilter('2');
    else if (bucketKey === '3') setMinCardsFilter('3');
    else if (bucketKey === '4-5') setMinCardsFilter('4');
    else if (bucketKey === '6+') setMinCardsFilter('6');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Sentence &amp; Vocabulary Overlap
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            How shared real sentences, multi-kanji vocabulary, and cross-corpus pools reinforce
            multiple kanji and reading cards simultaneously.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{data.sharedSentences.length.toLocaleString()} shared real sentences</span>
          <span aria-hidden="true">·</span>
          <span>{sharedSlotCount.toLocaleString()} shared card slots</span>
          <span aria-hidden="true">·</span>
          <span>{data.poolStats.bothPoolsVocabKeys.toLocaleString()} both-pool vocab</span>
        </div>
      </div>

      {/* Overlap KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Reuse Multiplier</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.realReuseMultiplier.toFixed(2)}×
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.totalRealAssignments.toLocaleString()} slots /{' '}
            {data.uniqueRealSentences.toLocaleString()} unique
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Shared Real Sentences</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {sharedUniquePct.toFixed(1)}%
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.sharedSentences.length.toLocaleString()} appear on 2+ cards
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Multi-Card Compounds</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.poolStats.multiCardVocabWords.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            avg {data.poolStats.avgCardsPerMultiCardVocab.toFixed(2)} kanji cards / word
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Pool Vocab Overlap</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.poolStats.bothPoolsVocabKeys.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            in both Tatoeba ({data.poolStats.tatoebaVocabKeys.toLocaleString()}) &amp; Wiki (
            {data.poolStats.wikiVocabKeys.toLocaleString()})
          </div>
        </div>
      </div>

      {/* Overlap Distribution + Card Source Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Cards Served per Unique Real Sentence</h2>
            <span className="text-xs text-slate-500">Click shared rows to filter below</span>
          </div>

          <div className="divide-y divide-slate-100">
            {data.overlapDistribution.map((bucket) => {
              const share =
                data.uniqueRealSentences > 0
                  ? (bucket.uniqueSentences / data.uniqueRealSentences) * 100
                  : 0;
              const isClickable = bucket.key !== '1' && bucket.uniqueSentences > 0;
              return (
                <div
                  key={bucket.key}
                  onClick={isClickable ? () => handleBucketClick(bucket.key) : undefined}
                  className={`px-5 py-3 space-y-1.5 ${
                    isClickable ? 'cursor-pointer hover:bg-slate-50 transition-colors' : ''
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-sm font-medium text-slate-900">{bucket.label}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-600">
                      {bucket.uniqueSentences.toLocaleString()} sentences ·{' '}
                      {bucket.assignments.toLocaleString()} slots ({share.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-slate-800"
                      style={{ width: `${Math.max(1, share)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Card Corpus Composition</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {data.totalCards.toLocaleString()} cards
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {mixRows.map((row) => {
              const share = data.totalCards > 0 ? (row.count / data.totalCards) * 100 : 0;
              return (
                <div key={row.label} className="px-5 py-3 space-y-1">
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="text-sm font-medium text-slate-900">{row.label}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-700 font-semibold">
                      {row.count.toLocaleString()} ({share.toFixed(1)}%)
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{row.hint}</p>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Shared Sentences Explorer */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Shared Sentences Explorer ({filteredShared.length.toLocaleString()})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real sentences appearing across multiple flashcards — click any kanji card to inspect
              its readings in the Dictionary.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['2', '2+ cards'],
                  ['3', '3+'],
                  ['4', '4+'],
                  ['6', '6+'],
                ] as [MinCardsFilter, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setMinCardsFilter(val);
                    setVisibleLimit(80);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    minCardsFilter === val
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter shared sentences by source"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as OverlapSourceFilter);
                setVisibleLimit(80);
              }}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:border-slate-900"
            >
              <option value="all">All sources</option>
              <option value="Tatoeba">Tatoeba</option>
              <option value="Nadeshiko">Nadeshiko</option>
              <option value="ImmersionKit">ImmersionKit</option>
              <option value="Wiktionary">Wiktionary</option>
              <option value="TED2020">TED2020</option>
              <option value="KFTT">KFTT</option>
              <option value="Wikipedia">Wikipedia</option>
              <option value="Curated">Curated</option>
            </select>

            <div className="relative w-full sm:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Search shared sentences"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleLimit(80);
                }}
                placeholder="Search sentence, word, card..."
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

        {filteredShared.length === 0 ? (
          <div className="py-12 text-center border border-slate-200 rounded-xl bg-slate-50/50">
            <p className="text-sm font-medium text-slate-700">
              No shared sentences match the current filters.
            </p>
          </div>
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white divide-y divide-slate-100">
            {visibleShared.map((item) => (
              <div key={item.sentence} className="p-4 sm:p-5 space-y-2.5 hover:bg-slate-50/40">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p
                    lang="ja"
                    style={{ fontFamily: 'var(--font-serif-jp)' }}
                    className="text-base sm:text-lg font-medium text-slate-900 leading-relaxed flex-1 min-w-[240px]"
                  >
                    {item.sentence}
                  </p>

                  <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 shrink-0">
                    <span>{item.attribution}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-800">
                      {item.cardRefs.length} cards
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{item.embeddedKanjiCardCount} kanji links</span>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {item.hasFullTranslation ? (
                    item.english
                  ) : (
                    <span className="text-slate-500">
                      Word gloss only: <span className="text-slate-700">{item.english || '—'}</span>
                    </span>
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs">
                  <span className="text-slate-400 font-medium">Cards served:</span>
                  {item.cardRefs.map((ref) => {
                    const kanjiTarget = firstKanjiIn(ref.displayTerm);
                    return (
                      <button
                        key={ref.id}
                        type="button"
                        disabled={!kanjiTarget}
                        onClick={() => kanjiTarget && onOpenKanjiInDictionary(kanjiTarget)}
                        title={
                          kanjiTarget
                            ? `${ref.levelLabel} · target ${ref.targetWord} (${ref.gloss}) — open ${kanjiTarget} in Dictionary`
                            : `${ref.levelLabel} · ${ref.targetWord}`
                        }
                        className="inline-flex items-baseline gap-1.5 text-slate-700 hover:text-slate-900 hover:underline underline-offset-2 disabled:hover:no-underline disabled:cursor-default"
                      >
                        <span
                          lang="ja"
                          style={{ fontFamily: 'var(--font-serif-jp)' }}
                          className="font-semibold text-slate-900"
                        >
                          {ref.displayTerm}
                        </span>
                        <span className="text-slate-500">({ref.displayReading})</span>
                        <span className="text-[11px] font-mono text-slate-400">
                          via {ref.targetWord}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {visibleShared.length < filteredShared.length && (
              <div className="p-4 bg-slate-50/70 flex items-center justify-between gap-4">
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  Showing {visibleShared.length.toLocaleString()} of{' '}
                  {filteredShared.length.toLocaleString()} shared sentences
                </span>
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 80)}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors"
                >
                  Show 80 more
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
