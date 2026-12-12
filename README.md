# Kotonoha Flashcards

A desktop-focused Japanese kanji writing flashcard application built with React, TypeScript, Vite, and Tailwind CSS. Practice writing kanji from memory by recognizing target readings inside vertical Japanese sentences, complete with animated KanjiVG stroke order, Tatoeba example sentences, WaniKani/Bunpro level organization, and timestamp-based spaced repetition (SRS).

No API keys, `.env` secrets, or external database are required to run this app locally. All kanji, vocabulary, stroke order, and sample sentence datasets are bundled in `src/data/`, and progress is saved locally in your browser's `localStorage` (with JSON import/export for backups).

---

## Prerequisites

- **Node.js** `v20` or newer (includes `npm`) — download from [nodejs.org](https://nodejs.org/)
  - Optional: **Bun** (`bun install` / `bun run dev`) is also supported (`bun.lock` is included).

Verify Node.js is installed:

```bash
node -v
npm -v
```

---

## Running Locally

1. **Open a terminal** in the project root directory (where `package.json` is located):

   ```bash
   cd path/to/kotonoha-flashcards
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Start the local development server:**

   ```bash
   npm run dev
   ```

4. **Open the app in your browser:**

   Visit [http://localhost:3000](http://localhost:3000)

> **Tip:** Browser `localStorage` is tied to the exact URL origin. Always use `http://localhost:3000` (rather than switching between `localhost` and `127.0.0.1`) so your review timestamps stay intact, or use **Export Save Data** / **Import Save Data** in the menu to back up and transfer progress.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Vite dev server on port `3000` with hot module reloading |
| `npm run build` | Builds the production static site into `dist/` |
| `npm run preview` | Serves the `dist/` production build locally for verification |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |

---

## Save Data, Starter Queue & SRS

- **Starter Review Queue**: On your first visit, a 10-card starter review queue is seeded so you can test multi-kanji stroke animations, dotted sentence spoilers, and SRS grading immediately. To start completely fresh, open the hamburger menu (`≡`) and click **Reset Progress**.
- **Learning Flow**: Choose kanji readings in **Learning Select** (organized by WaniKani Levels 1–60 using vocabulary shared by WaniKani and Bunpro) and complete them in **Learning Mode**. Graduated cards follow the SRS schedule from their completion timestamp (`Beginner 1` 4h → `Beginner 2` 8h → `Beginner 3` 1d → `Beginner 4` 2d → `Intermediate 1` 1w → `Intermediate 2` 2w → `Expert` 4w → `Mastered`).
- **Cram Mode**: Open **Menu → Cram Mode** (or click **Cram** from the selection screen) to pick any cards and drill them like a review queue without changing any SRS levels or timers.
- **JSON Backup (Import / Export)**: Open the hamburger menu (`≡`) and use **Export Save Data** to download a `.json` backup of your SRS records, queued learning cards, and display preferences, or **Import Save Data** to load a `.json` save file or pasted JSON.

---

## Keyboard Shortcuts

- `Space` / `Enter` (or click the sentence): Reveal or hide the answer
- `1` / `←`: Mark **Incorrect**
- `2` / `→`: Mark **Correct**
- `F`: Toggle sentence furigana
- `P`: Replay kanji stroke animation (when revealed)

---

## Data Credits

- **10ten Japanese Reader (`jpdict-idb`)** / **JMdict & KANJIDIC2 (EDRDG)** — dictionary tags and reading metadata
- **WaniKani** — kanji and vocabulary level attribution (Levels 1–60)
- **Bunpro** — vocabulary coverage intersection
- **KanjiVG** — SVG stroke paths and stroke-order numbers
- **Tatoeba** — Japanese sample sentences, furigana transcriptions, and English translations
