const normalize = value => value
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function initFilters(filters) {
  const search = filters.querySelector('[data-search-input]');
  const brand = filters.querySelector('[data-brand-filter]');
  const group = filters.querySelector('[data-group-filter]');
  const results = document.querySelector('[data-results]');
  const noResults = document.querySelector('[data-no-results]');
  const moreProducts = document.querySelector('[data-more-products]');
  const clear = document.querySelector('[data-clear-filters]');
  const cards = Array.from(document.querySelectorAll('[data-grid] [data-card]'), card => ({
    card,
    terms: normalize(card.dataset.search),
  }));
  const params = new URLSearchParams(location.search);
  search.value = params.get('q') ?? '';
  const requestedBrand = new URLSearchParams(location.hash.slice(1)).get('marca') ?? params.get('marca');
  if (requestedBrand) {
    const match = cards.find(({ card }) => normalize(card.dataset.brand) === normalize(requestedBrand));
    if (match) brand.value = match.card.dataset.brand;
  }

  function updateFilterUrl(clearSearch = false) {
    const url = new URL(location.href);
    url.searchParams.delete('marca');
    if (brand.value) url.hash = 'marca=' + encodeURIComponent(brand.value);
    else if (url.hash.startsWith('#marca=')) url.hash = '';
    if (clearSearch) url.searchParams.delete('q');
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }

  function update() {
    const queryTerms = normalize(search.value).split(' ').filter(Boolean);
    let visible = 0;
    for (const { card, terms } of cards) {
      const matches = (!brand.value || card.dataset.brand === brand.value)
        && (!group.value || card.dataset.group === group.value)
        && queryTerms.every(term => terms.includes(term));
      card.hidden = !matches;
      if (matches) visible++;
    }
    results.textContent = visible + (visible === 1 ? ' referencia' : ' referencias');
    noResults.hidden = visible !== 0;
    if (moreProducts) moreProducts.hidden = !moreProducts.querySelector('[data-card]:not([hidden])');
    clear.hidden = !(search.value || brand.value || group.value);
  }

  search.addEventListener('input', update);
  brand.addEventListener('change', () => {
    updateFilterUrl();
    update();
  });
  group.addEventListener('change', update);
  window.addEventListener('pageshow', update);
  clear.addEventListener('click', () => {
    search.value = brand.value = group.value = '';
    updateFilterUrl(true);
    update();
    search.focus();
  });
  update();
}

for (const img of document.querySelectorAll('[data-image] img')) {
  img.addEventListener('error', () => img.remove(), { once: true });
  if (img.complete && img.naturalWidth === 0 && img.loading !== 'lazy') img.remove();
}
const filters = document.querySelector('[data-filters]');
if (filters) initFilters(filters);

const productBack = document.querySelector('[data-product-back]');
if (productBack && document.referrer) {
  try {
    const previous = new URL(document.referrer);
    const isIndustry = /^\/industrias\/.+\/$/.test(previous.pathname);
    if (previous.origin === location.origin && (isIndustry || previous.pathname === '/catalogo/')) {
      productBack.href = previous.pathname + previous.search + previous.hash;
      productBack.querySelector('span').textContent = isIndustry ? 'Volver a la industria' : 'Volver al catálogo';
      productBack.addEventListener('click', event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || history.length <= 1) return;
        event.preventDefault();
        history.back();
      });
    }
  } catch {
    // Direct visits retain the catalog link.
  }
}

const storageKey = 'corderaguas:cotizacion:v1';
const dialog = document.querySelector('[data-quote-dialog]');
const codes = new Map(Object.entries(JSON.parse(dialog.dataset.productCodes || '{}')));
const details = new Map(Object.entries(JSON.parse(dialog.dataset.productDetails || '{}')));
const list = dialog.querySelector('[data-quote-items]');
const empty = dialog.querySelector('[data-quote-empty]');
const actions = dialog.querySelector('[data-quote-actions]');
const closeButton = dialog.querySelector('[data-close-quote]');
const whatsapp = dialog.querySelector('[data-whatsapp]');
const quoteDetails = dialog.querySelector('[data-quote-details]');
const detailsActions = dialog.querySelector('[data-quote-details-actions]');
const quoteForm = dialog.querySelector('[data-quote-form]');
const quoteSummary = dialog.querySelector('[data-quote-summary]');
let quoteStep = 1;
const announcement = document.querySelector('[data-announcement]');
const quoteConfirmation = dialog.querySelector('[data-quote-confirmation]');
let persistentStorage = true;
let items = new Map();

