# 公開 API 一覧

`obsidian-llm-hub-common` は `package.json` で 16 個のサブパスエクスポートを公開しています。すべての JS エントリはコンパイル済み ESM と TypeScript 型定義（`.d.ts`）を同梱します。

## サブパスエクスポート一覧

| インポートパス | 実行環境 | 役割 |
| --- | --- | --- |
| `obsidian-llm-hub-common` | Preact（ブラウザ / Obsidian） | チャット UI コンポーネント全般、`ModelSelector`, `ChipSelector`, `SearchSelector`, `VaultToolControl`, `GoogleSearchSuggestions` |
| `obsidian-llm-hub-common/styles` | Node.js（ビルド時） | `buildChatStyles`, `chatStylesPlugin`（esbuild 用） |
| `obsidian-llm-hub-common/styles.css` | CSS アセット | `chat-ui-` をプレースホルダーとした共通チャットスタイルシート |
| `obsidian-llm-hub-common/check-markup` | Node.js（テスト時） | `sharedStyledClasses`, `findSharedMarkup` |
| `obsidian-llm-hub-common/core` | 純粋 TypeScript / ESM | Gemini ランナー、ローカル LLM 通信・ストリーム、BM25/RRF ハイブリッド検索、Web 検索、Google Search Suggestions 抽出、暗号化、差分、編集履歴 |
| `obsidian-llm-hub-common/chat` | Preact / Obsidian | チャットストア、履歴、ターン実行、ストリーム集約、Grounding ポリシー、音声チャット・speech-popup、オートコンプリート、ファイルメンション |
| `obsidian-llm-hub-common/workflow` | TypeScript / Obsidian | ワークフローパーサー、26 種のノードハンドラー、エグゼキューター、トリガー、Mermaid 変換、`WorkflowHost`、スキルワークフロー |
| `obsidian-llm-hub-common/modals` | Obsidian UI | ワークフロー・確認系モーダル、`WorkflowPanel`, `MessageBubbleView`, `McpAppRenderer`, `OntologyContext`, `KnowledgeSelector` |
| `obsidian-llm-hub-common/skills` | TypeScript / Obsidian | スキルローダー、組み込み/外部スキル、OKF ローダー・ドキュメントツール、`onto-ts` オントロジーツール |
| `obsidian-llm-hub-common/vault` | Obsidian | Vault ノート操作、検索、PDF テキスト・選択範囲、タイムライン読取、`toolExecutor`, ライブノート書込、書込承認ターゲット |
| `obsidian-llm-hub-common/mcp` | TypeScript / Node / HTTP | MCP クライアントファクトリ、HTTP クライアント、コマンドライン解析、ツール承認、CSP ヘルパー |
| `obsidian-llm-hub-common/plugin` | Obsidian | `PluginHost`, `WorkflowManager`, `EncryptionManager`, `SelectionManager`, `CryptView`, `CryptEditor`, ワークフロー移行 |
| `obsidian-llm-hub-common/settings` | Obsidian | 共通設定タブビルダー（RAG、ハイブリッド検索、Web 検索使用量、暗号化、編集履歴、ワークスペース、音声チャット、外部スキル、MCP サーバーモーダル） |
| `obsidian-llm-hub-common/dashboard` | TypeScript / Obsidian | ダッシュボード契約、プロンプト、ワークフローランナー、タイムライン回答 |
| `obsidian-llm-hub-common/i18n` | 純粋 TypeScript | 9 言語翻訳レジストリ（`registerTranslations`, `initLocale`, `setLocale`, `getLocale`, `getSupportedLocales`, `t`） |
| `obsidian-llm-hub-common/obsidian` | Obsidian | Obsidian API 互換ヘルパー（`buttonCompat`） |

---

## `.` — チャット UI コンポーネント

すべての UI コンポーネントは `StyleProps` 経由で `classPrefix: string` を受け取ります。

