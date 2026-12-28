# Corderaguas local monorepo

This local repository contains the catalog in `apps/web` and the NestJS voice API in `apps/api`. It preserves the source histories of both projects. Local development commands do not deploy changes. The Realtime feature is disabled unless explicitly enabled.

## Requirements and builds

Use Node.js 22.13 or later and pnpm 11.5.2. Install all workspace dependencies from the repository root with `pnpm install --frozen-lockfile`. The shared lockfile is `pnpm-lock.yaml`.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm test
```

The 43 referenced technical PDFs are included in this **private local repository** under `apps/web/src/technical-sheets`, inherited from the catalog's existing history. The web build no longer reads or copies them. Keep this repository private; do not publish its Git history or PDF contents to a public repository. Confirm permission and access restrictions before any private remote push. Generated `dist` directories are not tracked in the monorepo's current tree; the original historical commits remain intact.

## Local development

Run these commands in separate terminals from the repository root:

```sh
pnpm dev:api
pnpm dev:web
```

The API runs at http://localhost:3000 and the catalog at http://127.0.0.1:4173. On first use, copy `apps/api/.env.example` to `apps/api/.env` if it does not already exist. Voice remains disabled by default.

## Environment variables and hosting

The names below describe the current implementation; example domains and paths are placeholders. Deployment and public voice activation require separate approval. See [Vercel build settings](https://vercel.com/docs/builds/configure-a-build) and the [DigitalOcean App Platform environment reference](https://docs.digitalocean.com/products/app-platform/reference/app-spec/) for provider settings.

### Web build and Vercel

| Variable | Current use |
| --- | --- |
| `CATALOG_VOICE_PREVIEW` | Read by `apps/web/build.mjs`. `true` includes the voice UI; unset or `false` omits it. Enable it only in the authorized Vercel beta environment after approval. |
| `PUBLIC_API_URL` | Optional public API **origin** baked into the static build, e.g. `https://<api-domain>`; no path, credentials, or trailing slash. Leave empty for the same-origin local preview. Never place secrets here. |

For a static Vercel project, the repository root is the project root, the build command is `pnpm --filter corderaguas-catalogo build`, and the output directory is `apps/web/dist`. The build excludes source PDFs and is indexable by default; Vercel preview and development builds are blocked from indexing. Set `CATALOG_INDEXABLE=false` for other preview environments. Confirm content and document rights and review the release artifact before publishing. See `apps/web/README.md` for indexing and Search Console steps. The root `vercel.json` routes `/fichas-tecnicas/:filename` through the Vercel function to the API; set `PUBLIC_API_URL` in both build and runtime environments. `CORDERAGUAS_PORT` is read only by the local `apps/web/server.mjs`, not by the web build.

`PUBLIC_API_URL` selects the voice iframe's API origin and is included in the frontend CSP. Set it in Vercel's build environment for the intended deployment, or in `apps/web/.env` for local builds; the URL is public and changing it requires a new build. The iframe and page communicate using origin-checked messages, and the API must allow the exact frontend origin in `ALLOWED_ORIGINS`.

**The frontend setting alone does not grant access.** The API separately validates the exact beta origin and an access code. Both voice flags remain off by default. Public beta activation requires explicit approval; deployment, ingress and spending controls remain to be verified on hosted infrastructure.

### NestJS runtime and DigitalOcean

