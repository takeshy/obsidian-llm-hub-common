# ワークフロー・モーダル

`obsidian-llm-hub-common/workflow` と `obsidian-llm-hub-common/modals` は、YAML ベースのワークフロー実行エンジン、Mermaid 可視化、イベントトリガー、各種 Obsidian モーダルを提供します。

## 対応ノード一覧 (`WORKFLOW_NODE_TYPES`)

制御構文・AI・Vault ノート・ファイル・外部連携をカバーする 26 種類のノードを定義しています。

| カテゴリ | ノード種別 |
| --- | --- |
| 変数・データ | `variable`, `set`, `json` |
| 制御フロー | `if`, `decision`, `while`, `sleep`, `workflow` |
| AI・RAG | `command`, `rag-sync` |
| Vault ノート | `note`, `note-read`, `note-search`, `note-list`, `folder-list`, `open` |
| ファイル・入力 | `dialog`, `prompt-file`, `prompt-selection`, `file-explorer`, `file-save` |
| 外部連携 | `http`, `mcp`, `obsidian-command`, `script`, `shell` |

型ガード `isWorkflowNodeType(value)` でノード種別を検証でき、`workflowToMermaid(workflow)` で Mermaid 図へ変換できます。

## `WorkflowHost` の実装

ホストプラグインは `WorkflowHost` を実装して登録することで、共通のエグゼキューターや `WorkflowPanel` がプラグイン固有のクラスに依存せずモデル一覧・RAG・MCP・フォルダ情報を参照できます。

```ts
import type { WorkflowHost } from "obsidian-llm-hub-common/workflow";

const host: WorkflowHost = {
  getModelOptions: () => modelOptions,
  getRagSettingNames: () => ragNames,
  getMcpServerNames: () => mcpNames,
  getCurrentModel: () => settings.model,
  getLastWorkflowModel: () => settings.lastWorkflowModel,
  setLastWorkflowModel: (model) => { settings.lastWorkflowModel = model; },
  getWorkflowSpecification: () => buildSpec(),
  getWorkspaceFolder: () => settings.workspaceFolder,
  getSkillsFolder: () => settings.skillsFolder,
  notifySkillsChanged: () => reloadSkills(),
  getHistoryEncryption: () => encryptionConfig,
  getPluginVersion: () => manifest.version,
  getWorkflowHotkeys: () => settings.hotkeys,
  setWorkflowHotkeys: (paths) => { settings.hotkeys = paths; },
  getWorkflowEventTriggers: () => settings.triggers,
  setWorkflowEventTriggers: (triggers) => { settings.triggers = triggers; },
  runWorkflowFromHotkey: (path) => runWorkflow(path),
  getLastSelectedWorkflow: () => settings.lastWorkflow,
  // ...その他のホストコールバック
};
```

### TypeScript モジュール拡張（Module Augmentation）

一部ホストだけが持つコンテキスト項目・ステップ情報・コールバック（例：MCP App 表示）は、拡張用インターフェースをモジュール拡張して型安全に追加できます。

```ts
declare module "obsidian-llm-hub-common/workflow" {
  interface WorkflowHostCallbacks {
    showMcpApp?: (mcpApp: McpAppInfo) => Promise<void>;
  }
}
```

### オプションの Jev ワークフロー制御

Jev をサポートするホストは `WorkflowHost.getRagSearchOptions(name?)` を実装し、`{ jevEnabled, searchUntilFound }` を返します（`name` 省略時は選択中のインデックス）。

- 選択中のインデックスで `jevEnabled` が有効な場合のみ、`command` ノード編集画面に **Search until an answer is found** チェックボックスが表示されます。
- チェック変更時はノードプロパティに `ragSearchUntilFound: "true"` / `"false"` を保存し、省略時はホストのインデックス別設定に従います。
- このフックを実装しないホストでは既存 UI のまま変化しません。

## 共通モーダル・パネル (`./modals`)

`obsidian-llm-hub-common/modals` は Obsidian の `Modal` 継承クラスと Preact ビューを提供します（メインエントリ `.` から Obsidian 実行時依存を分離するため別エントリになっています）。

- **ワークフロー UI**: `WorkflowPanel`, `WorkflowExecutionModal`, `WorkflowGenerationModal`, `WorkflowPreviewModal`, `WorkflowSelectorModal`, `AIWorkflowModal`, `NodeEditorModal`, `EventTriggerModal`
- **履歴・差分**: `HistoryModal`, `ExecutionHistorySelectModal`, `EditHistoryModal`, `EditConfirmationModal`, `DiffRenderer`, `lineDiff`
- **ユーザー入力**: `DialogPromptModal`, `ValuePromptModal`, `SelectionPromptModal`, `FilePromptModal`, `ConfirmModal`, `SlashCommandModal`, `passwordPrompt`
- **プレビュー・アプリ**: `HTMLPreviewModal`, `McpAppModal`, `McpAppRenderer`, `MessageBubbleView`
- **オントロジー・ナレッジ UI**: `OntologyContext`, `KnowledgeSelector`, `registerOntologyCommands`, `useOntologyChat`
