import compression from 'compression';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './api/_app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = createApiApp();

  // Enable gzip/deflate compression for HTML, JS, CSS, JSON, and SVG on low-bandwidth connections
  app.use(compression({ threshold: 1024 }));

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/sw.js') || normalized.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (normalized.includes('/assets/aistudio/')) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=2592000');
          } else if (normalized.includes('/assets/')) {
            // Hashed Vite assets can be cached immutably for 1 year
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ...(hmrDisabled ? { hmr: false, ws: false } : {}),
      },
      appType: 'spa',
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-hmr-client-ws',
              enforce: 'post',
              transform(code, id) {
                const cleanId = id.replace(/[?#].*$/, '').replace(/\\/g, '/');
                if (cleanId.endsWith('/vite/dist/client/client.mjs')) {
                  return code.replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    'transport.send = async () => {}; transport.invoke = async () => {}; /* HMR disabled in AI Studio preview */'
                  );
                }
              },
            },
          ]
        : [],
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

startServer();
