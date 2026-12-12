import { createServer } from 'node:http';

import { mimeOf } from './store.ts';
import { extractLocal } from './workers.ts';

// Dedicated unprivileged container: no database, credentials, mounts or Internet.
delete process.env.PORTAL_OCR_URL;
process.env.PORTAL_ISOLATED_OCR = '1';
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
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) throw new Error('Upload zu groß');
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    const mime = mimeOf(buffer);
    if (req.headers['content-type'] !== mime) {
      throw new Error('Dateityp prüfen');
    }
    const text = await extractLocal(buffer, mime);
    res.end(JSON.stringify({ text: text.slice(0, 100000) }));
  } catch {
    res.writeHead(400);
    res.end('{"error":"Lokale Texterkennung fehlgeschlagen"}');
  } finally {
    active = false;
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.listen(5011, '0.0.0.0');
