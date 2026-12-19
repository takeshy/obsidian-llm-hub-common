# Integration Manual

This manual explains the ownership boundaries, design rules, and step-by-step setup required to integrate `obsidian-llm-hub-common` into an Obsidian AI plugin.

## Ownership Model

`obsidian-llm-hub-common` follows a strict split between **shared library** and **host plugin**:

| Responsibility | Owned by `obsidian-llm-hub-common` | Owned by Host Plugin |
| --- | --- | --- |
| Chat UI & layout | All components styled by `styles.css` (bubbles, composer, autocomplete, model/search selectors, vault tool menu, history list, chips) | `ChatView` Obsidian `ItemView` shell, host-specific state & callbacks |
| Provider execution | Gemini Interactions / GenerateContent tool loops, Local Ollama/OpenAI HTTP framing & inline tool parsing | SDK client instances, API credentials, provider routing (e.g. OpenCode) |
| Retrieval & Search | BM25 / `ChunkBm25Index`, RRF hybrid candidate collection, Tavily/Brave normalization, Google Search Suggestions renderer | Embeddings, vector store I/O, cosine threshold, rerankers, search quotas |
| Workflows | Parser, 26 node handlers, executor, triggers, Mermaid export, `WorkflowPanel`, modals | `WorkflowHost` implementation (models, RAG indexes, MCP servers, folders) |
| Skills & Ontologies | Skill loaders, OKF bundle tools, `onto-ts` ontology tools (`describe`, `classify`, `validate`) | Active bundle selection, vault persistence callbacks |
| Voice | Dictated-paste submission, read-aloud prompt & controls, external speech-popup bridge | Settings storage, error display, chat ID lifecycle |
| i18n | Shared 9-locale registry (`en`, `ja`, `es`, `fr`, `zh`, `ko`, `pt`, `it`, `de`) | Host-specific translation catalogues registered via `registerTranslations` |

### Unification Policy

Plugin features are **unified rather than branched**. When the same feature evolves across `obsidian-gemini-helper`, `obsidian-llm-hub`, and `obsidian-local-llm-hub`, the newest design becomes the single canonical implementation. Shared components do not add legacy flags to keep older variants alive — options exist only for capabilities a host genuinely cannot support.

## Two Enforced Guardrails

### 1. Missing text is a type error

Presentation props that carry meaning (labels, descriptions, titles) are **required TypeScript properties**, never optional with hidden English defaults. For example, `VaultToolOption.description` is required so a host cannot render a vault access mode without explaining what it does. Hosts map their own i18n keys into these props.

### 2. Duplicated markup fails a test

`obsidian-llm-hub-common/check-markup` scans a consumer plugin's TypeScript/TSX sources for any class name defined in the shared `styles.css`.

In each consumer plugin (`src/ui/components/sharedMarkup.test.ts`):

```ts
import { describe, it, expect } from "vitest";
import { findSharedMarkup } from "obsidian-llm-hub-common/check-markup";

const ALLOWLIST: string[] = [
  // Only shrinking legacy entries; never add new entries here.
];

describe("shared markup guard", () => {
  it("does not duplicate shared chat UI classes", async () => {
    const findings = await findSharedMarkup({
      dir: "src",
      classPrefix: "llm-hub",
      allow: ALLOWLIST,
    });
    expect(findings).toEqual([]);
  });
});
```

## Peer Dependencies & JSX Compilation

`preact` and `lucide-preact` are `peerDependencies`, ensuring each consumer bundles a single Preact instance.

- Shared components import from `preact/compat`.
- JSX compiles with `jsxImportSource: "preact"`.
- `obsidian`, `@codemirror/state`, and `@codemirror/view` are optional peer dependencies so pure-logic modules (`./core`, `./i18n`, etc.) can run in Node.js tests without Obsidian.
- Node.js built-ins used by desktop-only features (such as voice speech-popup) are loaded dynamically via `core/nodeModule`, keeping Obsidian mobile builds clean.

## Step-by-Step Host Setup

### Step 1: Register Translations

Call `initLocale()` and `registerTranslations()` during your plugin's `onload()`:

```ts
import { initLocale, registerTranslations } from "obsidian-llm-hub-common/i18n";
import { en } from "./i18n/en";
import { ja } from "./i18n/ja";

initLocale();
registerTranslations({ en, ja });
```

Later registrations override earlier keys, so host wording always takes precedence over package defaults.

### Step 2: Generate Shared Styles

1. Rename your existing CSS source to `styles.source.css` and insert `/* @chat-ui-styles */` where the shared chat rules belong.
2. Add `chatStylesPlugin({ classPrefix: "your-prefix" })` to your esbuild build.
3. Add `import "chat-ui:styles";` to your plugin entry point so esbuild watches both files.

See [Chat UI, Styles & Markup Guard](guides/chat-ui.md) for details.

### Step 3: Implement Host Interfaces

Depending on which subsystems your plugin uses, implement and register:

- **`WorkflowHost`** (`obsidian-llm-hub-common/workflow`): supplies model options, RAG index names, MCP servers, folders, and chat execution to the workflow engine and `WorkflowPanel`.
- **`PluginHost`** (`obsidian-llm-hub-common/plugin`): bridges encryption, selection management, and workflow migrations.
- **`SettingsContext`** (`obsidian-llm-hub-common/settings`): lets shared settings sections (`addHybridSearchSettings`, `addWebSearchUsageSetting`, `addRagSettings`, etc.) render directly in your `PluginSettingTab`.

### Step 4: Mobile Support

For Obsidian mobile layouts, pass `Composer.collapse`, `InputArea.collapsed`, and `CollapsedInput`. Hosts keep their own keyboard handling and mobile CSS overrides, passing state-driven classes via `modifiers` on `ChatLayout` and `InputArea`. Because draft text and attachments live in host state, collapsing the composer never clears them.

## Next Steps

- Browse every package export in the [Public API Reference](API.md).
- Dive into specific subsystems via the [Guides](guides/chat-ui.md).