- **レイアウト・ヘッダー**: `ChatLayout`, `ChatHeader`, `HeaderButton`, `SidebarWidthButton`, `SaveNoteButton`
- **メッセージ表示**: `MessageList`, `Welcome`, `MessageBubble`, `MessageContent`, `UsageInfo`, `Attachments`, `SourceBadges`, `ToolsUsed`, `ToolIndicator`, `SkillsUsed`
- **入力・コンポーザー**: `InputArea`, `Composer`, `CollapsedInput`, `InputButtons`, `Autocomplete`, `HistoryList`
- **セレクター・制御**: `ModelRow`, `ModelDropdown`, `ModelSelector`, `filterModelOptions`, `SearchSelector`, `ChipSelector`, `filterChipChoices`, `CHIP_FILTER_MIN_CHOICES`
- **Vault ツール・チップ**: `VaultToolControl`, `VaultToolButton`, `VaultToolMenu`, `VaultToolSection`, `HistoryLimit`, `McpServerToggles`, `EnabledMcpServers`, `ChipRow`, `ReadAloudChip`, `VoiceConversationChip`, `WriteApprovalChip`
- **Google Grounding**: `GoogleSearchSuggestions`, `GroundingAutoSaveNotice`, `canRenderGoogleSearchSuggestions`

---

## `./styles` & `./check-markup`

- `buildChatStyles({ source?, output?, classPrefix })`: `source` 内の `/* @chat-ui-styles */` を、プレフィックス置換済みの共通 `styles.css` で展開します。
- `chatStylesPlugin(options)`: `import "chat-ui:styles"` を解決し、両方のスタイルシートを esbuild の watch 対象に追加します。
- `sharedStyledClasses()`: 共通 `styles.css` で定義されたクラス接尾辞の `Set<string>` を返します。
- `findSharedMarkup({ dir, classPrefix, allow? })`: `dir` 配下の `.ts`/`.tsx` から、`allow` に含まれない共通クラス名の使用箇所を検出します。

---

## `./core` — コアサービス・検索

- **Gemini ランナー・ツールループ**: `geminiChatRunners`, `geminiInteractionsRunner`, `geminiGenerationRunner`, `geminiGenerationClient`, `geminiToolLoop`, `geminiToolExecution`, `geminiInteractionStream`, `geminiInteractions`, `geminiTools`, `geminiThinking`, `geminiUsage`, `geminiFetch`
- **ローカル LLM（Ollama / OpenAI 互換）**: `localLlmProvider`, `localLlmTransport`, `localLlmStream`, `localLlmResponse`, `openAiMessages`, `thinkTagParser`, `toolCallParser`, `modelListing`
- **ハイブリッド検索**: `createSearchTokenizer`, `Bm25Index`, `ChunkBm25Index`, `reciprocalRankFusion`, `collectHybridCandidates`, `normalizeHybridSearchOptions`, `DEFAULT_HYBRID_SEARCH`
- **外部 Web 検索・Grounding**: `createWebSearchSession`, `searchWeb`, `generateWithWebReferences`, `fetchTavilyUsage`, `webSearchUsage`, `googleSearchSuggestions`
- **ユーティリティ**: `crypto`, `cryptoCache`, `diffUtils`, `editHistory`, `editHistoryStore`, `globMatcher`, `mentionResolver`, `vaultScope`, `sandbox`, `tracingHooks`, `voiceChatSettings`, `nodeModule`, `decision`, `events`, `usage`, `error`, `id`

---

## `./chat` — チャットライフサイクル・音声

- **状態・永続化**: `chatStore`, `chatHistory`, `chatId`, `chatFork`, `useChatHistories`, `useChatStreamSessions`, `chatTurn`, `streamAccumulator`, `rateLimitRetry`
- **Grounding ポリシー**: `GroundingChatPolicies`, `messageForPersistence`, `ChatSession`
- **音声・Speech Popup**: `voiceChat`（`resolveVoiceSubmitText`, `resolveVoiceSubmitPaste`, `resolveConversationPaste`）, `speechPopup`
- **コンポーザー・ツール**: `composerAutocomplete`, `fileMentions`, `attachmentFiles`, `commandVariables`, `contextSkills`, `confirmingToolExecutor`, `noDiscoveryPrompt`, `localFileLink`, `RagSearchBadges`

