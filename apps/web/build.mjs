import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const { company, sectors, products } = JSON.parse(
  await readFile(new URL('./src/catalogo.json', import.meta.url), 'utf8'),
);
const dist = new URL('./dist/', import.meta.url);
const voicePreview = process.env.CATALOG_VOICE_PREVIEW === 'true';
// Production is indexable by default; Vercel previews and explicit opt-outs are not.
const indexable = process.env.CATALOG_INDEXABLE === 'true' ||
  (process.env.CATALOG_INDEXABLE !== 'false' && !['preview', 'development'].includes(process.env.VERCEL_ENV));
const apiUrl = process.env.PUBLIC_API_URL || '';
if (apiUrl) {
  let parsed;
  try { parsed = new URL(apiUrl); } catch { throw new Error('PUBLIC_API_URL must be an HTTPS origin'); }
  const local = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if ((!local && parsed.protocol !== 'https:') || parsed.origin !== apiUrl) throw new Error('PUBLIC_API_URL must be an HTTPS origin without paths, credentials or trailing slash');
}
const catalogOrigin = 'https://catalogo.costarica.lambtech.us';
const socialImage = { path: '/assets/corderaguas-social.jpg', width: 1200, height: 630 };
const squareSocialImage = { path: '/assets/corderaguas-compartir.jpg', width: 800, height: 800 };
const wideSharePath = '/compartir/horizontal/';
const wideShareImage = { path: '/assets/corderaguas-compartir-horizontal.jpg', width: 800, height: 420 };
const assets = await Promise.all(['site.css', 'site.js', 'voice.css', 'voice.js', 'favicon-corderaguas.png'].map(
  filename => readFile(new URL('./src/assets/' + filename, import.meta.url)),
));
const assetVersion = createHash('sha256').update(Buffer.concat(assets)).digest('hex').slice(0, 12);
const byId = new Map(sectors.map(sector => [sector.id, sector]));
const brands = [...new Set(products.map(product => product.brand))];
const productCodes = new Map();
const assignedCodes = new Set();
for (const product of products) {
  if (!/^[A-Z]{3}-[0-9]{3}$/.test(product.sku) || assignedCodes.has(product.sku)) {
    throw new Error('Código de producto inválido o repetido: ' + product.id);
  }
  if (product.videoUrl && !/^https:\/\/corderaguas-catalogo-api-voice\.sfo3\.digitaloceanspaces\.com\/Viideos\/[a-z0-9-]+\.mp4$/.test(product.videoUrl)) throw new Error('URL de video inválida: ' + product.id);
  if (product.youtubeId && !/^[A-Za-z0-9_-]{11}$/.test(product.youtubeId)) {
    throw new Error('ID de video inválido: ' + product.id);
  }
  assignedCodes.add(product.sku);
  productCodes.set(product.id, product.sku);
}
const quoteCodes = escape(JSON.stringify(Object.fromEntries(productCodes)));
const quoteDetails = escape(JSON.stringify(Object.fromEntries(products.map(product => [product.id, { name: product.name, manufacturerReference: product.manufacturerReference || '' }]))));
const productPath = product => '/productos/' + product.id + '/';
const sectorPath = sector => '/industrias/' + sector.id + '/';
const sectorImage = sector => '/assets/sector-' + sector.id;
const sectorPriority = {
  electromecanica: ['Roscado', 'Ranurado', 'Bancos de trabajo', 'Pruebas de presión', 'Corte de tubería', 'Análisis de gases', 'Medición de agua', 'Medición de caudal', 'Telemetría', 'Válvulas y ventosas'],
  acueductos: ['Medición de agua', 'Medición de caudal', 'Detección de fugas', 'Válvulas y ventosas', 'Telemetría', 'Corte de tubería'],
  fontaneria: ['Inspección y destape', 'Detección de fugas', 'Roscado', 'Bancos de trabajo', 'Pruebas de presión', 'Corte de tubería'],
  edificios: ['Medición de agua', 'Detección de fugas', 'Inspección y destape', 'Pruebas de presión', 'Válvulas y ventosas', 'Telemetría'],
  'industria-y-biogas': ['Análisis de gases', 'Medición de caudal', 'Accesorios de medición', 'Telemetría', 'Válvulas y ventosas', 'Ranurado'],
  ferreterias: ['Roscado', 'Ranurado', 'Bancos de trabajo', 'Inspección y destape', 'Detección de fugas', 'Pruebas de presión', 'Corte de tubería'],
};
const fireProtection = {
  path: '/industrias/electromecanica/contra-incendios/',
  name: 'Contra incendios y supresión',
  accent: 'supresión',
  description: 'Herramientas para preparar tubería en proyectos de protección contra incendios, desde ranurado y roscado hasta sujeción y pruebas de presión. La selección depende de las especificaciones de cada instalación.',
  codes: ['ROT-003', 'ROT-002', 'ROT-004', 'ROT-001', 'ROT-005', 'ROT-011'],
};

const sectorAccents = {
  electromecanica: 'construcción',
  acueductos: 'redes de agua',
  fontaneria: 'destapes',
  edificios: 'mantenimiento',
  'industria-y-biogas': 'biogás',
  ferreterias: 'distribuidores',
};

