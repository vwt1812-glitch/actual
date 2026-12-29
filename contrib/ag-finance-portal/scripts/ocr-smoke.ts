import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { parseSparkassePDF } from '../src/bank-files.ts';
import { extractFields } from '../src/domain.ts';
import { extractLocal } from '../src/workers.ts';

// Ensure the Actual adapter's native SQLite dependency also loads in the final
// runtime image; no budget or server connection is opened.
const require = createRequire(import.meta.url);
const requireAPI = createRequire(require.resolve('@actual-app/api'));
const SQLite = requireAPI('better-sqlite3') as new (filename: string) => {
  prepare: (sql: string) => { get: () => unknown };
  close: () => void;
};
const database = new SQLite(':memory:');
assert.deepEqual(database.prepare('SELECT 1 AS ok').get(), { ok: 1 });
database.close();

// Valid, entirely synthetic fixtures; no customer documents or networking.
function pdf(objects: Buffer[]): Buffer {
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets = [0];
  let size = parts[0].length;
  for (let i = 0; i < objects.length; i++) {
    offsets.push(size);
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      objects[i],
      Buffer.from('\nendobj\n'),
    ]);
    parts.push(part);
    size += part.length;
  }
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join(
          '',
        )}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}
function stream(data: Buffer, extra = '') {
  return Buffer.concat([
    Buffer.from(`<< /Length ${data.length} ${extra} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ]);
}
function textDocument(pages: Buffer[], rotation = 0): Buffer {
  const font = pages.length + 3;
  return pdf([
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from(
      `<< /Type /Pages /Kids [${pages.map((_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    ),
    ...pages.map((_, i) =>
      Buffer.from(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Rotate ${rotation} /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${font + 1 + i} 0 R >>`,
      ),
    ),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    ...pages.map(page => stream(page)),
  ]);
}
const directory = await mkdtemp(join(tmpdir(), 'ag-ocr-smoke-'));
try {
  const text = Buffer.from(
    'BT /F1 24 Tf 40 700 Td (Rechnungsnummer: SIM-2026-12) Tj 0 -45 Td (Gesamt: 84,90 EUR) Tj 0 -45 Td (01.12.2026) Tj ET',
  );
  const textPDF = pdf([
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    ),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    stream(text),
  ]);
  const file = join(directory, 'invoice.pdf');
  await writeFile(file, textPDF);
  assert.equal(
    extractFields(await extractLocal(textPDF, 'application/pdf')).amountCents,
    8490,
  );
  const execute = promisify(execFile);
  const grossPage = Buffer.from(
    'BT /F1 24 Tf 40 700 Td (Rechnungsnummer: SIM-GROSS) Tj 0 -45 Td (Gesamt netto: 9,15 EUR) Tj 0 -45 Td (Umsatzsteuer: 1,74 EUR) Tj 0 -45 Td (Gesamtsumme: 10,89 EUR) Tj ET',
  );
  const grossPDF = textDocument([grossPage]);
  assert.equal(
    extractFields(await extractLocal(grossPDF, 'application/pdf')).amountCents,
    1089,
  );
  const grossFile = join(directory, 'gross.pdf');
  await writeFile(grossFile, grossPDF);
  await execute(
    'pdftocairo',
    ['-singlefile', '-r', '72', '-png', grossFile, join(directory, 'gross')],
    { timeout: 30000 },
  );
  assert.equal(
    extractFields(
      await extractLocal(
        await readFile(join(directory, 'gross.png')),
        'image/png',
      ),
    ).amountCents,
    1089,
  );
  const combined = textDocument([
    grossPage,
    Buffer.from(
      'BT /F1 24 Tf 40 700 Td (Rechnungsnummer: SIM-SECOND) Tj 0 -45 Td (Gesamtsumme: 20,00 EUR) Tj ET',
    ),
  ]);
  const combinedFields = extractFields(
    await extractLocal(combined, 'application/pdf'),
  );
  assert.equal(combinedFields.invoiceItems?.length, 2);
  assert.equal(combinedFields.amountCents, 3089);
  await execute(
    'pdftocairo',
    ['-singlefile', '-r', '72', '-jpeg', file, join(directory, 'photo')],
    { timeout: 30000 },
  );
  const image = await readFile(join(directory, 'photo.jpg'));
  const sideways = join(directory, 'sideways.pdf');
  await writeFile(sideways, textDocument([text], 270));
  await execute(
    'pdftocairo',
    ['-singlefile', '-r', '72', '-jpeg', sideways, join(directory, 'sideways')],
    { timeout: 30000 },
  );
  const rotated = await readFile(join(directory, 'sideways.jpg'));
  const exif = Buffer.alloc(32);
  exif.write('Exif\0\0');
  exif.write('II', 6);
  exif.writeUInt16LE(42, 8);
  exif.writeUInt32LE(8, 10);
  exif.writeUInt16LE(1, 14);
  exif.writeUInt16LE(274, 16);
  exif.writeUInt16LE(3, 18);
  exif.writeUInt32LE(1, 20);
  exif.writeUInt16LE(6, 24);
  const header = Buffer.from([255, 225, 0, 34]);
  const phonePhoto = Buffer.concat([
    rotated.subarray(0, 2),
    header,
    exif,
    rotated.subarray(2),
  ]);
  const phoneFields = extractFields(
    await extractLocal(phonePhoto, 'image/jpeg'),
  );
  assert.equal(phoneFields.amountCents, 8490);
  assert.equal(phoneFields.date, '2026-12-01');
  assert.equal(
    extractFields(await extractLocal(image, 'image/jpeg')).amountCents,
    8490,
  );
  await execute(
    'pdftocairo',
    ['-singlefile', '-r', '72', '-png', file, join(directory, 'scan')],
    { timeout: 30000 },
  );
  assert.equal(
    extractFields(
      await extractLocal(
        await readFile(join(directory, 'scan.png')),
        'image/png',
      ),
    ).amountCents,
    8490,
  );
  const scanPDF = pdf([
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>',
    ),
    stream(
      image,
      '/Type /XObject /Subtype /Image /Width 595 /Height 842 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
    ),
    stream(Buffer.from('q 595 0 0 842 0 0 cm /Im0 Do Q')),
  ]);
  assert.equal(
    extractFields(await extractLocal(scanPDF, 'application/pdf')).amountCents,
    8490,
  );
  const bankPDF = pdf([
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    ),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
    stream(
      Buffer.from(
        'BT /F1 14 Tf 40 760 Td (Sparkasse Beispiel) Tj 0 -30 Td (IBAN: DE02120300000000202051) Tj 0 -30 Td (01.12.2026 01.12.2026 Buero | SIM-12 -84,90 EUR) Tj ET',
      ),
    ),
  ]);
  const statement = parseSparkassePDF(
    await extractLocal(bankPDF, 'application/pdf'),
  );
  assert.equal(statement.rows.length, 1);
  assert.equal(statement.rows[0].amountCents, -8490);
  console.log(
    'Lokaler OCR-Smoke-Test bestanden: Text-PDF, JPEG, PNG, Scan-PDF, Bruttosumme, Doppelrechnung und Sparkassen-Umsatz-PDF.',
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