function readQuote() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(saved)) return new Map();
    return new Map(saved.filter(item =>
      item && typeof item.id === 'string' && /^[a-z0-9-]{1,130}$/.test(item.id)
      && typeof item.name === 'string' && item.name.length < 250
      && typeof item.brand === 'string' && item.brand.length < 100
      && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 99999,
    ).map(item => [item.id, item]));
  } catch (error) {
    if (!(error instanceof SyntaxError)) persistentStorage = false;
    return new Map();
  }
}

function updateSummary() {
  const total = Array.from(items.values()).reduce((sum, item) => sum + item.quantity, 0);
  for (const count of document.querySelectorAll('[data-quote-count]')) count.textContent = total;
  for (const button of document.querySelectorAll('[data-open-quote]')) button.setAttribute('aria-label', 'Mi cotización: ' + total + (total === 1 ? ' unidad' : ' unidades'));
  empty.hidden = items.size > 0;
  actions.hidden = items.size === 0 || quoteStep !== 1;

}

function showQuoteStep(step) {
  quoteStep = step;
  list.hidden = step !== 1;
  empty.hidden = step !== 1 || items.size > 0;
  if (step === 2) quoteConfirmation.hidden = true;
  actions.hidden = step !== 1 || items.size === 0;
  if (!quoteDetails) return;
  quoteDetails.hidden = step !== 2;
  dialog.querySelector('[data-quote-success]').hidden = step !== 3;
  detailsActions.hidden = step !== 2;
  if (step === 2) {
    quoteSummary.replaceChildren(...Array.from(items.values(), item => {
      const entry = document.createElement('li');
      entry.textContent = (details.get(item.id)?.name || item.name) + ' (' + (codes.get(item.id) || item.id) + ') · Cantidad: ' + item.quantity;
      return entry;
    }));
    quoteDetails.querySelector('h3').focus();
  } else if (step === 3) {
    dialog.querySelector('#quote-success-title').focus();
  } else if (step === 1) {
    whatsapp?.focus();
  }
}

function validateQuoteField(field) {
  const error = document.getElementById(field.id + '-error');
  const value = field.value.trim();
  const message = field.required && !value ? 'Completá este campo.' : field.type === 'email' && field.validity.typeMismatch ? 'Ingresá un correo electrónico válido.' : '';
  error.textContent = message;
  error.hidden = !message;
  field.setAttribute('aria-invalid', message ? 'true' : 'false');
  return !message;
}

