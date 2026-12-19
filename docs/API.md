# Public API Reference

`obsidian-llm-hub-common` exposes 16 subpath exports defined in `package.json`. All JavaScript entries ship compiled ESM with full TypeScript `.d.ts` declarations.

## Subpath Exports Overview

| Import Path | Runtime | Purpose |
| --- | --- | --- |
| `obsidian-llm-hub-common` | Preact (Browser / Obsidian) | Core chat UI components, `ModelSelector`, `ChipSelector`, `SearchSelector`, `VaultToolControl`, `GoogleSearchSuggestions` |
| `obsidian-llm-hub-common/styles` | Node.js (Build time) | `buildChatStyles`, `chatStylesPlugin` (esbuild) |
| `obsidian-llm-hub-common/styles.css` | CSS Asset | Canonical chat stylesheet with `chat-ui-` prefix placeholder |
| `obsidian-llm-hub-common/check-markup` | Node.js (Test time) | `sharedStyledClasses`, `findSharedMarkup` |
| `obsidian-llm-hub-common/core` | Pure TypeScript / ESM | Gemini runners, Local LLM transport/streams, BM25/RRF hybrid search, web search, Google Search Suggestions extractors, crypto, diff, edit history |
| `obsidian-llm-hub-common/chat` | Preact / Obsidian | Chat store, history, turn lifecycle, stream accumulator, grounding policy, voice chat & speech-popup, autocomplete, file mentions |
| `obsidian-llm-hub-common/workflow` | TypeScript / Obsidian | Workflow parser, 26 node handlers, executor, triggers, Mermaid converter, `WorkflowHost`, skill workflows |
| `obsidian-llm-hub-common/modals` | Obsidian UI | Workflow & confirmation modals, `WorkflowPanel`, `MessageBubbleView`, `McpAppRenderer`, `OntologyContext`, `KnowledgeSelector` |
| `obsidian-llm-hub-common/skills` | TypeScript / Obsidian | Skill loaders, built-in & external skills, OKF loader/document tool, `onto-ts` ontology tools |
| `obsidian-llm-hub-common/vault` | Obsidian | Vault note CRUD, search, PDF text/selection, timeline reader, `toolExecutor`, live note writes, write approval targets |
| `obsidian-llm-hub-common/mcp` | TypeScript / Node / HTTP | MCP client factory, HTTP client, command-line parsing, tool approval, CSP helpers |
| `obsidian-llm-hub-common/plugin` | Obsidian | `PluginHost`, `WorkflowManager`, `EncryptionManager`, `SelectionManager`, `CryptView`, `CryptEditor`, workflow migration |
| `obsidian-llm-hub-common/settings` | Obsidian | Shared settings tab builders (RAG, Hybrid Search, Web Search Usage, Encryption, Edit History, Workspace, Voice Chat, External Skills, MCP Server modal) |
| `obsidian-llm-hub-common/dashboard` | TypeScript / Obsidian | Dashboard contract, prompts, workflow runner, timeline answers |
| `obsidian-llm-hub-common/i18n` | Pure TypeScript | 9-locale translation registry (`registerTranslations`, `initLocale`, `setLocale`, `getLocale`, `getSupportedLocales`, `t`) |
| `obsidian-llm-hub-common/obsidian` | Obsidian | Obsidian API compatibility helpers (`buttonCompat`) |

---

## `.` — Chat UI Components

All UI components accept `classPrefix: string` via `StyleProps`.

- **Layout & Header**: `ChatLayout`, `ChatHeader`, `HeaderButton`, `SidebarWidthButton`, `SaveNoteButton`
- **Messages**: `MessageList`, `Welcome`, `MessageBubble`, `MessageContent`, `UsageInfo`, `Attachments`, `SourceBadges`, `ToolsUsed`, `ToolIndicator`, `SkillsUsed`
- **Composer & Input**: `InputArea`, `Composer`, `CollapsedInput`, `InputButtons`, `Autocomplete`, `HistoryList`
- **Selectors & Controls**: `ModelRow`, `ModelDropdown`, `ModelSelector`, `filterModelOptions`, `SearchSelector`, `ChipSelector`, `filterChipChoices`, `CHIP_FILTER_MIN_CHOICES`
- **Vault Tools & Chips**: `VaultToolControl`, `VaultToolButton`, `VaultToolMenu`, `VaultToolSection`, `HistoryLimit`, `McpServerToggles`, `EnabledMcpServers`, `ChipRow`, `ReadAloudChip`, `VoiceConversationChip`, `WriteApprovalChip`
- **Google Grounding**: `GoogleSearchSuggestions`, `GroundingAutoSaveNotice`, `canRenderGoogleSearchSuggestions`

---

## `./styles` & `./check-markup`

- `buildChatStyles({ source?, output?, classPrefix })`: Expands `/* @chat-ui-styles */` in `source` using `styles.css` with `chat-ui-` replaced by `${classPrefix}-`.
- `chatStylesPlugin(options)`: esbuild plugin resolving `import "chat-ui:styles"` and watching both stylesheets.
- `sharedStyledClasses()`: Returns `Set<string>` of all class suffixes defined in `styles.css`.
- `findSharedMarkup({ dir, classPrefix, allow? })`: Scans `.ts`/`.tsx` files under `dir` for shared class names outside `allow`.

---

## `./core` — Core Services & Retrieval

