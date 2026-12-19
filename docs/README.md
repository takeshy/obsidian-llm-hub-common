# obsidian-llm-hub-common

Shared Preact chat UI, workflow engine, hybrid retrieval, OKF ontology tools, and core services for `obsidian-gemini-helper`, `obsidian-llm-hub`, and `obsidian-local-llm-hub`.  
The visual baseline is **Local LLM Hub**. This is an npm library bundled directly into each consumer plugin — there is no separate Obsidian plugin or runtime plugin discovery.

> **Quick Links**: [Ontology Guide (with screenshots)](guides/ontology.md) · [Integration Manual](MANUAL.md) · [Public API Reference](API.md)

![Shared Chat UI rendered in LLM Hub](images/en/chat-ui.png)

## Features

- **Unified Preact Chat UI (`.`)**: Message lists, welcome cards, bubble headers, thinking disclosure, token usage display, attachment chips, tool indicators, composer controls, autocomplete, model search, history lists, search selector, and vault tool menus.
- **Enforced Anti-Drift Guarantees**:
  - **Missing text is a type error**: Presentation props carrying meaning are required, never optional, and the library ships no silent fallback strings for host-specific copy.
  - **Duplicated markup fails a test**: `obsidian-llm-hub-common/check-markup` scans consumer sources for shared stylesheet classes to prevent re-implementing shared UI.
- **Shared Core & Provider Services (`./core`, `./chat`)**: Gemini Interactions & GenerateContent tool loops, local Ollama / OpenAI-compatible HTTP framing and inline-tool recovery, chat-turn lifecycle, voice chat / speech-popup integration, and irreversible grounding auto-save policies.
- **Hybrid BM25 + Vector Retrieval (`./core`, `./settings`)**: Pure TypeScript `Bm25Index`, `ChunkBm25Index`, NFKC + `Intl.Segmenter` CJK tokenizer, Reciprocal Rank Fusion (`reciprocalRankFusion`, `collectHybridCandidates`), and shared settings controls in 9 locales.
- **Workflow Engine & Modals (`./workflow`, `./modals`)**: 26 node types (`command`, `if`, `decision`, `while`, `http`, `note*`, `mcp`, `script`, `shell`, etc.), YAML/codeblock sync, Mermaid export, event triggers, and interactive Obsidian modals.
- **Skills, OKF Bundles & Ontologies (`./skills`)**: Skill loading, OKF document tools, and `onto-ts`-powered `describe_ontology`, `classify_with_ontology`, and `validate_ontology` tools.
- **9-Locale i18n Registry (`./i18n`)**: Built-in translations for `en`, `ja`, `es`, `fr`, `zh`, `ko`, `pt`, `it`, and `de`, overridable by host catalogues.

## Architecture Overview

```mermaid
flowchart TB
  subgraph Host["Consumer Obsidian Plugin (Host)"]
    ChatView["ChatView & Host Adapters"]
    Providers["SDK Clients & Provider Routing"]
    StylesSrc["styles.source.css"]
  end

  subgraph Common["obsidian-llm-hub-common"]
    UI["Preact Chat UI (.) & Modals (./modals)"]
    Chat["Chat Lifecycle & Voice (./chat)"]
    Core["Core Runners, Local LLM, BM25/RRF (./core)"]
    Workflow["Workflow Engine (./workflow)"]
    Skills["Skills, OKF & onto-ts (./skills)"]
    Vault["Vault, MCP, Plugin & Settings"]
    Styles["Styles Generator (./styles) & Markup Guard (./check-markup)"]
  end

  ChatView --> UI
  ChatView --> Chat
  Providers --> Core
  ChatView --> Workflow
  ChatView --> Skills
  ChatView --> Vault
  StylesSrc --> Styles
```

## Quick Start

### 1. Install the vendored archive in a consumer plugin

Consumer plugins pin a prebuilt archive inside `vendor/` so installation works with `--ignore-scripts` and no source checkout:

