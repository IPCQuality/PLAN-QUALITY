import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));

  // Health check endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // Read-only local history listing used strictly for first-login migration into Firebase Firestore
  app.get('/api/history/list', async (_req: Request, res: Response) => {
    try {
      const historyDir = path.join(__dirname, 'history');
      if (!fs.existsSync(historyDir)) {
        res.json({ success: true, files: [], items: [] });
        return;
      }
      const dirEntries = await fs.promises.readdir(historyDir);
      const files = dirEntries
        .filter((f) => f.endsWith('.json') && f !== 'manifest.json' && f !== 'learning_data.json')
        .sort((a, b) => b.localeCompare(a));

      const items = await Promise.all(
        files.map(async (file) => {
          try {
            const filePath = path.join(historyDir, file);
            const content = await fs.promises.readFile(filePath, 'utf8');
            const json = JSON.parse(content);
            const meta = json.meta || {};
            const match = file.match(/^planning-(\d{4}-\d{2}-\d{2})-shift(\d+)\.json$/);
            const date = meta.date || (match ? match[1] : '');
            const shift = meta.shift !== undefined ? Number(meta.shift) : match ? parseInt(match[2], 10) : 1;
            const planningArr = Array.isArray(json.planning) ? json.planning : [];
            const totalCqi = meta.total_cqi ?? planningArr.length;
            const totalMachines =
              meta.total_machines_running ??
              planningArr.reduce((acc: number, slot: { machines?: unknown[] }) => acc + (slot.machines?.length || 0), 0);
            const totalCore =
              meta.total_core ??
              planningArr.filter((s: { core?: unknown }) =>
                Array.isArray(s.core) ? s.core.length > 0 : Boolean(s.core && s.core !== '-')
              ).length;
            const totalNonCore =
              meta.total_non_core ??
              planningArr.reduce((acc: number, s: { non_core?: unknown[] }) => acc + (s.non_core?.length || 0), 0);
            const totalLongshift =
              meta.total_longshift ??
              planningArr.reduce((acc: number, s: { longshift?: unknown[] }) => acc + (s.longshift?.length || 0), 0);
            const special = json.special_assignments || {};

            return {
              fileName: file,
              date,
              shift,
              totalCqi,
              totalMachines,
              totalCore,
              totalNonCore,
              totalLongshift,
              specialAssignments: {
                qcPassedCount: Array.isArray(special.qc_passed) ? special.qc_passed.length : 0,
                milStd: special.mil_std || '',
                supportFg: special.support_fg || '',
              },
              generatedAt: meta.timestamp || meta.generated_at || null,
            };
          } catch {
            return {
              fileName: file,
              date: '',
              shift: 1,
              totalCqi: 0,
              totalMachines: 0,
              totalCore: 0,
              totalNonCore: 0,
              totalLongshift: 0,
              specialAssignments: { qcPassedCount: 0, milStd: '', supportFg: '' },
              generatedAt: null,
            };
          }
        })
      );

      res.json({ success: true, files, items });
    } catch (err) {
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : 'Unknown error' });
    }
  });

  // Static mounts for immutable data JSONs, seed history files, and PWA assets
  app.use('/data', express.static(path.join(__dirname, 'data')));
  app.use('/history', express.static(path.join(__dirname, 'history')));
  app.use(
    '/pwa',
    express.static(path.join(__dirname, 'pwa'), {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js')) {
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );

  app.get('/favicon.svg', (_req: Request, res: Response) => {
    res.sendFile(path.join(__dirname, 'favicon.svg'));
  });

  app.get('/manifest.json', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.sendFile(path.join(__dirname, 'pwa', 'manifest.json'));
  });

  app.get('/sw.js', (_req: Request, res: Response) => {
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(__dirname, 'pwa', 'sw.js'));
  });

  app.get('/apple-touch-icon.png', (_req: Request, res: Response) => {
    res.sendFile(path.join(__dirname, 'pwa', 'icons', 'apple-touch-icon.png'));
  });

  app.get(['/pwa-192x192.png', '/pwa-512x512.png', '/pwa-maskable-512x512.png'], (req: Request, res: Response) => {
    const iconName = path.basename(req.path);
    res.sendFile(path.join(__dirname, 'pwa', 'icons', iconName));
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      const ext = path.extname(req.path);
      if (ext && ext !== '.html' && ext !== '.htm') {
        res.status(404).send('Not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