function sectorProducts(sector) {
  const priority = sectorPriority[sector.id] || [];
  const rank = new Map(priority.map((group, index) => [group, index]));
  return products.filter(p => p.sectors.includes(sector.id))
    .sort((a, b) => (rank.get(a.group) ?? priority.length) - (rank.get(b.group) ?? priority.length));
}

const homeSectors = Object.fromEntries(sectors.map((sector, i) => [
  sector.id, ['contratistas', 'asadas', 'fontanería', 'mantenimiento', 'plantas industriales', 'distribución'][i],
]));

function escape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function icon(name, size = 24) {
  const paths = {
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    back: 'M19 12H5m6-6-6 6 6 6',
    corner: 'M7 17 17 7M7 7h10v10',
    search: 'M21 21l-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
    quote: 'M8 3H5v18h14V3h-3M8 2h8v5H8zM8 12h8m-8 4h8',
    chat: 'M21 11.5a9 9 0 0 1-9 9 9 9 0 0 1-4-.9l-5 1.4 1.4-4.8A9 9 0 1 1 21 11.5ZM8.6 7.5l1.7 2.6-1 1a7.2 7.2 0 0 0 3.5 3.5l1.1-1.1 2.6 1.6-.5 1.1c-.4.8-1.4.9-2.2.7A11 11 0 0 1 7 10.2c-.3-.9-.1-1.8.6-2.2l1-.5Z',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    document: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
    close: 'm6 6 12 12M18 6 6 18',
    play: 'M8 5v14l11-7L8 5Z',
    electromecanica: 'M14 6a5 5 0 0 0-6-4l3 3-2 3-4-1-2-3a6 6 0 0 0 7 7l7 8a2 2 0 0 0 3-3l-8-7',
    acueductos: 'M12 2C9 7 5 10 5 15a7 7 0 1 0 14 0c0-5-4-8-7-13Zm-4 13a4 4 0 0 0 4 4',
    fontaneria: 'M7 3v9a5 5 0 0 0 10 0v-2m-2 0h4M5 3h4m-4 3h4m6 7h4',
    edificios: 'M3 21h18M6 21V3h10v18M16 9h3v12M9 7h4m-4 4h4m-4 4h4',
    'industria-y-biogas': 'M3 21V11l6-4v5l6-5v5h6v9H3Zm4-4h2m3 0h2m3 0h1m0-8V3h3v6',
    ferreterias: 'M3 8l9-5 9 5v9l-9 5-9-5V8Zm0 0 9 5 9-5m-9 5v9M8 5l9 5v4',
  };
  return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';
}

function image(product, eager = false, extra = '') {
  const alt = product.brand + ' ' + product.model;
  return `<div class="product-image ${extra}" data-image>
    <span class="model-placeholder" aria-hidden="true">${escape(product.model)}</span>
    ${product.photo ? `<img src="${escape(product.photo)}" alt="${escape(alt)}" loading="${eager ? 'eager' : 'lazy'}" decoding="async" ${eager ? 'fetchpriority="high"' : ''}>` : ''}
  </div>`;
}

function logo() {
  return `<a class="wordmark" href="/" aria-label="Corderaguas, inicio" data-image>
    <span class="wordmark-fallback"><span class="wordmark-icon">${icon('acueductos', 21)}</span><span>Corder<span class="wordmark-accent">aguas</span></span></span>
    <img src="${escape(company.logo)}" width="157" height="47" alt="" decoding="async">
  </a>`;
}

const quoteWhatsApp = company.whatsapp?.replace(/\D/g, '');
const allImageOrigins = [...new Set([company.logo, ...products.map(p => p.photo)].filter(url => url && !url.startsWith('/')).map(url => new URL(url).origin))];
const csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' " + allImageOrigins.join(' ') + "; base-uri 'none'; object-src 'none'; form-action 'none'";

function whatsAppUrl(message) {
  const url = new URL('https://wa.me/' + quoteWhatsApp);
  url.searchParams.set('text', message);
  return escape(url.href);
}

function whatsAppLink(product) {
  if (!quoteWhatsApp) return '';
  const message = product
    ? 'Hola, me interesa ' + product.brand + ' ' + product.model + ' (' + product.sku + (product.manufacturerReference ? ', ref. fabricante ' + product.manufacturerReference : '') + '). ¿Me pueden dar más información o una cotización?'
    : 'Hola, quisiera consultar por el catálogo de Corderaguas.';
  const label = product ? 'Consultar por WhatsApp sobre ' + product.name : 'Chatear con Corderaguas por WhatsApp';
  const style = product ? 'button button-secondary button-pill' : 'chat-launcher';
  return `<a class="${style}" href="${whatsAppUrl(message)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(label)}">${icon('chat', product ? 17 : 21)} <span>WhatsApp</span></a>`;
}

function quoteButton(product, label = 'Añadir a cotización') {
  return `<button type="button" class="button button-primary button-pill" data-add="${product.id}" data-name="${escape(product.name)}" data-brand="${escape(product.brand)}" data-quote-now
    aria-label="Añadir a cotización: ${escape(product.name)}" aria-haspopup="dialog">${icon('quote', 17)} <span>${escape(label)}</span></button>`;
}

