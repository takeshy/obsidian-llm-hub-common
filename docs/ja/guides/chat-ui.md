# チャット UI・スタイル・マークアップ検査

共通スタイルシートでスタイリングされるチャット UI はすべて `obsidian-llm-hub-common` 側で描画します。ホストプラグインは状態・コールバック・翻訳済みテキストを props として渡すだけで済み、`ChatView` を Obsidian 統合に集中させられます。

![obsidian-llm-hub-common で構築された LLM Hub チャット画面](../../images/chat-ui.png)

*LLM Hub での描画例：ヘッダーボタン群（`SidebarWidthButton`, `SaveNoteButton`, `HeaderButton`）、ファイル連動スキル提案（`fileSkill`）を含む `Welcome` カード、`InputArea` / `Composer`、`VaultToolControl`、`ModelSelector`、`SearchSelector`、`KnowledgeSelector` のオントロジーチップ。*

## チャットビューの組み立て

すべての UI コンポーネントは `buildChatStyles` に渡したプレフィックスと一致する `classPrefix` を受け取ります。

```tsx
import {
  ChatLayout,
  ChatHeader,
  HeaderButton,
  SaveNoteButton,
  SidebarWidthButton,
  MessageList,
  Welcome,
  InputArea,
  Composer,
  CollapsedInput,
  ChipRow,
  EnabledMcpServers,
  ModelRow,
  ModelSelector,
  SearchSelector,
  VaultToolControl,
} from "obsidian-llm-hub-common";
```

### レイアウトとモバイル折りたたみ

`ChatLayout` と `InputArea` は、ホストの状態に応じたクラス名を渡せる `modifiers` 配列を受け取ります。モバイル向けの入力欄折りたたみは次の組み合わせで実現します。

- `InputArea` に `collapsed` を渡す
- `Composer` に `collapse={{ collapsed, onToggle, label }}` を渡す
- 折りたたみ時に `InputArea.footer` へ `<CollapsedInput classPrefix={p} label={expandLabel} onExpand={handleExpand} />` を描画する

入力中のドラフトと添付ファイルはホスト側の状態にあるため、入力欄を折りたたんでも失われません。

### メッセージ表示コンポーネント

- `MessageBubble`: ロール表示、時刻、コピーボタン、任意の読み上げボタン (`speech`)、会話フォークボタン (`fork`) を描画。
- `MessageContent`: 折りたたみ可能な `<details>` による思考（Thinking）表示と Markdown 描画用コンテナ `ref` を配置。
- `UsageInfo`: 経過時間、入力/出力/思考トークン数、コストを整形表示。
- `SourceBadges`, `ToolsUsed`, `ToolIndicator`, `SkillsUsed`, `Attachments`: RAG/Web の参照元、ツール実行状況（ワークフローを開くボタン含む）、適用スキル、クリック可能な添付ファイルを表示。

### 検索セレクターと Vault ツールメニュー

- `SearchSelector`: Web 検索チェックボックスと RAG インデックス選択ラジオボタンを 1 つのメニューに統合します。ホストが `webSearch.combinable = false` を指定すると、片方を選んだ際にもう片方を自動で解除し、確定した `SearchSelection` 全体を `onChange` で通知します。Obsidian のポップアウトウィンドウ対応のため、`ownerDocument={activeDocument}` を渡してください。
- `VaultToolControl`: Vault アクセスモード（`modes` は制限が緩い順）、MCP サーバートグル、書き込み自動承認 (`writeApproval`)、自動ツール選択、自動読み上げと速度スライダー、`HistoryLimit` をひとまとめにします。

## 共通スタイルシート (`./styles`)

本パッケージの `styles.css` は `chat-ui-` をプレースホルダーとした Local LLM Hub 基準の共通 CSS です。

1. ホスト固有のスタイルと上書きは `styles.source.css` に記述し、共通 CSS を展開したい位置にマーカーを置きます。

```css
/* @chat-ui-styles */

/* ホスト固有の上書きスタイル */
.llm-hub-custom-banner {
  padding: 8px;
}
```

2. esbuild のビルド設定に `chatStylesPlugin` を組み込みます。

```ts
import { chatStylesPlugin } from "obsidian-llm-hub-common/styles";

// esbuild.config.mjs
plugins: [
  chatStylesPlugin({
    source: "styles.source.css",
    output: "styles.css",
    classPrefix: "llm-hub",
  }),
]
```

3. プラグインのエントリポイントに `import "chat-ui:styles";` を追加します。ランタイムに CSS インポートは出力されず、開発時の watch グラフに `styles.source.css` とパッケージの `styles.css` の両方が登録されます。

ビルドスクリプトから直接 `buildChatStyles({ source, output, classPrefix })` を呼ぶこともできます。生成された `styles.css` はそのまま通常の Obsidian プラグインリリース成果物になります。

## マークアップ重複検査 (`./check-markup`)

利用側プラグインで共通チャット UI のマークアップを再実装してしまうのを防ぐため、テストで `findSharedMarkup` を実行します。

```ts
import { describe, it, expect } from "vitest";
import { findSharedMarkup } from "obsidian-llm-hub-common/check-markup";

const ALLOWLIST: string[] = [];

describe("shared markup", () => {
  it("contains no duplicated shared UI classes", async () => {
    const findings = await findSharedMarkup({
      dir: "src",
      classPrefix: "llm-hub",
      allow: ALLOWLIST,
    });
    expect(findings).toEqual([]);
  });
});
```

- `sharedStyledClasses()` は共通 `styles.css` が所有する全クラス接尾辞の `Set` を返します。
- `findSharedMarkup` は `allow` に含まれない共通クラスを `.ts`/`.tsx` から検出し、`{ file, line, className }` の配列を返します。
- `ALLOWLIST` は移行完了に合わせて縮小するのみとし、新しいエントリは追加しません。
