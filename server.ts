import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ensureDatasets } from './scripts/ensureData.mjs';
import {
  readFullState,
  resetAllDatabaseState,
  writeImportedState,
  writePreferences,
  writeSessionPayload,
} from './server/db.ts';

async function startServer(): Promise<void> {
  await ensureDatasets();
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  // Ensure SQLite database and schema are initialized on startup
  readFullState();

  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/state', (_req, res) => {
    try {
      const state = readFullState();
      res.json(state);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load database state.',
      });
    }
  });

  app.put('/api/session', (req, res) => {
    try {
      const saved = writeSessionPayload(req.body);
      res.json(saved);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save session.';
      res.status(400).json({ error: message });
    }
  });

  app.put('/api/preferences', (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ error: 'Preferences payload must be a JSON object.' });
        return;
      }
      const saved = writePreferences(req.body);
      res.json(saved);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save preferences.',
      });
    }
  });

  app.post('/api/import', (req, res) => {
    try {
      const nextState = writeImportedState(req.body);
      res.json(nextState);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to import data.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/reset', (_req, res) => {
    try {
      const resetState = resetAllDatabaseState();
      res.json(resetState);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reset database.',
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
