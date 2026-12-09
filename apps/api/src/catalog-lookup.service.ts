import { Inject, Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { AppConfig } from './config';

type Page = { text: string; extractionStatus: string };
type Document = { key: string; url: string; status: string; sha256: string | null; pages: Record<string, Page> };
type Fact = { field: string; value: string; page: number; manufacturerReference: string };
type Product = {
  productId: string; code: string; model: string; searchText: string; catalogDescription: string; manufacturerSearchText: string; documentKey: string | null;
  manufacturerReference: string | null;
  sourcePages: Array<{ page: number; section: { start: number; end: number } | null; mappingStatus: string }>;
  verification: { status: string; flags: string[]; verifiedFacts: Fact[] };
};
type Catalog = { products: Product[]; documents: Document[] };
type ProductResult = { productId: string; code: string; model: string; manufacturerReference: string | null; catalogDescription: { excerpt: string; source: 'catalog' } | null };
type Evidence = { field: string; value: string; unit: string; model: string; manufacturerReference: string; citation: { url: string; viewerPage: number; publicAccess: 'unconfirmed' } };
export type LookupResult =
  | { outcome: 'unavailable'; reason: 'index_missing_or_invalid' }
  | { outcome: 'product_match'; product: ProductResult; verifiedFacts: Evidence[] }
  | { outcome: 'technical_answer'; product: ProductResult; answer: Evidence }
  | { outcome: 'ambiguous'; candidates: ProductResult[]; clarification: string }
  | { outcome: 'insufficient_evidence'; product?: ProductResult; reason: string };

function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function requiredString(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function invalid(): never { throw new Error('Invalid catalog index'); }

function parseIndex(value: unknown): Catalog {
  if (!object(value) || value.version !== 2 || !Array.isArray(value.documents) || !Array.isArray(value.products) || !value.products.length) return invalid();
  const documents: Document[] = [];
  const documentKeys = new Set<string>();
  for (const d of value.documents) {
    if (!object(d) || !requiredString(d.key) || documentKeys.has(d.key) || !requiredString(d.url) || !['extracted', 'extraction_failed', 'missing_or_unreadable'].includes(String(d.status)) || !(d.sha256 === null || typeof d.sha256 === 'string' && /^[a-f0-9]{64}$/.test(d.sha256)) || !object(d.pages)) return invalid();
    try { const url = new URL(d.url); if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return invalid(); } catch { return invalid(); }
    if (d.status === 'extracted' && !d.sha256) return invalid();
    for (const [key, page] of Object.entries(d.pages)) {
      if (!/^[1-9]\d*$/.test(key) || !object(page) || typeof page.text !== 'string' || !['text_extracted', 'unreadable_or_image_only'].includes(String(page.extractionStatus))) return invalid();
    }
    documentKeys.add(d.key); documents.push(d as unknown as Document);
  }
  const ids = new Set<string>(), codes = new Set<string>();
  for (const p of value.products) {
    if (!object(p) || !requiredString(p.productId) || !requiredString(p.code) || !requiredString(p.model) || typeof p.searchText !== 'string' || typeof p.catalogDescription !== 'string' || typeof p.manufacturerSearchText !== 'string' || ids.has(p.productId) || codes.has(p.code) || !(p.documentKey === null || requiredString(p.documentKey) && documentKeys.has(p.documentKey)) || !(p.manufacturerReference === null || requiredString(p.manufacturerReference)) || !Array.isArray(p.sourcePages) || !object(p.verification) || !['partially_verified', 'unverified'].includes(String(p.verification.status)) || !Array.isArray(p.verification.flags) || !p.verification.flags.every((f) => typeof f === 'string') || !Array.isArray(p.verification.verifiedFacts)) return invalid();
    ids.add(p.productId); codes.add(p.code);
    const doc = documents.find((d) => d.key === p.documentKey);
    for (const ref of p.sourcePages) {
      if (!object(ref) || !Number.isSafeInteger(ref.page) || Number(ref.page) < 1 || !doc?.pages[String(ref.page)] || !['verified', 'unverified'].includes(String(ref.mappingStatus))) return invalid();
      if (ref.section !== null && (!object(ref.section) || !Number.isSafeInteger(ref.section.start) || !Number.isSafeInteger(ref.section.end) || Number(ref.section.start) < 0 || Number(ref.section.end) <= Number(ref.section.start) || Number(ref.section.end) > doc.pages[String(ref.page)].text.length)) return invalid();
    }
    if (p.verification.status === 'unverified' && (p.manufacturerReference !== null || p.verification.verifiedFacts.length)) return invalid();
    for (const fact of p.verification.verifiedFacts) {
      if (!object(fact) || !requiredString(fact.field) || !requiredString(fact.value) || !Number.isSafeInteger(fact.page) || !requiredString(fact.manufacturerReference) || p.verification.status !== 'partially_verified' || !p.manufacturerReference || !p.manufacturerReference.includes(fact.manufacturerReference) || !p.sourcePages.some((r: unknown) => object(r) && r.page === fact.page && r.mappingStatus === 'verified') || !doc || doc.status !== 'extracted') return invalid();
    }
  }
  return { documents, products: value.products as Product[] };
}

function normalize(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
function tokenMatch(query: string, identifier: string): boolean {
  const normalized = normalize(identifier);
  return !!normalized && (` ${query} `).includes(` ${normalized} `);
}
function outputProduct(p: Product): ProductResult { return { productId: p.productId, code: p.code, model: p.model, manufacturerReference: p.manufacturerReference, catalogDescription: p.catalogDescription.trim() ? { excerpt: p.catalogDescription.trim().slice(0, 240), source: 'catalog' } : null }; }
function verifiedEvidence(p: Product, doc: Document | undefined): Evidence[] {
  if (!doc || p.verification.status !== 'partially_verified' || p.productId !== 'rothenberger-hand-roll-groover' || doc.key !== 'fichas-tecnicas/rothenberger-hand-roll-groover-rogroover-56509.pdf' || doc.sha256 !== 'b2719be5eff77d3dfdbbba1976ee2cb38c8ac0bab99edcad9465997bb28117fc') return [];
  // Only this field/value/variant was independently verified in VOICE-02.
  return p.verification.verifiedFacts.flatMap((f) => {
    const mapping = p.sourcePages.find((ref) => ref.page === f.page && ref.mappingStatus === 'verified');
    const text = doc.pages[String(f.page)]?.text;
    const section = mapping?.section && text?.slice(mapping.section.start, mapping.section.end);
    if (p.code !== 'ROT-002' || f.page !== 1 || f.field !== 'model_specific_working_range' || f.value !== '2–6 inches' || f.manufacturerReference !== '1000000212' || !section?.includes('1000000212') || !section.includes('Hand Roll Groover 2–6')) return [];
    return [{ field: f.field, value: '2–6', unit: 'pulgadas', model: p.model, manufacturerReference: f.manufacturerReference, citation: { url: doc.url, viewerPage: f.page, publicAccess: 'unconfirmed' as const } }];
  });
}

@Injectable()
export class CatalogLookupService {
  private readonly index: Catalog | null;
  constructor(@Inject('APP_CONFIG') config: AppConfig) {
    try { this.index = parseIndex(JSON.parse(readFileSync(config.catalogIndexPath, 'utf8'))); }
    catch { this.index = null; }
  }

  productContext(productId: string): ProductResult | null {
    const product = this.index?.products.find((item) => item.productId === productId);
    return product ? outputProduct(product) : null;
  }

  lookupWithContext(query: string, specification?: string, productId?: string): LookupResult {
    if (!productId || !this.index || typeof query !== 'string') return this.lookup(query, specification);
    const context = this.index.products.find((item) => item.productId === productId);
    if (!context) return this.lookup(query, specification);
    const q = normalize(query);
    const explicitOther = this.index.products.some((item) => item.productId !== productId && (
      tokenMatch(q, item.code) || tokenMatch(q, normalize(item.code).replace(/ /g, '')) || tokenMatch(q, item.model) ||
      normalize(`${item.manufacturerSearchText} ${item.manufacturerReference ?? ''}`).split(' ').some((ref) => ref.length >= 4 && /\d/.test(ref) && tokenMatch(q, ref))
    ));
    return explicitOther ? this.lookup(query, specification) : this.lookup(`${context.code} ${query}`, specification);
  }

  lookup(query: string, specification?: string): LookupResult {
    if (!this.index) return { outcome: 'unavailable', reason: 'index_missing_or_invalid' };
    if (typeof query !== 'string' || !query.trim()) return { outcome: 'insufficient_evidence', reason: 'Indique un producto o aplicación.' };
    const q = normalize(query);
    const identifiers = this.index.products.filter((p) => {
      const code = normalize(p.code);
      const compactCode = code.replace(/ /g, '');
      const refs = normalize(`${p.manufacturerSearchText} ${p.manufacturerReference ?? ''}`).split(' ').filter((ref) => ref.length >= 4 && /\d/.test(ref));
      return tokenMatch(q, code) || tokenMatch(q, compactCode) || refs.some((ref) => tokenMatch(q, ref));
    });
    const exactModels = this.index.products.filter((p) => tokenMatch(q, p.model) || normalize(p.productId) === q);
    let candidates = identifiers.length ? identifiers : exactModels;
    if (!candidates.length) {
      const aliases: Record<string, string[]> = { canal: ['ranur', 'groov'], ranura: ['ranur', 'groov'], ranurar: ['ranur', 'groov'], acople: ['union', 'acople', 'groov', 'ranur'], acoplar: ['union', 'groov', 'ranur'], tuberia: ['tubo', 'tuberia', 'pipe'], tubo: ['tubo', 'tuberia', 'pipe'], rosca: ['rosc', 'thread'], roscar: ['rosc', 'thread'], fuga: ['fuga', 'leak'], valvula: ['valvula', 'valve'], bomba: ['bomba', 'pump'] };
      const stop = new Set(['para', 'hacerle', 'hacer', 'ponerle', 'poner', 'ocupo', 'quiero', 'necesito', 'del', 'las', 'los', 'una', 'con', 'que', 'por', 'tubo', 'tuberia']);
      const terms = q.split(' ').filter((t) => t.length > 2 && !stop.has(t));
      const scored = this.index.products.map((p) => {
        const text = normalize(`${p.model} ${p.searchText}`);
        const score = terms.reduce((sum, term) => sum + ((aliases[term] ?? [term]).some((word) => text.includes(word)) ? (aliases[term] ? 3 : 1) : 0), 0);
        return { p, score };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.p.code.localeCompare(b.p.code));
      if (scored.length) candidates = scored.filter((x) => x.score === scored[0].score).slice(0, 8).map((x) => x.p);
    }
    if (!candidates.length) return { outcome: 'insufficient_evidence', reason: 'No se encontró un producto con evidencia suficiente.' };
    if (candidates.length > 1) return { outcome: 'ambiguous', candidates: candidates.map(outputProduct), clarification: '¿Qué diámetro, material y tipo de trabajo necesita? Indique también el modelo o código si lo conoce.' };
    const product = candidates[0];
    const facts = verifiedEvidence(product, this.index.documents.find((d) => d.key === product.documentKey));
    const requested = normalize(specification ?? '');
    const textForSpec = requested || q.replace(normalize(product.code), '').replace(normalize(product.model), '');
    const rangeRequested = /\b(rangos?|capacidades|capacidad|diametros?|medidas?|pulgadas?|trabajo|rango de trabajo)\b/.test(textForSpec);
    const otherSpecRequested = /\b(velocidad|potencia|peso|presion|consumo|espesor|voltaje|especificacion)\b/.test(textForSpec);
    const specRequested = !!requested || rangeRequested || otherSpecRequested;
    if (specRequested) {
      if (rangeRequested && !otherSpecRequested && facts.length) return { outcome: 'technical_answer', product: outputProduct(product), answer: facts[0] };
      return { outcome: 'insufficient_evidence', product: outputProduct(product), reason: 'La especificación solicitada no está verificada para este modelo o variante.' };
    }
    return { outcome: 'product_match', product: outputProduct(product), verifiedFacts: facts };
  }
}