function base({ title, description, content, active, path, product, hasVideo = false, voiceProductId = '', shareTitle = title + ' · Corderaguas', image = socialImage }) {
  const shareUrl = new URL(path, catalogOrigin).href;
  const canonicalUrl = new URL(path.startsWith('/compartir/') ? '/' : path, catalogOrigin).href;
  const shareImage = new URL(image.path, catalogOrigin).href;
  const structuredData = product ? {
    '@context': 'https://schema.org', '@type': 'Product',
    name: product.name, description: product.use, sku: product.sku,
    brand: { '@type': 'Brand', name: product.brand },
    ...(product.photo ? { image: new URL(product.photo, catalogOrigin).href } : {}),
    ...(product.manufacturerReference ? { mpn: product.manufacturerReference } : {}),
    url: canonicalUrl,
  } : null;
  const frameOrigins = [...(voicePreview ? ["'self'", ...(apiUrl ? [apiUrl] : [])] : []), ...(hasVideo ? ['https://www.youtube-nocookie.com'] : [])];
  const policy = (frameOrigins.length ? csp + '; frame-src ' + [...new Set(frameOrigins)].join(' ') : csp) +
    ("; connect-src 'self'" + (apiUrl ? ' ' + apiUrl : '')) +
    (product?.videoUrl ? "; media-src 'self' " + new URL(product.videoUrl).origin : '');
  const voiceProducts = voicePreview ? escape(JSON.stringify(Object.fromEntries(products.map(p => [p.id, { name: p.name, brand: p.brand, code: p.sku, group: p.group, path: productPath(p) }])))) : '';
  return `<!doctype html>
<html lang="es-CR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${!indexable ? '<meta name="robots" content="noindex, nofollow">' : ''}
<meta http-equiv="Content-Security-Policy" content="${escape(policy)}">
<title>${escape(title)} · Corderaguas</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${escape(canonicalUrl)}">
${structuredData ? `<script type="application/ld+json">${JSON.stringify(structuredData).replace(/</g, '\\u003c')}</script>` : ''}
<meta property="og:type" content="website">
<meta property="og:locale" content="es_CR">
<meta property="og:site_name" content="Corderaguas">
<meta property="og:title" content="${escape(shareTitle)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${escape(shareUrl)}">
<meta property="og:image" content="${shareImage}">
<meta property="og:image:secure_url" content="${shareImage}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${image.width}">
<meta property="og:image:height" content="${image.height}">
<meta property="og:image:alt" content="Logo de Corderaguas">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#19254b">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/assets/pwa/apple-touch-icon.png">
<link rel="icon" href="/assets/favicon-corderaguas.png?v=${assetVersion}" type="image/png" sizes="48x48">
<link rel="stylesheet" href="/assets/site.css?v=${assetVersion}">
<script type="module" src="/assets/site.js?v=${assetVersion}"></script>
${voicePreview ? `<link rel="stylesheet" href="/assets/voice.css?v=${assetVersion}"><script type="module" src="/assets/voice.js?v=${assetVersion}"></script>` : ''}
</head>
<body${voicePreview ? ` data-voice-products="${voiceProducts}" data-voice-context="${escape(voiceProductId)}" data-voice-whatsapp="${escape(quoteWhatsApp || '')}" data-voice-api="${escape(apiUrl)}"` : ''}>
<a class="skip" href="#contenido">Saltar al contenido</a>
<header class="site-header"><div class="shell header-inner">
  ${logo()}
  <nav aria-label="Principal">
    <a href="/#industrias" ${active === 'sector' ? 'aria-current="location"' : ''}>Industrias</a>
    <a href="/catalogo/" ${active === 'catalog' ? 'aria-current="page"' : ''}>Catálogo</a>
    <button class="app-install-button" type="button" data-install-open aria-haspopup="dialog">Instalar app</button>
  </nav>
  <button class="quote-open" type="button" data-open-quote aria-haspopup="dialog">${icon('quote', 18)} <span>Mi cotización</span><span class="quote-count" data-quote-count>0</span></button>
</div></header>
<main id="contenido">${content}</main>
<footer class="site-footer"><div class="shell footer-inner">
  <div class="footer-brand"><div class="footer-logo">${logo()}</div>
    <p>Equipos y soluciones para proyectos en Costa Rica.</p>
  </div>
  ${quoteWhatsApp ? `<div class="footer-contact"><span class="footer-contact-label">Contactanos por WhatsApp</span>
    <a class="footer-whatsapp" href="https://wa.me/${quoteWhatsApp}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp Costa Rica ${escape(company.whatsapp)}"><span class="costa-rica-flag" role="img" aria-label="Bandera de Costa Rica"></span><span>${escape(company.whatsapp)}</span>${icon('chat', 19)}</a>
  </div>` : ''}
</div></footer>
${whatsAppLink()}
${voicePreview ? `<button class="voice-launcher" type="button" data-voice-open hidden aria-label="Abrir asistente de voz" aria-haspopup="dialog" aria-controls="voice-panel">🎙 <span>Asistente</span></button>
<dialog class="voice-dialog" id="voice-panel" aria-labelledby="voice-title" data-voice-dialog>
  <div class="voice-dialog-heading"><h2 id="voice-title">Asistente de Corderaguas</h2><button type="button" class="voice-toggle" data-voice-toggle aria-expanded="false" aria-controls="voice-options">Ver controles</button><button type="button" class="icon-button" data-voice-close aria-label="Terminar y cerrar asistente">${icon('close', 20)}</button></div>
  <p class="voice-permission" role="status" data-voice-error></p><button class="voice-retry" type="button" data-voice-retry hidden>Volver a intentar</button>
  <p class="voice-warning" role="status" data-voice-warning hidden>Quedan 20 segundos de conversación.</p>
  <iframe title="Asistente de voz" data-voice-frame src="about:blank" allow="microphone"></iframe>
  <button class="voice-bubble" type="button" data-voice-bubble aria-label="Abrir controles del asistente de voz" aria-controls="voice-options"></button>
  <div id="voice-options"><div class="voice-results" data-voice-results></div>
  ${quoteWhatsApp ? '<a class="button button-secondary voice-handoff" data-voice-handoff hidden target="_blank" rel="noopener noreferrer">Consultar por WhatsApp</a>' : ''}
  <div class="voice-proposal" data-voice-proposal hidden><p data-voice-proposal-text></p><button class="button button-primary" type="button" data-voice-confirm disabled>Agregar a mi cotización</button></div></div>
</dialog>` : ''}
<dialog class="quote-dialog" id="cotizacion" aria-labelledby="quote-title" data-quote-dialog data-product-codes="${quoteCodes}" data-product-details="${quoteDetails}" data-api-url="${escape(apiUrl)}">
  <div class="quote-panel">
    <div class="quote-heading">
      <h2 id="quote-title">Mi cotización</h2>
      <button class="icon-button" type="button" data-close-quote aria-label="Cerrar cotización" autofocus>${icon('close')}</button>
    </div>
    <div class="quote-body">
      <p class="quote-confirmation" data-quote-confirmation role="status" hidden></p>
      <p class="quote-empty" data-quote-empty>Agregá los equipos que te interesan desde el catálogo.</p>
      <div class="quote-items" data-quote-items></div>
      <section data-quote-details hidden aria-labelledby="quote-details-heading">
        <h3 id="quote-details-heading" class="quote-details-heading" tabindex="-1">Datos para tu cotización</h3>
        <p class="quote-details-help">Usamos estos datos para preparar tu cotización.</p>
        <div class="quote-summary"><h4>Productos seleccionados</h4><ul data-quote-summary></ul></div>
        <form id="quote-details-form" data-quote-form novalidate>
          <div class="quote-field"><label for="quote-name">Nombre completo</label><input id="quote-name" name="fullName" maxlength="150" autocomplete="name" required aria-describedby="quote-name-error"><p class="quote-error" id="quote-name-error" hidden></p></div>
          <div class="quote-field"><label for="quote-contact-email">Correo para recibir la cotización</label><input id="quote-contact-email" name="email" type="email" maxlength="254" autocomplete="email" required aria-describedby="quote-contact-email-error"><p class="quote-error" id="quote-contact-email-error" hidden></p></div>
          <div class="quote-field"><label for="quote-company">Nombre de la empresa (opcional)</label><p class="quote-hint" id="quote-company-hint">Completalo si querés la cotización a nombre de una empresa</p><input id="quote-company" name="company" maxlength="150" autocomplete="organization" aria-describedby="quote-company-hint quote-company-error"><p class="quote-error" id="quote-company-error" hidden></p></div>
          <div class="quote-field"><label for="quote-special-request">Solicitud especial (opcional)</label><p class="quote-hint" id="quote-special-request-hint">Contanos si necesitás alguna medida, especificación técnica u otro requisito. Por ejemplo: para tubería de ½ pulgada.</p><textarea id="quote-special-request" name="specialRequest" maxlength="1000" rows="4" aria-describedby="quote-special-request-hint quote-special-request-error"></textarea><p class="quote-error" id="quote-special-request-error" hidden></p></div>
          <div class="quote-trap" aria-hidden="true"><label for="quote-website">Sitio web</label><input id="quote-website" name="website" tabindex="-1" autocomplete="off"></div>
          <p class="quote-error" data-quote-send-error role="alert" hidden></p>${quoteWhatsApp ? `<a data-quote-error-whatsapp hidden href="https://wa.me/${quoteWhatsApp}" target="_blank" rel="noopener noreferrer">Contactar por WhatsApp</a>` : ''} <a data-quote-error-email data-email="${escape(company.quoteEmail)}" hidden>Enviar desde mi correo</a>
        </form>
      </section>
      <section class="quote-success" data-quote-success hidden aria-labelledby="quote-success-title"><h3 id="quote-success-title" tabindex="-1">Solicitud enviada</h3><p role="status">Nos pondremos en contacto con usted pronto.</p>${quoteWhatsApp ? `<p>¿Necesita conversar con nosotros o tiene alguna duda adicional? Contáctenos por WhatsApp.</p><div class="quote-success-actions"><a class="button button-primary" href="https://wa.me/${quoteWhatsApp}" target="_blank" rel="noopener noreferrer" aria-label="Sí, contactar por WhatsApp">Sí</a><a class="button button-secondary" href="/" aria-label="No, volver al inicio">No</a></div>` : '<a class="button button-secondary" href="/">Volver al inicio</a>'}</section>
    </div>
    <div class="quote-actions" data-quote-actions hidden>
      <button type="button" class="button button-primary" data-whatsapp>Solicitar cotización</button>
      <button type="button" class="button button-secondary" data-close-quote>Seguir explorando</button>
    </div>
    <div class="quote-actions quote-details-actions" data-quote-details-actions hidden>
      <button type="submit" form="quote-details-form" class="button button-primary" name="channel" value="email">Enviar solicitud por correo</button>
      ${quoteWhatsApp ? `<button type="submit" form="quote-details-form" class="button button-secondary" name="channel" value="whatsapp" data-phone="${escape(quoteWhatsApp)}">Enviar y continuar por WhatsApp</button>` : ''}
      <button type="button" class="button button-secondary" data-quote-back>Volver a mi cotización</button>
    </div>
  </div>
</dialog>
<dialog class="app-install-dialog" aria-labelledby="app-install-title" data-install-dialog>
  <div class="app-install-heading">
    <h2 id="app-install-title">Instalar la app de Corderaguas</h2>
    <button class="icon-button" type="button" data-install-close aria-label="Cerrar instrucciones" autofocus>${icon('close')}</button>
  </div>
  <div class="app-install-options">
    <section aria-labelledby="install-android">
      <h3 id="install-android">Android · Chrome</h3>
      <p>Tocá el menú <strong>⋮</strong> y elegí <strong>Instalar app</strong> o <strong>Instalar y crear acceso directo</strong>. Confirmá la instalación.</p>
    </section>
    <section aria-labelledby="install-iphone">
      <h3 id="install-iphone">iPhone · Safari</h3>
      <p>Tocá <strong>Compartir → Agregar a inicio</strong>. Si aparece <strong>Abrir como app web</strong>, activalo y tocá <strong>Agregar</strong>.</p>
    </section>
    <button class="button button-primary button-pill" type="button" data-install-native hidden>Instalar en este dispositivo</button>
  </div>
</dialog>
<div class="visually-hidden" role="status" data-announcement></div>
</body>
</html>`;
}

