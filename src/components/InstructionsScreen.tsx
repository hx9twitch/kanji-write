import { AppView } from '../types/flashcard';

interface InstructionsScreenProps {
  headerLeft: React.ReactNode;
  onNavigate: (view: AppView) => void;
}

interface SRSLevelDetail {
  stage: string;
  interval: string;
  onCorrect: string;
  onIncorrect: string;
}

const SRS_SCHEDULE_DETAILS: SRSLevelDetail[] = [
  {
    stage: 'Learn',
    interval: 'First study',
    onCorrect: 'Graduates to Beginner 1 (scheduled 4 hours later)',
    onIncorrect: 'Stays in the current Learning session',
  },
  {
    stage: 'Beginner 1',
    interval: '4 hours',
    onCorrect: 'Advances to Beginner 2 (scheduled 8 hours later)',
    onIncorrect: 'Resets timer to Beginner 1 (4 hours later)',
  },
  {
    stage: 'Beginner 2',
    interval: '8 hours',
    onCorrect: 'Advances to Beginner 3 (scheduled 1 day later)',
    onIncorrect: 'Drops 1 level to Beginner 1 (scheduled 4 hours later)',
  },
  {
    stage: 'Beginner 3',
    interval: '1 day',
    onCorrect: 'Advances to Beginner 4 (scheduled 2 days later)',
    onIncorrect: 'Drops 1 level to Beginner 2 (scheduled 8 hours later)',
  },
  {
    stage: 'Beginner 4',
    interval: '2 days',
    onCorrect: 'Advances to Intermediate 1 (scheduled 1 week later)',
    onIncorrect: 'Drops 1 level to Beginner 3 (scheduled 1 day later)',
  },
  {
    stage: 'Intermediate 1',
    interval: '1 week',
    onCorrect: 'Advances to Intermediate 2 (scheduled 2 weeks later)',
    onIncorrect: 'Drops 1 level to Beginner 4 (scheduled 2 days later)',
  },
  {
    stage: 'Intermediate 2',
    interval: '2 weeks',
    onCorrect: 'Advances to Expert (scheduled 4 weeks later)',
    onIncorrect: 'Drops 1 level to Intermediate 1 (scheduled 1 week later)',
  },
  {
    stage: 'Expert',
    interval: '4 weeks',
    onCorrect: 'Advances to Mastered (retired from testing)',
    onIncorrect: 'Drops 1 level to Intermediate 2 (scheduled 2 weeks later)',
  },
  {
    stage: 'Mastered',
    interval: 'Retired',
    onCorrect: 'No longer tested in Review Mode',
    onIncorrect: 'Can be reset back to unlearned from Learning Select',
  },
];

export function InstructionsScreen({ headerLeft, onNavigate }: InstructionsScreenProps) {
  return (
    <div className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 flex flex-col p-4 sm:p-6 lg:p-8 xl:p-10">
      <div className="flex-1 w-full max-w-[1720px] mx-auto bg-white border border-slate-200 rounded-2xl flex flex-col min-h-0 overflow-hidden">
        {/* Top Heading Bar */}
        <div className="px-6 sm:px-8 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          {headerLeft}

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('learning_select')}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Learning Select
            </button>
            <button
              type="button"
              onClick={() => onNavigate('review')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              Review Mode
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 lg:p-12">
          <div className="max-w-4xl mx-auto space-y-12">
            {/* Overview */}
            <section>
              <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
                How Kotonoha Flashcards Works
              </h1>
              <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed">
                Practice writing kanji from memory by recognizing a target reading inside a
                vertical Japanese sentence. Each card isolates a specific kanji reading (such as{' '}
                <span lang="ja" style={{ fontFamily: 'var(--font-serif-jp)' }} className="font-semibold text-slate-900">
                  山・やま
                </span>{' '}
                or{' '}
                <span lang="ja" style={{ fontFamily: 'var(--font-serif-jp)' }} className="font-semibold text-slate-900">
                  入・い
                </span>
                ) or an irregular multi-kanji compound (such as{' '}
                <span lang="ja" style={{ fontFamily: 'var(--font-serif-jp)' }} className="font-semibold text-slate-900">
                  今日・きょう
                </span>
                ), pulling a different matching sentence on each appearance.
              </p>
            </section>

            {/* Pages Explained */}
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-slate-900">Pages</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <h3 className="text-sm font-semibold text-slate-900">Learning Select</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Browse all valid kanji readings and irregular words organized by the earliest
                    WaniKani level (1–60) where each reading appears in shared WaniKani &amp;
                    Bunpro vocabulary. Filter by All, Learned, or Not Learned, pick cards to study,
                    or click the reset arrow on a learned card to return it to unlearned.
                  </p>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <h3 className="text-sm font-semibold text-slate-900">Learning Mode</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Introduces cards you selected from Learning Select before they enter your review
                    schedule. Marking <strong className="font-semibold text-slate-900">Incorrect</strong>{' '}
                    keeps the card in your current session; marking{' '}
                    <strong className="font-semibold text-slate-900">Correct</strong> graduates it to
                    Beginner 1 and schedules its first review 4 hours later.
                  </p>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <h3 className="text-sm font-semibold text-slate-900">Review Mode</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Tests learned cards strictly once their scheduled review time arrives. Click the
                    vertical sentence (or press Space) to reveal the animated kanji stroke order,
                    reading, and English translation, then mark yourself Correct or Incorrect.
                  </p>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/40">
                  <h3 className="text-sm font-semibold text-slate-900">Cram Mode</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Pick any cards across Levels 1–60—learned or unlearned—and drill them just like
                    your review queue without affecting any SRS levels or scheduled review times.
                  </p>
                </div>
              </div>
            </section>

            {/* SRS Schedule Table */}
            <section className="space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Spaced Repetition (SRS) Schedule
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Wait intervals are measured from the timestamp a card is completed. Answering
                  Incorrect always drops a card by exactly one level.
                </p>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-mono text-slate-500 uppercase tracking-wider">
                      <th className="py-3 px-4 font-medium">SRS Level</th>
                      <th className="py-3 px-4 font-medium whitespace-nowrap">Wait Time</th>
                      <th className="py-3 px-4 font-medium">On Correct</th>
                      <th className="py-3 px-4 font-medium">On Incorrect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {SRS_SCHEDULE_DETAILS.map((row) => (
                      <tr key={row.stage} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {row.stage}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {row.interval}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">{row.onCorrect}</td>
                        <td className="py-3.5 px-4 text-slate-600">{row.onIncorrect}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Shortcuts & Menu Switches */}
            <section className="space-y-3 pb-4">
              <h2 className="text-lg font-semibold text-slate-900">Controls &amp; Shortcuts</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-600">
                <div className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
                  <span>Reveal or hide answer</span>
                  <span className="font-mono text-xs text-slate-700">Space / Enter / Click sentence</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
                  <span>Grade card (after reveal)</span>
                  <span className="font-mono text-xs text-slate-700">1 / ← (Incorrect) · 2 / → (Correct)</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
                  <span>Toggle sentence furigana</span>
                  <span className="font-mono text-xs text-slate-700">F or Menu switch</span>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-4">
                  <span>Replay stroke animation</span>
                  <span className="font-mono text-xs text-slate-700">P (when revealed)</span>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
