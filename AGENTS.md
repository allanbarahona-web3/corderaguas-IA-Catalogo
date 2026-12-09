# Repository instructions

## Security and production

- Keep permanent OpenAI, DigitalOcean Spaces, and Resend credentials
  server-side. Use runtime secrets and placeholders in `.env.example`.
  Never expose real credentials in frontend bundles, Git, logs, tests,
  command output, or API responses.
- Use a secret store for provider credentials.
- Keep source PDFs and the generated private index out of public Git.
  Grant runtime credentials only the permissions they need.
- During the voice pilot, do not persist audio, transcripts, or customer
  data. When the mini CRM is implemented, save contact details and quote
  requests after explicit submission. Audio and transcript retention
  require a separate product decision.
- If authentication is added, store passwords using salted Argon2id hashes.
- Keep voice disabled by default. Before public activation, verify
  server-side session limits, rate limits, and spending controls.
- Preserve the production catalog and quote flow. Require explicit
  approval before deploying or enabling voice in production.

## Replacements and cleanup

- Keep one maintained implementation per feature. When replacing code,
  remove the superseded implementation and any imports, styles, routes,
  assets, or build steps that are no longer used.
- Check callers before removal and verify that the replacement preserves
  the behavior existing users and deployments still depend on.
- Retain a temporary compatibility path only while a current caller or
  deployment needs it. Document that dependency and the removal condition.
- Keep cleanup scoped to the change. Report what was removed and any
  compatibility code that remains.

## Change-based verification

- Run the smallest set of checks that covers the changed behavior and
  the existing flows it can affect. Prefer targeted tests for routine changes.
- For copy, layout, or styling changes, verify the affected screen or
  interaction in the browser. Run automated tests when the change can
  affect behavior they cover.
- Broaden verification when changes touch shared logic, configuration,
  dependencies, or build steps. Use a clean build for release validation
  or when the change affects reproducibility.
- Follow the repository's CI requirements. Report the checks actually run
  and any affected behavior still unverified.
