import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { allocationPlan } from './allocations.ts';
import { bankFileService } from './bank-file-service.ts';
import type { Resolution } from './bank-file-service.ts';
import { bankAmount } from './bank-files.ts';
import { loadConfig } from './config.ts';
import { grantCalendarMonth } from './domain.ts';
import type { Assignment, Config, Fields } from './domain.ts';
import { receiptPublisher } from './receipt-api.ts';
import { annualReport, publicBudget, reportArchive } from './reporting.ts';
import { createStore } from './store.ts';
import type { Store } from './store.ts';
import { actualImporter, parseCSV, processOne } from './workers.ts';

export function portalServer(
  store: Store,
  config: Config,
  options: {
    origin: string;
    publicDir: string;
    secure: boolean;
    runImport?: () => Promise<void>;
    bankFiles?: ReturnType<typeof bankFileService>;
  },
) {
  const runImport = options.runImport || actualImporter(store, config),
    publish = receiptPublisher(store, config);
  const attempts = new Map<string, { count: number; until: number }>();
  const bankFiles = options.bankFiles || bankFileService(store, config);
  async function body(
    req: IncomingMessage,
    limit = 1024 * 1024,
  ): Promise<Buffer> {
    const buffers: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > limit) throw new Error('Anfrage zu groß');
      buffers.push(chunk);
    }
    return Buffer.concat(buffers);
  }
  function json(res: ServerResponse, data: unknown, status = 200) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
    });
    res.end(JSON.stringify(data));
  }
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    if (options.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }
    try {
      const url = new URL(req.url || '/', options.origin);
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') {
        json(res, { status: 'ok' });
        return;
      }
      if (path === '/api/public/budget' && req.method === 'GET') {
        if (!config.publicSummary) {
          json(res, { error: 'Nicht freigegeben' }, 404);
          return;
        }
        const year = Number(
          url.searchParams.get('year') ||
            grantCalendarMonth(new Date()).slice(0, 4),
        );
        if (req.headers.origin === config.publicSummary.origin) {
          res.setHeader(
            'Access-Control-Allow-Origin',
            config.publicSummary.origin,
          );
        }
        res.setHeader('Vary', 'Origin');
        json(res, publicBudget(store, config, year));
        return;
      }
      if (!path.startsWith('/api/')) {
        if (req.method !== 'GET') {
          json(res, { error: 'Nicht gefunden' }, 404);
          return;
        }
        const files: Record<string, [string, string]> = {
          '/': ['index.html', 'text/html; charset=utf-8'],
          '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
          '/style.css': ['style.css', 'text/css; charset=utf-8'],
        };
        const file = files[path];
        if (!file) {
          json(res, { error: 'Nicht gefunden' }, 404);
          return;
        }
        res.setHeader('Content-Type', file[1]);
        res.end(await readFile(join(options.publicDir, file[0])));
        return;
      }
      if (
        req.method !== 'GET' &&
        (req.headers.origin !== options.origin ||
          req.headers['x-portal-request'] !== '1')
      ) {
        json(res, { error: 'Anfrageherkunft prüfen' }, 403);
        return;
      }
      const token =
        req.headers.cookie
          ?.split(';')
          .map(s => s.trim())
          .find(s => s.startsWith('portal='))
          ?.slice(7) || '';
      if (path === '/api/login' && req.method === 'POST') {
        const key = req.socket.remoteAddress || 'local';
        const now = Date.now();
        for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
        const rate = attempts.get(key) || { count: 0, until: now + 15 * 60000 };
        if (rate.count >= 10 || attempts.size > 10000) {
          json(
            res,
            { error: 'Zu viele Anmeldungen. In 15 Minuten erneut versuchen.' },
            429,
          );
          return;
        }
        rate.count++;
        attempts.set(key, rate);
        const input = JSON.parse((await body(req, 4096)).toString());
        if (
          typeof input.name !== 'string' ||
          typeof input.password !== 'string' ||
          input.password.length > 256
        ) {
          throw new Error('Anmeldedaten prüfen');
        }
        const session = store.login(input.name, input.password);
        if (!session) {
          json(res, { error: 'Anmeldung fehlgeschlagen' }, 401);
          return;
        }
        attempts.delete(key);
        res.setHeader(
          'Set-Cookie',
          `portal=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${options.secure ? '; Secure' : ''}`,
        );
        json(res, { user: store.session(session) });
        return;
      }
      const actor = store.session(token);
      if (!actor) {
        json(res, { error: 'Bitte anmelden' }, 401);
        return;
      }
      if (path === '/api/logout' && req.method === 'POST') {
        store.logout(token);
        res.setHeader(
          'Set-Cookie',
          'portal=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/state' && req.method === 'GET') {
        json(res, { ...store.snapshot(), user: actor });
        return;
      }
      if (path === '/api/upload' && req.method === 'POST') {
        const name = decodeURIComponent(
          String(req.headers['x-receipt-name'] || ''),
        );
        const assignment = JSON.parse(
          String(req.headers['x-receipt-assignment'] || 'null'),
        ) as Assignment | null;
        if (!assignment?.costTag || !assignment.kind || !assignment.fund) {
          throw new Error(
            'Zuordnung: Vor dem Upload Positivlisten-Kategorie und Kostenträger wählen',
          );
        }
        assignment.responsible = actor.id;
        assignment.budgetYear ??= Number(
          grantCalendarMonth(new Date()).slice(0, 4),
        );
        json(
          res,
          store.upload(
            actor,
            name,
            await body(req, 10 * 1024 * 1024),
            assignment,
          ),
        );
        return;
      }
      if (path === '/api/document-corrections' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        if (!Array.isArray(input.items)) throw new Error('Stapel fehlt');
        store.correctDocuments(actor, input.action, input.items);
        json(res, { ok: true });
        return;
      }
      if (path === '/api/reextract' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        store.retryExtraction(actor, input.id, input.version);
        json(res, { ok: true });
        return;
      }
      if (path === '/api/transaction-receipts' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        if (!Array.isArray(input.items)) throw new Error('Stapel fehlt');
        store.linkBatch(
          actor,
          input.transactionId,
          input.expected,
          input.items,
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/accounts' && req.method === 'GET') {
        json(res, store.accounts(Number(url.searchParams.get('year'))));
        return;
      }
      if (path === '/api/year-report.zip' && req.method === 'GET') {
        const report = annualReport(
          store,
          config,
          Number(url.searchParams.get('year')),
        );
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="AG-Jahresbericht-${report.year}.zip"`,
        );
        Readable.from(reportArchive(store, report))
          .on('error', () => res.destroy())
          .pipe(res);
        return;
      }
      const download = path.match(/^\/api\/documents\/([\w-]+)\/download$/);
      if (download && req.method === 'GET') {
        const doc = store.get(download[1]);
        res.setHeader('Content-Type', doc.mime);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="receipt"; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
        );
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.end(store.blob(doc.id));
        return;
      }
      if (path === '/api/batch' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString()) as {
          items: {
            id: string;
            version: number;
            fields?: Fields;
            assignment?: Assignment;
          }[];
        };
        if (!Array.isArray(input.items)) throw new Error('Stapel fehlt');
        json(res, store.update(actor, input.items));
        return;
      }
      if (path === '/api/link' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        if (!Array.isArray(input.parts)) {
          throw new Error('Verknüpfungen fehlen');
        }
        store.link(actor, input.id, input.version, input.parts);
        json(res, { ok: true });
        return;
      }
      if (path === '/api/report' && req.method === 'GET') {
        const year = Number(url.searchParams.get('year'));
        if (!Number.isInteger(year) || year < 2020 || year > 2100) {
          throw new Error('Berichtsjahr prüfen');
        }
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="AG-Pruefliste-${year}.json"`,
        );
        json(res, {
          year,
          transactions: store.report(year),
          fundingCheck: store.fundingCheck(year),
          fundExpenses: store.fundExpenses(year),
          financing: store.financing(),
          unlinkedDocuments: store
            .documents()
            .filter(
              document =>
                !store.links().some(link => link.document === document.id) &&
                (!document.fields.date ||
                  document.fields.date.startsWith(`${year}-`)),
            ),
        });
        return;
      }
      if (actor.role !== 'admin') {
        json(res, { error: 'Adminrechte erforderlich' }, 403);
        return;
      }
      if (path === '/api/audit' && req.method === 'GET') {
        json(res, store.auditLog());
        return;
      }
      if (path === '/api/bank-opening-balance' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        if (typeof input.amount !== 'string') {
          throw new Error('Betrag: Bestätigten Anfangssaldo angeben');
        }
        json(
          res,
          store.setOpeningBalance(
            actor,
            bankAmount(input.amount),
            input.version,
            input.signature,
          ),
        );
        return;
      }
      if (path === '/api/repayments' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        if (!Array.isArray(input.parts)) {
          throw new Error('Zuordnung: Rückzahlungsanteile fehlen');
        }
        store.recordRepayment(
          actor,
          input.transactionId,
          input.expected,
          input.year,
          input.parts,
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/financial-rule' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        store.setFinancialRule(
          actor,
          input.transactionId,
          input.expected,
          input.version,
          input.rule || {},
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/bank-files' && req.method === 'GET') {
        json(res, bankFiles.history());
        return;
      }
      if (path === '/api/bank-files/upload' && req.method === 'POST') {
        const name = decodeURIComponent(
          String(req.headers['x-import-name'] || ''),
        );
        json(
          res,
          await bankFiles.upload(
            actor,
            name,
            await body(req, 10 * 1024 * 1024),
          ),
        );
        return;
      }
      if (path === '/api/bank-files/preview' && req.method === 'GET') {
        json(res, bankFiles.preview(url.searchParams.get('id') || ''));
        return;
      }
      if (path === '/api/bank-files/commit' && req.method === 'POST') {
        const input = JSON.parse(
          (await body(req, 3 * 1024 * 1024)).toString(),
        ) as {
          id: string;
          version: number;
          signature: string;
          resolutions: Resolution[];
        };
        json(
          res,
          await bankFiles.commit(
            actor,
            input.id,
            input.version,
            input.signature,
            input.resolutions,
          ),
        );
        return;
      }
      if (path === '/api/bank-files/retry' && req.method === 'POST') {
        json(res, await bankFiles.retry(actor));
        return;
      }
      if (path === '/api/bank-files/resolve' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString()) as {
          key: string;
          action: 'new' | 'existing';
          transactionId?: string;
        };
        json(
          res,
          await bankFiles.resolve(
            actor,
            input.key,
            input.action,
            input.transactionId,
          ),
        );
        return;
      }
      if (path === '/api/actual-plan' && req.method === 'GET') {
        const transaction = store.status(
          `actual-source:${url.searchParams.get('transactionId') || ''}`,
        );
        if (!transaction) {
          throw new Error('Umsatz muss zuerst aus Actual eingelesen werden');
        }
        json(res, allocationPlan(store, config, transaction));
        return;
      }
      if (path === '/api/import/csv' && req.method === 'POST') {
        store.importTransactions(
          actor.id,
          parseCSV((await body(req, 5 * 1024 * 1024)).toString('utf8')),
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/import/actual' && req.method === 'POST') {
        if (!config.actual) {
          throw new Error('Actual-Anbindung ist noch nicht eingerichtet');
        }
        await runImport();
        json(res, store.status('bank'));
        return;
      }
      if (path === '/api/publish' && req.method === 'POST') {
        const input = JSON.parse((await body(req)).toString());
        await publish(actor, input.id, input.version);
        json(res, { ok: true });
        return;
      }
      if (path === '/api/users' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        const target = store.users().find(u => u.id === input.id);
        if (!target) throw new Error('Konto nicht gefunden');
        if (
          !config.funds.some(f => f.key === input.defaultFund) ||
          !['admin', 'member'].includes(input.role)
        ) {
          throw new Error('Kontoeinstellung prüfen');
        }
        store.atomic(() => {
          if (
            target.role === 'admin' &&
            input.role !== 'admin' &&
            store.users().filter(u => u.role === 'admin').length < 2
          ) {
            throw new Error('Mindestens ein Admin muss bleiben');
          }
          store.db
            .prepare('UPDATE users SET role=?,fund=? WHERE id=?')
            .run(input.role, input.defaultFund, input.id);
          store.db.prepare('DELETE FROM sessions WHERE user=?').run(input.id);
          store.audit(actor.id, 'user.update', input.id, {
            role: input.role,
            defaultFund: input.defaultFund,
          });
        });
        json(res, { ok: true });
        return;
      }
      json(res, { error: 'Nicht gefunden' }, 404);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Anfrage fehlgeschlagen';
      const safe =
        /^(Ungültig|Nur |Datei|Beleg|Konflikt|Zuordnung|Umsatz|Teilbetr|Stapel|CSV|PDF|Import|Anmeld|Konto|Mindestens|Admin|Actual|Übertragung|Verknüpf|Cent|Betrag|Datum|Anfrage|Veröffentlicht|Finanz|Maximal)/.test(
          message,
        )
          ? message
          : 'Anfrage fehlgeschlagen. Eingaben prüfen oder Administrator informieren.';
      json(res, { error: safe }, message.startsWith('Konflikt') ? 409 : 400);
    }
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const config = loadConfig();
  const store = createStore(
    process.env.PORTAL_DB || 'data/portal.sqlite',
    config,
  );
  const origin = process.env.PORTAL_ORIGIN || 'http://127.0.0.1:5010';
  if (
    !origin.startsWith('https://') &&
    !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)
  ) {
    throw new Error('HTTPS erforderlich');
  }
  const runImport = actualImporter(store, config);
  const server = portalServer(store, config, {
    origin,
    secure: origin.startsWith('https://'),
    publicDir: resolve(process.env.PORTAL_PUBLIC_DIR || 'dist/public'),
    runImport,
  });
  let processing = false;
  const worker = setInterval(() => {
    if (!processing) {
      processing = true;
      void processOne(store)
        .catch(() =>
          console.error(
            'Belegverarbeitung unterbrochen; Datenbank und Speicher prüfen.',
          ),
        )
        .finally(() => {
          processing = false;
        });
    }
  }, 3000);
  const imports = setInterval(() => {
    void runImport().catch(() =>
      console.error('Importstatus konnte nicht gespeichert werden.'),
    );
  }, 6 * 3600000);
  server.listen(
    Number(process.env.PORTAL_PORT || 5010),
    process.env.PORTAL_HOST || '127.0.0.1',
    () => console.log(`AG-Finanzportal: ${origin}`),
  );
  function stop() {
    clearInterval(worker);
    clearInterval(imports);
    server.close(() => {
      store.db.close();
      process.exit(0);
    });
  }
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