---

## `./workflow` & `./modals`

- **ワークフローエンジン (`./workflow`)**: `WorkflowNodeType`, `WORKFLOW_NODE_TYPES`, `isWorkflowNodeType`, `normalizeValue`, `WorkflowHost`, `WorkflowTracing`, `noTracing`, パーサー (`parser`), エグゼキューター (`executor`), ハンドラー (`handlers`), `workflowToMermaid`, `codeblockSync`, `multiBlockMigration`, `inputVariables`, `nodeLabels`, `history`, `triggers`, `spec`, `commandNode`, `skillWorkflow`, `skillMarkers`, `skillToolset`, `decisionOptions`
- **モーダル・ビュー (`./modals`)**: `WorkflowPanel`, `WorkflowExecutionModal`, `WorkflowGenerationModal`, `WorkflowPreviewModal`, `WorkflowSelectorModal`, `AIWorkflowModal`, `NodeEditorModal`, `EventTriggerModal`, `HistoryModal`, `ExecutionHistorySelectModal`, `EditConfirmationModal`, `EditHistoryModal`, `DialogPromptModal`, `ValuePromptModal`, `SelectionPromptModal`, `FilePromptModal`, `ConfirmModal`, `SlashCommandModal`, `HTMLPreviewModal`, `McpAppModal`, `McpAppRenderer`, `MessageBubbleView`, `OntologyContext`, `KnowledgeSelector`, `registerOntologyCommands`, `useOntologyChat`, `DiffRenderer`, `lineDiff`

---

## `./skills` — スキル・OKF・オントロジー

- **スキル**: `skillMd`, `skillsLoader`, `builtinSkills`, `skillSelection`, `fileSkills`, `runtimeSkills`, `externalSkills`, `agentPlugins`, `pathAccess`, `skillTools`
- **OKF・オントロジー**: `okfLoader`, `okfDocumentTool`, `ONTOLOGY_TOOLS`, `DESCRIBE_ONTOLOGY_TOOL`, `CLASSIFY_WITH_ONTOLOGY_TOOL`, `VALIDATE_ONTOLOGY_TOOL`, `isOntologyToolName`, `executeOntologyTool`, `createOkfOntologyToolContext`, `buildOkfSystemPrompt`

---

## `./vault`, `./mcp`, `./plugin`, `./settings`, `./dashboard`, `./i18n`

- **`./vault`**: `fileTypes`, `notes`, `search`, `pdfText`, `pdfSelection`, `timelineReader`, `toolExecutor`, `writeApprovalTarget`, `writeLiveNote`
- **`./mcp`**: `commandLine`, `clientInfo`, `approval`, `httpClient`, `clientUtils`, `factory`, `appCsp`, `tools`
- **`./plugin`**: `host`, `workflowMigration`, `selectionManager`, `encryptionManager`, `workflowManager`, `CryptView`, `CryptEditor`, `selectionHighlight`
- **`./settings`**: `context`, `types`, `controls`, `ragSettings`, `RagSettingNameModal`, `hybridSearchSettings`（`addHybridSearchSettings`）, `webSearchUsage`（`addWebSearchUsageSetting`）, `encryptionSettings`, `externalSkillSettings`, `editHistorySettings`, `workspaceSettings`, `voiceChatSettings`, `McpServerModal`
- **`./dashboard`**: `contract`, `prompts`, `workflowRunner`, `timelineAnswer`
- **`./i18n`**: `registerTranslations`, `initLocale`, `setLocale`, `getLocale`, `getSupportedLocales`, `t`, `SharedTranslationKey`