function backHomeButton() {
  return `<a class="button button-secondary button-pill back-home" href="/">${icon('back', 17)} Volver al inicio</a>`;
}

function pageNavigation(links, name, productDetail = false) {
  return `<div class="page-navigation">
    ${productDetail ? `<a class="button button-secondary button-pill back-home" href="/catalogo/" data-product-back>${icon('back', 17)} <span>Volver al catálogo</span></a>` : backHomeButton()}
    ${links.length ? `<nav class="breadcrumbs" aria-label="Ruta de navegación"><ol>
      ${links.map(([href, label]) => `<li><a href="${href}">${escape(label)}</a></li>`).join('')}
      <li aria-current="page">${escape(name)}</li>
    </ol></nav>` : ''}
  </div>`;
}

function sectorCards() {
  return sectors.map(sector => {
    const total = products.filter(product => product.sectors.includes(sector.id)).length;
    return `<a class="sector-card" href="${sectorPath(sector)}">
      <span class="sector-cover">
        <img class="sector-card-image" src="${sectorImage(sector)}-560.webp" width="560" height="315" alt="" loading="lazy" decoding="async">
        <span class="sector-icon">${icon(sector.id, 24)}</span>
      </span>
      <span class="sector-card-copy">
        <span class="sector-name">${escape(sector.name)}</span>
        <span class="sector-meta">${total} ${total === 1 ? 'referencia' : 'referencias'} · ${homeSectors[sector.id]}</span>
        <span class="sector-arrow">${icon('arrow', 20)}</span>
      </span>
    </a>`;
  }).join('');
}