| Variable | Current use |
| --- | --- |
| `PORT` | API listen port; default `3000`. |
| `API_BIND_ADDRESS` | Default `127.0.0.1`; set `0.0.0.0` for DigitalOcean ingress. For public voice the exact beta and API HTTPS origins, the beta access code, and the 120-second cap are mandatory. |
| `ALLOWED_ORIGINS` | Comma-separated exact HTTP(S) browser origins, e.g. `https://<production-domain>,https://<preview-domain>`. Empty means no cross-origin browser access. No paths, trailing slash, wildcard, or URL credentials; whitespace between entries is trimmed. Actual production and preview origins must be configured separately and verified. |
| `VOICE_ENABLED` | `false` by default. Set `true` only in the authorized beta runtime after approval and after configuring all beta access settings below. |
| `VOICE_PUBLIC_ACCESS` | `false` by default. Explicit `true` allows visitors to use voice without the beta access code; session tokens are still issued individually. This mode is intended for approved public activation and does not authenticate visitors. |
| `VOICE_BETA_ORIGIN` | Exact authorized frontend HTTPS origin, e.g. `https://<beta-frontend-domain>`. Required for public beta voice and must be included in `ALLOWED_ORIGINS`. |
| `VOICE_API_ORIGIN` | Exact public HTTPS API origin, e.g. `https://<api-domain>`. Required for public beta voice. |
| `VOICE_BETA_ACCESS_CODE` | Server-only random secret of 24–256 characters; required for public beta voice. Authorized testers enter it in the API-hosted iframe. Never put it in frontend variables, Git, or logs. |
| `VOICE_SESSION_SECONDS` | Connected-session limit in seconds; default `120`. Local preview accepts `20`–`600`; beta-code mode allows at most `120`, and explicitly enabled public access allows at most `180`. Restart the API to apply changes. |
| `OPENAI_API_KEY` | Server-only secret required for voice. Store it in the provider's runtime secret store, never in Vercel frontend variables or source control. |
| `OPENAI_REALTIME_MODEL` | Optional server-side model override; omit to use the application default. |
| `CATALOG_INDEX_PATH` | Local-file mode: private generated index path, default `local-data/catalog-index.json`, relative to the API working directory. Used only when `CATALOG_INDEX_SPACES_KEY` is unset. Restart after updating the file. |
| `CATALOG_INDEX_SPACES_KEY` | Optional private JSON object key, e.g. `index/catalog-index.json`. When set, Spaces is the only index source; it takes precedence over the local path. The API loads and validates it once at startup. |
| `CATALOG_PREVIEW_ENABLED` | Enables serving the local catalog preview only when voice is enabled; defaults off. Not a public hosting setting. |
| `CATALOG_PREVIEW_VARIANT` | `source` selects `apps/web/dist` for that local preview; omitted selects the legacy local preview. |

These are the variables read directly by the NestJS application. Configure DigitalOcean secrets as runtime secrets; use placeholders such as `<api-secret>` in examples, not real values. The present limits are **per process**: five concurrent sessions, five starts per rolling ten minutes, 30 beta authorization attempts per rolling ten minutes, and 2,048 maximum output tokens per response. They are neither per-client nor global across replicas, and no account spending limit is implemented; use one API instance for this beta. The DigitalOcean ingress, trusted client IP, HTTPS origin and host forwarding, security headers, provider spending controls, and private index access remain to be verified on hosted infrastructure before activation.

The PDF endpoint and indexing utilities read `DO_SPACES_REGION`, `DO_SPACES_BUCKET`, `DO_SPACES_ACCESS_KEY_ID`, `DO_SPACES_SECRET_ACCESS_KEY`, and optional `DO_SPACES_ENDPOINT`. Set `DO_SPACES_PREFIX=fichas-tecnicas/` in the API runtime and in the Spaces utility. Use a least-privilege runtime secret with read access only to those objects. The indexer continues using its existing catalog key and sheet prefix from `apps/api/config/corderaguas/catalog.json`; `DO_SPACES_PREFIX` does not move or change `catalogo.json`.

### Beta deployment settings (configure only after approval)

Vercel project root: repository root. Install: `pnpm install --frozen-lockfile`. Build: `pnpm --filter corderaguas-catalogo build`. Output: `apps/web/dist`. In the authorized beta environment set `CATALOG_VOICE_PREVIEW=true` at build time and set `PUBLIC_API_URL=https://<api-domain>` at both build and runtime (the PDF forwarding function also uses it). The checked-in Vercel rewrite forwards the stable PDF route to that function. Do not put API keys or the beta access code in Vercel frontend variables.

