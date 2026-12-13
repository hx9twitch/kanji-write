To transition the application from browser localStorage to a persistent database while maintaining the seamless single-user workflow (npm run dev), here is a comprehensive architectural proposal and implementation guide.

1. Database & Architecture Choices
Solution	Engine	Setup / Process	Persistence & Portability
Option A (Recommended): Vite Middleware + SQLite	SQLite (better-sqlite3 or node:sqlite)	Single command (npm run dev): Vite dev server handles both UI and /api endpoints via configureServer in vite.config.ts.	Stored in a local .db file (e.g., kanji.db). Easily backed up, inspectable with VS Code SQLite extensions or DB Browser.
Option B: Express Server + Vite Proxy	SQLite (better-sqlite3 or node:sqlite)	Requires running two processes (e.g. npm run dev running concurrently "tsx watch server/index.ts" "vite"), with Vite proxying /api to port 3001.	Identical persistence to Option A, but requires managing two ports and process orchestration.
Option C: In-browser IndexedDB / Dexie.js	IndexedDB	Single process, no backend changes.	Still confined to browser sandbox (wiped on clearing browser site data/history).
Recommendation: Option A. Because package.json already includes express and @types/express, we can mount an Express router or lightweight handler directly inside Vite's dev server middleware (configureServer). Running npm run dev stays a single command, runs on one port (3000), and writes directly to a local SQLite file on disk.

2. Proposed SQLite Schema
A local SQLite database (e.g. kanji.db) would store user settings, SRS cards, and study queues:


3. API Endpoints
A minimal REST API mounted at /api handles all reads and updates:

Endpoint	Method	Purpose
GET /api/session	GET	Returns full session payload (srsById, learningQueue, cramQueue, preferences, activeReviewId).
PUT /api/preferences	PUT	Updates showFurigana, showStrokeNumbers, highlightTargetYellow.
PUT /api/srs/:cardId	PUT	Records review outcome (stage progression, next review time, counters).
POST /api/learning-queue	POST	Sets or updates active learning queue after selection in LearningSelectScreen.tsx.
POST /api/cram-queue	POST	Sets or clears cramming queue.
POST /api/reset	POST	Resets all progress back to factory state.
POST /api/import	POST	Replaces or hydrates database from a JSON backup file (supporting existing saveData.ts format).
4. Implementation Details
Step 1: Database Initialization & Manager (server/db.ts)
Using Node's built-in node:sqlite (available in Node 22+, matching @types/node ^22.14.0 in package.json) or better-sqlite3:


Step 2: Vite Dev Server Middleware Plugin (server/viteDbPlugin.ts)
Instead of running a separate backend process, register a Vite plugin in vite.config.ts:


Add dbServerPlugin() into the plugins array of vite.config.ts. When you run npm run dev, your database API is live alongside Vite.

Step 3: Seamless Client Migration in src/App.tsx
In App.tsx:

Initial Load: Replace synchronous loadSession() and loadPreferences() from localStorage with a useEffect fetch to GET /api/session.
Auto-Migration of Existing Data: If the server returns empty SRS records, check whether localStorage.getItem('kotonoha_wk_srs_v9') has existing user data. If found, automatically POST it to /api/import and clean up localStorage.
Card Updates: Replace localStorage.setItem effects with async calls to the API when cards are reviewed or queues change.
Next Steps
If you would like to proceed with implementing this SQLite-based setup:

Confirm if you prefer node:sqlite (built-in with Node 22, zero extra dependencies) or better-sqlite3.
Switch to an Edit / Code Agent to have the database service, API routes, Vite middleware plugin, and App.tsx integration files created and wired up.