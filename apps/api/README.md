# Voice assistant API foundation

A NestJS API for the Corderaguas catalog, technical sheets, and controlled voice assistant. It preserves the catalog, PWA, and quote flow.

## Requirements and local use

Node.js 22.13 or later and pnpm 11.5.2 are required. Install workspace dependencies from the repository root with `pnpm install --frozen-lockfile`.

```sh
cp .env.example .env
pnpm run dev
```

Edit `.env` for the deployment: `PORT` defaults to `3000`; `ALLOWED_ORIGINS` is a comma-separated list of exact HTTP(S) origins (an empty list permits no cross-origin browser access); `VOICE_ENABLED` is `true` or `false` and defaults to `false`. Invalid values stop startup. Set the allowed origins to the actual customer frontend URLs; no customer-specific URL is hard-coded. Public beta voice also requires the server-side beta settings below.

```sh
pnpm run build
pnpm start
pnpm test
curl -i http://localhost:3000/health
```

`GET /health` returns `200` and `{"status":"ok"}`. CORS controls browser access and is not authentication.

This repository is public. Never commit credentials, private documents, or customer data. Keep local configuration in `.env`; `.env.example` contains placeholders only. AI integration, databases, and multi-tenant infrastructure are outside this foundation.

## Technical sheet extraction

For public technical-sheet delivery, `GET /fichas-tecnicas/<filename>` allows only filenames referenced in the local monorepo catalog and redirects to a 60-second signed Spaces URL. Add `?download=1` for an attachment; without it, the PDF is inline. Configure `DO_SPACES_PREFIX=fichas-tecnicas/` and read-only runtime credentials for that prefix. The web host forwards the stable path to this API; it does not need Spaces credentials. Keep the catalog JSON at `apps/web/src/catalogo.json` available to the API for the allowlist.

For a future DigitalOcean deployment, `API_BIND_ADDRESS=0.0.0.0` permits ingress to reach the API. For voice, non-loopback binding additionally requires the exact HTTPS beta and API origins, an allowed beta origin, a server-side beta code, and a session cap of at most 120 seconds. Public voice activation and deployment require separate approval and security work.

The extraction tool is reusable; the verified Corderaguas selection is documented in [its configuration](config/corderaguas/README.md). The catalog and source PDFs were supplied through DigitalOcean Spaces. Do not commit source PDFs, manifests containing private information, or real extracted text without explicit public redistribution approval.

Set `DO_SPACES_REGION`, `DO_SPACES_BUCKET`, `DO_SPACES_ACCESS_KEY_ID`, and `DO_SPACES_SECRET_ACCESS_KEY` in `.env`. The optional endpoint defaults to `https://<region>.digitaloceanspaces.com`. The indexing command reads exact keys from the manifest and does not depend on `DO_SPACES_PREFIX`. Credentials need read access to those objects. It temporarily downloads PDFs for extraction, deletes the temporary files, and writes the index to the ignored `local-data/` directory. Its object URLs identify the source and may not be publicly accessible.

```sh
pnpm run index:corderaguas
```

To index every technical sheet referenced by the current Spaces catalog, run:

```sh
pnpm run index:catalog
```

This reads the catalog and each distinct PDF once, extracts all viewer pages, and writes `local-data/catalog-index.json`. Documents contain page-keyed raw text and extraction status; products contain source page references, section boundaries where applicable, and separate technical-verification flags. Extraction success is not technical verification. Unreviewed products and variants remain explicitly unverified; do not present raw values as confirmed specifications. The four original references are checked against the catalog and their original source checksums. The ROT-002 verified 2–6 inch model range is kept separate from the document's general 1–12 inch heading; ROT-001's speed unit is flagged. Missing documents and pages without text are reported in the index rather than silently omitted. Page text extraction does not prove all content on a page is readable, and image-only content still needs manual review or OCR.

Install Poppler tools (`pdfinfo`, `pdftotext`); OCR additionally requires `pdftoppm` and `tesseract`. For local files, create `local-data/manifest.json` following `examples/manifest.example.json`, and place authorized PDFs alongside it. Each product needs its catalog ID, code, model, verified manufacturer reference (or null), source URL, relative PDF path, lowercase SHA-256 checksum (`sha256sum local-data/file.pdf`), and manually verified 1-based viewer pages. Set `ocrPages` only for verified image-only pages. Verify model identifiers, dimensions and table values against the original pages; extracted text and OCR are not proof of correctness. Record discrepancies separately, and omit unverified structured values.

```sh
pnpm run index:sheets local-data/manifest.json local-data/index.json
```

The command checks checksums and page bounds, extracts only selected pages and fails on blank pages; it does not inspect product meaning or validate claims. It writes a read-only JSON file containing source metadata and page-keyed text, with no timestamp. `local-data/` and PDFs are ignored by Git. Shared PDFs can appear in multiple manifest entries with separate page selections. Output is repeatable for identical inputs and tool versions; OCR output can vary between versions.

## Private catalog lookup

After generating the catalog index, build and use the local command:

```sh
pnpm run build
pnpm run lookup "ROT-002" "diámetro"
pnpm run lookup "ocupo hacerle el canal al tubo para ponerle el acople"
```

For example, after building and generating the real local index, run:

```sh
pnpm run lookup '¿La ROT-002 llega a 12 pulgadas?'
```

The local result is:

