import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { withActual } from './api-session.ts';
import { extractFields, validateFields } from './domain.ts';
import type { Config, Transaction } from './domain.ts';
import { executeOCR } from './ocr-process.ts';
import { jpegPhotoPDF } from './photo-ocr.ts';
import type { Store } from './store.ts';
export async function extractLocal(
  data: Buffer,
  mime: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string> {
  const signal = AbortSignal.any([
    AbortSignal.timeout(options.timeoutMs ?? 105000),
    ...(options.signal ? [options.signal] : []),
  ]);
  signal.throwIfAborted();
  if (process.env.PORTAL_OCR_URL) {
    const response = await fetch(`${process.env.PORTAL_OCR_URL}/extract`, {
      method: 'POST',
      headers: { 'Content-Type': mime },
      body: new Uint8Array(data),
      signal,
    });
    if (!response.ok) {
      throw new Error(
        'Lokale Texterkennung ist ausgelastet oder fehlgeschlagen; später erneut prüfen',
      );
    }
    const result = (await response.json()) as { text?: unknown };
    if (typeof result.text !== 'string' || result.text.length > 100000) {
      throw new Error('Ungültige Texterkennung');
    }
    return result.text;
  }
  const directory = await mkdtemp(join(tmpdir(), 'ag-ocr-'));
  const source = join(
    directory,
    mime === 'application/pdf'
      ? 'input.pdf'
      : mime === 'image/png'
        ? 'input.png'
        : 'input.jpg',
  );
  try {
    await writeFile(source, data, { mode: 0o600 });
    if (mime === 'application/pdf') {
      const info = await executeOCR('pdfinfo', [source], signal);
      const pages = Number(info.stdout.match(/Pages:\s*(\d+)/)?.[1]);
      if (!pages || pages > 20) {
        throw new Error(
          'PDF hat mehr als 20 Seiten oder ist nicht lesbar; manuell prüfen',
        );
      }
      const text = await executeOCR(
        'pdftotext',
        ['-layout', source, '-'],
        signal,
      );
      if (text.stdout.trim().length > 50) return text.stdout;
      // Cairo avoids the Splash rendering backend affected by CVE-2026-93653.
      await executeOCR(
        'pdftocairo',
        ['-scale-to', '2000', '-png', source, join(directory, 'page')],
        signal,
      );
      const files = (await readdir(directory))
        .filter(f => /^page-\d+\.png$/.test(f))
        .sort();
      const results: string[] = [];
      for (const file of files) {
        results.push(
          (
            await executeOCR(
              'tesseract',
              [join(directory, file), 'stdout', '-l', 'deu+eng'],
              signal,
            )
          ).stdout,
        );
      }
      return results.join('\f');
    }
    let image = source;
    if (mime === 'image/jpeg') {
      const wrapped = join(directory, 'oriented.pdf');
      await writeFile(wrapped, jpegPhotoPDF(data), { mode: 0o600 });
      await executeOCR(
        'pdftocairo',
        [
          '-singlefile',
          '-scale-to',
          '2800',
          '-png',
          wrapped,
          join(directory, 'oriented'),
        ],
        signal,
      );
      image = join(directory, 'oriented.png');
    }
    const first = (
      await executeOCR(
        'tesseract',
        [
          image,
          'stdout',
          '-l',
          'deu+eng',
          '--psm',
          '3',
          '-c',
          'preserve_interword_spaces=1',
        ],
        signal,
      )
    ).stdout.slice(0, 100000);
    if (extractFields(first).amountCents) return first;
    const fallback = (
      await executeOCR(
        'tesseract',
        [
          image,
          'stdout',
          '-l',
          'deu+eng',
          '--psm',
          '6',
          '-c',
          'preserve_interword_spaces=1',
          '-c',
          'thresholding_method=2',
        ],
        signal,
      )
    ).stdout.slice(0, 100000);
    return extractFields(fallback).amountCents ||
      fallback.trim().length > first.trim().length
      ? fallback
      : first;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
export async function processOne(store: Store, extract = extractLocal) {
  const document = store.claimJob();
  if (!document) return false;
  let text = '';
  try {
    text = await extract(store.blob(document.id), document.mime);
    store.finishJob(document.id, text, validateFields(extractFields(text)));
  } catch (error) {
    store.finishJob(
      document.id,
      text,
      {},
      error instanceof Error && error.message.startsWith('Beleg:')
        ? error.message
        : 'Lokale Texterkennung fehlgeschlagen. Werkzeuge und Datei prüfen; Felder können manuell erfasst werden.',
    );
  }
  return true;
}
// Serialize API operations: the Actual API maintains one global budget context.
export function actualImporter(store: Store, config: Config) {
  let busy = false;
  return async function run() {
    if (busy || !config.actual) return;
    busy = true;
    const settings = config.actual;
    const previous = store.status('bank') || {};
    store.status('bank', {
      ...previous,
      running: true,
      attemptedAt: new Date().toISOString(),
    });
    try {
      await withActual(config, async api => {
        // This only requests the existing provider's transaction sync, never payments.
        if (settings.bankSync && process.env.PORTAL_ENABLE_BANK_SYNC === '1') {
          await api.runBankSync({ accountId: settings.accountId });
        }
        const payees = new Map(
          (await api.getPayees()).map(p => [p.id, p.name]),
        );
        const transactions = await api.getTransactions(
          settings.accountId,
          settings.startDate,
          new Date().toISOString().slice(0, 10),
        );
        const rows: Transaction[] = transactions
          .filter(t => !t.is_child)
          .map(t => ({
            id: t.id,
            account: t.account,
            date: t.date,
            amountCents: t.amount,
            payee: payees.get(t.payee || '') || '',
            notes: t.notes || '',
            importedId: t.imported_id || undefined,
          }));
        store.importTransactions('actual-import', rows);
        for (const transaction of transactions.filter(t => !t.is_child)) {
          store.status(`actual-source:${transaction.id}`, transaction);
        }
        store.status('bank', {
          running: false,
          state: 'ok',
          lastSuccess: new Date().toISOString(),
          count: rows.length,
          reauthorizationRequired: false,
        });
      });
    } catch (error) {
      // No raw provider errors: they can contain identifiers and access tokens.
      const message = error instanceof Error ? error.message : '';
      store.status('bank', {
        ...previous,
        running: false,
        state: 'error',
        attemptedAt: new Date().toISOString(),
        reauthorizationRequired: /auth|expired|consent|session|401|403/i.test(
          message,
        ),
        message:
          'Import fehlgeschlagen. Actual-Bankstatus und gegebenenfalls Autorisierung prüfen.',
      });
    } finally {
      busy = false;
    }
  };
}
export function parseCSV(text: string): Transaction[] {
  if (text.length > 5 * 1024 * 1024) throw new Error('CSV zu groß');
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  const input = text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (c === ';' || c === '\n')) {
      row.push(cell);
      cell = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else {
      cell += c;
    }
  }
  if (quoted) throw new Error('CSV-Anführungszeichen prüfen');
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const header = rows.shift();
  if (header?.join(';') !== 'id;date;amountCents;payee;notes;iban') {
    throw new Error('CSV-Kopf: id;date;amountCents;payee;notes;iban');
  }
  return rows
    .filter(r => r.some(Boolean))
    .map(r => {
      if (r.length !== 6 || !/^-?\d+$/.test(r[2])) {
        throw new Error('CSV-Zeile prüfen');
      }
      return {
        id: `csv:${r[0]}`,
        date: r[1],
        amountCents: Number(r[2]),
        payee: r[3],
        notes: r[4],
        iban: r[5],
      };
    });
}
