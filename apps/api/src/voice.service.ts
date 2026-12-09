import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { AppConfig } from './config';
import { CatalogLookupService } from './catalog-lookup.service';
import { makeQuoteProposal, QuoteProposal } from './quote-proposal';

const instructions = 'Sos asistente de Corderaguas. Interpretá las fichas aunque estén en inglés y respondé siempre en español de Costa Rica, breve y claro. Para toda pregunta de productos llamá consultar_catalogo, conservando la pregunta original completa, el código, la especificación solicitada y cualquier medida indicada. Si pide cotizar, indicá quote_requested y conservá el modelo y la cantidad explícita al llamar; si falta el modelo o la cantidad, preguntá y no supongás. El producto solo se agrega si la persona pulsa el botón. Usá la descripción del catálogo solo para propósito y usos generales. Dimensiones, presiones, tolerancias y compatibilidad requieren evidencia técnica verificada para la variante específica. No atribuyás valores generales a otra variante. Si no hay evidencia decí que no está confirmado; si hay ambigüedad pedí aclaración. Cuando corresponda mencioná la página citada. No inventés datos.';
const sessionConfig = { type: 'realtime', instructions, audio: { input: { turn_detection: { type: 'server_vad', threshold: 0.65, silence_duration_ms: 700, create_response: true, interrupt_response: false } }, output: { voice: 'marin' } }, tools: [{ type: 'function', name: 'consultar_catalogo', description: 'Consulta productos y datos técnicos verificados. Conserva la pregunta completa, código y medidas.', parameters: { type: 'object', properties: { question: { type: 'string', description: 'Pregunta original completa incluyendo código, cantidad explícita y medidas; incorporá el modelo aclarado en el contexto.' }, specification: { type: 'string', description: 'Especificación solicitada, si corresponde' }, quote_requested: { type: 'boolean', description: 'La persona solicita cotizar el producto.' } }, required: ['question'], additionalProperties: false } }], tool_choice: 'required', max_output_tokens: 2048 };
type Active = { id: string; callId?: string; ws?: WebSocket; timer: NodeJS.Timeout; contextProductId?: string; resultProductIds?: string[]; citation?: { page: number; publicAccess: string }; quoteProposal?: QuoteProposal | null; state: 'connecting' | 'connected' | 'ended'; handled: Set<string> };

