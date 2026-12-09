const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { CatalogLookupService } = require('../dist/catalog-lookup.service');
const key = 'fichas-tecnicas/rothenberger-hand-roll-groover-rogroover-56509.pdf';
const text = 'Hand Roll Groover 2–6 synthetic 1000000212\nROGROOVER synthetic 56509';
const boundary = text.indexOf('ROGROOVER');

function fixture() {
  const doc = { key, url: 'https://example.test/sheet.pdf', status: 'extracted', sha256: 'b2719be5eff77d3dfdbbba1976ee2cb38c8ac0bab99edcad9465997bb28117fc', pages: { 1: { text, extractionStatus: 'text_extracted' } } };
  const product = (id, code, model, manufacturerReference, start, end, facts = [], searchText = 'Ranurado manual de tubería para uniones') => ({
    productId: id, code, model, searchText, catalogDescription: 'Para preparar uniones en tuberías.', manufacturerSearchText: manufacturerReference || '', documentKey: key, manufacturerReference,
    sourcePages: [{ page: 1, section: { start, end }, mappingStatus: 'verified' }],
    verification: { status: 'partially_verified', flags: [], verifiedFacts: facts },
  });
  const fact = { field: 'model_specific_working_range', value: '2–6 inches', page: 1, manufacturerReference: '1000000212' };
  return { version: 2, documents: [doc], products: [
    product('rothenberger-hand-roll-groover', 'ROT-002', 'Hand Roll Groover', '1000000212', 0, boundary, [fact]),
    product('other-groover', 'ROT-004', 'ROGROOVER portátil', '56509', boundary, text.length),
    product('threader', 'ROT-001', 'SUPERTRONIC', '71258', 0, boundary, [], 'Roscadora'),
    { productId: 'unverified', code: 'SYN-001', model: 'Bomba Sintética', searchText: 'Bomba para agua', catalogDescription: 'Para agua.', manufacturerSearchText: 'AB1234', documentKey: key, manufacturerReference: null, sourcePages: [{ page: 1, section: null, mappingStatus: 'unverified' }], verification: { status: 'unverified', flags: ['model_mapping_and_specifications_unverified'], verifiedFacts: [] } },
  ] };
}
function withService(data, callback) {
  const dir = mkdtempSync(join(tmpdir(), 'lookup-test-'));
  try {
    const file = join(dir, 'index.json');
    if (data !== undefined) writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
    return callback(new CatalogLookupService({ catalogIndexPath: file }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('exact identifiers, verified facts and citations stay model-specific', () => withService(fixture(), (service) => {
  const result = service.lookup('ROT.002');
  assert.equal(result.outcome, 'product_match');
  assert.equal(result.product.code, 'ROT-002');
  assert.equal(service.lookup('¿Para qué sirve la ROT-002?').product.catalogDescription.source, 'catalog');
  assert.equal(service.lookup('¿Qué diámetros admite la ROT-002?').outcome, 'technical_answer');
  assert.equal(result.verifiedFacts[0].value, '2–6');
  assert.equal(result.verifiedFacts[0].unit, 'pulgadas');
  assert.equal(result.verifiedFacts[0].citation.viewerPage, 1);
  assert.equal(result.verifiedFacts[0].citation.publicAccess, 'unconfirmed');
  assert.equal(service.lookup('1000000212').product.code, 'ROT-002');
  assert.equal(service.lookup('ROT-002', 'diámetro').outcome, 'technical_answer');
  assert.equal(service.lookup('ROT-002', 'diámetro y peso').outcome, 'insufficient_evidence');
  assert.deepEqual(service.lookup('ROT-004').verifiedFacts, []);
  assert.equal(service.lookup('56509').product.code, 'ROT-004');
}));
test('Spanish application terms lead to clarification, not unsupported recommendations', () => withService(fixture(), (service) => {
  const result = service.lookup('ocupo hacerle el canal al tubo para ponerle el acople');
  assert.equal(result.outcome, 'ambiguous');
  assert.deepEqual(result.candidates.map((p) => p.code), ['ROT-002', 'ROT-004']);
  assert.match(result.clarification, /diámetro/);
}));
test('unverified products, speed and missing specifications provide no technical claims', () => withService(fixture(), (service) => {
  const unverified = service.lookup('SYN-001');
  assert.equal(unverified.outcome, 'product_match');
  assert.deepEqual(unverified.verifiedFacts, []);
  assert.equal(service.lookup('AB1234').product.code, 'SYN-001');
  assert.equal(service.lookup('AB1234').product.manufacturerReference, null);
  assert.equal(service.lookup('SYN-001', 'potencia').outcome, 'insufficient_evidence');
  assert.equal(service.lookup('ROT-001', 'velocidad').outcome, 'insufficient_evidence');
  assert.equal(service.lookup('ROT-002', 'peso').outcome, 'insufficient_evidence');
}));
test('missing, malformed and inconsistent indexes return unavailable', () => {
  for (const data of [undefined, '{broken', { version: 2, products: [], documents: [] }]) withService(data, (s) => assert.equal(s.lookup('ROT-002').outcome, 'unavailable'));
  const data = fixture(); data.products[0].sourcePages[0].page = 42;
  withService(data, (s) => assert.equal(s.lookup('ROT-002').outcome, 'unavailable'));
  const signed = fixture(); signed.documents[0].url += '?credential=secret';
  withService(signed, (s) => assert.deepEqual(s.lookup('ROT-002'), { outcome: 'unavailable', reason: 'index_missing_or_invalid' }));
});
test('a changed source checksum cannot be used as technical evidence', () => {
  const data = fixture(); data.documents[0].sha256 = 'a'.repeat(64);
  withService(data, (s) => assert.equal(s.lookup('ROT-002', 'rango').outcome, 'insufficient_evidence'));
});

test('detail-page context resolves a follow-up but does not override another explicit product', () => withService(fixture(), (service) => {
  const id = 'rothenberger-hand-roll-groover';
  assert.equal(service.productContext(id).code, 'ROT-002');
  assert.equal(service.lookupWithContext('cotizame dos', undefined, id).product.code, 'ROT-002');
  assert.equal(service.lookupWithContext('quiero ROT-004', undefined, id).product.code, 'ROT-004');
  assert.equal(service.productContext('unknown'), null);
}));
