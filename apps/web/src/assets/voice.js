const products = JSON.parse(document.body.dataset.voiceProducts || '{}');
const context = document.body.dataset.voiceContext || '';
const dialog = document.querySelector('[data-voice-dialog]');
const frame = dialog?.querySelector('[data-voice-frame]');
const error = dialog?.querySelector('[data-voice-error]');
const retry = dialog?.querySelector('[data-voice-retry]');
const results = dialog?.querySelector('[data-voice-results]');
const proposal = dialog?.querySelector('[data-voice-proposal]');
const proposalText = dialog?.querySelector('[data-voice-proposal-text]');
const confirm = dialog?.querySelector('[data-voice-confirm]');
const handoff = dialog?.querySelector('[data-voice-handoff]');
const toggle = dialog?.querySelector('[data-voice-toggle]');
const warning = dialog?.querySelector('[data-voice-warning]');
const whatsapp = document.body.dataset.voiceWhatsapp || '';
const configuredApi = document.body.dataset.voiceApi || '';
const apiOrigin = configuredApi || location.origin;
const remoteVoice = apiOrigin !== location.origin;
const voiceUrl = remoteVoice ? apiOrigin + '/voice?parent_origin=' + encodeURIComponent(location.origin) : '/voice';
function sendVoiceCommand(type, extra = {}) { frame?.contentWindow?.postMessage({ type, ...extra }, apiOrigin); }
let generation = 0, pendingStream, previousResults = '', previousProposal = '', handoffShown = false, frameReady = false;
const phoneSize = window.matchMedia('(max-width: 600px)');
function syncFrameSize() { if (remoteVoice) { if (frameReady) sendVoiceCommand('corderaguas-voice-layout', { compact: dialog.classList.contains('is-compact'), phone: phoneSize.matches }); } else frame.contentDocument?.body?.classList.toggle('compact-phone', phoneSize.matches); }
function setCompact(compact) {
  dialog.classList.toggle('is-compact', compact);
  toggle.textContent = compact ? 'Ver controles' : 'Minimizar';
  toggle.setAttribute('aria-expanded', String(!compact));
  if (!remoteVoice) frame.contentDocument?.body?.classList.toggle('compact', compact);
  syncFrameSize();
}
phoneSize.addEventListener('change', syncFrameSize);
frame?.addEventListener('load', () => {
  if (remoteVoice) return;
  if (frame.src !== new URL(voiceUrl, location.href).href) return;
  frameReady = true;
  frame.contentDocument?.body?.classList.toggle('compact', dialog.classList.contains('is-compact'));
  syncFrameSize();
  frame.contentDocument?.body?.addEventListener('click', () => { if (dialog.classList.contains('is-compact')) setCompact(false); });
});
fetch(apiOrigin + '/voice/availability', { cache: 'no-store', credentials: 'omit' })
  .then(response => response.ok ? response.json() : null)
  .then(status => {
    if (status?.enabled !== true) return;
    if (frame) frame.src = voiceUrl;
    document.querySelectorAll('[data-voice-open]').forEach(button => { button.hidden = false; });
  })
  .catch(() => {});
toggle?.addEventListener('click', () => setCompact(!dialog.classList.contains('is-compact')));
dialog?.querySelector('[data-voice-bubble]')?.addEventListener('click', () => setCompact(false));

