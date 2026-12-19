# Vault, MCP, Plugin & Settings

Beyond chat UI and workflows, `obsidian-llm-hub-common` shares vault tool execution, MCP client management, plugin lifecycle helpers, settings UI builders, dashboard services, and 9-locale i18n.

## Vault Tools (`./vault`)

`obsidian-llm-hub-common/vault` provides Obsidian vault operations and the shared tool executor:

- **Notes & Search**: `notes`, `search`, `fileTypes`, `timelineReader`
- **PDF Reading**: `pdfText`, `pdfSelection` (powered by `pdf-lib`)
- **Tool Execution & Write Approval**: `toolExecutor`, `writeLiveNote`, `writeApprovalTarget` — integrates with `VaultToolControl.writeApproval` and `WriteApprovalChip` so users can auto-approve writes scoped to a specific target path or folder.

## MCP Integration (`./mcp`)

`obsidian-llm-hub-common/mcp` handles Model Context Protocol connections and tool governance:

- **Client Creation & Transport**: `factory`, `httpClient`, `commandLine`, `clientInfo`, `clientUtils`
- **Tool Approval & Security**: `approval`, `tools`, `appCsp` (Content Security Policy helpers for MCP App views rendered by `McpAppRenderer` / `McpAppModal`)

## Plugin Helpers (`./plugin`)

`obsidian-llm-hub-common/plugin` packages reusable Obsidian plugin managers:

- `host`: Shared plugin host contract
- `workflowManager` & `workflowMigration`: Managing workflow hotkeys, triggers, and multi-block migrations
- `encryptionManager`, `CryptView`, `CryptEditor`: Encrypted note and history viewing/editing
- `selectionManager` & `selectionHighlight`: Tracking and highlighting editor selections referenced in the composer

## Shared Settings Builders (`./settings`)

Instead of duplicating Obsidian `Setting` boilerplate across plugins, call the shared builders from your `PluginSettingTab`:

- `addHybridSearchSettings`: Opt-in Hybrid Search toggle and candidate-count slider (localized in all 9 languages)
- `addWebSearchUsageSetting`: Manual Tavily credits check button or passive Brave remaining-requests row (remember to dispose the returned observer on unmount)
- `ragSettings` & `RagSettingNameModal`: RAG index configuration
- `encryptionSettings`, `editHistorySettings`, `workspaceSettings`, `voiceChatSettings`, `externalSkillSettings`, `McpServerModal`, `controls`

## Internationalization (`./i18n`)

`obsidian-llm-hub-common/i18n` ships built-in catalogues for **9 locales**: `en`, `ja`, `es`, `fr`, `zh`, `ko`, `pt`, `it`, and `de`.

```ts
import { initLocale, registerTranslations, setLocale, t } from "obsidian-llm-hub-common/i18n";

initLocale(); // Reads window.moment.locale() or navigator.language
registerTranslations({
  en: { "my.custom.key": "Hello {{name}}" },
  ja: { "my.custom.key": "こんにちは {{name}}" },
});

t("my.custom.key", { name: "Obsidian" });
```

Missing keys fall back to English first, then to the raw key string so missing translations are immediately visible during development.

## Dashboard & Obsidian Compat (`./dashboard`, `./obsidian`)

- `./dashboard`: Shared dashboard contracts (`contract`), prompt templates (`prompts`), `workflowRunner`, and `timelineAnswer`.
- `./obsidian`: Small Obsidian API compatibility utilities (`buttonCompat`).