```json
{
  "dependencies": {
    "obsidian-llm-hub-common": "file:vendor/obsidian-llm-hub-common-0.5.4.tgz"
  }
}
```

```bash
npm install --ignore-scripts --no-audit --no-fund --save-exact ./vendor/obsidian-llm-hub-common-0.5.4.tgz
```

### 2. Wire shared CSS into esbuild

Add the marker `/* @chat-ui-styles */` to your plugin's `styles.source.css`, then register `chatStylesPlugin` in your esbuild config:

```ts
import { chatStylesPlugin } from "obsidian-llm-hub-common/styles";

// In esbuild.config.mjs:
plugins: [
  chatStylesPlugin({
    source: "styles.source.css",
    output: "styles.css",
    classPrefix: "llm-hub",
  }),
]
```

And add `import "chat-ui:styles";` in your plugin entry file so esbuild watches both `styles.source.css` and the package's `styles.css`.

### 3. Initialize i18n and render shared Chat UI

```tsx
import { initLocale, registerTranslations } from "obsidian-llm-hub-common/i18n";
import { ChatLayout, ChatHeader, MessageList, InputArea, Composer } from "obsidian-llm-hub-common";

// In plugin onload():
initLocale();
registerTranslations({ en: hostEnCatalogue, ja: hostJaCatalogue });

// In your Preact ChatView component:
<ChatLayout classPrefix="llm-hub">
  <ChatHeader classPrefix="llm-hub" title="Chat">
    {/* HeaderButton, SaveNoteButton, SidebarWidthButton */}
  </ChatHeader>
  <MessageList
    classPrefix="llm-hub"
    messages={messages}
    streamingContent={streamingContent}
    streamingThinking={streamingThinking}
    isLoading={isLoading}
    renderMessage={renderMessage}
    renderStreamingMessage={renderStreamingMessage}
  />
  <InputArea
    classPrefix="llm-hub"
    composer={
      <Composer
        classPrefix="llm-hub"
        textareaRef={textareaRef}
        textarea={{ value: input, onChange: handleChange, placeholder: "Ask anything..." }}
        isLoading={isLoading}
        canSend={Boolean(input.trim())}
        onSend={handleSend}
        onStop={handleStop}
        sendLabel="Send"
        stopLabel="Stop"
      />
    }
  />
</ChatLayout>
```

## Commands

```bash
npm ci
npm run build
npm test
npm pack
```

## Guides

New to `obsidian-llm-hub-common`? Start with the [Integration Manual](MANUAL.md), or look up specific exports in the [Public API Reference](API.md).

| Goal | Guide |
| --- | --- |
| Understand ontologies, rule diagrams, comments, local testing, and chat cards | [Ontology Guide (Rules, Diagrams & Testing)](guides/ontology.md) |
| Build chat views, expand shared CSS, and enforce the markup guard | [Chat UI, Styles & Markup Guard](guides/chat-ui.md) |
| Integrate Gemini runners, Local LLM streams, chat turns, and voice chat | [Core Runners, Providers & Voice](guides/core-and-chat.md) |
| Enable Hybrid BM25 + Vector search, Tavily/Brave web search, and Google Grounding policies | [Hybrid Retrieval & Web Search](guides/search-and-rag.md) |
| Parse, execute, and edit YAML workflows and Obsidian modals | [Workflows & Modals](guides/workflows.md) |
| Load skills, OKF bundles, and `onto-ts` ontology reasoning tools | [Skills, OKF & Ontologies](guides/skills-and-ontologies.md) |
| Wire vault tools, MCP clients, plugin helpers, i18n, and settings tabs | [Vault, MCP, Plugin & Settings](guides/vault-and-settings.md) |
| Pack archives, update consumer plugins, and run tests | [Packaging, Consumers & Development](guides/development.md) |

## License

Licensed under the MIT License. See [LICENSE](https://github.com/takeshy/obsidian-llm-hub-common/blob/main/LICENSE).
