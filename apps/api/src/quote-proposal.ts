import { LookupResult } from './catalog-lookup.service';

export type QuoteProposal = { productId: string; code: string; model: string; quantity: number | null };

export function quoteQuantity(question: string): number | null {
  const text = question.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words: Record<string, number> = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
  const number = '(\\d{1,5}|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)';
  const matches = [...text.matchAll(new RegExp(`\\b${number}\\s+(?:unidades?|equipos?|piezas?)\\b`, 'g')),
    ...text.matchAll(new RegExp(`\\b(?:quiero|necesito|ocupo|cotizar|cotizame)\\s+(?:cotizar\\s+)?${number}(?!\\s*(?:pulgadas?|mm|cm|metros?|bar|psi)\\b)(?=\\s+(?:de\\b|del\\b|la\\b|el\\b|[a-z])|\\s*$)`, 'g'))];
  const quantities = matches.map((m) => words[m[1]] ?? Number(m[1])).filter((n) => Number.isInteger(n) && n >= 1 && n <= 99999);
  if (quantities.length === 0 && /^(\d{1,5}|un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)$/.test(text.trim())) {
    const answer = words[text.trim()] ?? Number(text.trim());
    return answer >= 1 && answer <= 99999 ? answer : null;
  }
  return quantities.length && quantities.every((n) => n === quantities[0]) ? quantities[0] : null;
}

export function makeQuoteProposal(result: LookupResult, question: string): QuoteProposal | null {
  if (result.outcome !== 'product_match' && result.outcome !== 'technical_answer' && !(result.outcome === 'insufficient_evidence' && result.product)) return null;
  if (!result.product) return null;
  return { productId: result.product.productId, code: result.product.code, model: result.product.model, quantity: quoteQuantity(question) };
}
