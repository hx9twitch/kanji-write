import { ExternalLink } from 'lucide-react';
import { AppView } from '../types/flashcard';

interface CreditsScreenProps {
  headerLeft: React.ReactNode;
  onNavigate: (view: AppView) => void;
}

interface CreditEntry {
  category: string;
  name: string;
  description: string;
  links: { label: string; url: string }[];
}

const CREDITS: CreditEntry[] = [
  {
    category: 'Kanji & Vocabulary Index',
    name: '10ten Japanese Reader (jpdict-idb)',
    description:
      'Provides the structured Japanese kanji and vocabulary dataset with WaniKani level tags and Bunpro vocabulary cross-references, built on the EDRDG JMdict and KANJIDIC2 dictionaries.',
    links: [
      { label: '10ten Japanese Reader on GitHub', url: 'https://github.com/birchill/10ten-ja-reader' },
      { label: 'jpdict-idb on GitHub', url: 'https://github.com/birchill/jpdict-idb' },
      {
        label: 'JMdict / KANJIDIC2 (EDRDG)',
        url: 'https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project',
      },
    ],
  },
  {
    category: 'Kanji Level Structure',
    name: 'WaniKani',
    description:
      'Supplies the 1–60 kanji level progression used to group kanji readings by the earliest level each reading appears in vocabulary.',
    links: [{ label: 'wanikani.com', url: 'https://www.wanikani.com/' }],
  },
  {
    category: 'Vocabulary Intersection',
    name: 'Bunpro',
    description:
      'Used alongside WaniKani vocabulary lists to filter flashcards to words and readings covered in both WaniKani and Bunpro.',
    links: [{ label: 'bunpro.jp', url: 'https://bunpro.jp/' }],
  },
  {
    category: 'Kanji Stroke Order',
    name: 'KanjiVG',
    description:
      'Provides vector SVG stroke paths and stroke-order numbering for every kanji writing animation across all 60 WaniKani levels.',
    links: [
      { label: 'kanjivg.tagaini.net', url: 'https://kanjivg.tagaini.net/' },
      { label: 'KanjiVG on GitHub', url: 'https://github.com/KanjiVG/kanjivg' },
    ],
  },
  {
    category: 'Sample Sentences & Translations',
    name: 'Tatoeba',
    description:
      'Provides Japanese example sentences, word-level furigana transcriptions, and paired English translations drawn randomly during study and review.',
    links: [
      { label: 'tatoeba.org', url: 'https://tatoeba.org/en/' },
      { label: 'Tatoeba Downloads', url: 'https://tatoeba.org/en/downloads' },
    ],
  },
  {
    category: 'Media Example Sentences & Translations',
    name: 'Nadeshiko',
    description:
      'Provides contextual Japanese sentences, morphological token readings, and English translations from indexed Japanese media for vocabulary items not covered by Tatoeba.',
    links: [
      { label: 'nadeshiko.co', url: 'https://nadeshiko.co/' },
      { label: 'Nadeshiko API Docs', url: 'https://nadeshiko.co/docs/api/index.html' },
    ],
  },
  {
    category: 'Additional Media Example Sentences',
    name: 'ImmersionKit',
    description:
      'Supplies additional Japanese media example sentences, furigana annotations, and English translations to fill remaining vocabulary gaps.',
    links: [{ label: 'immersionkit.com', url: 'https://www.immersionkit.com/' }],
  },
];

export function CreditsScreen({ headerLeft, onNavigate }: CreditsScreenProps) {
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
          <div className="max-w-4xl mx-auto space-y-8">
            <div>
              <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
                Data Sources &amp; Credits
              </h1>
              <p className="mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed">
                Kotonoha Flashcards builds its kanji reading deck, stroke animations, and example
                sentences from the open datasets and Japanese learning resources below.
              </p>
            </div>

            <div className="space-y-4 pb-4">
              {CREDITS.map((item) => (
                <section
                  key={item.name}
                  className="p-5 sm:p-6 rounded-xl border border-slate-200 bg-white flex flex-col gap-3"
                >
                  <div>
                    <p className="text-xs font-mono text-slate-400 uppercase tracking-wider">
                      {item.category}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-slate-900">{item.name}</h2>
                  </div>

                  <p className="text-sm text-slate-600 leading-relaxed">{item.description}</p>

                  <div className="pt-1 flex flex-wrap items-center gap-3">
                    {item.links.map((link) => (
                      <a
                        key={link.url}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-slate-50/70 text-slate-700 hover:text-slate-900 hover:bg-slate-100 hover:border-slate-300 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                      </a>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