```json
{
  "outcome": "technical_answer",
  "product": {
    "productId": "rothenberger-hand-roll-groover",
    "code": "ROT-002",
    "model": "Hand Roll Groover",
    "manufacturerReference": "1000000212",
    "catalogDescription": {
      "excerpt": "Ranurado manual para preparación de tubería en obra.",
      "source": "catalog"
    }
  },
  "verifiedValue": "2–6 pulgadas",
  "citationPage": 1,
  "citationPublicAccess": "unconfirmed"
}
```

The verified 2–6 inch range applies to that specific reference; the 1–12 inch heading in the shared source is not confirmed for it.

The internal NestJS `CatalogLookupService` loads and validates the index once at startup. Set `CATALOG_INDEX_SPACES_KEY=index/catalog-index.json` to read that private object from the configured Spaces bucket, or omit it to use `CATALOG_INDEX_PATH` (default `local-data/catalog-index.json`). The Spaces key takes precedence and does not fall back to a local file. Missing or invalid indexes produce an `unavailable` result and prevent paid voice sessions; health and PDF routes remain available. Restart the API after updating the index. See the root README for regeneration, private upload, and DigitalOcean runtime settings. No lookup HTTP endpoint is exposed. Search uses catalog names, models, application descriptions and catalog reference strings, including unverified references for matching only. Returned manufacturer references and technical values require verification. Spanish lexical matching is limited to straightforward variations and configured synonyms; ambiguous uses require clarification. Only the ROT-002 model-specific 2–6 inch range is currently available as verified structured evidence. Citations identify PDF viewer pages and flag public access as unconfirmed. Avoid copying the private index or its output into public assets.

## Local voice pilot

The pilot is disabled by default. Set `OPENAI_API_KEY` in the local `.env` file; do not place a real key in this repository. Set `OPENAI_REALTIME_MODEL=gpt-realtime-2.1-mini` in `.env` (this is also the default when unset). The server passes this value as `session.model` when creating a Realtime call. Regenerate the private index with `pnpm run index:catalog` if it predates the catalog-description field. Then start a local-only pilot:

```sh
pnpm run build
VOICE_ENABLED=true PORT=3000 pnpm start
```

Open `http://127.0.0.1:3000/voice`. The microphone is requested only when the user clicks **Empezar a hablar**. The API binds to `127.0.0.1`; the browser uses WebRTC while the backend executes `consultar_catalogo` on the sideband. Close the session with **Terminar**. The app does not persist audio, transcripts, or lookup queries. Descriptions are labeled as catalog content; exact specifications require model-specific verified evidence.

### Private catalog preview

This preview is a local copy; it never publishes changes to the catalog Site. With a local checkout of the existing Site and its `dist` directory, prepare the ignored preview once:

```sh
node scripts/prepare-catalog-preview.cjs /path/to/catalog-source
pnpm run build
VOICE_ENABLED=true CATALOG_PREVIEW_ENABLED=true PORT=3000 pnpm start
```

Open `http://127.0.0.1:3000/`. The voice section is available on the home page and every industry page. Opening the assistant requests the microphone and starts the greeting. “Micrófono listo” means the microphone is active; “Te escucho” appears when Realtime detects speech. A quote proposal appears only when a product is identified; a clear quantity is required before “Agregar a mi cotización” becomes available. Clicking it invokes the same local cart logic used by the catalog. The WhatsApp and email links only prepare a message; this preview does not send messages automatically. The catalog copy, source PDFs and private index stay under ignored `local-data/`. `CATALOG_PREVIEW_ENABLED` defaults off and must only be enabled locally.

The earlier `local-data/catalog-preview` remains the default for existing local preview users. The source-built monorepo preview is selected with `CATALOG_PREVIEW_VARIANT=source` and serves `apps/web/dist` from this checkout. The earlier overlay is retained only for existing local preview callers; remove it once those callers have moved to the source-built preview. Neither preview is a production deployment. See the repository root README for the source build and startup commands.

The process enforces five active sessions, at most five session starts per rolling ten minutes, a connected-session timer (`VOICE_SESSION_SECONDS`, default 120; allowed 20–600 seconds locally and at most 120 seconds for the HTTPS beta) and a configured maximum of 2,048 output tokens per response. The previous 400-token limit caused `max_output_tokens` interruptions with the configured reasoning model. The interface shows a quiet warning when 20 seconds remain and offers an explicit restart or WhatsApp after expiry. The rate and concurrency guards, expiration and cleanup have automated checks; a live browser connection with simulated microphone was also tested. These controls are in memory and reset on restart, and the timer requires the process to remain running. **No OpenAI account-level spending limit or billing alert was verified.** Confirm provider spending controls and obtain explicit approval before any public activation or deployment. The HTTPS beta uses a shared server-side access code and per-session owner tokens; it is not individual identity management.

The pilot uses server voice detection with interruption disabled and temporarily disables microphone input while the assistant's audio plays, to avoid background noise cutting off a response. Wait until the interface says “Micrófono listo” before asking the next question; speech during playback is not captured. The manual mute setting is preserved. A headset and a quiet room improve detection.

The implementation follows OpenAI's [Realtime WebRTC guide](https://developers.openai.com/api/docs/guides/voice-webrtc?voice-api=realtime), [server-side controls](https://developers.openai.com/api/docs/guides/voice-server-controls?voice-api=realtime), and [call hangup reference](https://developers.openai.com/api/reference/resources/realtime/subresources/calls/methods/hangup).
