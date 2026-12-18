import { ArrowRight } from 'lucide-react';
import { SentenceAnalyticsData } from '../../utils/datasetBuilder';

export type AnalyticsSubPage = 'overview' | 'overlap' | 'gaps' | 'kanji' | 'joyo' | 'readings' | 'exceptions';

interface SentenceOverviewPageProps {
  data: SentenceAnalyticsData;
  onSelectSubPage: (subPage: AnalyticsSubPage) => void;
}

function pct(part: number, total: number): string {
  if (total <= 0) return '0.0%';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function SentenceOverviewPage({ data, onSelectSubPage }: SentenceOverviewPageProps) {
  const realCardPct = data.totalCards > 0 ? (data.cardsWithReal / data.totalCards) * 100 : 0;
  const twoPlusPct =
    data.totalCards > 0 ? (data.cardsWithTwoPlusReal / data.totalCards) * 100 : 0;
  const multiKanjiPct =
    data.uniqueRealSentences > 0
      ? (data.matchingFacts.realSentencesWithMultiKanjiUnits / data.uniqueRealSentences) * 100
      : 0;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Sentence &amp; Coverage Facts
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Corpus-wide breakdown of sentence provenance, curriculum tier coverage, kana fallbacks,
            and embedded kanji density across {data.totalCards.toLocaleString()} study cards.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-500 shrink-0">
          <span>{data.totalAssignments.toLocaleString()} card slots</span>
          <span aria-hidden="true">·</span>
          <span>{data.uniqueSentences.toLocaleString()} unique sentences</span>
          <span aria-hidden="true">·</span>
          <span>{data.realReuseMultiplier.toFixed(2)}× real reuse</span>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Real Sentence Coverage</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {realCardPct.toFixed(1)}%
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.cardsWithReal.toLocaleString()} / {data.totalCards.toLocaleString()} cards ≥1 real
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">2+ Real Sentences</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {twoPlusPct.toFixed(1)}%
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {data.cardsWithTwoPlusReal.toLocaleString()} cards · {data.avgRealPerCard.toFixed(2)}{' '}
            real/card
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Shared Across Cards</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {data.sharedSentences.length.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            real sentences serving 2+ cards
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs font-medium text-slate-500">Remaining Gaps</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-700">
            {data.cardsWithZeroReal.toLocaleString()}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            {pct(data.cardsWithZeroReal, data.totalCards)} using AI fallback only
          </div>
        </div>
      </div>

      {/* Source Breakdown & Matching Mechanics */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <section className="lg:col-span-3 border border-slate-200 rounded-xl overflow-hidden bg-white">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">Sentence Sources</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {data.totalAssignments.toLocaleString()} total assignments
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {data.sourceBreakdown.map((src) => {
              const share =
                data.totalAssignments > 0 ? (src.assignments / data.totalAssignments) * 100 : 0;
              const isAi = src.attribution === 'AI Generated';
              return (
                <div key={src.attribution} className="px-5 py-3.5 space-y-2">
                  <div className="flex items-baseline justify-between gap-4">
                    <div className="flex items-baseline gap-2.5">
                      <span
                        className={`text-sm font-medium ${
                          isAi ? 'text-amber-800' : 'text-slate-900'
                        }`}
                      >
                        {src.attribution}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-slate-400">
                        {src.cardsCovered.toLocaleString()} cards
                      </span>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 text-right">
                      {src.assignments.toLocaleString()} slots ·{' '}
                      {src.uniqueSentences.toLocaleString()} unique ({share.toFixed(1)}%)
                    </div>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isAi ? 'bg-amber-500' : 'bg-slate-800'}`}
                      style={{ width: `${Math.max(1, share)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-2 border border-slate-200 rounded-xl overflow-hidden bg-white flex flex-col justify-between">
          <div>
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Corpus &amp; Reading Facts</h2>
            </div>

            <dl className="divide-y divide-slate-100 px-5">
              <div className="py-3 flex items-baseline justify-between gap-4">
                <dt className="text-xs text-slate-600">Real sentences with 2+ study kanji</dt>
                <dd className="text-xs font-mono tabular-nums font-semibold text-slate-900 text-right">
                  {data.matchingFacts.realSentencesWithMultiKanjiUnits.toLocaleString()} (
                  {multiKanjiPct.toFixed(1)}%)
                </dd>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <dt className="text-xs text-slate-600">Avg. study kanji links / real sentence</dt>
                <dd className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                  {data.matchingFacts.avgEmbeddedKanjiPerRealSentence.toFixed(2)}
                </dd>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <dt className="text-xs text-slate-600">Usually-kana fallback matches</dt>
                <dd className="text-xs font-mono tabular-nums font-semibold text-slate-900 text-right">
                  {data.matchingFacts.kanaFallbackAssignments.toLocaleString()} slots ·{' '}
                  {data.matchingFacts.cardsHelpedByKanaFallback.toLocaleString()} cards
                </dd>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <dt className="text-xs text-slate-600">Untranslated Wikipedia excerpts</dt>
                <dd className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                  {data.matchingFacts.untranslatedWikiUnique.toLocaleString()} unique
                </dd>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <dt className="text-xs text-slate-600">Vocab keys in both Tatoeba &amp; Wiki</dt>
                <dd className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                  {data.poolStats.bothPoolsVocabKeys.toLocaleString()} words
                </dd>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <dt className="text-xs text-slate-600">四字熟語 (Yojijukugo) deck</dt>
                <dd className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                  {data.yojiCardCount.toLocaleString()} cards
                </dd>
              </div>
            </dl>
          </div>

          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onSelectSubPage('overlap')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors"
            >
              <span>Inspect sentence overlap</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSelectSubPage('gaps')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 transition-colors"
            >
              <span>View {data.cardsWithZeroReal} gaps</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      </div>

      {/* Curriculum Tier Coverage Table */}
      <section className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Coverage by Curriculum Tier</h2>
          <span className="text-xs text-slate-500">
            Real coverage rate, source distribution, and cross-card sentence reuse per tier
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/50">
                <th className="py-2.5 px-4">Tier</th>
                <th className="py-2.5 px-4 text-right">Cards</th>
                <th className="py-2.5 px-4 text-right">≥1 Real</th>
                <th className="py-2.5 px-4 text-right">≥2 Real</th>
                <th className="py-2.5 px-4 text-right">0 Real (Gaps)</th>
                <th className="py-2.5 px-4 text-right">Tatoeba</th>
                <th className="py-2.5 px-4 text-right">Wikipedia</th>
                <th className="py-2.5 px-4 text-right">Shared Slots</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
              {data.tierBreakdown.map((tier) => {
                const realRate =
                  tier.cardCount > 0 ? (tier.cardsWithReal / tier.cardCount) * 100 : 0;
                const twoRate =
                  tier.cardCount > 0 ? (tier.cardsWithTwoPlusReal / tier.cardCount) * 100 : 0;
                return (
                  <tr key={tier.key} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4 font-sans text-sm font-medium text-slate-900 whitespace-nowrap">
                      {tier.label}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-700">
                      {tier.cardCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-900">
                      {realRate.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600">
                      {twoRate.toFixed(1)}%
                    </td>
                    <td
                      className={`py-3 px-4 text-right ${
                        tier.zeroRealCount > 0 ? 'text-amber-700 font-medium' : 'text-slate-400'
                      }`}
                    >
                      {tier.zeroRealCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600">
                      {tier.tatoebaCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600">
                      {tier.wikiCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right text-slate-600">
                      {tier.sharedSlotCount.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
