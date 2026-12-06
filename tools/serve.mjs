import http from 'node:http';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);
const require = createRequire(import.meta.url);
const { createMatchmakerHandler, createMemoryStore } = require('../api/matchmake.js');
const matchmakeHandler = createMatchmakerHandler({ store: createMemoryStore() });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
};

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = new URL(req.url, `http://127.0.0.1:${PORT}`).pathname;
    if (urlPath === '/api/matchmake') {
      await matchmakeHandler(req, res);
      return;
    }
    let relPath = decodeURIComponent(urlPath);
    if (relPath === '/') relPath = '/index.html';
    const absPath = path.resolve(ROOT, '.' + relPath);
    if (!absPath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const stat = await fs.stat(absPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(absPath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const baseHeaders = {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
      if (!match) {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${stat.size}`,
        });
        res.end();
        return;
      }

      const rawStart = match[1];
      const rawEnd = match[2];
      let start = 0;
      let end = stat.size - 1;

      if (rawStart === '' && rawEnd !== '') {
        const suffixLen = Number(rawEnd);
        if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
          res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${stat.size}` });
          res.end();
          return;
        }
        start = Math.max(0, stat.size - suffixLen);
        end = stat.size - 1;
      } else {
        start = rawStart === '' ? 0 : Number(rawStart);
        end = rawEnd === '' ? stat.size - 1 : Number(rawEnd);
      }

      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        start >= stat.size ||
        end < start
      ) {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${stat.size}`,
        });
        res.end();
        return;
      }

      end = Math.min(end, stat.size - 1);
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': String(chunkSize),
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      createReadStream(absPath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': String(stat.size),
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(absPath).pipe(res);
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Malfuture server running at http://127.0.0.1:${PORT}/`);
});