function productCard(product) {
  const search = [product.brand, product.name, product.model, product.sku, product.manufacturerReference, product.manufacturerModel, product.group, product.use, product.aliases,
    ...product.sectors.map(id => byId.get(id).name + ' ' + byId.get(id).audience)].join(' ');
  return `<article class="product-card" data-card data-brand="${escape(product.brand)}" data-group="${escape(product.group)}" data-search="${escape(search)}">
    ${image({ ...product, photo: product.cardPhoto || product.photo })}
    <div class="product-card-body">
      <p class="product-brand">${escape(product.brand)} <span>·</span> ${escape(product.group)}</p>
      <h3><a class="product-card-link" href="${productPath(product)}">${escape(product.name)}</a></h3>
      <p class="product-code">Código <span>${escape(product.sku)}</span></p>
      <p class="product-description">${escape(product.use)}</p>
      <span class="product-card-hint" aria-hidden="true">Ver producto <span>→</span></span>
      <div class="product-actions">
        ${quoteButton(product, 'Cotizar')}
        ${whatsAppLink(product)}
      </div>
    </div>
  </article>`;
}

function catalog(items, heading = 'Equipos', more = []) {
  const allItems = [...items, ...more];
  const options = field => [...new Set(allItems.map(item => item[field]))]
    .sort((a, b) => a.localeCompare(b, 'es'))
    .map(value => '<option value="' + escape(value) + '">' + escape(value) + '</option>').join('');
  return `<section class="shell listing" aria-labelledby="listing-title">
    <h2 id="listing-title" class="visually-hidden">${escape(heading)}</h2>
    <div class="filters" role="search" aria-label="Filtrar equipos" data-filters>
      <label class="search-field">${icon('search', 20)}<span class="visually-hidden">Buscar equipo</span>
        <input type="search" data-search-input placeholder="Buscá por código, modelo, marca o uso…" autocomplete="off"></label>
      <label class="select-field"><span class="visually-hidden">Marca</span><select data-brand-filter><option value="">Todas las marcas</option>${options('brand')}</select></label>
      <label class="select-field"><span class="visually-hidden">Tipo de equipo</span><select data-group-filter><option value="">Todos los equipos</option>${options('group')}</select></label>
    </div>
    <div class="results-bar"><p data-results role="status">${allItems.length} referencias</p><button class="text-button" type="button" data-clear-filters hidden>Limpiar filtros</button></div>
    <div data-grid>
      <div class="product-grid">${items.map(productCard).join('')}</div>
      ${more.length ? `<section class="additional-products" aria-labelledby="additional-products-title" data-more-products>
        <h3 id="additional-products-title">Más equipos del catálogo</h3>
        <div class="product-grid">${more.map(productCard).join('')}</div>
      </section>` : ''}
    </div>
    <div class="empty-results" data-no-results hidden><h3>Sin coincidencias</h3><p>Probá con otro término o quitá un filtro.</p></div>
  </section>`;
}

