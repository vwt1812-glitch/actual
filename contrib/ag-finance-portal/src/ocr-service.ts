import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { mimeOf } from './store.ts';
import { extractLocal } from './workers.ts';

export function createOCRServer(
  options: { extract?: typeof extractLocal; timeoutMs?: number } = {},
) {
  const extract = options.extract || extractLocal;
  let active = false;
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/health' && req.method === 'GET') {
      res.end('{"status":"ok"}');
      return;
    }
    if (req.url !== '/extract' || req.method !== 'POST') {
      res.writeHead(404);
      res.end('{}');
      return;
    }
    if (active) {
      res.writeHead(429);
      res.end('{}');
      return;
    }
    active = true;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const disconnect = () => {
      if (!res.writableFinished) cancel();
    };
    const stopBody = () => {
      if (!req.complete) req.destroy();
    };
    const timer = setTimeout(cancel, options.timeoutMs ?? 105000);
    timer.unref();
    req.once('aborted', cancel);
    res.once('close', disconnect);
    controller.signal.addEventListener('abort', stopBody, { once: true });
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 10 * 1024 * 1024) throw new Error('Upload zu groß');
        chunks.push(chunk);
      }
      controller.signal.throwIfAborted();
      const buffer = Buffer.concat(chunks);
      const mime = mimeOf(buffer);
      if (req.headers['content-type'] !== mime) {
        throw new Error('Dateityp prüfen');
      }
      const text = await extract(buffer, mime, { signal: controller.signal });
      if (!res.destroyed) {
        res.end(JSON.stringify({ text: text.slice(0, 100000) }));
      }
    } catch {
      if (!res.destroyed) {
        res.writeHead(controller.signal.aborted ? 504 : 400);
        res.end('{"error":"Lokale Texterkennung fehlgeschlagen"}');
      }
    } finally {
      clearTimeout(timer);
      req.removeListener('aborted', cancel);
      res.removeListener('close', disconnect);
      controller.signal.removeEventListener('abort', stopBody);
      active = false;
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  return server;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  // Dedicated unprivileged container: no database, secrets, mounts or Internet.
  delete process.env.PORTAL_OCR_URL;
  process.env.PORTAL_ISOLATED_OCR = '1';
  createOCRServer().listen(5011, '0.0.0.0');
}
