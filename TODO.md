# Kotonoha Flashcards — Multi-Session Improvement Roadmap

Goal: Strengthen kanji mastery through **real-paper handwriting practice**, maximizing authentic example sentence coverage without relying on AI-generated templates.

---

## Priority 1: Non-AI Sentence Backfills (Closing Remaining Gaps)

- [x] **JMdict sibling okurigana & variant matching (`k_ele` mapping)** *(Completed in v12)*
  - Match sentences across same-kanji okurigana siblings sharing a JMdict entry / `(skeleton + reading)` (e.g., `当り` ↔ `当たり`, `落し物` ↔ `落とし物`, `果して` ↔ `果たして`, `取締り` ↔ `取り締まり`, `賭` ↔ `賭け`).
  - Borrow existing `tatoebaPool` sentences from matched same-kanji siblings and scan `allRealSentences` (JMdict + OpenJLPT sentences) for okurigana siblings on `< 2` sentence words.
- [x] **Safe kana fallback expansion on `0`-sentence cards** *(Completed in v12 — reduced `0`-real gaps from `258` to `231`, raising coverage to `3,910 / 4,141` (`94.4%`) and `2+` real sentences to `3,454`, with `18,349` Tatoeba entries)*
  - Match pure-kana surfaces inside same-concept JMdict examples (`w.kanji` ↔ `w.kana`, including alternate-kanji siblings whose standard form uses kana/another kanji, e.g., `伯母さん` ↔ `おばさん`, `伯父さん` ↔ `おじさん`).
  - Search `allRealSentences` (JMdict + OpenJLPT) for `>= 3`-mora kana readings on remaining `0`-sentence words using strict particle/non-kana boundaries plus `uk` tag or English gloss overlap guard (including conjugated verb/adjective kana surfaces).
- [ ] **Extend Japanese Wikipedia sentence extraction to concrete nouns (`pos === 'n'`)**
  - Expand `PLACE_WIKI_PAGES` / fetcher logic in `scripts/ensureData.mjs` beyond place names to remaining `0`-real concrete nouns (e.g., `昆布`, `若布`, `襖`, `禅寺`, `短刀`, `手拭い`, `小文字`, `濠`) and run Pass 2 overlap across those newly fetched articles.
- [ ] **Import open parallel & public-domain JP–EN / Japanese corpora**
  - Evaluate **KFTT (Kyoto Free Translation Task)** / **WikiMatrix (JP–EN)** for aligned Japanese + English translations on cultural/historical nouns (`禅寺`, `短刀`, `襖`).
  - Evaluate **Aozora Bunko (青空文庫)** for public-domain literary examples covering late-WK and Bunpro N1 kanji (`濠`, `佚`, `勇む`, `清む`).
  - Evaluate concise Japanese Wikipedia lead definitions (`Xとは〜である`) or Wiktionary examples for standalone dictionary nouns.

---

## Priority 2: Site Quality & Polish

- [x] **Clean up empty `Nadeshiko` & `ImmersionKit` references**
  - Update `SentenceGapsPage`'s **"Under 5 per Source"** filter in `src/components/analytics/SentenceGapsPage.tsx` (currently checks empty `nadeshikoCount < 5 || immersionKitCount < 5`) to check real sentence targets (`< 5 real`).
  - Update `src/components/CreditsScreen.tsx` to accurately reflect active corpora (`10ten/JMdict`, `WaniKani`, `Bunpro`, `KanjiVG`, `Tatoeba`, `OpenJLPT`, `Japanese Wikipedia`).
- [x] **Require reveal before grading (`App.tsx`)**
  - Disable or guard **Incorrect** / **Correct** buttons and `1`/`2`/`←`/`→` grading shortcuts while `!isRevealed` so users cannot accidentally grade before checking their handwritten paper kanji.
- [x] **Add `New Sentence` rotation to Learning Mode (`App.tsx`)**
  - Show the `New Sentence` button during `view === 'learning'` (currently only shown in `review` and `cram`).
- [x] **Default `LearningSelectScreen` to `WK 1` (or earliest incomplete level)**
  - Change initial `selectedLevel` in `src/components/LearningSelectScreen.tsx` from `'n5'` to `1`.
- [x] **Responsive overflow guard for long Wikipedia sentences**
  - Constrain the vertical sentence pane in `src/App.tsx` with `max-w` + `overflow-x-auto` (`flex-row-reverse`) so up-to-79-character Wikipedia excerpts never squeeze the center kanji canvas on `1024px–1280px` displays.
- [x] **Clamp fallback stroke-number coordinates (`AnimatedKanjiWord.tsx`)**
  - Guard edge bounds when computing fallback `nums` from `wkKanji.st` (even though all `2,300` current vocab kanji are covered in `kanjivgStrokes.json`).

---

## Priority 3: Real-Paper Handwriting Features

- [ ] **Pre-reveal "Target Meaning" hint (`M` key)**
  - Optional toggle in the hidden card state showing the cleaned English word gloss (`activeSentence.gloss`) before reveal to disambiguate homophones (`こうこう`, `はし`, `あう`) without spoiling the kanji.
- [ ] **Paper-paced stroke controls (`AnimatedKanjiWord.tsx`)**
  - Add playback speed toggle (`0.5×` slow / `1×`), loop toggle, step-by-step scrubbing (`[` / `]` to step strokes forward/back), and a **Static Stroke Numbers** view while writing on paper.
- [ ] **Printable paper practice sheets (`@media print`)**
  - Export/print a Genkouyoushi-style grid worksheet (reusing crosshair guides) from **Missed Cards** in Summaries, selected cards in **Learning Select**, or **Sentence Gaps** for offline desk drills.
- [ ] **Radical breakdown & look-alike confusion warnings on reveal**
  - Surface visually similar kanji pairs (e.g., `未` vs `末`, `士` vs `土`, `待` vs `持`) below the revealed stroke boxes to help catch subtle stroke errors during self-grading.
- [ ] **Optional miss-reason tagging on `Incorrect`**
  - Distinguish *Forgot kanji*, *Stroke order / shape error*, and *Homophone mix-up* inside Review/Cram summaries.
