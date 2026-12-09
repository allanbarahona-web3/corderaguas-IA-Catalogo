const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { buildCatalogIndex } = require('../scripts/catalog-index.cjs');

test('extracts a shared document once and keeps verified sections separate from unverified mappings', async () => {
  const pdf = Buffer.from('synthetic PDF bytes');
  const checksum = createHash('sha256').update(pdf).digest('hex');
  const config = { sheetPrefix: 'sheets/' };
  const products = [
    { id: 'a', sku: 'ROT-002', model: 'A', technicalSheet: 'shared.pdf' },
    { id: 'b', sku: 'ROT-004', model: 'B', technicalSheet: 'shared.pdf' },
    { id: 'c', sku: 'C', model: 'C', technicalSheet: 'other.pdf' },
  ];
  const verified = { products: [
    { productId: 'a', code: 'ROT-002', objectKey: 'sheets/shared.pdf', sha256: checksum, manufacturerReference: '1000000212', pages: [1], pageSections: { 1: { start: 'MODEL A', end: 'MODEL B' } } },
    { productId: 'b', code: 'ROT-004', objectKey: 'sheets/shared.pdf', sha256: checksum, manufacturerReference: '56509', pages: [1], pageSections: { 1: { start: 'MODEL B' } } },
  ] };
  let reads = 0, extractions = 0;
  const read = async (key) => { reads++; if (key.endsWith('other.pdf')) throw new Error('unavailable'); return pdf; };
  const extract = async () => { extractions++; return { pageCount: 2, pages: ['MODEL A 2-6\nMODEL B 56509', ''] }; };
  const index = await buildCatalogIndex({ products }, config, verified, read, extract, (key) => `https://example.com/${key}`);
  assert.equal(reads, 2);
  assert.equal(extractions, 1);
  assert.deepEqual(index.summary, { catalogProducts: 3, referencedProducts: 3, uniqueDocuments: 2, extractedDocuments: 1 });
  const shared = index.documents.find((d) => d.key.endsWith('shared.pdf'));
  assert.equal(shared.pages[2].extractionStatus, 'unreadable_or_image_only');
  const a = index.products.find((p) => p.code === 'ROT-002');
  const b = index.products.find((p) => p.code === 'ROT-004');
  const c = index.products.find((p) => p.code === 'C');
  const text = shared.pages[1].text;
  assert.equal(text.slice(a.sourcePages[0].section.start, a.sourcePages[0].section.end), 'MODEL A 2-6\n');
  assert.equal(text.slice(b.sourcePages[0].section.start, b.sourcePages[0].section.end), 'MODEL B 56509');
  assert.equal(a.verification.verifiedFacts[0].value, '2–6 inches');
  assert.ok(a.verification.flags.includes('unreadable_or_image_only_pages'));
  assert.ok(c.verification.flags.includes('ambiguous_variants_not_reviewed'));
  assert.ok(c.verification.flags.includes('document_not_extracted'));
});

test('rejects catalog changes to verified product mapping', async () => {
  const verified = { products: [{ productId: 'a', code: 'ROT-001', objectKey: 'sheets/right.pdf' }] };
  await assert.rejects(buildCatalogIndex({ products: [{ id: 'a', sku: 'ROT-001', model: 'A', technicalSheet: 'wrong.pdf' }] }, { sheetPrefix: 'sheets/' }, verified, null, null, null), /Regression mismatch/);
});