DigitalOcean API component: repository root, Node.js 22.13+ and pnpm 11.5.2; install `pnpm install --frozen-lockfile`, build `pnpm --filter corderaguas-voice-api build`, and start with working directory `apps/api` using `pnpm start`. Use **one instance**. Runtime settings: `PORT=<provider-port>`, `API_BIND_ADDRESS=0.0.0.0`, `VOICE_ENABLED=true`, `VOICE_SESSION_SECONDS=120`, `VOICE_BETA_ORIGIN=https://<beta-frontend-domain>`, `VOICE_API_ORIGIN=https://<api-domain>`, `ALLOWED_ORIGINS=https://<beta-frontend-domain>`, `CATALOG_PREVIEW_ENABLED=false`, `CATALOG_INDEX_SPACES_KEY=index/catalog-index.json`, `DO_SPACES_PREFIX=fichas-tecnicas/`, `DO_SPACES_REGION=<region>`, `DO_SPACES_BUCKET=<bucket>`, and the optional `DO_SPACES_ENDPOINT=https://<spaces-endpoint>`. Inject `OPENAI_API_KEY`, `VOICE_BETA_ACCESS_CODE`, `DO_SPACES_ACCESS_KEY_ID`, and `DO_SPACES_SECRET_ACCESS_KEY` as runtime secrets. `OPENAI_REALTIME_MODEL` is optional. Provision the private object before API startup and include the approved `apps/web/src/catalogo.json` with the API; never publish the index or credentials. The actual frontend origin is not yet known and must replace the placeholder in the runtime settings when available.

