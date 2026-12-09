#!/usr/bin/env node
'use strict';

const { readFileSync, writeFileSync, renameSync, unlinkSync, mkdtempSync, rmSync } = require('node:fs');
const { dirname, resolve, join, relative, isAbsolute } = require('node:path');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

function fail(message) { throw new Error(message); }
function command(name, args) {
  try { return execFileSync(name, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 }); }
  catch { fail(`Failed to run ${name}; check that it is installed and the source is readable`); }
}
function buildIndex(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== 1 || !Array.isArray(manifest.products) || !manifest.products.length) fail('Manifest must contain products and version 1');
  const ids = new Set();
  const products = manifest.products.map((p) => {
    if (!p || ['productId', 'code', 'model', 'pdfUrl', 'pdfPath', 'sha256'].some((key) => typeof p[key] !== 'string' || !p[key].trim())) fail('Product has missing required fields');
    if (ids.has(p.productId)) fail(`Duplicate product ID: ${p.productId}`);
    ids.add(p.productId);
    if (p.manufacturerReference !== null && (typeof p.manufacturerReference !== 'string' || !p.manufacturerReference.trim())) fail('manufacturerReference must be a verified string or null');
    let url;
    try { url = new URL(p.pdfUrl); } catch { fail('Invalid PDF URL'); }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) fail('Invalid PDF URL');
    if (!/^[a-f0-9]{64}$/.test(p.sha256)) fail('sha256 must be a lowercase SHA-256 digest');
    if (isAbsolute(p.pdfPath) || relative(dirname(resolve(manifestPath)), resolve(dirname(resolve(manifestPath)), p.pdfPath)).startsWith('..')) fail('pdfPath must stay within the manifest directory');
    if (!Array.isArray(p.pages) || !p.pages.length || p.pages.some((n) => !Number.isSafeInteger(n) || n < 1) || new Set(p.pages).size !== p.pages.length) fail('pages must be unique positive 1-based integers');
    if (!Array.isArray(p.ocrPages) || p.ocrPages.some((n) => !p.pages.includes(n)) || new Set(p.ocrPages).size !== p.ocrPages.length) fail('ocrPages must be a unique subset of pages');
    const path = resolve(dirname(resolve(manifestPath)), p.pdfPath);
    const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
    if (digest !== p.sha256) fail(`Checksum mismatch for ${p.code}`);
    const info = command('pdfinfo', [path]);
    const count = Number(info.match(/^Pages:\s+(\d+)\s*$/m)?.[1]);
    if (!count || p.pages.some((n) => n > count)) fail(`Invalid page number for ${p.code}`);
    const pages = {};
    for (const page of [...p.pages].sort((a, b) => a - b)) {
      let text = command('pdftotext', ['-f', String(page), '-l', String(page), '-layout', '-enc', 'UTF-8', path, '-']);
      if (p.ocrPages.includes(page)) {
        if (text.trim()) fail(`OCR requested for non-empty text page ${page} of ${p.code}`);
        const temp = mkdtempSync(join(tmpdir(), 'sheet-ocr-'));
        try {
          const imageBase = join(temp, 'page');
          command('pdftoppm', ['-f', String(page), '-l', String(page), '-singlefile', '-r', '300', '-png', path, imageBase]);
          text = command('tesseract', [`${imageBase}.png`, 'stdout']);
        } finally { rmSync(temp, { recursive: true, force: true }); }
      }
      text = text.replace(/\f/g, '').replace(/\r\n?/g, '\n').replace(/\s+$/u, '');
      const section = p.pageSections?.[String(page)];
      if (section) {
        if (typeof section.start !== 'string' || !section.start) fail(`Invalid section start for ${p.code}`);
        const start = text.indexOf(section.start);
        if (start < 0) fail(`Section start not found for ${p.code}`);
        const end = section.end ? text.indexOf(section.end, start + section.start.length) : text.length;
        if (end < 0) fail(`Section end not found for ${p.code}`);
        text = text.slice(start, end).trim();
      }
      if (!text.trim()) fail(`No text on page ${page} of ${p.code}; inspect the source and configure OCR if needed`);
      pages[String(page)] = text;
    }
    return { productId: p.productId, code: p.code, model: p.model, manufacturerReference: p.manufacturerReference, pdfUrl: p.pdfUrl, sha256: p.sha256, pages };
  });
  products.sort((a, b) => a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0);
  return { version: 1, products };
}

if (require.main === module) {
  try {
    const [manifest, output, ...extra] = process.argv.slice(2);
    if (!manifest || !output || extra.length) fail('Usage: npm run index:sheets -- <manifest.json> <output.json>');
    const result = JSON.stringify(buildIndex(resolve(manifest)), null, 2) + '\n';
    const target = resolve(output);
    const temp = `${target}.${process.pid}.tmp`;
    try { writeFileSync(temp, result, { mode: 0o444, flag: 'wx' }); renameSync(temp, target); }
    finally { try { unlinkSync(temp); } catch {} }
    console.log(`Indexed ${result && JSON.parse(result).products.length} products to ${target}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { buildIndex };