const preferred = [29, 0, 31, 22].map(index => products[index]);
const adviceMessage = 'Hola, estoy viendo el catálogo de Corderaguas. ¿Me pueden ayudar a elegir un equipo para mi proyecto?';

const homePage = (path, image) => base({
  path,
  shareTitle: 'Catálogo Corderaguas',
  image,
  title: 'Catálogo de equipos para agua, gas e instalaciones',
  description: 'Buscá equipos de Corderaguas por industria, aplicación o modelo. Consultá la oferta y prepará tu cotización.',
  content: `<section class="hero">
    <img class="hero-backdrop" src="/assets/portada-industrial.webp" srcset="/assets/portada-industrial-880.webp 880w, /assets/portada-industrial.webp 1600w"
      sizes="100vw" width="1600" height="900" alt="" fetchpriority="high" decoding="async">
    <div class="shell hero-layout">
      <div><h1>Equipos para agua,<br class="hero-break"> gas e <em>instalaciones.</em></h1>
        <div class="hero-actions">
          <a class="button button-primary button-pill" href="#industrias">Explorar por industria</a>
          ${quoteWhatsApp ? '<a class="button button-ghost button-pill" href="#asesoria">Contactanos</a>' : ''}
        </div>
      </div>
    </div>
  </section>
  <section class="shell industry-section" id="industrias" aria-labelledby="industry-title">
    <div class="section-title"><div><h2 id="industry-title">Explorá por industria</h2><p>Elegí el sector de tu cliente y encontrá los equipos que le pueden servir.</p></div>
      <a class="section-link" href="/catalogo/">Ver todos los equipos ${icon('arrow', 18)}</a></div>
    <div class="sector-grid">${sectorCards()}</div>
  </section>
  <nav class="brand-strip" id="marcas" aria-label="Explorar el catálogo por marca">
    <div class="shell brands">
      ${brands.map(brand => `<a href="/catalogo/#marca=${encodeURIComponent(brand)}">
        <img src="/assets/marcas/${brand.toLowerCase()}.webp" alt="${escape(brand)}" loading="lazy" decoding="async">
      </a>`).join('')}
    </div>
  </nav>
  <section class="popular-section"><div class="shell"><div class="section-title"><div><h2>Equipos del catálogo</h2></div>
    <a class="section-link" href="/catalogo/">Ver ${products.length} referencias ${icon('arrow', 18)}</a></div>
    <div class="product-grid">${preferred.map(productCard).join('')}</div>
  </div></section>
  ${quoteWhatsApp ? `<section class="advice" id="asesoria" aria-labelledby="advice-title">
    <div class="shell advice-layout">
      <div>
        <h2 id="advice-title">¿Qué equipo necesitás para tu proyecto?</h2>
        <p>Contanos qué necesitás medir, instalar o resolver. Te ayudamos a elegir el equipo adecuado.</p>
      </div>
      <a class="button button-primary button-pill" href="${whatsAppUrl(adviceMessage)}" target="_blank" rel="noopener noreferrer">${icon('chat', 18)} Conversemos por WhatsApp</a>
    </div>
  </section>` : ''}`,
});

