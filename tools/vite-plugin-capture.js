// Dev-only helper: lets tools/capture.html POST rendered poster images so they can be
// saved into public/img/posters/. Only active under `vite` (serve), never in the build.
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const ALLOWED = /^[a-z0-9-]+\.(webp|png|jpg)$/;

export function capturePlugin() {
  return {
    name: 'lab-capture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__capture', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
        const name = new URL(req.url, 'http://x').searchParams.get('name') || '';
        if (!ALLOWED.test(name)) { res.statusCode = 400; return res.end('bad name'); }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          const dir = resolve(server.config.root, 'public/img/posters');
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, name), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}
