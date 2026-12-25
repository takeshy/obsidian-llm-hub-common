# ワークフロー・モーダル

`obsidian-llm-hub-common/workflow` と `obsidian-llm-hub-common/modals` は、YAML ベースのワークフロー実行エンジン、Mermaid 可視化、イベントトリガー、各種 Obsidian モーダルを提供します。

## 対応ノード一覧 (`WORKFLOW_NODE_TYPES`)

制御構文・AI・Vault ノート・ファイル・外部連携をカバーする 27 種類のノードを定義しています。

| カテゴリ | ノード種別 |
| --- | --- |
| 変数・データ | `variable`, `set`, `json` |
| 制御フロー | `if`, `decision`, `ontology`, `while`, `sleep`, `workflow` |
| AI・RAG | `command`, `rag-sync` |
| Vault ノート | `note`, `note-read`, `note-search`, `note-list`, `folder-list`, `open` |
| ファイル・入力 | `dialog`, `prompt-file`, `prompt-selection`, `file-explorer`, `file-save` |
| 外部連携 | `http`, `mcp`, `obsidian-command`, `script`, `shell` |

型ガード `isWorkflowNodeType(value)` でノード種別を検証でき、`workflowToMermaid(workflow)` で Mermaid 図へ変換できます。

## オントロジー判定（`ontology`）

[Seats.md](../../examples/Seats.md) を保管庫の `Knowledge/Seats.md` に置き、[SeatCheck.md](../../examples/SeatCheck.md) をワークフローパネルで開いて実行します。空席数に 2 を選ぶと「空席あり」、0 なら「満席」、不明なら「要確認」となり、次に確認する質問が表示されます。チャットの選択状態に関係なく、ローカルで判定します。

```yaml
- id: check
  type: ontology
  path: Knowledge/Seats.md
  individual: event
  concepts: HasSeats
  facts:
    individuals:
      event: {types: [Event], values: {seatsLeft: 2}}
  saveTo: verdict
  branches: {entailed: available, refuted: full, unknown: ask}
```

`path` には読み取り可能な保管庫内の Markdown、JSON-LD、JSON の相対パスを指定します。`facts` は上記のようなオブジェクトか、`facts: "{{input}}"` のように JSON を持つ変数で渡します。JSON テンプレート内で数値・真偽値・オブジェクトを埋め込む場合は変数を引用符で囲みません。引用符で囲んだ変数は、YAML オブジェクトの中でも必ず文字列になります。文字列内の変数は自動でエスケープされます。囲まない変数には完結した JSON 値を 1 つ入れてください。LLM の回答のように ```` ```json ```` で囲まれていても読み取れます。変数名に使えるのは英数字とアンダースコア、`.field` と `[index]` の参照だけです。それ以外の `{{...}}` が残っていれば、文字列として判定せずに停止します。関連する個体は ID でつなぎ、すべての関連先が確定した場合だけ `closed` を指定します。ノート内のテスト例は判定に使いません。入力の誤りや矛盾があれば実行を停止します。

判定に使った事実は、エラー時も含めて実行ログと履歴に残ります。ワークフロー履歴の暗号化を有効にしていなければ、履歴は平文で保存されます。無効のまま、ワークフローやそのサブワークフローが暗号化ファイルを復号した場合、その実行の履歴は保存せず、**ワークフロー実行ログを暗号化** をオンにするよう通知します。

後続ノードでは `{{verdict.status}}` で判定、`{{verdict.explanation}}` で根拠、`{{verdict.missing}}` で不足情報、`{{verdict.citations}}` で出典を参照できます。質問があれば `{{verdict.nextQuestion.question}}`、決定表があれば `{{verdict.decision.status}}` と `{{verdict.decision.outcome}}` も使えます。`branches` を省くと結果を保存して通常の `next` に進みます。分岐する場合は全経路にノード ID か `end` を指定します。

複数の行動から選ぶには、`concepts: [AskPeers, ShowAnswers]` と `branches: {AskPeers: ask, ShowAnswers: show, unknown: clarify, refuted: end, ambiguous: review}` のように指定します。1 件だけ成立すればその概念 ID、複数成立すれば `ambiguous` に進みます。成立がなく、不明が残れば `unknown`、全件反証なら `refuted` です。1 件以上成立すると全体の `status` は `entailed` になるため、行動を選ぶときは `{{verdict.route}}` を使います。個別の判定は `{{verdict.concepts[0].status}}` などで参照できます。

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