async function openVoice(retryAttempt = false, trigger = null) {
  if (!dialog || !frame) return;
  if (dialog.open && !retryAttempt) { setCompact(false); return; }
  const run = ++generation;
  if (!dialog.open) {
    const from = trigger?.getBoundingClientRect();
    setCompact(true); dialog.show();
    if (from && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const to = dialog.getBoundingClientRect();
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      dialog.animate([{ translate: `${dx}px ${dy}px`, scale: '.35', opacity: 0 }, { translate: '0 0', scale: '1', opacity: 1 }], { duration: 600, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }
  retry.hidden = true; error.textContent = 'Solicitando permiso para el micrófono…';
  try {
    if (remoteVoice) {
      for (let i = 0; i < 100 && !frameReady; i++) await new Promise(resolve => setTimeout(resolve, 100));
      if (run !== generation || !dialog.open) return;
      if (!frameReady) throw new Error('unavailable');
      error.textContent = '';
      sendVoiceCommand('corderaguas-voice-start', { contextProductId: products[context] ? context : undefined, contextName: products[context]?.name });
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    if (run !== generation || !dialog.open) { stream.getTracks().forEach(t => t.stop()); return; }
    pendingStream = stream;
    for (let i = 0; i < 100 && (!frameReady || typeof frame.contentWindow?.startVoiceFromCatalog !== 'function'); i++) await new Promise(resolve => setTimeout(resolve, 100));
    if (run !== generation || !dialog.open || !frameReady || typeof frame.contentWindow?.startVoiceFromCatalog !== 'function') throw new Error('unavailable');
    error.textContent = '';
    pendingStream = null;
    frame.contentWindow.startVoiceFromCatalog(stream, products[context] ? context : undefined, products[context]?.name);
  } catch {
    if (pendingStream) pendingStream.getTracks().forEach(t => t.stop());
    pendingStream = null;
    if (run === generation && dialog.open) { setCompact(false); error.textContent = 'No se pudo iniciar. Revisá el permiso del micrófono y volvé a intentarlo.'; retry.hidden = false; }
  }
}

document.querySelectorAll('[data-voice-open]').forEach(button => button.addEventListener('click', () => openVoice(false, button)));
retry?.addEventListener('click', () => openVoice(true));
dialog?.querySelector('[data-voice-close]')?.addEventListener('click', () => dialog.close());
dialog?.addEventListener('close', () => {
  generation++;
  if (pendingStream) pendingStream.getTracks().forEach(t => t.stop());
  pendingStream = null; previousResults = ''; previousProposal = ''; handoffShown = false; results.replaceChildren(); proposal.hidden = true; confirm.disabled = true;
  if (warning) warning.hidden = true;
  if (handoff) { handoff.hidden = true; handoff.removeAttribute('href'); }
  if (remoteVoice) sendVoiceCommand('corderaguas-voice-stop');
  frameReady = false; frame.src = voiceUrl;
});

function showHandoff(request) {
  if (handoff && request) {
    const product = request && products[request.productId];
    handoff.hidden = !request || !/^\d{8,15}$/.test(whatsapp);
    if (!handoff.hidden) {
      const parts = ['Hola, vengo del asistente del catálogo de Corderaguas y necesito ayuda.'];
      if (product) parts.push('Producto: ' + product.name + ' (' + product.code + ').');
      if (typeof request.topic === 'string' && request.topic.trim()) parts.push('Consulta: ' + request.topic.trim().slice(0, 80) + '.');
      const url = new URL('https://wa.me/' + whatsapp); url.searchParams.set('text', parts.join(' ')); handoff.href = url.href;
      if (!handoffShown) { handoffShown = true; setCompact(false); }
    } else handoff.removeAttribute('href');
  }
}

window.addEventListener('message', event => {
  if (!dialog || event.origin !== apiOrigin || event.source !== frame.contentWindow) return;
  if (event.data?.type === 'corderaguas-voice-ready') { frameReady = true; syncFrameSize(); return; }
  if (!dialog.open) return;
  if (event.data?.type === 'corderaguas-voice-close') { dialog.close(); return; }
  if (event.data?.type === 'corderaguas-voice-attention') { setCompact(false); return; }
  if (event.data?.type === 'corderaguas-voice-warning') { if (warning) warning.hidden = false; return; }
  if (event.data?.type === 'corderaguas-voice-expired') { if (warning) warning.hidden = true; showHandoff({ productId: context }); setCompact(false); return; }
  if (event.data?.type === 'corderaguas-voice-restart') { if (warning) warning.hidden = true; if (handoff) { handoff.hidden = true; handoff.removeAttribute('href'); } handoffShown = false; previousResults = ''; previousProposal = ''; results.replaceChildren(); proposal.hidden = true; confirm.disabled = true; setCompact(true); return; }
  if (event.data?.type !== 'corderaguas-voice-proposal') return;
  showHandoff(event.data.handoff);
  const ids = event.data.showResults && Array.isArray(event.data.resultProductIds) ? event.data.resultProductIds.filter(id => typeof id === 'string' && products[id]) : [];
  const signature = JSON.stringify(ids);
  if (signature !== previousResults) {
    previousResults = signature; results.replaceChildren();
    if (ids.length) setCompact(false);
    for (const id of ids) {
      const p = products[id]; if (!/^\/productos\/[a-z0-9-]+\/$/.test(p.path)) continue;
      const row = document.createElement('div'); row.className = 'voice-result';
      const description = document.createElement('span'); description.textContent = p.name + ' · ' + p.code;
      const link = document.createElement('a'); link.href = p.path; link.textContent = 'Ver producto';
      row.append(description, link); results.append(row);
    }
    const group = ids.length ? products[ids[0]].group : '';
    if (ids.length > 1 && group && ids.every(id => products[id].group === group)) {
      const all = document.createElement('a'); all.href = '/catalogo/?q=' + encodeURIComponent(group); all.textContent = 'Ver todas las opciones'; results.append(all);
    }
  }
  const p = event.data.proposal, match = p && products[p.productId];
  const proposalSignature = match ? JSON.stringify([p.productId, p.quantity]) : '';
  if (proposalSignature && proposalSignature !== previousProposal) setCompact(false);
  previousProposal = proposalSignature;
  proposal.hidden = !match || match.code !== p.code;
  confirm.disabled = true; delete confirm.dataset.voiceAdd; delete confirm.dataset.quantity;
  if (proposal.hidden) return;
  const quantity = Number.isSafeInteger(p.quantity) && p.quantity > 0 && p.quantity <= 99999 ? p.quantity : null;
  proposalText.textContent = match.name + ' · ' + match.code + (quantity ? ' · Cantidad: ' + quantity : ' · Confirmá la cantidad');
  if (quantity) { confirm.dataset.voiceAdd = p.productId; confirm.dataset.quantity = String(quantity); confirm.disabled = false; }
});