if (whatsapp && quoteForm) {
  whatsapp.addEventListener('click', () => {
    items = freshItems();
    renderQuote();
    if (items.size) showQuoteStep(2);
  });
  dialog.querySelector('[data-quote-back]').addEventListener('click', () => showQuoteStep(1));
  for (const field of quoteForm.querySelectorAll('input, textarea')) field.addEventListener('input', () => {
    if (field.getAttribute('aria-invalid') === 'true') validateQuoteField(field);
  });
  quoteForm.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = [...quoteForm.querySelectorAll('input:not([name=website]), textarea')];
    const valid = fields.map(validateQuoteField);
    if (valid.includes(false)) { fields[valid.indexOf(false)].focus(); return; }
    items = freshItems();
    if (!items.size) { renderQuote(); showQuoteStep(1); return; }
    const customer = Object.fromEntries(new FormData(quoteForm).entries());
    for (const key of Object.keys(customer)) customer[key] = customer[key].trim();
    const error = dialog.querySelector('[data-quote-send-error]');
    const buttons = [...detailsActions.querySelectorAll('[type=submit]')];
    const channel = event.submitter?.value === 'whatsapp' ? 'whatsapp' : 'email';
    const phone = event.submitter?.dataset.phone;
    const whatsAppWindow = channel === 'whatsapp' ? window.open('', '_blank') : null;
    if (whatsAppWindow) whatsAppWindow.opener = null;
    const message = ['Hola, quisiera solicitar una cotización:', 'Nombre: ' + customer.fullName, ...(customer.company ? ['Empresa: ' + customer.company] : []), 'Correo: ' + customer.email, ...(customer.specialRequest ? ['Solicitud especial: ' + customer.specialRequest] : []), ...[...items.values()].map(item => '• [' + (codes.get(item.id) || item.id) + '] ' + (details.get(item.id)?.name || item.name) + ' — Cantidad: ' + item.quantity)].join('\n');
    error.hidden = true; const errorWhatsApp = dialog.querySelector('[data-quote-error-whatsapp]'); const errorEmail = dialog.querySelector('[data-quote-error-email]'); if (errorWhatsApp) errorWhatsApp.hidden = true; if (errorEmail) errorEmail.hidden = true; buttons.forEach(button => { button.disabled = true; });
    try {
      const response = await fetch((dialog.dataset.apiUrl || '') + '/quotes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...customer, channel, items: [...items.values()].map(({ id, quantity }) => ({ id, quantity })) }) });
      if (!response.ok) throw new Error('send');
      if (channel === 'whatsapp' && phone) {
        const url = new URL('https://wa.me/' + phone); url.searchParams.set('text', message);
        const link = dialog.querySelector('[data-quote-success] a'); if (link) link.href = url.href;
        if (whatsAppWindow) whatsAppWindow.location.href = url.href;
      }
      items.clear(); saveQuote(); quoteForm.reset(); renderQuote(); showQuoteStep(3);
    } catch {
      if (whatsAppWindow) whatsAppWindow.close();
      error.textContent = 'No se pudo enviar la solicitud. Intentá de nuevo o usá una de estas opciones:'; error.hidden = false;
      if (errorWhatsApp) { const fallback = new URL(errorWhatsApp.href); fallback.searchParams.set('text', message); errorWhatsApp.href = fallback.href; errorWhatsApp.hidden = false; }
      if (errorEmail && errorEmail.dataset.email) { errorEmail.href = 'mailto:' + encodeURIComponent(errorEmail.dataset.email) + '?subject=' + encodeURIComponent('Solicitud de cotización | Catálogo digital Corderaguas') + '&body=' + encodeURIComponent(message); errorEmail.hidden = false; }
    } finally { buttons.forEach(button => { button.disabled = false; }); }

  });
}

function makeRow(item) {
  const row = document.createElement('div');
  const label = document.createElement('div');
  const name = document.createElement('strong');
  const brand = document.createElement('small');
  const quantity = document.createElement('input');
  const remove = document.createElement('button');

  row.className = 'quote-row';
  name.textContent = details.get(item.id)?.name || item.name;
  brand.textContent = [item.brand, codes.get(item.id), details.get(item.id)?.manufacturerReference && 'Ref. fabricante: ' + details.get(item.id).manufacturerReference].filter(Boolean).join(' · ');
  label.append(name, brand);

  quantity.type = 'number';
  quantity.min = '1';
  quantity.max = '99999';
  quantity.step = '1';
  quantity.value = item.quantity;
  quantity.setAttribute('aria-label', 'Cantidad de ' + item.name);
  quantity.addEventListener('change', () => {
    const requested = quantity.valueAsNumber;
    const next = Number.isFinite(requested) ? Math.min(99999, Math.max(1, Math.round(requested))) : item.quantity;
    quantity.value = String(next);
    items = freshItems();
    const current = items.get(item.id);
    if (current) items.set(item.id, { ...current, quantity: next });
    saveQuote();
  });

  remove.type = 'button';
  remove.className = 'icon-button quote-remove';
  remove.setAttribute('aria-label', 'Eliminar ' + item.name);
  remove.title = 'Eliminar';
  remove.textContent = '×';
  remove.addEventListener('click', () => {
    items = freshItems();
    items.delete(item.id);
    saveQuote();
    renderQuote();
    (list.querySelector('button') || closeButton).focus();
  });
  row.append(label, quantity, remove);
  return row;
}

