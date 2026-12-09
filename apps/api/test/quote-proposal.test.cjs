const test = require('node:test');
const assert = require('node:assert/strict');
const { quoteQuantity, makeQuoteProposal } = require('../dist/quote-proposal');

test('a quantity must be explicit and cannot be inferred from a model or pipe size', () => {
  assert.equal(quoteQuantity('Quiero cotizar dos unidades de ROT-002'), 2);
  assert.equal(quoteQuantity('Necesito 3 equipos ROT-002'), 3);
  assert.equal(quoteQuantity('cotizame dos'), 2);
  assert.equal(quoteQuantity('Quiero cotizar ROT-002'), null);
  assert.equal(quoteQuantity('Quiero 2 pulgadas para ROT-002'), null);
  assert.equal(quoteQuantity('Necesito 2 unidades y 3 piezas'), null);
});

test('ambiguous products cannot produce a proposal and a match does not default its quantity', () => {
  assert.equal(makeQuoteProposal({ outcome: 'ambiguous', candidates: [], clarification: 'modelo' }, 'quiero 2 unidades'), null);
  const result = { outcome: 'product_match', product: { productId: 'synthetic', code: 'SYN-001', model: 'Synthetic' }, verifiedFacts: [] };
  assert.equal(makeQuoteProposal(result, 'Quiero cotizar SYN-001').quantity, null);
  assert.equal(makeQuoteProposal(result, 'Quiero 2 unidades SYN-001').quantity, 2);
});
