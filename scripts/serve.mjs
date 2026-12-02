import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const rawPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(ROOT, rawPath);

  try {
    const stat = await fs.stat(file).catch(() => null);
    if (!stat) {
      // 允许省略 .html 扩展名。
      const alt = await fs.stat(`${file}.html`).catch(() => null);
      if (alt?.isFile()) file = `${file}.html`;
    } else if (stat.isDirectory()) {
      file = path.join(file, 'index.html');
    }

    if (!file.startsWith(ROOT)) throw new Error('forbidden');

    const content = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
      'x-content-type-options': 'nosniff',
    });
    res.end(content);
    if (process.env.LOG !== '0') {
      console.log(`${res.statusCode} ${rawPath} ${Date.now() - started}ms`);
    }
  } catch {
    res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<meta charset="utf-8"><h1>404</h1><p>页面不存在。<a href="/">返回深圳生医工实习地图</a></p>');
  }
});

server.listen(PORT, HOST, async () => {
  const exists = await fs.stat(ROOT).catch(() => null);
  if (!exists) {
    console.error(`✗ 找不到 ${ROOT}，请先运行 npm run build`);
    process.exit(1);
  }
  console.log(`▸ 预览：http://${HOST}:${PORT}`);
});
