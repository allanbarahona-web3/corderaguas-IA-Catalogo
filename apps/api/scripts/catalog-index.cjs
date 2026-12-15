'use strict';
const { createHash } = require('node:crypto');

function pageSections(text, section) {
  if (!section) return null;
  const start = text.indexOf(section.start);
  const end = section.end ? text.indexOf(section.end, start + section.start.length) : text.length;
  if (start < 0 || end < 0 || end <= start) return null;
  return { start, end };
}

async function buildCatalogIndex(catalog, config, verifiedManifest, readObject, extractPdf, objectUrl) {
  if (!catalog || !Array.isArray(catalog.products)) throw new Error('Catalog products must be an array');
  const ids = new Set();
  const codes = new Set();
  for (const product of catalog.products) {
    if (!product.id || !product.sku || !product.model || ids.has(product.id) || codes.has(product.sku)) throw new Error('Catalog requires unique product IDs and codes and a model');
    ids.add(product.id); codes.add(product.sku);
    if (product.technicalSheet && (typeof product.technicalSheet !== 'string' || !/^[^/\\]+\.pdf$/i.test(product.technicalSheet))) throw new Error(`Invalid PDF filename for ${product.sku}`);
  }
  const expected = new Map(verifiedManifest.products.map((p) => [p.productId, p]));
  for (const [id, known] of expected) {
    const p = catalog.products.find((item) => item.id === id);
    if (!p || p.sku !== known.code || config.sheetPrefix + p.technicalSheet !== known.objectKey) throw new Error(`Regression mismatch for ${known.code}`);
  }
  const filenames = [...new Set(catalog.products.map((p) => p.technicalSheet).filter(Boolean))].sort();
  const documents = [];
  for (const filename of filenames) {
    const key = config.sheetPrefix + filename;
    let bytes;
    try { bytes = await readObject(key); }
    catch (error) { documents.push({ key, url: objectUrl(key), status: 'missing_or_unreadable', error: error.name || 'Error', sha256: null, pages: {} }); continue; }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    try {
      const extracted = await extractPdf(bytes);
      const pages = {};
      for (let n = 1; n <= extracted.pageCount; n++) {
        const text = (extracted.pages[n - 1] || '').replace(/\r\n?/g, '\n').replace(/\s+$/u, '');
        pages[n] = { text, extractionStatus: text.trim() ? 'text_extracted' : 'unreadable_or_image_only' };
      }
      documents.push({ key, url: objectUrl(key), status: 'extracted', sha256, pages });
    } catch (error) { documents.push({ key, url: objectUrl(key), status: 'extraction_failed', error: error.name || 'Error', sha256, pages: {} }); }
  }
  const documentsByKey = new Map(documents.map((d) => [d.key, d]));
  const products = catalog.products.map((p) => {
    const key = p.technicalSheet ? config.sheetPrefix + p.technicalSheet : null;
    const doc = documentsByKey.get(key);
    const verified = expected.get(p.id);
    const sameSource = verified && doc?.sha256 === verified.sha256;
    const flags = ['raw_text_and_unspecified_values_unverified'];
    if (!key) flags.push('missing_catalog_pdf_reference');
    if (!doc || doc.status !== 'extracted') flags.push('document_not_extracted');
    if (doc && Object.values(doc.pages).some((page) => page.extractionStatus !== 'text_extracted')) flags.push('unreadable_or_image_only_pages');
    if (!verified) flags.push('model_mapping_and_specifications_unverified', 'ambiguous_variants_not_reviewed');
    if (verified && !sameSource) flags.push('verified_source_checksum_mismatch');
    if (p.sku === 'ROT-001') flags.push('cutting_speed_unit_unverified');
    if (p.sku === 'ROT-002') flags.push('general_1_to_12_inch_range_not_confirmed_for_1000000212');
    const references = [];
    if (doc?.status === 'extracted') {
      const selected = sameSource ? verified.pages : Object.keys(doc.pages).map(Number);
      for (const page of selected) {
        if (!doc.pages[page]) { flags.push('verified_page_missing'); continue; }
        const section = sameSource && verified.pageSections?.[String(page)];
        const range = pageSections(doc.pages[page].text, section);
        if (section && !range) { flags.push('verified_section_missing'); continue; }
        references.push({ page, section: range, mappingStatus: sameSource ? 'verified' : 'unverified' });
      }
    }
    return {
      productId: p.id, code: p.sku, model: p.model, documentKey: key,
      searchText: [p.name, p.group, p.use, p.aliases].filter((value) => typeof value === 'string').join(' '),
      catalogDescription: typeof p.use === 'string' ? p.use : '',
      manufacturerSearchText: typeof p.manufacturerReference === 'string' ? p.manufacturerReference : '',
      manufacturerReference: sameSource ? verified.manufacturerReference : null,
      sourcePages: references,
      verification: {
        status: sameSource ? 'partially_verified' : 'unverified',
        verifiedFacts: sameSource && p.sku === 'ROT-002' ? [{ field: 'model_specific_working_range', value: '2–6 inches', page: 1, manufacturerReference: '1000000212' }] : [],
        flags,
      },
    };
  }).sort((a, b) => a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0);
  return { version: 2, summary: { catalogProducts: catalog.products.length, referencedProducts: catalog.products.filter((p) => p.technicalSheet).length, uniqueDocuments: filenames.length, extractedDocuments: documents.filter((d) => d.status === 'extracted').length }, documents, products };
}
module.exports = { buildCatalogIndex, pageSections };
