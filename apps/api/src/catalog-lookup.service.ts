import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppConfig } from './config';
import { spacesClient } from './spaces';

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
type ProductResult = { productId: string; code: string; model: string; manufacturerReference: string | null; catalogDescription: { excerpt: string; source: 'catalog' } | null; publishedSpecifications?: { label: string; value: string; verification: 'unverified' }[]; publishedDetails?: { name: string; brand: string; group: string; use: string; verify: string } };
type Evidence = { field: string; value: string; unit: string; model: string; manufacturerReference: string; citation: { url: string; viewerPage: number; publicAccess: 'unconfirmed' } };
export type LookupResult =
  | { outcome: 'unavailable'; reason: 'index_missing_or_invalid' }
  | { outcome: 'product_match'; product: ProductResult; verifiedFacts: Evidence[] }
  | { outcome: 'technical_answer'; product: ProductResult; answer: Evidence }
  | { outcome: 'catalog_answer'; product: ProductResult; answer: { label: string; value: string; source: 'catalog'; requiresConfirmation: true } }
  | { outcome: 'conflicting_evidence'; product: ProductResult; answer: Evidence; catalogValue: { label: string; value: string; source: 'catalog' }; reason: string }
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

type SpecKind = 'diameter' | 'pressure' | 'weight' | 'power' | 'speed' | 'voltage' | 'thickness' | 'compatibility';
function requestedKinds(text: string): SpecKind[] {
  const q = normalize(text); const kinds: SpecKind[] = [];
  const patterns: [SpecKind, RegExp][] = [
    ['diameter', /\b(diametros?|pulgadas?|rango|rangos|medidas?)\b/], ['pressure', /\b(presion|presiones)\b/],
    ['weight', /\b(peso|pesa)\b/], ['power', /\b(potencia)\b/], ['speed', /\b(velocidad)\b/],
    ['voltage', /\b(voltaje|tension)\b/], ['thickness', /\b(espesor)\b/], ['compatibility', /\b(compatibilidad|compatible)\b/],
  ];
  for (const [kind, pattern] of patterns) if (pattern.test(q)) kinds.push(kind);
  return kinds;
}
function catalogFact(product: ProductResult, kind: SpecKind, request: string): { label: string; value: string; source: 'catalog' } | undefined {
  const matches = (product.publishedSpecifications || []).filter(({ label, value }) => {
    const key = normalize(label);
    const query = normalize(request);
    if (/\b(maxim[ao]|minim[ao])\b/.test(query) && !key.split(' ').some(word => /^(maxim[ao]|minim[ao])$/.test(word) && query.split(' ').includes(word))) return false;
    if (kind === 'diameter') {
      // A family-wide range or an optional extension must not be attributed to this variant's standard range.
      return /\b(diametro|rango estandar)\b/.test(key) && !/opcional|familia|general/.test(key) && !/segun diametro|segun rodillos|dependiendo|variante/i.test(normalize(value));
    }
    return requestedKinds(key).includes(kind);
  });
  return matches.length === 1 ? { label: matches[0].label, value: matches[0].value, source: 'catalog' } : undefined;
}
function comparableRange(value: string, unit = ''): [number, number] | null {
  const text = value.toLowerCase().replace(/,/g, '.').replace(/[″”]/g, ' pulgadas ');
  const range = text.match(/(\d+(?:\.\d+)?)\s*(?:pulgadas?|inch(?:es)?|in|mm|milimetros?)?\s*(?:a|hasta|[-–—])\s*(\d+(?:\.\d+)?)/i);
  if (!range || /½|¼|¾|\//.test(text)) return null;
  const combined = normalize(text + ' ' + unit);
  const factor = /\b(mm|milimetros?)\b/.test(combined) && !/pulgada|inch/.test(combined) ? 1 / 25.4 : /pulgada|inch|\bin\b/.test(combined) ? 1 : null;
  return factor === null ? null : [Number(range[1]) * factor, Number(range[2]) * factor];
}

@Injectable()
export class CatalogLookupService implements OnModuleInit {
  private index: Catalog | null = null;
  private readonly publishedDescriptions = new Map<string, { code: string; description: string; details: { name: string; brand: string; group: string; use: string; verify: string }; specifications: { label: string; value: string; verification: 'unverified' }[] }>();
  constructor(@Inject('APP_CONFIG') private readonly config: AppConfig) {
    try { if (!config.catalogIndexSpacesKey) this.index = parseIndex(JSON.parse(readFileSync(config.catalogIndexPath, 'utf8'))); }
    catch { this.index = null; }
    try {
      const catalog = JSON.parse(readFileSync(resolve(__dirname, '../../web/src/catalogo.json'), 'utf8'));
      if (Array.isArray(catalog.products)) for (const product of catalog.products) {
        if (typeof product.id === 'string' && typeof product.sku === 'string') this.publishedDescriptions.set(product.id, { code: product.sku, description: typeof product.description === 'string' ? product.description.trim() : '', details: { name: String(product.name || '').slice(0, 200), brand: String(product.brand || '').slice(0, 120), group: String(product.group || '').slice(0, 120), use: String(product.use || '').slice(0, 500), verify: String(product.verify || '').slice(0, 500) }, specifications: Array.isArray(product.specifications) ? product.specifications.filter((item: unknown) => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string').slice(0, 20).map((item: string[]) => ({ label: item[0].slice(0, 120), value: item[1].slice(0, 240), verification: 'unverified' as const })) : [] });
      }
    } catch { /* Standalone API deployments can use the indexed catalog description. */ }
  }

  async onModuleInit(): Promise<void> {
    if (!this.config.catalogIndexSpacesKey) return;
    try {
      const { client, bucket } = spacesClient(process.env);
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: this.config.catalogIndexSpacesKey }), { abortSignal: AbortSignal.timeout(15000) });
        const maxBytes = 20 * 1024 * 1024;
        if (!result.Body || (result.ContentLength !== undefined && result.ContentLength > maxBytes)) throw new Error('unavailable');
        const chunks: Buffer[] = []; let size = 0;
        for await (const chunk of result.Body as AsyncIterable<Uint8Array>) { size += chunk.length; if (size > maxBytes) throw new Error('unavailable'); chunks.push(Buffer.from(chunk)); }
        this.index = parseIndex(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } finally { client.destroy(); }
    } catch { this.index = null; }
  }

  isAvailable(): boolean { return this.index !== null; }

  private outputProduct(product: Product): ProductResult {
    const output = outputProduct(product);
    const published = this.publishedDescriptions.get(product.productId);
    if (published?.code === product.code) { if (published.description) output.catalogDescription = { excerpt: published.description.slice(0, 5000), source: 'catalog' }; output.publishedSpecifications = published.specifications; output.publishedDetails = published.details; }
    return output;
  }

  productContext(productId: string): ProductResult | null {
    const product = this.index?.products.find((item) => item.productId === productId);
    return product ? this.outputProduct(product) : null;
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
    const matchingModels = this.index.products.filter((p) => tokenMatch(q, p.model) || normalize(p.productId) === q);
    const fullModels = matchingModels.filter((p) => normalize(p.model) === q || normalize(p.productId) === q);
    const exactModels = fullModels.length ? fullModels : matchingModels;
    const modelPrefix = q.split(' ').length >= 2 && /\d/.test(q)
      ? this.index.products.filter((p) => normalize(p.model).startsWith(q + ' ')) : [];
    let candidates = identifiers.length ? identifiers : exactModels.length ? exactModels : modelPrefix;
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
    if (candidates.length > 1) return { outcome: 'ambiguous', candidates: candidates.map((p) => this.outputProduct(p)), clarification: '¿Qué diámetro, material y tipo de trabajo necesita? Indique también el modelo o código si lo conoce.' };
    const product = candidates[0];
    const facts = verifiedEvidence(product, this.index.documents.find((d) => d.key === product.documentKey));
    const requested = normalize(specification ?? '');
    const textForSpec = requested || q.replace(normalize(product.code), '').replace(normalize(product.model), '');
    const kinds = requestedKinds(textForSpec);
    const specRequested = !!requested || kinds.length > 0;
    if (specRequested) {
      const output = this.outputProduct(product);
      if (kinds.length !== 1) return { outcome: 'insufficient_evidence', product: output, reason: 'No se puede confirmar cada especificación solicitada para esta variante.' };
      const kind = kinds[0];
      const verified = kind === 'diameter' ? facts.find((fact) => fact.field === 'model_specific_working_range') : undefined;
      const published = catalogFact(output, kind, textForSpec);
      if (verified && published) {
        const pdfRange = comparableRange(verified.value, verified.unit), catalogRange = comparableRange(published.value);
        if (!pdfRange || !catalogRange) return { outcome: 'insufficient_evidence', product: output, reason: 'No se pueden comparar con seguridad las unidades o el alcance de las fuentes.' };
        if (Math.abs(pdfRange[0] - catalogRange[0]) > 0.02 || Math.abs(pdfRange[1] - catalogRange[1]) > 0.02) return { outcome: 'conflicting_evidence', product: output, answer: verified, catalogValue: published, reason: 'Los rangos difieren; confirme la variante y el alcance de cada fuente.' };
      }
      const requestedMm = /\b(mm|milimetros?)\b/.test(normalize(query + ' ' + (specification || '')));
      if (verified) {
        if (requestedMm) { const range = comparableRange(verified.value, verified.unit); if (!range) return { outcome: 'insufficient_evidence', product: output, reason: 'No se pudo convertir de forma fiable la unidad solicitada.' }; return { outcome: 'technical_answer', product: output, answer: { ...verified, value: range.map(n => Number((n * 25.4).toFixed(1))).join('–'), unit: 'mm' } }; }
        return { outcome: 'technical_answer', product: output, answer: verified };
      }
      if (published) {
        const requestedInches = /\b(pulgadas?|inches|inch)\b/.test(normalize(query + ' ' + (specification || '')));
        if (requestedInches && /\bmm\b|milimetros?/.test(normalize(published.value)) && !/pulgadas?|inch/.test(normalize(published.value))) { const range = comparableRange(published.value); if (!range) return { outcome: 'insufficient_evidence', product: output, reason: 'No se pudo convertir de forma fiable la unidad solicitada.' }; return { outcome: 'catalog_answer', product: output, answer: { ...published, value: range.map(n => Number(n.toFixed(2))).join('–') + ' pulgadas', requiresConfirmation: true } }; }
        if (requestedMm && !/\bmm\b|milimetros?/.test(normalize(published.value))) { const range = comparableRange(published.value); if (!range) return { outcome: 'insufficient_evidence', product: output, reason: 'No se pudo convertir de forma fiable la unidad solicitada.' }; return { outcome: 'catalog_answer', product: output, answer: { ...published, value: range.map(n => Number((n * 25.4).toFixed(1))).join('–') + ' mm', requiresConfirmation: true } }; }
        return { outcome: 'catalog_answer', product: output, answer: { ...published, requiresConfirmation: true } };
      }
      return { outcome: 'insufficient_evidence', product: output, reason: 'La especificación solicitada no está disponible para este modelo o variante.' };
    }
    return { outcome: 'product_match', product: this.outputProduct(product), verifiedFacts: facts };
  }
}
