import { Body, Controller, HttpCode, HttpException, Post, Req } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isIP } from 'node:net';

type Product = { id: string; name: string; sku: string; brand: string; photo?: string; manufacturerReference?: string };
const origin = 'https://catalogo.costarica.lambtech.us';
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const buckets = new Map<string, number[]>();
function limit(key: string, max: number, now: number): boolean {
  const times = (buckets.get(key) || []).filter(t => now - t < 600000);
  if (times.length >= max) { buckets.set(key, times); return false; }
  times.push(now); buckets.set(key, times); return true;
}
@Controller('quotes')
export class QuoteController {
  @Post()
  @HttpCode(202)
  async submit(@Body() body: any, @Req() req: any): Promise<{ accepted: boolean }> {
    const now = Date.now();
    for (const [key, times] of buckets) if (!times.some(t => now - t < 600000)) buckets.delete(key);
    const ip = typeof req.ip === 'string' && isIP(req.ip.replace(/^::ffff:/, '')) ? req.ip : 'unknown';
    if (!limit('global', 100, now) || !limit('ip:' + ip, 5, now)) throw new HttpException('Demasiadas solicitudes. Intentá más tarde.', 429);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpException('Solicitud inválida', 400);
    if (body.website) return { accepted: true };
    const field = (v: unknown, max: number) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !/[\r\n\x00-\x1f]/.test(v);
    if (body.specialRequest !== undefined && (typeof body.specialRequest !== 'string' || body.specialRequest.length > 1000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.specialRequest))) throw new HttpException('Solicitud inválida', 400);
    if (!['email', 'whatsapp'].includes(body.channel) || !field(body.fullName, 150) || !field(body.email, 254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) || (body.company !== '' && !field(body.company, 150)) || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) throw new HttpException('Solicitud inválida', 400);
    let catalog: Product[];
    try { catalog = JSON.parse(readFileSync(resolve(__dirname, '../../web/src/catalogo.json'), 'utf8')).products; } catch { throw new HttpException('Servicio no disponible', 503); }
    const seen = new Set<string>();
    const items: { product: Product; quantity: number }[] = [];
    for (const item of body.items) {
      if (!item || typeof item.id !== 'string' || seen.has(item.id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99999) throw new HttpException('Solicitud inválida', 400);
      const product = catalog.find(p => p.id === item.id);
      if (!product) throw new HttpException('Solicitud inválida', 400);
      seen.add(item.id); items.push({ product, quantity: item.quantity });
    }
    const key = process.env.RESEND_API_KEY, from = process.env.QUOTE_EMAIL_FROM, to = process.env.QUOTE_EMAIL_TO, cc = process.env.QUOTE_EMAIL_CC?.trim();
    const validAddress = (address: string) => address.length <= 254 && /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(address);
    if (!key || !from || !to || /[\r\n]/.test(from) || !validAddress(to) || (cc && !validAddress(cc))) throw new HttpException('Servicio no disponible', 503);
    const rows = items.map(({ product: p, quantity }) => {
      const url = new URL('/productos/' + encodeURIComponent(p.id) + '/', origin).href;
      let image = '';
      if (p.photo) { try { const photo = new URL(p.photo, origin); if (photo.protocol === 'https:' && [new URL(origin).hostname, 'www.corderaguas.com'].includes(photo.hostname)) image = `<br><img src="${escapeHtml(photo.href)}" alt="" width="120">`; } catch {} }
      return `<li><a href="${escapeHtml(url)}">${escapeHtml(p.brand + ' ' + p.name)}</a> (${escapeHtml(p.sku)}) — Cantidad: ${quantity}${p.manufacturerReference ? ' — Ref. fabricante: ' + escapeHtml(p.manufacturerReference) : ''}${image}</li>`;
    }).join('');
    const html = `<h1>Solicitud del catálogo digital de Corderaguas</h1><p>Canal elegido: ${body.channel === 'whatsapp' ? 'WhatsApp' : 'correo'}<br>Nombre: ${escapeHtml(body.fullName.trim())}<br>Correo: ${escapeHtml(body.email.trim())}<br>Empresa: ${escapeHtml(body.company.trim() || 'No indicada')}</p>${body.specialRequest?.trim() ? `<p><strong>Solicitud especial:</strong><br>${escapeHtml(body.specialRequest.trim()).replace(/\r\n|\r|\n/g, '<br>')}</p>` : ''}<ul>${rows}</ul>`;
    try {
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], ...(cc && cc.toLowerCase() !== to.toLowerCase() ? { cc: [cc] } : {}), reply_to: body.email.trim(), subject: 'Nueva solicitud de cotización — Catálogo digital Corderaguas', html }), signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('send failed');
    } catch { throw new HttpException('No se pudo enviar la solicitud', 503); }
    // The internal notification is the submission record. A confirmation failure must
    // not invite a retry that would duplicate an already accepted request.
    const confirmation = `<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#f1f4f9;font-family:Arial,Helvetica,sans-serif;color:#19254b;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f4f9;"><tr><td align="center" style="padding:32px 16px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;"><tr><td style="padding:28px 32px;border-bottom:4px solid #f58425;"><img src="https://www.corderaguas.com/wp-content/uploads/2026/09/cropped-Nuevo-Logo-CorderAguas-scaled-1-2048x613.png" width="190" alt="Corderaguas" style="display:block;width:190px;max-width:100%;height:auto;"></td></tr><tr><td style="padding:36px 32px 32px;"><p style="margin:0 0 12px;color:#e56b18;font-size:13px;font-weight:bold;letter-spacing:1px;">CATÁLOGO DIGITAL</p><h1 style="margin:0 0 24px;font-size:26px;line-height:1.25;color:#19254b;">Recibimos su solicitud de cotización</h1><p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hola ${escapeHtml(body.fullName.trim())},</p><p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Gracias por contactar a Corderaguas. Recibimos su solicitud desde nuestro catálogo digital y nos pondremos en contacto con usted pronto.</p><p style="margin:0 0 20px;font-size:16px;line-height:1.6;">¿Quiere conversar con nosotros?</p><table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#198754" style="border-radius:6px;"><a href="https://wa.me/50684585045" style="display:inline-block;padding:14px 20px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;">Conversar por WhatsApp</a></td></tr></table><p style="margin:28px 0 14px;font-size:16px;line-height:1.6;">¿Desea seguir navegando o buscar más opciones?</p><table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#19254b" style="border-radius:6px;"><a href="https://catalogo.costarica.lambtech.us/" style="display:inline-block;padding:14px 20px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;">Explorar el catálogo</a></td></tr></table><p style="margin:30px 0 0;font-size:15px;line-height:1.5;">Equipo de Corderaguas</p></td></tr></table><p style="margin:18px 0 0;color:#65718a;font-size:12px;line-height:1.5;">Corderaguas · Catálogo digital</p></td></tr></table></body></html>`;
    try {
      const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [body.email.trim()], subject: 'Recibimos su solicitud de cotización — Corderaguas', html: confirmation }), signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('confirmation failed');
    } catch { console.warn('Quote confirmation email could not be sent'); }
    return { accepted: true };
  }
}
