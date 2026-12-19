# Packaging, Consumers & Development

This guide covers building, testing, packing vendored archives for consumer plugins, and previewing this documentation site locally.

## Build & Test Commands

```bash
npm ci
npm run build      # Compiles TypeScript (ESM + .d.ts) into dist/
npm test           # Runs Vitest unit tests + Node built-in test runner (test/*.test.mjs)
npm run test:unit  # Runs Vitest suite only
npm pack           # Runs prepack (build + test) and creates obsidian-llm-hub-common-<version>.tgz
```

> **Note on local transport tests**: The local LLM transport integration tests bind temporary loopback HTTP servers. They require local socket access, but no external API keys or running model servers. Real-model and Obsidian UI verification is still recommended before a plugin release.

## Updating a Consumer Plugin

Consumer plugins (`obsidian-gemini-helper`, `obsidian-llm-hub`, `obsidian-local-llm-hub`) pin prebuilt `.tgz` archives inside their `vendor/` directory so `npm ci --ignore-scripts` works without compiling this library or checking out its source repo.

### Step-by-Step Release Checklist

1. **Bump the version** in `package.json` whenever package contents change.
2. **Build, test, and commit** your changes in `obsidian-llm-hub-common`.
3. **Create the archive**:
   ```bash
   npm pack
   ```
   (`prepack` automatically runs `npm run build && npm test`, and `bundleDependencies` bundles `onto-ts` into the archive.)
4. **Copy the archive** into the target consumer's `vendor/` directory and update its dependency pin:
   ```bash
   npm install --ignore-scripts --no-audit --no-fund --save-exact ./vendor/obsidian-llm-hub-common-<version>.tgz
   ```
5. **Record provenance** (source commit SHA and archive integrity hash) in the consumer's `vendor/README.md`.
6. **Verify the consumer**: Run the consumer's build, lint, `sharedMarkup.test.ts`, and relevant tests, then commit the archive, `package.json`, lockfile, provenance, and any regenerated `styles.css`.

Each consumer pins its own tested version independently; updating one plugin never breaks the others.

### Optional Git Dependency Sync (`sync-plugins`)

If a consumer uses a Git dependency instead of a vendored archive, `npm run sync-plugins` verifies that your clean local `HEAD` matches GitHub `main` and updates the specified consumers to that exact Git SHA. (Git dependencies require lifecycle scripts so `prepare` can compile the checkout.)

## Previewing & Deploying This Documentation

This documentation site uses [Docsify](https://docsify.js.org/) inside `docs/` (English at `/`, Japanese at `/ja/`) and deploys automatically to GitHub Pages via [.github/workflows/docs.yml](https://github.com/takeshy/obsidian-llm-hub-common/blob/main/.github/workflows/docs.yml).

To preview locally, serve the `docs/` directory with any static HTTP server:

```bash
npx serve docs
# or
python -m http.server 3000 --directory docs
```

Then open `http://localhost:3000/#/` (English) or `http://localhost:3000/#/ja/` (Japanese).
