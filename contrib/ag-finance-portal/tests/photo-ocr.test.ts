import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extractFields } from '../src/domain.ts';
import { jpegPhotoPDF } from '../src/photo-ocr.ts';
function jpeg(orientation: number, little = true, width = 1200, height = 800) {
  const exif = Buffer.alloc(32);
  exif.write('Exif\0\0');
  exif.write(little ? 'II' : 'MM', 6);
  const u16 = (v: number, o: number) =>
    little ? exif.writeUInt16LE(v, o) : exif.writeUInt16BE(v, o);
  const u32 = (v: number, o: number) =>
    little ? exif.writeUInt32LE(v, o) : exif.writeUInt32BE(v, o);
  u16(42, 8);
  u32(8, 10);
  u16(1, 14);
  u16(274, 16);
  u16(3, 18);
  u32(1, 20);
  u16(orientation, 24);
  const app = Buffer.alloc(4);
  app.writeUInt16BE(0xffe1);
  app.writeUInt16BE(exif.length + 2, 2);
  const frame = Buffer.from([
    255, 192, 0, 17, 8, 0, 0, 0, 0, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0,
  ]);
  frame.writeUInt16BE(height, 5);
  frame.writeUInt16BE(width, 7);
  return Buffer.concat([
    Buffer.from([255, 216]),
    app,
    exif,
    frame,
    Buffer.from([255, 217]),
  ]);
}
void test('all EXIF transforms are bounded, endian-independent and preserve the original JPEG bytes', () => {
  for (let orientation = 1; orientation <= 8; orientation++) {
    for (const little of [true, false]) {
      const data = jpeg(orientation, little),
        original = Buffer.from(data),
        pdf = jpegPhotoPDF(data),
        text = pdf.toString('latin1');
      assert(pdf.includes(data));
      assert.deepEqual(data, original);
      assert(
        text.includes(
          orientation >= 5
            ? '/MediaBox [0 0 800 1200]'
            : '/MediaBox [0 0 1200 800]',
        ),
      );
      if (orientation === 6) assert(text.includes('0 -1200 800 0 0 1200 cm'));
    }
  }
});
void test('truncated headers and pixel bombs fail before any image decoder is started', () => {
  assert.throws(
    () => jpegPhotoPDF(Buffer.from([255, 216, 255, 225, 255, 255])),
    /JPEG/,
  );
  assert.throws(() => jpegPhotoPDF(jpeg(1, true, 6000, 6000)), /Fotoauflösung/);
  assert.throws(() => jpegPhotoPDF(jpeg(1).subarray(0, 20)), /JPEG/);
  assert.throws(() => jpegPhotoPDF(Buffer.alloc(100)), /Fotoformat/);
});
void test('unrecognizable till totals never become cash paid and malformed IBAN-like OCR cannot strengthen matching', () => {
  assert.equal(
    extractFields('Euro EUR 50,00\nRückgeld 0,08').amountCents,
    undefined,
  );
  assert.equal(
    extractFields('SP2020000001039730QI\nGesamtbetrag 12,48').iban,
    undefined,
  );
  assert.equal(
    extractFields('IBAN: DE89 3704 0044 0532 0130 00\nGesamtbetrag 12,48').iban,
    'DE89370400440532013000',
  );
});