- **Gemini Runners & Tool Loops**: `geminiChatRunners`, `geminiInteractionsRunner`, `geminiGenerationRunner`, `geminiGenerationClient`, `geminiToolLoop`, `geminiToolExecution`, `geminiInteractionStream`, `geminiInteractions`, `geminiTools`, `geminiThinking`, `geminiUsage`, `geminiFetch`
- **Local LLM (Ollama / OpenAI-compatible)**: `localLlmProvider`, `localLlmTransport`, `localLlmStream`, `localLlmResponse`, `openAiMessages`, `thinkTagParser`, `toolCallParser`, `modelListing`
- **Hybrid Retrieval**: `createSearchTokenizer`, `Bm25Index`, `ChunkBm25Index`, `reciprocalRankFusion`, `collectHybridCandidates`, `normalizeHybridSearchOptions`, `DEFAULT_HYBRID_SEARCH`
- **External Web Search & Grounding**: `createWebSearchSession`, `searchWeb`, `generateWithWebReferences`, `fetchTavilyUsage`, `webSearchUsage`, `googleSearchSuggestions`
- **Utilities**: `crypto`, `cryptoCache`, `diffUtils`, `editHistory`, `editHistoryStore`, `globMatcher`, `mentionResolver`, `vaultScope`, `sandbox`, `tracingHooks`, `voiceChatSettings`, `nodeModule`, `decision`, `events`, `usage`, `error`, `id`

---

## `./chat` — Chat Lifecycle & Voice

- **State & Persistence**: `chatStore`, `chatHistory`, `chatId`, `chatFork`, `useChatHistories`, `useChatStreamSessions`, `chatTurn`, `streamAccumulator`, `rateLimitRetry`
- **Grounding Policy**: `GroundingChatPolicies`, `messageForPersistence`, `ChatSession`
- **Voice & Speech Popup**: `voiceChat` (`resolveVoiceSubmitText`, `resolveVoiceSubmitPaste`, `resolveConversationPaste`), `speechPopup`
- **Composer & Tools**: `composerAutocomplete`, `fileMentions`, `attachmentFiles`, `commandVariables`, `contextSkills`, `confirmingToolExecutor`, `noDiscoveryPrompt`, `localFileLink`, `RagSearchBadges`

---

## `./workflow` & `./modals`

- **Workflow Engine (`./workflow`)**: `WorkflowNodeType`, `WORKFLOW_NODE_TYPES`, `isWorkflowNodeType`, `normalizeValue`, `WorkflowHost`, `WorkflowTracing`, `noTracing`, parser (`parser`), executor (`executor`), node handlers (`handlers`), `workflowToMermaid`, `codeblockSync`, `multiBlockMigration`, `inputVariables`, `nodeLabels`, `history`, `triggers`, `spec`, `commandNode`, `skillWorkflow`, `skillMarkers`, `skillToolset`, `decisionOptions`
- **Modals & Views (`./modals`)**: `WorkflowPanel`, `WorkflowExecutionModal`, `WorkflowGenerationModal`, `WorkflowPreviewModal`, `WorkflowSelectorModal`, `AIWorkflowModal`, `NodeEditorModal`, `EventTriggerModal`, `HistoryModal`, `ExecutionHistorySelectModal`, `EditConfirmationModal`, `EditHistoryModal`, `DialogPromptModal`, `ValuePromptModal`, `SelectionPromptModal`, `FilePromptModal`, `ConfirmModal`, `SlashCommandModal`, `HTMLPreviewModal`, `McpAppModal`, `McpAppRenderer`, `MessageBubbleView`, `OntologyContext`, `KnowledgeSelector`, `registerOntologyCommands`, `useOntologyChat`, `DiffRenderer`, `lineDiff`

---

## `./skills` — Skills, OKF & Ontologies

- **Skills**: `skillMd`, `skillsLoader`, `builtinSkills`, `skillSelection`, `fileSkills`, `runtimeSkills`, `externalSkills`, `agentPlugins`, `pathAccess`, `skillTools`
- **OKF & Ontologies**: `okfLoader`, `okfDocumentTool`, `ONTOLOGY_TOOLS`, `DESCRIBE_ONTOLOGY_TOOL`, `CLASSIFY_WITH_ONTOLOGY_TOOL`, `VALIDATE_ONTOLOGY_TOOL`, `isOntologyToolName`, `executeOntologyTool`, `createOkfOntologyToolContext`, `buildOkfSystemPrompt`

---

## `./vault`, `./mcp`, `./plugin`, `./settings`, `./dashboard`, `./i18n`

- **`./vault`**: `fileTypes`, `notes`, `search`, `pdfText`, `pdfSelection`, `timelineReader`, `toolExecutor`, `writeApprovalTarget`, `writeLiveNote`
- **`./mcp`**: `commandLine`, `clientInfo`, `approval`, `httpClient`, `clientUtils`, `factory`, `appCsp`, `tools`
- **`./plugin`**: `host`, `workflowMigration`, `selectionManager`, `encryptionManager`, `workflowManager`, `CryptView`, `CryptEditor`, `selectionHighlight`
- **`./settings`**: `context`, `types`, `controls`, `ragSettings`, `RagSettingNameModal`, `hybridSearchSettings` (`addHybridSearchSettings`), `webSearchUsage` (`addWebSearchUsageSetting`), `encryptionSettings`, `externalSkillSettings`, `editHistorySettings`, `workspaceSettings`, `voiceChatSettings`, `McpServerModal`
- **`./dashboard`**: `contract`, `prompts`, `workflowRunner`, `timelineAnswer`
- **`./i18n`**: `registerTranslations`, `initLocale`, `setLocale`, `getLocale`, `getSupportedLocales`, `t`, `SharedTranslationKey`
