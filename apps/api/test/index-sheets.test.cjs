const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { buildIndex } = require('../scripts/index-sheets.cjs');

// Synthetic two-page PDF; no customer content.
function samplePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> >> /Contents 4 0 R >>',
    null,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> >> /Contents 6 0 R >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [index, value] of [[3, 'Synthetic model A'], [5, 'Synthetic model B']]) {
    const content = `BT /F1 12 Tf 20 200 Td (${value}) Tj ET`;
    objects[index] = `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
  }
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

test('shared PDF page mapping, repeatability, checksum and page bounds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheet-test-'));
  try {
    const pdf = samplePdf();
    writeFileSync(join(dir, 'sample.pdf'), pdf);
    const sha256 = createHash('sha256').update(pdf).digest('hex');
    const common = { model: 'Synthetic', manufacturerReference: null, pdfUrl: 'https://example.com/sample.pdf', pdfPath: 'sample.pdf', sha256, ocrPages: [] };
    const manifest = { version: 1, products: [
      { ...common, productId: 'A', code: 'A', pages: [1] },
      { ...common, productId: 'B', code: 'B', pages: [2] },
    ] };
    const manifestPath = join(dir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const script = join(__dirname, '../scripts/index-sheets.cjs');
    const output = join(dir, 'index.json');
    execFileSync(process.execPath, [script, manifestPath, output]);
    const first = readFileSync(output, 'utf8');
    execFileSync(process.execPath, [script, manifestPath, output]);
    assert.equal(readFileSync(output, 'utf8'), first);
    const index = JSON.parse(first);
    assert.match(index.products[0].pages['1'], /Synthetic model A/);
    assert.deepEqual(Object.keys(index.products[0].pages), ['1']);
    assert.match(index.products[1].pages['2'], /Synthetic model B/);
    assert.equal(index.products[0].sha256, index.products[1].sha256);
    manifest.products[0].pages = [3];
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(() => buildIndex(manifestPath), /Invalid page number/);
    manifest.products[0].pages = [1];
    manifest.products[0].sha256 = '0'.repeat(64);
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(() => buildIndex(manifestPath), /Checksum mismatch/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