const fullCatalog = base({
  path: '/catalogo/',
  title: 'Todos los equipos',
  description: 'Encontrá equipos de medición de agua, válvulas, roscadoras, ranuradoras, detectores de fugas y analizadores de gas.',
  active: 'catalog',
  content: `<section class="page-intro"><div class="shell">
    ${pageNavigation([], 'Catálogo')}<h1>Catálogo de equipos</h1>
    <p>Buscá por código, marca, modelo o aplicación. También podés recorrer el catálogo desde tu industria.</p>
    <div class="sector-pills"><a href="/catalogo/" aria-current="page">Todos</a>${sectors.map(s => '<a href="' + sectorPath(s) + '">' + escape(s.name) + '</a>').join('')}</div>
  </div></section>${catalog(products)}`,
});

function sectorPage(sector, application) {
  const { name, description } = application || sector;
  const accent = application?.accent || sectorAccents[sector.id];
  const heading = accent && name.endsWith(accent)
    ? escape(name.slice(0, -accent.length)) + '<em>' + escape(accent) + '</em>'
    : escape(name);
  const items = application
    ? application.codes.map(code => {
      const product = products.find(p => p.sku === code);
      if (!product) throw new Error('Código de aplicación desconocido: ' + code);
      return product;
    })
    : sectorProducts(sector);
  const more = products.filter(product => !items.includes(product));
  return base({
    title: name, description, active: 'sector', path: application?.path || sectorPath(sector),
    content: `<section class="hero sector-hero">
      <img class="hero-backdrop" src="${sectorImage(sector)}.webp" srcset="${sectorImage(sector)}-560.webp 560w, ${sectorImage(sector)}.webp 1440w"
        sizes="100vw" width="1440" height="810" alt="" fetchpriority="high" decoding="async">
      <div class="shell hero-layout">
        <div>
          <h1>${heading}</h1>
          <nav class="hero-actions" aria-label="Navegación de industrias">
            <a class="button button-primary button-pill" href="/">${icon('back', 17)} Volver al inicio</a>
            <a class="button button-ghost button-pill" href="/#industrias">Ver industrias</a>${application ? `
            <a class="button button-ghost button-pill" href="${sectorPath(sector)}">Electromecánica</a>` : ''}
          </nav>
        </div>
      </div>
    </section>${catalog(items, 'Equipos para ' + name.toLowerCase(), more)}`,
  });
}

function productVideoAction(product) {
  if (product.videoUrl) return `<a id="product-video-title" class="button button-secondary" href="${escape(product.videoUrl)}" data-open-video aria-haspopup="dialog">${icon('play', 16)} ${product.sku === 'ROT-019' ? 'Ver demostración de ROCAM Mini HD' : 'Ver video'}</a>`;
  const id = escape(product.youtubeId);
  const dialogAttributes = product.youtubeEmbed !== false ? ' data-open-video aria-haspopup="dialog"' : '';
  return `<a id="product-video-title" class="button button-secondary" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener noreferrer"${dialogAttributes}>${icon('play', 16)} Ver video</a>`;
}

function productVideoDialog(product) {
  if (product.videoUrl) {
    const title = escape(product.videoTitle || product.name);
    return `<dialog class="video-dialog video-dialog-portrait" aria-labelledby="video-dialog-title" data-video-dialog>
      <div class="video-dialog-header"><h2 id="video-dialog-title">${title}</h2><button class="icon-button" type="button" data-close-video aria-label="Cerrar video" autofocus>${icon('close', 22)}</button></div>
      <video data-video-src="${escape(product.videoUrl)}" controls preload="none" playsinline></video>
    </dialog>`;
  }
  if (!product.youtubeId || product.youtubeEmbed === false) return '';
  const id = escape(product.youtubeId);
  const title = escape(product.videoTitle || product.name);
  return `<dialog class="video-dialog" aria-labelledby="video-dialog-title" data-video-dialog>
    <div class="video-dialog-header">
      <h2 id="video-dialog-title">${title}</h2>
      <button class="icon-button" type="button" data-close-video aria-label="Cerrar video" autofocus>${icon('close', 22)}</button>
    </div>
    <iframe data-video-src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1" title="${title}"
      width="960" height="540" referrerpolicy="strict-origin-when-cross-origin"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
    <div class="video-dialog-footer"><a class="section-link" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener noreferrer">Ver en YouTube ${icon('corner', 15)}</a></div>
  </dialog>`;
}

