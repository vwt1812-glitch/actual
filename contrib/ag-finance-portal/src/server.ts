import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { allocationPlan } from './allocations.ts';
import { authentication, clientAddress } from './auth.ts';
import type { ResetMail } from './auth.ts';
import { bankFileService } from './bank-file-service.ts';
import type { Resolution } from './bank-file-service.ts';
import { bankAmount } from './bank-files.ts';
import { loadConfig } from './config.ts';
import { grantCalendarMonth } from './domain.ts';
import type { Assignment, Config, Fields } from './domain.ts';
import { normalizeEmail } from './email.ts';
import { legacyWorkerPaths, retiredWorkerScript } from './legacy-worker.ts';
import { resetMailer } from './mail.ts';
import { officeCalendar } from './office-calendar.ts';
import { publicBudgetCache } from './public-budget.ts';
import { receiptPublisher } from './receipt-api.ts';
import { annualReport, reportArchive } from './reporting.ts';
import { resourceLimits } from './resource-limits.ts';
import type { SecurityAlert } from './security-events.ts';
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
    sendReset?: ResetMail;
    trustedProxy?: string[];
    runImport?: () => Promise<void>;
    bankFiles?: ReturnType<typeof bankFileService>;
    onSecurityAlert?: (alert: SecurityAlert) => void;
  },
) {
  const runImport = options.runImport || actualImporter(store, config),
    publish = receiptPublisher(store, config);
  const auth = authentication(store, {
    origin: options.origin,
    sendReset: options.sendReset,
    onSecurityAlert: options.onSecurityAlert,
  });
  const resources = resourceLimits(auth.rate, auth.security.record);
  const cookieName = options.secure ? '__Host-portal' : 'portal';
  const bankFiles = options.bankFiles || bankFileService(store, config);
  const office = officeCalendar(store, undefined, config);
  const budget = publicBudgetCache(store, config);
  function calendarManagers(id: string): string[] {
    return config.calendarCoManagers?.find(group => group.includes(id)) || [id];
  }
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
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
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
      if (req.method === 'GET' && legacyWorkerPaths.includes(path)) {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Service-Worker-Allowed', '/');
        res.end(retiredWorkerScript);
        return;
      }
      if (req.method === 'GET' && path === '/health') {
        json(res, { status: 'ok' });
        return;
      }
      if (req.method === 'GET' && path === '/api/auth-options') {
        json(res, { mailResetEnabled: auth.mailEnabled });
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
        json(res, budget(year));
        return;
      }
      if (!path.startsWith('/api/')) {
        if (req.method !== 'GET') {
          json(res, { error: 'Nicht gefunden' }, 404);
          return;
        }
        const files: Record<string, [string, string]> = {
          '/': ['index.html', 'text/html; charset=utf-8'],
          '/account/portal-update': ['index.html', 'text/html; charset=utf-8'],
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
          .find(s => s.startsWith(`${cookieName}=`))
          ?.slice(cookieName.length + 1) || '';
      if (path === '/api/password-reset/request' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        if (typeof input.name !== 'string' || input.name.length > 80) {
          throw new Error('Anmeldedaten prüfen');
        }
        await auth.requestReset(
          input.name,
          clientAddress(req, options.trustedProxy),
        );
        await new Promise(resolve => setTimeout(resolve, 200));
        json(res, {
          ok: true,
          message:
            'Falls das Konto mit einer Mailadresse eingerichtet ist, erhältst du eine Nachricht mit den nächsten Schritten.',
        });
        return;
      }
      if (path === '/api/password-reset/confirm' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        if (
          typeof input.token !== 'string' ||
          typeof input.password !== 'string'
        ) {
          throw new Error('Passwort-Link prüfen');
        }
        await auth.finishReset(
          input.token,
          input.password,
          clientAddress(req, options.trustedProxy),
        );
        res.setHeader(
          'Set-Cookie',
          `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${options.secure ? '; Secure' : ''}`,
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/login' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        if (
          typeof input.name !== 'string' ||
          input.name.length > 80 ||
          typeof input.password !== 'string' ||
          input.password.length > 256
        ) {
          throw new Error('Anmeldedaten prüfen');
        }
        const session = await auth.login(
          input.name,
          input.password,
          clientAddress(req, options.trustedProxy),
        );
        if (!session) {
          json(res, { error: 'Anmeldung fehlgeschlagen' }, 401);
          return;
        }
        res.setHeader(
          'Set-Cookie',
          `${cookieName}=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${options.secure ? '; Secure' : ''}`,
        );
        json(res, { user: store.session(session) });
        return;
      }
      const actor = store.session(token);
      if (!actor) {
        json(res, { error: 'Bitte anmelden' }, 401);
        return;
      }
      // Deny by default before any financial route or snapshot is evaluated.
      if (
        actor.role === 'calendar' &&
        ![
          'GET /api/state',
          'GET /api/account',
          'POST /api/logout',
          'POST /api/password/change',
          'GET /api/office',
          'POST /api/office/reserve',
          'POST /api/office/cancel',
          'POST /api/office/update',
        ].includes(`${req.method} ${path}`)
      ) {
        json(
          res,
          {
            error:
              'Dieser Zugang ist ausschließlich für den Bürokalender freigeschaltet.',
          },
          403,
        );
        return;
      }
      if (path === '/api/logout' && req.method === 'POST') {
        store.logout(token);
        res.setHeader(
          'Set-Cookie',
          `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${options.secure ? '; Secure' : ''}`,
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/state' && req.method === 'GET') {
        if (auth.needsPasswordChange(actor.id)) {
          json(res, { user: { ...actor, mustChangePassword: true } });
          return;
        }
        json(
          res,
          actor.role === 'calendar'
            ? { user: actor }
            : { ...store.snapshot(), user: actor },
        );
        return;
      }
      if (path === '/api/password/change' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        if (
          typeof input.currentPassword !== 'string' ||
          input.currentPassword.length > 256 ||
          typeof input.password !== 'string'
        ) {
          throw new Error('Passwort prüfen');
        }
        await auth.changePassword(actor, input.currentPassword, input.password);
        res.setHeader(
          'Set-Cookie',
          `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${options.secure ? '; Secure' : ''}`,
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/account' && req.method === 'GET') {
        const row = store.db
          .prepare('SELECT email FROM users WHERE id=?')
          .get(actor.id);
        const email = normalizeEmail(row?.email) || '';
        json(res, {
          name: actor.name,
          emailHint: email
            ? `${email.slice(0, 2)}…@${email.split('@')[1]}`
            : '',
          mailResetEnabled: auth.mailEnabled && !!email,
        });
        return;
      }
      if (auth.needsPasswordChange(actor.id)) {
        json(res, { error: 'Passwort bitte zuerst ändern' }, 403);
        return;
      }
      if (!resources.begin(actor.id, req, res, path)) return;
      if (path === '/api/office' && req.method === 'GET') {
        json(res, {
          bookings: office.list(
            url.searchParams.get('from') || '',
            url.searchParams.get('to') || '',
            actor,
          ),
          timeZone: 'Europe/Berlin',
        });
        return;
      }
      if (path === '/api/overpayment-refunds' && req.method === 'POST') {
        json(
          res,
          store.recordOverpaymentRefund(
            actor,
            JSON.parse((await body(req, 16384)).toString()),
          ),
        );
        return;
      }
      if (path === '/api/overpayment-refunds/remove' && req.method === 'POST') {
        store.removeOverpaymentRefund(
          actor,
          JSON.parse((await body(req, 4096)).toString()),
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/deposit-refunds' && req.method === 'POST') {
        json(
          res,
          store.recordDepositRefund(
            actor,
            JSON.parse((await body(req, 16384)).toString()),
          ),
        );
        return;
      }
      if (path === '/api/deposit-refunds/remove' && req.method === 'POST') {
        store.removeDepositRefund(
          actor,
          JSON.parse((await body(req, 4096)).toString()),
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/expense-bases' && req.method === 'POST') {
        json(
          res,
          store.addExpenseBasis(
            actor,
            JSON.parse((await body(req, 4096)).toString()),
          ),
        );
        return;
      }
      if (path === '/api/pending-expenses' && req.method === 'POST') {
        if (actor.role !== 'admin') {
          json(res, { error: 'Adminrechte erforderlich' }, 403);
          return;
        }
        json(
          res,
          store.assignPendingExpense(
            actor,
            JSON.parse((await body(req, 4096)).toString()),
          ),
        );
        return;
      }
      if (path === '/api/direct-expenses' && req.method === 'POST') {
        json(
          res,
          store.assignDirectExpense(
            actor,
            JSON.parse((await body(req, 4096)).toString()),
          ),
        );
        return;
      }
      if (path === '/api/direct-expenses/remove' && req.method === 'POST') {
        store.removeDirectExpense(
          actor,
          JSON.parse((await body(req, 4096)).toString()),
        );
        json(res, { ok: true });
        return;
      }
      if (path === '/api/office/reserve' && req.method === 'POST') {
        json(res, {
          booking: office.reserve(
            actor,
            JSON.parse((await body(req, 4096)).toString()),
          ),
        });
        return;
      }
      if (path === '/api/office/update' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        json(res, {
          booking: office.update(actor, input.id, input.version, input),
        });
        return;
      }
      if (path === '/api/office/cancel' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        office.cancel(actor, input.id, input.version);
        json(res, { ok: true });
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
        const archive = Readable.from(reportArchive(store, report));
        const stop = () => archive.destroy();
        res.once('close', stop);
        archive.once('close', () => res.removeListener('close', stop));
        archive.on('error', () => res.destroy()).pipe(res);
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
      if (path === '/api/calendar-users' && req.method === 'GET') {
        const managers = calendarManagers(actor.id);
        json(
          res,
          store.db
            .prepare(
              actor.role === 'admin'
                ? "SELECT id,name,enabled FROM users WHERE role='calendar' ORDER BY name,id"
                : `SELECT u.id,u.name,u.enabled FROM users u JOIN calendar_user_managers m ON m.user=u.id WHERE u.role='calendar' AND m.manager IN (${managers.map(() => '?').join(',')}) ORDER BY u.name,u.id`,
            )
            .all(...(actor.role === 'admin' ? [] : managers))
            .map(row => ({
              id: String(row.id),
              name: String(row.name),
              enabled: !!row.enabled,
            })),
        );
        return;
      }
      if (path === '/api/calendar-users' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        const optionalEmail = input.email === undefined || input.email === '';
        const email = optionalEmail ? '' : normalizeEmail(input.email);
        if (
          !name ||
          name.length > 80 ||
          [...name].some(c => c.charCodeAt(0) < 32) ||
          email === null
        ) {
          throw new Error('Kontodaten prüfen');
        }
        if (!auth.rate(`calendar-create:${actor.id}`, 6, 3600000)) {
          throw new Error('Kontoanlage zu oft; bitte später erneut versuchen');
        }
        const password = randomBytes(24).toString('base64url');
        const hash = await auth.hashPassword(password);
        if (!['admin', 'member'].includes(store.session(token)?.role || '')) {
          json(
            res,
            { error: 'Kontorechte zur Mitarbeiterverwaltung erforderlich' },
            403,
          );
          return;
        }
        const id = store.atomic(() => {
          if (!['admin', 'member'].includes(store.session(token)?.role || '')) {
            throw new Error(
              'Kontorechte zur Mitarbeiterverwaltung erforderlich',
            );
          }
          if (store.db.prepare('SELECT id FROM users WHERE name=?').get(name)) {
            throw new Error('Konto: Benutzername ist bereits vergeben');
          }
          const created = store.addUserHash(
            name,
            'calendar',
            '',
            hash,
            actor.id,
          );
          store.db
            .prepare(
              'UPDATE users SET email=?,must_change_password=1 WHERE id=?',
            )
            .run(email, created);
          store.db
            .prepare(
              'INSERT INTO calendar_user_managers(user,manager) VALUES(?,?)',
            )
            .run(created, actor.id);
          return created;
        });
        // Only this response contains the start password; never store or audit it.
        json(res, { id, name, startPassword: password }, 201);
        return;
      }
      if (path === '/api/calendar-users/enabled' && req.method === 'POST') {
        const input = JSON.parse((await body(req, 4096)).toString());
        if (
          typeof input.id !== 'string' ||
          typeof input.enabled !== 'boolean' ||
          typeof input.expectedEnabled !== 'boolean'
        ) {
          throw new Error('Kontoeinstellung prüfen');
        }
        const current = store.session(token);
        const managers = current ? calendarManagers(current.id) : [];
        const canManage =
          current?.role === 'admin' ||
          (current?.role === 'member' &&
            !!store.db
              .prepare(
                `SELECT user FROM calendar_user_managers WHERE user=? AND manager IN (${managers.map(() => '?').join(',')})`,
              )
              .get(input.id, ...managers));
        if (!canManage) {
          json(
            res,
            {
              error:
                'Dieser Mitarbeiterzugang wird von einem anderen Konto verwaltet.',
            },
            403,
          );
          return;
        }
        store.atomic(() => {
          const target = store.db
            .prepare("SELECT enabled FROM users WHERE id=? AND role='calendar'")
            .get(input.id);
          if (!target || !!target.enabled !== input.expectedEnabled) {
            throw new Error('Konflikt: Mitarbeiterkonto neu laden');
          }
          if (input.enabled && !target.enabled && store.users().length >= 20) {
            throw new Error('Maximal zwanzig aktive Konten');
          }
          store.db
            .prepare('UPDATE users SET enabled=? WHERE id=?')
            .run(Number(input.enabled), input.id);
          store.db.prepare('DELETE FROM sessions WHERE user=?').run(input.id);
          store.db
            .prepare('DELETE FROM password_resets WHERE user=?')
            .run(input.id);
          store.audit(actor.id, 'user.calendar-enabled', input.id, {
            enabled: input.enabled,
          });
        });
        json(res, { ok: true });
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
      if (path === '/api/security-events' && req.method === 'GET') {
        json(res, { events: auth.security.list() });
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
          (input.role !== 'calendar' &&
            !config.funds.some(f => f.key === input.defaultFund)) ||
          !['admin', 'member', 'calendar'].includes(input.role)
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
            .run(
              input.role,
              input.role === 'calendar' ? '' : input.defaultFund,
              input.id,
            );
          store.db.prepare('DELETE FROM sessions WHERE user=?').run(input.id);
          store.audit(actor.id, 'user.update', input.id, {
            role: input.role,
            defaultFund: input.role === 'calendar' ? '' : input.defaultFund,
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
        /^(Passwort|Ungültig|Nur |Datei|Beleg|Konflikt|Zuordnung|Umsatz|Teilbetr|Stapel|CSV|PDF|Import|Anmeld|Konto|Mindestens|Admin|Actual|Übertragung|Verknüpf|Cent|Betrag|Datum|Anfrage|Veröffentlicht|Finanz|Maximal)/.test(
          message,
        )
          ? message
          : 'Anfrage fehlgeschlagen. Eingaben prüfen oder Administrator informieren.';
      json(
        res,
        { error: safe },
        message.startsWith('Konflikt')
          ? 409
          : /zu oft|ausgelastet/.test(message)
            ? 429
            : 400,
      );
    }
  });
  server.headersTimeout = 10000;
  server.requestTimeout = 30000;
  server.keepAliveTimeout = 5000;
  server.maxRequestsPerSocket = 100;
  return server;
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
    sendReset: resetMailer()?.send,
    trustedProxy: (process.env.PORTAL_TRUSTED_PROXIES || '')
      .split(',')
      .filter(Boolean),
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
