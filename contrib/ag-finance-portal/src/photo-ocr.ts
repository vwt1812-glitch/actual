// Read bounded JPEG headers only. Originals are embedded unchanged in a small
// local PDF so the existing Cairo renderer can apply EXIF orientation and scale.
export function jpegPhotoPDF(data: Buffer): Buffer {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) {
    throw new Error('Fotoformat prüfen');
  }
  let width = 0,
    height = 0,
    colors = 3,
    orientation = 1;
  for (let offset = 2; offset + 4 <= data.length;) {
    if (data[offset] !== 255) throw new Error('JPEG-Kopf prüfen');
    while (data[offset] === 255) offset++;
    const marker = data[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > data.length) throw new Error('JPEG-Kopf prüfen');
    const length = data.readUInt16BE(offset),
      start = offset + 2,
      end = offset + length;
    if (length < 2 || end > data.length) throw new Error('JPEG-Kopf prüfen');
    if (
      marker === 0xe1 &&
      length >= 16 &&
      data.subarray(start, start + 6).equals(Buffer.from('Exif\0\0'))
    ) {
      const tiff = start + 6;
      const little = data.toString('ascii', tiff, tiff + 2) === 'II';
      const big = data.toString('ascii', tiff, tiff + 2) === 'MM';
      const u16 = (p: number) =>
        little ? data.readUInt16LE(p) : data.readUInt16BE(p);
      const u32 = (p: number) =>
        little ? data.readUInt32LE(p) : data.readUInt32BE(p);
      if ((little || big) && tiff + 8 <= end && u16(tiff + 2) === 42) {
        const ifd = tiff + u32(tiff + 4);
        if (ifd >= tiff + 8 && ifd + 2 <= end) {
          const count = u16(ifd);
          if (count <= 128 && ifd + 2 + count * 12 <= end) {
            for (let i = 0; i < count; i++) {
              const entry = ifd + 2 + i * 12;
              if (
                u16(entry) === 274 &&
                u16(entry + 2) === 3 &&
                u32(entry + 4) === 1
              ) {
                const value = u16(entry + 8);
                if (value >= 1 && value <= 8) orientation = value;
              }
            }
          }
        }
      }
    }
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 11 || data[start] !== 8) {
        throw new Error('JPEG-Farbtiefe prüfen');
      }
      height = data.readUInt16BE(start + 1);
      width = data.readUInt16BE(start + 3);
      colors = data[start + 5];
    }
    offset = end;
  }
  if (
    !width ||
    !height ||
    width > 12000 ||
    height > 12000 ||
    width * height > 30000000 ||
    ![1, 3, 4].includes(colors)
  ) {
    throw new Error('Fotoauflösung oder Format prüfen');
  }
  const matrices = [
    [],
    [width, 0, 0, height, 0, 0],
    [-width, 0, 0, height, width, 0],
    [-width, 0, 0, -height, width, height],
    [width, 0, 0, -height, 0, height],
    [0, -width, -height, 0, height, width],
    [0, -width, height, 0, 0, width],
    [0, width, height, 0, 0, 0],
    [0, width, -height, 0, height, 0],
  ];
  const w = orientation >= 5 ? height : width,
    h = orientation >= 5 ? width : height;
  const content = Buffer.from(
    `q ${matrices[orientation].join(' ')} cm /Photo Do Q\n`,
  );
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>`,
    ),
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${colors === 1 ? '/DeviceGray' : colors === 4 ? '/DeviceCMYK' : '/DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`,
      ),
      data,
      Buffer.from('\nendstream'),
    ]),
    Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`),
      content,
      Buffer.from('endstream'),
    ]),
  ];
  const parts = [Buffer.from('%PDF-1.4\n')],
    offsets = [0];
  let size = parts[0].length;
  for (const [i, object] of objects.entries()) {
    offsets.push(size);
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      object,
      Buffer.from('\nendobj\n'),
    ]);
    parts.push(part);
    size += part.length;
  }
  parts.push(
    Buffer.from(
      `xref\n0 6\n0000000000 65535 f \n${offsets
        .slice(1)
        .map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`)
        .join(
          '',
        )}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}