@Injectable()
export class VoiceService implements OnModuleDestroy {
  readonly token = randomBytes(24).toString('hex');
  private active: Active | null = null;
  private attempts: number[] = [];
  private ended = new Map<string, { reason: 'duration_limit' | 'sideband_error' | 'sideband_closed'; expiresAt: number }>();
  constructor(@Inject('APP_CONFIG') private readonly config: AppConfig, private readonly lookup: CatalogLookupService) {}
  enabled(): boolean { return this.config.voiceEnabled && !!process.env.OPENAI_API_KEY; }
  status(id: string): { state: string; reason?: string; citation?: { page: number; publicAccess: string }; quoteProposal?: QuoteProposal | null; resultProductIds?: string[] } | null {
    if (this.active?.id === id) return { state: this.active.state, citation: this.active.citation, quoteProposal: this.active.quoteProposal, resultProductIds: this.active.resultProductIds };
    const ended = this.ended.get(id);
    if (!ended) return null;
    if (ended.expiresAt <= Date.now()) { this.ended.delete(id); return null; }
    return { state: 'ended', reason: ended.reason };
  }
  async start(sdp: string, contextProductId?: string): Promise<{ id: string; sdp: string }> {
    if (!this.enabled()) throw new Error('unavailable');
    if (typeof sdp !== 'string' || sdp.length > 30000 || !sdp.startsWith('v=0')) throw new Error('invalid');
    const context = contextProductId ? this.lookup.productContext(contextProductId) : null;
    if (contextProductId && !context) throw new Error('invalid');
    const now = Date.now(); this.attempts = this.attempts.filter((n) => n > now - 600000);
    if (this.active || this.attempts.length >= 5) throw new Error('limit');
    this.attempts.push(now);
    const id = randomBytes(24).toString('hex');
    for (const [key, record] of this.ended) if (record.expiresAt <= now) this.ended.delete(key);
    const current: Active = { id, state: 'connecting', contextProductId: context?.productId, handled: new Set(), timer: setTimeout(() => { void this.stop(id, 'duration_limit'); }, 120000) };
    this.active = current;
    try {
      const form = new FormData(); form.set('sdp', sdp); form.set('session', JSON.stringify({ ...sessionConfig, instructions: context ? `${instructions} La página actual corresponde a ${context.code}, ${context.model}; si la persona se refiere a este equipo sin nombrar otro, usá ese contexto.` : instructions, model: this.config.realtimeModel }));
      const response = await fetch('https://api.openai.com/v1/realtime/calls', { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('provider');
      const location = response.headers.get('location') || '';
      const match = location.match(/\/v1\/realtime\/calls\/(rtc_[A-Za-z0-9_-]+)$/);
      if (!match) throw new Error('provider');
      current.callId = match[1];
      const answer = await response.text();
      if (this.active !== current) { await this.hangup(current.callId); throw new Error('expired'); }
      const ws = new WebSocket(`wss://api.openai.com/v1/realtime?call_id=${encodeURIComponent(current.callId)}`, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, handshakeTimeout: 10000, maxPayload: 1024 * 1024 });
      current.ws = ws;
      ws.on('message', (data) => this.handleMessage(current, data.toString()));
      ws.on('error', () => { void this.stop(id, 'sideband_error'); });
      ws.on('close', () => { if (this.active === current) void this.stop(id, 'sideband_closed'); });
      await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', () => reject(new Error('provider'))); ws.once('close', () => reject(new Error('provider'))); });
      if (this.active !== current) throw new Error('expired');
      current.state = 'connected';
      return { id, sdp: answer };
    } catch { await this.stop(id); throw new Error('unavailable'); }
  }
  private handleMessage(current: Active, raw: string): void {
    if (this.active !== current) return;
    try {
      const event = JSON.parse(raw);
      if (event.type !== 'response.done' || event.response?.status !== 'completed' || !Array.isArray(event.response.output)) return;
      let answered = false;
      for (const item of event.response.output) {
        if (item.type !== 'function_call' || item.name !== 'consultar_catalogo' || typeof item.call_id !== 'string' || current.handled.has(item.call_id)) continue;
        current.handled.add(item.call_id);
        let result: unknown = { outcome: 'insufficient_evidence', reason: 'Consulta inválida.' };
        try {
          const args = JSON.parse(item.arguments);
          if (args && typeof args.question === 'string' && args.question.length > 0 && args.question.length <= 1000 && (args.specification === undefined || typeof args.specification === 'string' && args.specification.length <= 150) && (args.quote_requested === undefined || typeof args.quote_requested === 'boolean') && Object.keys(args).every((k) => ['question', 'specification', 'quote_requested'].includes(k))) {
            const lookupResult = this.lookup.lookupWithContext(args.question, args.quote_requested ? undefined : args.specification, current.contextProductId);
            result = lookupResult;
            current.resultProductIds = lookupResult.outcome === 'ambiguous' ? lookupResult.candidates.map((candidate) => candidate.productId) : [];
            current.quoteProposal = args.quote_requested ? makeQuoteProposal(result as ReturnType<CatalogLookupService['lookup']>, args.question) : null;
            if (typeof result === 'object' && result !== null && 'outcome' in result && result.outcome === 'technical_answer' && 'answer' in result) {
              const answer = result.answer as { citation: { viewerPage: number; publicAccess: string } };
              current.citation = { page: answer.citation.viewerPage, publicAccess: answer.citation.publicAccess };
            } else current.citation = undefined;
            if (args.quote_requested) result = { lookup: result, quoteProposal: current.quoteProposal, clarification: current.quoteProposal?.quantity ? null : 'Confirmá el modelo y la cantidad antes de agregar a la cotización.' };
          }
        } catch { /* Invalid arguments receive a safe result. */ }
        current.ws?.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify(result) } }));
        answered = true;
      }
      if (answered) current.ws?.send(JSON.stringify({ type: 'response.create', response: { tool_choice: 'none' } }));
    } catch { /* Never log provider events or customer speech. */ }
  }
  private async hangup(callId: string): Promise<void> {
    try { await fetch(`https://api.openai.com/v1/realtime/calls/${encodeURIComponent(callId)}/hangup`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, signal: AbortSignal.timeout(5000) }); } catch { /* Best effort; browser connection is also closed. */ }
  }
  async stop(id: string, reason?: 'duration_limit' | 'sideband_error' | 'sideband_closed'): Promise<void> {
    const current = this.active;
    if (!current || current.id !== id) return;
    this.active = null; current.state = 'ended'; clearTimeout(current.timer);
    if (reason) this.ended.set(id, { reason, expiresAt: Date.now() + 300000 });
    current.ws?.removeAllListeners(); current.ws?.on('error', () => {}); current.ws?.close();
    if (current.callId) await this.hangup(current.callId);
  }
  onModuleDestroy(): void { if (this.active) void this.stop(this.active.id); }
}