For DigitalOcean App Platform, set `CATALOG_INDEX_SPACES_KEY=index/catalog-index.json` instead of provisioning a local file. Use the existing Spaces region, bucket, endpoint and runtime credentials above, with read permission for both the private index object and approved PDF objects. The API downloads and validates the index once before accepting requests, with a 15-second request timeout and 20 MiB limit. If unavailable or invalid, catalog lookup returns `index_missing_or_invalid`, paid voice sessions cannot start, and `/health` and PDF routes remain available. Upload a corrected index and restart the API to retry; no automatic reload is performed. App Platform storage is ephemeral ([DigitalOcean documentation](https://docs.digitalocean.com/products/app-platform/how-to/store-data/)).

The beta code grants a short-lived server-issued token scoped to each session owner. No audio or transcripts are retained by this application. A code is not individual identity management; its distribution and rotation are operational responsibilities. One-process limits do not protect against multiple replicas or restarts, and provider spending limits have not been verified. Confirm HTTPS host forwarding, allowed origin, microphone permissions, beta access, rate limits, OpenAI spending controls, PDFs, and cleanup on the hosted infrastructure before allowing real testers.

For a future approved public launch without a shared code, set `VOICE_PUBLIC_ACCESS=true`, `VOICE_SESSION_SECONDS=180`, and configure `VOICE_BETA_ORIGIN` and `ALLOWED_ORIGINS` with the exact HTTPS origin of the chosen canonical public domain. The default remains disabled and the beta-code path remains available. Browser origin checks and session tokens do not authenticate public users; the existing five concurrent sessions and five starts per ten minutes are shared by the whole process. They do not impose a global spending limit across instances or restarts. Verify OpenAI account spending controls and real hosted behavior before activation.

## Local private voice preview

From `apps/web`, build the catalog with the preview flag:

```sh
CATALOG_VOICE_PREVIEW=true pnpm run build
```

From `apps/api`, copy `.env.example` to `.env` and populate the server-only secrets as required. Generate the private index as described below, then run:

```sh
VOICE_ENABLED=true CATALOG_PREVIEW_ENABLED=true CATALOG_PREVIEW_VARIANT=source PORT=3000 pnpm start
```

Open `http://127.0.0.1:3000/`. In local preview the API binds to loopback and serves this checkout's `apps/web/dist`. The original catalog build without `CATALOG_VOICE_PREVIEW=true` does not include the voice controls. The API also retains the earlier local overlay as a compatibility path for existing users; it is not used by the source-built preview. Voice remains disabled by default. These are local commands, not a deployment.

## Technical sheet delivery

The web retains `/fichas-tecnicas/<filename>`; the download link adds `?download=1`. Vercel rewrites this route to `api/technical-sheet/[filename].js`, which forwards to the NestJS API using the runtime `PUBLIC_API_URL` without following its redirect. Configure this variable as an HTTPS API origin for both Vercel build and runtime; for local standalone web development it defaults to `http://127.0.0.1:3000`. The API validates the filename against `apps/web/src/catalogo.json` and issues a 60-second signed Spaces URL with an inline or attachment disposition. Deploy the approved catalog JSON alongside the API at its existing monorepo path; if it is unavailable, the endpoint fails closed. Do not cache or log signed URLs. This implementation has not been deployed or verified on Vercel/DigitalOcean.

## Private catalog index

The index and source downloads are not committed. Install Poppler's `pdfinfo` and `pdftotext`; image-only pages additionally require `pdftoppm` and Tesseract. From `apps/api`, configure `DO_SPACES_REGION`, `DO_SPACES_BUCKET`, `DO_SPACES_ACCESS_KEY_ID`, and `DO_SPACES_SECRET_ACCESS_KEY` in `.env`. `DO_SPACES_ENDPOINT` is optional. Use a read-only credential limited to the catalog and technical-sheet objects.

```sh
pnpm run index:catalog
```

This reads `catalogo.json` and the referenced PDF objects from Spaces, checks the verified baseline, and writes the ignored `apps/api/local-data/catalog-index.json`. A changed source checksum is flagged; reverify technical claims before relying on them. `OPENAI_API_KEY` is needed only for an enabled voice session, and `OPENAI_REALTIME_MODEL` defaults to `gpt-realtime-2.1-mini`. Never commit `.env`, generated indexes, credentials, audio, or transcripts.

To provision the runtime index, from the repository root regenerate it with `pnpm --filter corderaguas-voice-api run index:catalog`. Use an operator credential with permission to write the private object (separate from the read-only API runtime credential). For example, after configuring a private AWS CLI profile for Spaces, run:

```sh
aws --profile <spaces-writer-profile> --endpoint-url https://<region>.digitaloceanspaces.com s3 cp apps/api/local-data/catalog-index.json s3://<bucket>/index/catalog-index.json --acl private --content-type application/json
```

Keep the object and bucket private; verify the object's access policy using your provider controls. Never place the index in Vercel assets or Git. Set `CATALOG_INDEX_SPACES_KEY=index/catalog-index.json` on the API and restart after each update. Spaces upload, runtime permissions, and hosted startup still require verification before enabling voice.

## History and release boundary

The catalog and API histories are both ancestors of the monorepo merge; the source checkpoint commits are preserved. The Site-specific `.openai/hosting.json` and generated catalog build output are omitted from the current tree to avoid accidental publication. The old commits can still contain PDFs, generated output, and Site metadata. Review all imported history, document rights, and provider secrets before creating or pushing to a private remote. Do not push, deploy, or change DNS without the appropriate authorization.

## Quote notifications

The catalog posts quote requests to the NestJS `/quotes` endpoint. Set `PUBLIC_API_URL` at web build time and include the catalog origin in the API's `ALLOWED_ORIGINS`. Configure `RESEND_API_KEY`, `QUOTE_EMAIL_FROM`, `QUOTE_EMAIL_TO` and optional `QUOTE_EMAIL_CC` in the API runtime secret store; the sender domain must be verified with Resend. The API reads product details and image URLs from the local catalog, and does not store customer submissions. It sends a separate confirmation to the customer after the internal notification is accepted; a confirmation failure does not cancel the accepted request. Direct WhatsApp conversations outside the form do not send confirmations. If the API is unavailable or not configured, the form offers prepared WhatsApp and email links as a temporary compatibility path; these manual messages do not trigger automatic notifications. Remove this fallback only when the deployed flow no longer depends on it. The in-memory rate limits (five requests per client and 100 overall per ten minutes) reset on restart and apply per process. Behind a reverse proxy, the default client address can be the proxy address; verify trusted client IP handling and enforce shared limits at the ingress before production.
