const products = JSON.parse(document.body.dataset.voiceProducts || '{}');
const context = document.body.dataset.voiceContext || '';
const dialog = document.querySelector('[data-voice-dialog]');
const frame = dialog?.querySelector('[data-voice-frame]');
const error = dialog?.querySelector('[data-voice-error]');
const results = dialog?.querySelector('[data-voice-results]');
const proposal = dialog?.querySelector('[data-voice-proposal]');
const proposalText = dialog?.querySelector('[data-voice-proposal-text]');
const confirm = dialog?.querySelector('[data-voice-confirm]');
let generation = 0, pendingStream, previousResults = '', frameReady = false;
frame?.addEventListener('load', () => { frameReady = true; });

async function openVoice() {
  if (!dialog || !frame || dialog.open) return;
  const run = ++generation;
  dialog.showModal(); error.textContent = 'Solicitando permiso para el micrófono…';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    if (run !== generation || !dialog.open) { stream.getTracks().forEach(t => t.stop()); return; }
    pendingStream = stream;
    for (let i = 0; i < 100 && (!frameReady || typeof frame.contentWindow?.startVoiceFromCatalog !== 'function'); i++) await new Promise(resolve => setTimeout(resolve, 100));
    if (run !== generation || !dialog.open || !frameReady || typeof frame.contentWindow?.startVoiceFromCatalog !== 'function') throw new Error('unavailable');
    error.textContent = '';
    pendingStream = null;
    frame.contentWindow.startVoiceFromCatalog(stream, products[context] ? context : undefined);
  } catch {
    if (pendingStream) pendingStream.getTracks().forEach(t => t.stop());
    pendingStream = null;
    if (run === generation && dialog.open) error.textContent = 'No se pudo iniciar. Revisá el permiso del micrófono y volvé a intentarlo.';
  }
}

document.querySelectorAll('[data-voice-open]').forEach(button => button.addEventListener('click', openVoice));
dialog?.querySelector('[data-voice-close]')?.addEventListener('click', () => dialog.close());
dialog?.addEventListener('close', () => {
  generation++;
  if (pendingStream) pendingStream.getTracks().forEach(t => t.stop());
  pendingStream = null; previousResults = ''; results.replaceChildren(); proposal.hidden = true; confirm.disabled = true;
  frameReady = false; frame.src = '/voice';
});

window.addEventListener('message', event => {
  if (!dialog?.open || event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.type !== 'corderaguas-voice-proposal') return;
  const ids = Array.isArray(event.data.resultProductIds) ? event.data.resultProductIds.filter(id => typeof id === 'string' && products[id]) : [];
  const signature = JSON.stringify(ids);
  if (signature !== previousResults) {
    previousResults = signature; results.replaceChildren();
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
  proposal.hidden = !match || match.code !== p.code;
  confirm.disabled = true; delete confirm.dataset.voiceAdd; delete confirm.dataset.quantity;
  if (proposal.hidden) return;
  const quantity = Number.isSafeInteger(p.quantity) && p.quantity > 0 && p.quantity <= 99999 ? p.quantity : null;
  proposalText.textContent = match.name + ' · ' + match.code + (quantity ? ' · Cantidad: ' + quantity : ' · Confirmá la cantidad');
  if (quantity) { confirm.dataset.voiceAdd = p.productId; confirm.dataset.quantity = String(quantity); confirm.disabled = false; }
});
