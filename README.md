# Corderaguas catalog and voice API

This public source snapshot contains the static catalog in `apps/web` and the NestJS API in `apps/api`. It has a new Git history; the full historical monorepo remains separate locally. Voice is disabled by default. Do not deploy or enable production voice without explicit approval.

## Setup and build

Use Node.js 20 or newer. Install the API dependencies, then configure `apps/api/.env` from `apps/api/.env.example` with read-only DigitalOcean Spaces credentials. Do not commit the `.env` file.

```bash
cd apps/api
npm ci
npm run web:fetch-sheets
npm run build
npm test
cd ../web
npm run build
```

`web:fetch-sheets` reads the catalog's exact PDF filenames and the configured `sheetPrefix` from `apps/api/config/corderaguas/catalog.json`, fetches each unique object once using server-side credentials, validates its PDF signature and writes to ignored `apps/web/src/technical-sheets/`. Required environment variable names are `DO_SPACES_REGION`, `DO_SPACES_BUCKET`, `DO_SPACES_ACCESS_KEY_ID`, and `DO_SPACES_SECRET_ACCESS_KEY`; `DO_SPACES_ENDPOINT` is optional. Limit credentials to read-only access to the required objects. Missing objects or invalid PDFs fail the command. Confirm that Spaces files correspond to the approved source documents; the command does not validate their content or checksums.

**The web build copies these PDFs into `apps/web/dist/fichas-tecnicas/`.** Treat build output as private unless redistribution and publication are explicitly approved. `dist`, PDFs, local data, and real environment files must not be committed.

## Private local preview

After fetching sheets and installing the API dependencies:

```bash
cd apps/web
CATALOG_VOICE_PREVIEW=true npm run build
cd ../api
npm run build
VOICE_ENABLED=true CATALOG_PREVIEW_ENABLED=true CATALOG_PREVIEW_VARIANT=source PORT=3000 npm start
```

Open `http://127.0.0.1:3000/`. Voice also needs a server-side `OPENAI_API_KEY`, configured in `apps/api/.env`, and a private local catalog index.

## Private index

With Spaces credentials configured in `apps/api/.env`, install Poppler (`pdfinfo` and `pdftotext`; image-only pages also need `pdftoppm` and Tesseract), then run from `apps/api`:

```bash
npm run index:catalog
```

This downloads the catalog and PDFs for extraction and generates ignored `apps/api/local-data/catalog-index.json`. It is separate from the web build's downloaded PDFs. Keep the index and credentials private. See `apps/api/README.md` for API configuration, lookup, and verification limitations.
