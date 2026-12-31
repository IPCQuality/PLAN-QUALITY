import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEV_MANIFEST = {
  id: './',
  name: 'PLAN LIQUID 3',
  short_name: 'PLAN LIQUID',
  description: 'CQI Machine Planning and Shift Allocation System (Local Browser Storage PWA)',
  lang: 'id',
  theme_color: '#0f172a',
  background_color: '#0f172a',
  display: 'standalone',
  orientation: 'any',
  start_url: './',
  scope: './',
  prefer_related_applications: false,
  categories: ['productivity', 'business'],
  icons: [
    {
      src: './pwa/icons/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: './pwa/icons/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: './pwa/icons/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};

const UNREGISTER_DEV_SW_SCRIPT =
  "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',(e)=>{e.waitUntil((async()=>{try{const keys=await caches.keys();await Promise.all(keys.map((k)=>caches.delete(k)));}catch{}try{await self.clients.claim();}catch{}let clients=[];try{clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});}catch{}try{await self.registration.unregister();}catch{}await Promise.all(clients.map((c)=>{try{return c.navigate(c.url);}catch{return null;}}));})());});";

const DEV_REGISTER_SW_CLEANUP_SCRIPT =
  "(function(){try{if('serviceWorker'in navigator){navigator.serviceWorker.getRegistrations().then(function(regs){regs.forEach(function(r){r.unregister().catch(function(){});});}).catch(function(){});}if('caches'in window){caches.keys().then(function(keys){keys.forEach(function(k){caches.delete(k).catch(function(){});});}).catch(function(){});}}catch(e){}})();";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');

    // Serve valid manifest in dev preview without registering a stale Workbox dev SW
    app.get(['/manifest.webmanifest', '/pwa/manifest.json'], (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/manifest+json');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.json(DEV_MANIFEST);
    });

    // Self-unregister any stale SW cached by older browser sessions (dev mode only)
    app.get(
      ['/dev-sw.js', '/sw.js', '/dev-dist/sw.js', '/dev-dist/dev-sw.js'],
      (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Service-Worker-Allowed', '/');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.send(UNREGISTER_DEV_SW_SCRIPT);
      }
    );

    app.get(
      ['/registerSW.js', '/dev-dist/registerSW.js'],
      (_req: Request, res: Response) => {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.send(DEV_REGISTER_SW_CLEANUP_SCRIPT);
      }
    );

    app.get(['/workbox-*.js', '/dev-dist/workbox-*.js'], (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send('/* noop workbox stub in dev */');
    });

    app.use((req: Request, res: Response, next) => {
      if (req.path === '/' || req.path === '/index.html') {
        const origSetHeader = res.setHeader.bind(res);
        res.setHeader = ((name: string, value: number | string | readonly string[]) => {
          if (name.toLowerCase() === 'cache-control') {
            return origSetHeader(name, 'no-cache, no-store, must-revalidate');
          }
          return origSetHeader(name, value);
        }) as typeof res.setHeader;
        origSetHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        origSetHeader('Pragma', 'no-cache');
        origSetHeader('Expires', '0');
      }
      next();
    });

    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true, cors: true },
      appType: 'spa',
    });

    // HMR is disabled in this environment; prevent Vite's @vite/client from opening ws://...:24678
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(/await wsTransport\.connect\(handlers\);/g, 'return;')
          .replace(/wsTransport\.send\(data\);/g, 'return;')
          .replace(/async function waitForSuccessfulPing\([^)]*\)\s*\{/g, 'async function waitForSuccessfulPing(){return;');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest') || filePath.endsWith('manifest.json')) {
            res.setHeader('Content-Type', 'application/manifest+json');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (
            filePath.endsWith(`${path.sep}sw.js`) ||
            filePath.endsWith(`${path.sep}registerSW.js`)
          ) {
            res.setHeader('Content-Type', 'text/javascript');
            res.setHeader('Service-Worker-Allowed', '/');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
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
