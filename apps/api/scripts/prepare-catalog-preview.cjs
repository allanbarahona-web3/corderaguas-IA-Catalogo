#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const source = process.argv[2];
if (!source || process.argv.length !== 3) throw new Error('Usage: node scripts/prepare-catalog-preview.cjs <catalog-source-directory>');
const src = path.resolve(source, 'dist');
const dest = path.resolve('local-data/catalog-preview');
if (fs.existsSync(dest)) throw new Error('Preview already exists; preserve it or move it before preparing another copy');
if (!fs.existsSync(path.join(src, 'industrias/electromecanica/index.html')) || !fs.existsSync(path.join(src, 'assets/site.js')) || !fs.existsSync(path.resolve(source, 'src/catalogo.json'))) throw new Error('The catalog build, product data, and cart source are required');
fs.cpSync(src, dest, { recursive: true, errorOnExist: true, force: false });
const pages = [path.join(dest, 'index.html')];
function collectPages(dir) { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) collectPages(file); else if (entry.name === 'index.html') pages.push(file); } }
collectPages(path.join(dest, 'industrias'));
for (const htmlPath of pages) {
  let html = fs.readFileSync(htmlPath, 'utf8');
  if (!html.includes('</head>')) throw new Error('Catalog HTML structure changed');
  html = html.replace('</head>', '<link rel="stylesheet" href="/assets/voice-preview.css"><script src="/assets/voice-preview-products.js" defer></script><script src="/assets/voice-preview.js" defer></script></head>');
  fs.writeFileSync(htmlPath, html);
}
const catalog = JSON.parse(fs.readFileSync(path.resolve(source, 'src/catalogo.json'), 'utf8'));
if (!Array.isArray(catalog.products)) throw new Error('Invalid catalog product data');
const products = Object.fromEntries(catalog.products.map((p) => [p.id, { code: p.sku, name: p.name, brand: p.brand }]));
fs.writeFileSync(path.join(dest, 'assets/voice-preview-products.js'), 'window.corderaguasVoiceProducts = ' + JSON.stringify(products) + ';\n');
fs.copyFileSync('preview/voice-preview.js', path.join(dest, 'assets/voice-preview.js'));
fs.copyFileSync('preview/voice-preview.css', path.join(dest, 'assets/voice-preview.css'));
const jsPath = path.join(dest, 'assets/site.js');
let js = fs.readFileSync(jsPath, 'utf8');
const original = `    items = freshItems();
    const quantity = items.get(id)?.quantity || 0;
    items.set(id, { id, brand, name, quantity: Math.min(quantity + 1, 99999) });
    saveQuote();
    announcement.textContent = name + ' agregado. Cantidad: ' + items.get(id).quantity + '.';`;
if (!js.includes(original)) throw new Error('Catalog cart implementation changed; preview not prepared');
js = js.replace(original, '    addQuoteItem(id, brand, name, 1);');
js += `\nfunction addQuoteItem(id, brand, name, amount) {
  items = freshItems();
  const quantity = items.get(id)?.quantity || 0;
  items.set(id, { id, brand, name, quantity: Math.min(quantity + amount, 99999) });
  saveQuote();
  announcement.textContent = name + ' agregado. Cantidad: ' + items.get(id).quantity + '.';
}
document.addEventListener('click', event => {
  const voiceAdd = event.target.closest('[data-voice-add]');
  if (!voiceAdd || voiceAdd.disabled) return;
  const quantity = Number(voiceAdd.dataset.quantity);
  const original = [...document.querySelectorAll('[data-grid] [data-add]')].find(button => button.dataset.add === voiceAdd.dataset.voiceAdd);
  if (!original || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99999) return;
  addQuoteItem(original.dataset.add, original.dataset.brand, original.dataset.name, quantity);
  renderQuote();
  if (!dialog.open) dialog.showModal();
  closeButton.focus();
});\n`;
fs.writeFileSync(jsPath, js);
console.log('Private preview prepared in local-data/catalog-preview');