function freshItems() {
  return persistentStorage ? readQuote() : items;
}
function renderQuote() {
  list.replaceChildren(...Array.from(items.values(), makeRow));
  updateSummary();
}
function saveQuote() {
  if (persistentStorage) {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...items.values()]));
    } catch {
      persistentStorage = false;
    }
  }
  updateSummary();
}

items = readQuote();
renderQuote();
function addQuoteItem(id, brand, name, amount) {
  items = freshItems();
  const quantity = items.get(id)?.quantity || 0;
  items.set(id, { id, brand, name, quantity: Math.min(quantity + amount, 99999) });
  saveQuote();
  announcement.textContent = name + ' agregado. Cantidad: ' + items.get(id).quantity + '.';
  quoteConfirmation.textContent = 'Agregado a tu cotización: ' + name + '. Cantidad: ' + items.get(id).quantity + '.';
  quoteConfirmation.hidden = false;
}
document.addEventListener('click', event => {
  const voiceAdd = event.target.closest('[data-voice-add]');
  if (voiceAdd && !voiceAdd.disabled) {
    const id = voiceAdd.dataset.voiceAdd;
    const quantity = Number(voiceAdd.dataset.quantity);
    const product = JSON.parse(document.body.dataset.voiceProducts || '{}')[id];
    if (product && codes.get(id) === product.code && Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 99999) {
      addQuoteItem(id, product.brand, product.name, quantity);
      document.querySelector('[data-voice-dialog]')?.close();
      renderQuote();
      if (!dialog.open) dialog.showModal();
      closeButton.focus();
    }
  }
  const add = event.target.closest('[data-add]');
  if (add) {
    const { add: id, brand, name } = add.dataset;
    addQuoteItem(id, brand, name, 1);
  }
  if (add?.dataset.quoteNow !== undefined || event.target.closest('[data-open-quote]')) {
    if (!add) quoteConfirmation.hidden = true;
    items = freshItems();
    renderQuote();
    showQuoteStep(1);
    if (!dialog.open) dialog.showModal();
    closeButton.focus();
  }
  if (event.target === dialog || event.target.closest('[data-close-quote]')) dialog.close();
});
window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  items = readQuote();
  if (!dialog.open) updateSummary();
});
const videoDialog = document.querySelector('[data-video-dialog]');
if (typeof videoDialog?.showModal === 'function') {
  const frame = videoDialog.querySelector('[data-video-src]');
  document.querySelector('[data-open-video]').addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    videoDialog.showModal();
    frame.src = frame.dataset.videoSrc;
  });
  const stopVideo = () => {
    if (frame instanceof HTMLVideoElement) frame.pause();
    frame.removeAttribute('src');
    if (frame instanceof HTMLVideoElement) frame.load();
  };
  videoDialog.querySelector('[data-close-video]').addEventListener('click', () => {
    stopVideo();
    videoDialog.close();
  });
  videoDialog.addEventListener('cancel', stopVideo);
}

const installButton = document.querySelector('[data-install-open]');
const installDialog = document.querySelector('[data-install-dialog]');
if (installButton && typeof installDialog?.showModal === 'function') {
  const nativeInstall = installDialog.querySelector('[data-install-native]');
  const closeInstall = installDialog.querySelector('[data-install-close]');
  let installPrompt;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    nativeInstall.hidden = false;
  });
  installButton.addEventListener('click', () => {
    if (!installDialog.open) installDialog.showModal();
  });
  nativeInstall.addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = undefined;
    try {
      const choice = await prompt.prompt();
      if (choice.outcome === 'accepted' && installDialog.open) installDialog.close();
    } catch {
      // Keep the manual instructions available if the browser withdraws its prompt.
    } finally {
      nativeInstall.hidden = !installPrompt;
      if (installDialog.open && nativeInstall.hidden) closeInstall.focus();
    }
  });
  closeInstall.addEventListener('click', () => installDialog.close());
}
