(() => {
  const filters = document.querySelector('[data-filters]');
  const hero = document.querySelector('main > .hero');
  if (!filters && !hero) return;
  const entry = document.createElement('section');
  entry.className = 'voice-entry'; entry.setAttribute('aria-labelledby', 'voice-entry-title');
  const copy = document.createElement('div');
  const title = document.createElement('h2'); title.id = 'voice-entry-title'; title.textContent = 'Asistente de voz de Corderaguas';
  const description = document.createElement('p'); description.textContent = 'Contale qué trabajo necesitás hacer. Te ayuda a encontrar equipos y preparar tu cotización.';
  copy.append(title, description);
  const open = document.createElement('button');
  open.type = 'button'; open.className = 'button button-secondary voice-open'; open.setAttribute('aria-expanded', 'false'); open.setAttribute('aria-controls', 'voice-assistant-panel');
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('width', '20'); icon.setAttribute('height', '20'); icon.setAttribute('fill', 'none'); icon.setAttribute('stroke', 'currentColor'); icon.setAttribute('stroke-width', '2'); icon.setAttribute('aria-hidden', 'true');
  const mic = document.createElementNS('http://www.w3.org/2000/svg', 'path'); mic.setAttribute('d', 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm-7-4v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8'); icon.append(mic);
  const label = document.createElement('span'); label.textContent = 'Hablar con el asistente'; open.append(icon, label);
  entry.append(copy, open);
  if (filters) filters.insertAdjacentElement('beforebegin', entry);
  else {
    const container = document.createElement('div'); container.className = 'shell voice-home';
    container.append(entry); hero.insertAdjacentElement('afterend', container);
  }
  const panel = document.createElement('section');
  panel.id = 'voice-assistant-panel'; panel.className = 'voice-preview'; panel.hidden = true; panel.setAttribute('aria-label', 'Asistente de voz');
  const example = document.createElement('p'); example.className = 'voice-example'; example.textContent = '“Necesito ranurar tubería de acero de 4 pulgadas”.';
  const frame = document.createElement('iframe');
  frame.title = 'Asistente de voz'; frame.allow = 'microphone';
  const detail = document.createElement('p'); detail.setAttribute('role', 'status');
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'button button-primary'; add.textContent = 'Agregar a mi cotización'; add.disabled = true;
  panel.append(example, frame, detail, add); entry.insertAdjacentElement('afterend', panel);
  open.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    open.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) frame.src = '/voice';
    else { frame.removeAttribute('src'); detail.textContent = ''; add.disabled = true; delete add.dataset.voiceAdd; delete add.dataset.quantity; }
  });
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.type !== 'corderaguas-voice-proposal') return;
    const proposal = event.data.proposal;
    add.disabled = true; delete add.dataset.voiceAdd; delete add.dataset.quantity;
    if (!proposal) { detail.textContent = ''; return; }
    let cardButton = [...document.querySelectorAll('[data-grid] [data-add]')].find((button) => button.dataset.add === proposal.productId);
    const codes = JSON.parse(document.querySelector('[data-quote-dialog]').dataset.productCodes || '{}');
    const product = window.corderaguasVoiceProducts?.[proposal.productId];
    if (!product || codes[proposal.productId] !== proposal.code || product.code !== proposal.code) { detail.textContent = 'No se pudo confirmar el producto. Confirmá el modelo.'; return; }
    if (!cardButton) {
      let holder = document.querySelector('[data-voice-product-holder]');
      if (!holder) { holder = document.createElement('div'); holder.hidden = true; holder.dataset.grid = ''; holder.dataset.voiceProductHolder = ''; document.body.append(holder); }
      cardButton = document.createElement('button'); cardButton.type = 'button'; cardButton.dataset.add = proposal.productId; cardButton.dataset.name = product.name; cardButton.dataset.brand = product.brand; holder.replaceChildren(cardButton);
    }
    detail.textContent = cardButton.dataset.name + ' · Código ' + proposal.code + (Number.isSafeInteger(proposal.quantity) && proposal.quantity > 0 && proposal.quantity <= 99999 ? ' · Cantidad solicitada: ' + proposal.quantity : ' · Confirmá la cantidad antes de agregar.');
    if (Number.isSafeInteger(proposal.quantity) && proposal.quantity > 0 && proposal.quantity <= 99999) {
      add.dataset.voiceAdd = proposal.productId; add.dataset.quantity = String(proposal.quantity); add.disabled = false;
    }
  });
})();
