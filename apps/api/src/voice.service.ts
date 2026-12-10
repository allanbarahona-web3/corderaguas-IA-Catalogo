import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import WebSocket from 'ws';
import { AppConfig } from './config';
import { CatalogLookupService } from './catalog-lookup.service';
import { makeQuoteProposal, QuoteProposal } from './quote-proposal';

const instructions = 'Sos asistente de Corderaguas. Interpretá las fichas aunque estén en inglés y respondé siempre en español de Costa Rica, breve y claro. Para toda pregunta de productos llamá consultar_catalogo, conservando la pregunta original completa, el código, la especificación solicitada y cualquier medida indicada. Si solicita WhatsApp o hablar con un representante llamá solicitar_whatsapp, incluso después de una respuesta satisfactoria. Si pide ver opciones o navegar productos, indicá show_options_requested al consultar el catálogo; para mostrar una búsqueda anterior llamá mostrar_opciones. No muestres opciones solo porque una respuesta sea ambigua. Si pide cotizar, indicá quote_requested y conservá el modelo y la cantidad explícita al llamar; si falta el modelo o la cantidad, preguntá y no supongás. El producto solo se agrega si la persona pulsa el botón. Usá la descripción del catálogo solo para propósito y usos generales. Dimensiones, presiones, tolerancias y compatibilidad requieren evidencia técnica verificada para la variante específica. No atribuyás valores generales a otra variante. Las publishedSpecifications son datos publicados en la página, no evidencia técnica verificada: podés indicar que la página los publica, aclarando explícitamente que requieren confirmación para esta variante. Nunca los presentes como valores técnicamente confirmados. Si no hay evidencia suficiente para confirmar una respuesta, decí exactamente: Si querés, te puedo poner en contacto con un representante de Corderaguas por WhatsApp. Si hay ambigüedad pedí aclaración. Cuando corresponda mencioná la página citada. No inventés datos.';
const sessionConfig = { type: 'realtime', instructions, audio: { input: { noise_reduction: { type: 'near_field' }, transcription: { model: 'gpt-4o-mini-transcribe', language: 'es' }, turn_detection: { type: 'server_vad', threshold: 0.65, silence_duration_ms: 700, create_response: false, interrupt_response: false } }, output: { voice: 'marin' } }, tools: [{ type: 'function', name: 'consultar_catalogo', description: 'Consulta productos y datos técnicos verificados. Conserva la pregunta completa, código y medidas.', parameters: { type: 'object', properties: { question: { type: 'string', description: 'Pregunta original completa incluyendo código, cantidad explícita y medidas; incorporá el modelo aclarado en el contexto.' }, specification: { type: 'string', description: 'Especificación solicitada, si corresponde' }, quote_requested: { type: 'boolean', description: 'La persona solicita cotizar el producto.' }, show_options_requested: { type: 'boolean', description: 'La persona pide ver o navegar opciones de productos.' } }, required: ['question'], additionalProperties: false } }, { type: 'function', name: 'solicitar_whatsapp', description: 'Muestra el botón para contactar a un representante por WhatsApp cuando la persona lo solicita.', parameters: { type: 'object', properties: {}, additionalProperties: false } }, { type: 'function', name: 'mostrar_opciones', description: 'Muestra productos encontrados solo cuando la persona pide ver o navegar opciones.', parameters: { type: 'object', properties: {}, additionalProperties: false } }], tool_choice: 'required', max_output_tokens: 2048 };
type Active = { id: string; callId?: string; ws?: WebSocket; timer: NodeJS.Timeout; ownerToken?: string; expiresAt?: number; contextProductId?: string; resultProductIds?: string[]; showResults?: boolean; lastTopic?: string; lastProductId?: string; handoff?: { productId?: string; topic?: string }; citation?: { page: number; publicAccess: string }; quoteProposal?: QuoteProposal | null; state: 'connecting' | 'connected' | 'ended'; handled: Set<string> };