function productPage(product) {
  const related = products.filter(p => p.id !== product.id && p.group === product.group).slice(0, 4);
  return base({
    path: productPath(product), title: product.name, description: product.brand + '. ' + product.use, product, voiceProductId: product.id, hasVideo: Boolean(product.youtubeId && product.youtubeEmbed !== false),
    content: `<div class="shell detail-wrap">
      ${pageNavigation([['/catalogo/', 'Catálogo']], product.name, true)}
      <section class="detail">
        ${image({ ...product, photo: product.cardPhoto || product.photo }, true, 'detail-image')}
        <div class="detail-body">
          <p class="product-brand">${escape(product.brand)} <span>·</span> ${escape(product.group)}</p>
          <h1>${escape(product.name)}</h1>
          <div class="product-identifiers">
            <p class="product-code">Código <span>${escape(product.sku)}</span></p>
            <p class="product-code">${product.manufacturerReference ? 'Ref. del fabricante' : 'Modelo del fabricante'}
              <span>${escape(product.manufacturerReference || product.manufacturerModel || product.model)}</span></p>
          </div>
          <div class="detail-use"><h2>Uso principal</h2><p>${escape(product.use)}</p></div>
          ${product.verify ? `<div class="verification"><h2>Por confirmar al cotizar</h2><p>${escape(product.verify)}</p></div>` : ''}
          <div class="detail-actions">
            <div class="detail-contact-actions">
              ${quoteButton(product)}
              ${whatsAppLink(product)}
              ${voicePreview ? '<button class="button button-secondary" type="button" data-voice-open hidden aria-haspopup="dialog" aria-controls="voice-panel">Preguntar por este equipo</button>' : ''}
            </div>
            ${product.technicalSheet || product.youtubeId || product.videoUrl ? `<div class="detail-resource-actions">
              ${product.technicalSheet ? `<a class="button button-secondary" href="/fichas-tecnicas/${escape(product.technicalSheet)}" target="_blank" rel="noopener noreferrer">${icon('document', 16)} Ver ficha</a>
              <a class="button button-secondary" href="/fichas-tecnicas/${escape(product.technicalSheet)}?download=1" target="_blank" rel="noopener noreferrer">${icon('download', 16)} Descargar ficha</a>` : ''}
              ${product.youtubeId || product.videoUrl ? productVideoAction(product) : ''}
            </div>` : ''}
          </div>
          ${product.sectors.length ? `<div class="detail-sectors"><h2>Industrias</h2><div class="sector-pills">${product.sectors.map(id => {
            const s = byId.get(id);
            return '<a href="' + sectorPath(s) + '">' + escape(s.name) + '</a>';
          }).join('')}</div></div>` : ''}
        </div>
      </section>
      <section class="product-information" aria-labelledby="product-information">
        <div class="product-overview">
          <h2 id="product-information">Descripción del producto</h2>
          ${product.description.split('\n\n').map(paragraph => '<p>' + escape(paragraph) + '</p>').join('')}
          ${product.applications?.length ? `<h3>Aplicaciones</h3>
            <ul>${product.applications.map(application => '<li>' + escape(application) + '</li>').join('')}</ul>` : ''}
          ${product.configuration ? `<h3>Conjunto y accesorios</h3><p>${escape(product.configuration)}</p>` : ''}
        </div>
        <div class="product-specifications">
          <h3>Características</h3>
          <p class="specifications-note">Los datos pueden variar según la versión. Confirmalos al cotizar.</p>
          <dl>${product.specifications.map(([label, value]) =>
            `<div><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
        </div>
      </section>
      ${productVideoDialog(product)}
      ${related.length ? `<section class="related" aria-labelledby="related-title"><h2 id="related-title">Equipos relacionados</h2>
        <div class="product-grid">${related.map(productCard).join('')}</div></section>` : ''}
    </div>`,
  });
}

async function page(path, html) {
  const dir = new URL(path.replace(/^\//, ''), dist);
  await mkdir(dir, { recursive: true });
  await writeFile(new URL('index.html', dir), html);
}

await mkdir(dist, { recursive: true });
await cp(new URL('./src/manifest.webmanifest', import.meta.url), new URL('manifest.webmanifest', dist));
await cp(new URL('./src/assets/', import.meta.url), new URL('assets/', dist), { recursive: true });
// Remove output from earlier builds that embedded private source PDFs.
await rm(new URL('fichas-tecnicas/', dist), { recursive: true, force: true });
await Promise.all([
  page('/', homePage('/')),
  page('/compartir/', homePage('/compartir/', squareSocialImage)),
  page(wideSharePath, homePage(wideSharePath, wideShareImage)),
  page('/catalogo/', fullCatalog),
  ...sectors.map(sector => page(sectorPath(sector), sectorPage(sector))),
  page(fireProtection.path, sectorPage(byId.get('electromecanica'), fireProtection)),
  ...products.map(product => page(productPath(product), productPage(product))),
  writeFile(new URL('./robots.txt', dist), [
    ...(indexable ? [
      'User-agent: *',
      'Allow: /',
      'Disallow: /fichas-tecnicas/',
      '',
      'User-agent: OAI-SearchBot',
      'Allow: /',
      'Disallow: /fichas-tecnicas/',
      '',
      'Sitemap: ' + new URL('/sitemap.xml', catalogOrigin).href,
    ] : [
    'User-agent: facebookexternalhit',
    'User-agent: Facebot',
    'User-agent: WhatsApp',
    'User-agent: Twitterbot',
    'User-agent: LinkedInBot',
    'User-agent: TelegramBot',
    'User-agent: Discordbot',
    'Allow: /',
    '',
    'User-agent: *',
    'Disallow: /',
    ]),
    '',
  ].join('\n')),
  writeFile(new URL('./sitemap.xml', dist), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', '/catalogo/', ...sectors.map(sectorPath), fireProtection.path, ...products.map(productPath)].map(path => `  <url><loc>${escape(new URL(path, catalogOrigin).href)}</loc></url>`).join('\n')}\n</urlset>\n`),
]);
console.log(products.length + ' referencias y ' + sectors.length + ' sectores generados en dist/.');