@Injectable()
export class VoiceService implements OnModuleDestroy {
  readonly token = randomBytes(24).toString('hex');
  private active = new Map<string, Active>();
  private attempts: number[] = [];
  private authAttempts: number[] = [];
  private grants = new Map<string, number>();
  private ended = new Map<string, { reason: 'duration_limit' | 'sideband_error' | 'sideband_closed'; expiresAt: number; ownerToken?: string }>();
  constructor(@Inject('APP_CONFIG') private readonly config: AppConfig, @Inject(CatalogLookupService) private readonly lookup: CatalogLookupService) {}
  enabled(): boolean { return this.config.voiceEnabled && !!process.env.OPENAI_API_KEY; }
  issuePublicGrant(): string | null {
    if (!this.enabled() || !this.config.voicePublicAccess) return null;
    const now = Date.now();
    for (const [key, expiry] of this.grants) if (expiry <= now) this.grants.delete(key);
    if (this.grants.size >= 100) return null;
    const token = randomBytes(32).toString('hex'); this.grants.set(token, now + 600000); return token;
  }
  authorizeBeta(code: unknown): string | null {
    const now = Date.now(); this.authAttempts = this.authAttempts.filter(t => t > now - 600000);
    if (!this.enabled() || !this.config.voiceBetaAccessCode || this.authAttempts.length >= 30 || typeof code !== 'string' || code.length > 256) return null;
    this.authAttempts.push(now);
    const supplied = createHash('sha256').update(code).digest();
    const expected = createHash('sha256').update(this.config.voiceBetaAccessCode).digest();
    if (!timingSafeEqual(supplied, expected)) return null;
    for (const [key, expiry] of this.grants) if (expiry <= now) this.grants.delete(key);
    if (this.grants.size >= 100) return null;
    const token = randomBytes(32).toString('hex'); this.grants.set(token, now + 600000); return token;
  }
  acceptsToken(token: unknown, beta: boolean): boolean {
    if (typeof token !== 'string') return false;
    if (!beta) return token === this.token;
    const expiry = this.grants.get(token); if (!expiry || expiry <= Date.now()) { this.grants.delete(token); return false; }
    return true;
  }
  extendBetaGrant(token: string): void {
    const expiry = this.grants.get(token);
    if (expiry && expiry > Date.now()) this.grants.set(token, Math.max(expiry, Date.now() + 180000));
  }
  status(id: string, ownerToken?: string): { state: string; reason?: string; citation?: { page: number; publicAccess: string }; quoteProposal?: QuoteProposal | null; resultProductIds?: string[]; showResults?: boolean; remainingSeconds?: number; handoff?: { productId?: string; topic?: string } } | null {
    const current = this.active.get(id);
    if (current && ownerToken !== undefined && current.ownerToken !== ownerToken) return null;
    if (current) return { state: current.state, citation: current.citation, quoteProposal: current.quoteProposal, resultProductIds: current.resultProductIds, showResults: current.showResults, remainingSeconds: current.expiresAt === undefined ? undefined : Math.max(0, Math.ceil((current.expiresAt - Date.now()) / 1000)), handoff: current.handoff };
    const ended = this.ended.get(id);
    if (!ended || (ownerToken !== undefined && ended.ownerToken !== ownerToken)) return null;
    if (ended.expiresAt <= Date.now()) { this.ended.delete(id); return null; }
    return { state: 'ended', reason: ended.reason };
  }
  async start(sdp: string, contextProductId?: string, ownerToken?: string): Promise<{ id: string; sdp: string }> {
    if (!this.enabled()) throw new Error('unavailable');
    if (!this.lookup.isAvailable()) throw new Error('unavailable');
    if (typeof sdp !== 'string' || sdp.length > 30000 || !sdp.startsWith('v=0')) throw new Error('invalid');
    const context = contextProductId ? this.lookup.productContext(contextProductId) : null;
    if (contextProductId && !context) throw new Error('invalid');
    const now = Date.now(); this.attempts = this.attempts.filter((n) => n > now - 600000);
    if (this.active.size >= 5 || this.attempts.length >= 5) throw new Error('limit');
    this.attempts.push(now);
    const id = randomBytes(24).toString('hex');
    for (const [key, record] of this.ended) if (record.expiresAt <= now) this.ended.delete(key);
    const current: Active = { id, state: 'connecting', ownerToken, contextProductId: context?.productId, handled: new Set(), timer: setTimeout(() => { void this.stop(id, 'duration_limit'); }, 120000) };
    this.active.set(id, current);
    try {
      const form = new FormData(); form.set('sdp', sdp); form.set('session', JSON.stringify({ ...sessionConfig, instructions: context ? `${instructions} La página actual corresponde a ${context.code}, ${context.model}; si la persona se refiere a este equipo sin nombrar otro, usá ese contexto.` : instructions, model: this.config.realtimeModel }));
      const response = await fetch('https://api.openai.com/v1/realtime/calls', { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('provider');
      const location = response.headers.get('location') || '';
      const match = location.match(/\/v1\/realtime\/calls\/(rtc_[A-Za-z0-9_-]+)$/);
      if (!match) throw new Error('provider');
      current.callId = match[1];
      const answer = await response.text();
      if (this.active.get(id) !== current) { await this.hangup(current.callId); throw new Error('expired'); }
      const ws = new WebSocket(`wss://api.openai.com/v1/realtime?call_id=${encodeURIComponent(current.callId)}`, { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, handshakeTimeout: 10000, maxPayload: 1024 * 1024 });
      current.ws = ws;
      ws.on('message', (data) => this.handleMessage(current, data.toString()));
      ws.on('error', () => { void this.stop(id, 'sideband_error'); });
      ws.on('close', () => { if (this.active.get(id) === current) void this.stop(id, 'sideband_closed'); });
      await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', () => reject(new Error('provider'))); ws.once('close', () => reject(new Error('provider'))); });
      if (this.active.get(id) !== current) throw new Error('expired');
      clearTimeout(current.timer);
      const durationMs = (this.config.voiceSessionSeconds ?? 120) * 1000;
      current.expiresAt = Date.now() + durationMs;
      current.timer = setTimeout(() => { void this.stop(id, 'duration_limit'); }, durationMs);
      current.state = 'connected';
      return { id, sdp: answer };
    } catch { await this.stop(id); throw new Error('unavailable'); }
  }
  private handleMessage(current: Active, raw: string): void {
    if (this.active.get(current.id) !== current) return;
    try {
      const event = JSON.parse(raw);
      if (event.type !== 'response.done' || event.response?.status !== 'completed' || !Array.isArray(event.response.output)) return;
      let answered = false, responseInstruction: string | undefined;
      for (const item of event.response.output) {
        if (item.type !== 'function_call' || !['consultar_catalogo', 'solicitar_whatsapp', 'mostrar_opciones'].includes(item.name) || typeof item.call_id !== 'string' || current.handled.has(item.call_id)) continue;
        current.handled.add(item.call_id);
        if (item.name === 'mostrar_opciones') {
          current.showResults = !!current.resultProductIds?.length;
          current.ws?.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify({ outcome: current.showResults ? 'options_ready' : 'no_options' }) } }));
          responseInstruction = current.showResults ? 'Indicá que las opciones están disponibles para seleccionar.' : 'Explicá que no hay opciones para mostrar todavía.';
          answered = true; continue;
        }
        if (item.name === 'solicitar_whatsapp') {
          current.handoff = { productId: current.lastProductId || current.contextProductId, topic: current.lastTopic };
          current.ws?.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify({ outcome: 'handoff_ready' }) } }));
          responseInstruction = 'Indicá que el botón Consultar por WhatsApp está disponible y que la persona debe pulsarlo para abrir el borrador.';
          answered = true; continue;
        }
        let result: unknown = { outcome: 'insufficient_evidence', reason: 'Consulta inválida.' };
        try {
          const args = JSON.parse(item.arguments);
          if (args && typeof args.question === 'string' && args.question.length > 0 && args.question.length <= 1000 && (args.specification === undefined || typeof args.specification === 'string' && args.specification.length <= 150) && (args.quote_requested === undefined || typeof args.quote_requested === 'boolean') && (args.show_options_requested === undefined || typeof args.show_options_requested === 'boolean') && Object.keys(args).every((k) => ['question', 'specification', 'quote_requested', 'show_options_requested'].includes(k))) {
            const lookupResult = this.lookup.lookupWithContext(args.question, args.quote_requested ? undefined : args.specification, current.contextProductId);
            result = lookupResult;
            const needsHandoff = !args.quote_requested && ['unavailable', 'insufficient_evidence', 'conflicting_evidence'].includes(lookupResult.outcome);
            const topic = typeof args.specification === 'string' && args.specification.trim().length <= 80 && /^[\p{L}\p{N}\s-]+$/u.test(args.specification.trim()) ? args.specification.trim() : undefined;
            const resolvedProductId = 'product' in lookupResult && lookupResult.product ? lookupResult.product.productId : current.lastProductId || current.contextProductId;
            if (resolvedProductId !== current.lastProductId) current.lastTopic = undefined;
            current.lastProductId = resolvedProductId;
            current.lastTopic = topic || current.lastTopic;
            if (needsHandoff) { responseInstruction = 'Indicá qué información está disponible, distinguí la evidencia verificada del catálogo y cualquier conflicto, y decí: Si querés, te puedo poner en contacto con un representante de Corderaguas por WhatsApp.'; }
            else if (lookupResult.outcome === 'catalog_answer') responseInstruction = 'Atribuí explícitamente el valor al catálogo y aclarà que requiere confirmación para esta variante.';
            else if (lookupResult.outcome === 'technical_answer') responseInstruction = 'Respondé con el dato verificado y el número de página de la ficha.';
            current.resultProductIds = lookupResult.outcome === 'ambiguous' ? lookupResult.candidates.map((candidate) => candidate.productId) : args.show_options_requested && 'product' in lookupResult && lookupResult.product ? [lookupResult.product.productId] : [];
            current.showResults = !!args.show_options_requested && current.resultProductIds.length > 0;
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
      if (answered) current.ws?.send(JSON.stringify({ type: 'response.create', response: responseInstruction ? { tool_choice: 'none', instructions: responseInstruction } : { tool_choice: 'none' } }));
    } catch { /* Never log provider events or customer speech. */ }
  }
  private async hangup(callId: string): Promise<void> {
    try { await fetch(`https://api.openai.com/v1/realtime/calls/${encodeURIComponent(callId)}/hangup`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, signal: AbortSignal.timeout(5000) }); } catch { /* Best effort; browser connection is also closed. */ }
  }
  async stop(id: string, reason?: 'duration_limit' | 'sideband_error' | 'sideband_closed', ownerToken?: string): Promise<void> {
    const current = this.active.get(id);
    if (!current || (ownerToken !== undefined && current.ownerToken !== ownerToken)) return;
    this.active.delete(id); current.state = 'ended'; clearTimeout(current.timer);
    if (reason) this.ended.set(id, { reason, expiresAt: Date.now() + 300000, ownerToken: current.ownerToken });
    current.ws?.removeAllListeners(); current.ws?.on('error', () => {}); current.ws?.close();
    if (current.callId) await this.hangup(current.callId);
  }
  onModuleDestroy(): void { for (const id of this.active.keys()) void this.stop(id); }
}
