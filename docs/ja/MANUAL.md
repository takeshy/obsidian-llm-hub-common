# 導入マニュアル

このマニュアルでは、`obsidian-llm-hub-common` とホストプラグイン（利用側）の責務分界、設計ルール、導入手順を解説します。

## 責務の分担（Ownership）

`obsidian-llm-hub-common` では、共通ライブラリとホストプラグインの役割を明確に分離しています。

| 領域 | `obsidian-llm-hub-common` の責務 | ホストプラグインの責務 |
| --- | --- | --- |
| チャット UI・レイアウト | `styles.css` がスタイル定義を持つ全 UI（バブル、コンポーザー、オートコンプリート、モデル/検索セレクター、Vault ツールメニュー、履歴リスト、チップ） | `ChatView`（Obsidian `ItemView`）本体、状態保持・コールバック |
| プロバイダー実行 | Gemini Interactions / GenerateContent ツールループ、ローカル Ollama / OpenAI 互換の HTTP フレーミングとインラインツール解析 | SDK クライアント生成、API キー管理、プロバイダールーティング（OpenCode 等） |
| 検索・RAG | BM25 / `ChunkBm25Index`、RRF ハイブリッド候補抽出、Tavily/Brave 正規化、Google Search Suggestions 描画 | 埋め込み生成、ベクトルキャッシュ I/O、コサイン類似度閾値、リランカー |
| ワークフロー | パーサー、26 種のノードハンドラー、エグゼキューター、トリガー、Mermaid 変換、`WorkflowPanel`、モーダル群 | `WorkflowHost` 実装（モデル一覧、RAG インデックス、MCP サーバー、フォルダ設定） |
| スキル・オントロジー | スキルローダー、OKF バンドルツール、`onto-ts` オントロジーツール（`describe` / `classify` / `validate`） | アクティブバンドル選択、Vault への保存処理 |
| 音声チャット | 音声入力ペースト送信、読み上げ用プロンプトと制御、外部 speech-popup アプリ連携 | 設定値の永続化、エラー表示、チャット ID のライフサイクル |
| i18n | 9 言語の共通カタログレジストリ（`en`, `ja`, `es`, `fr`, `zh`, `ko`, `pt`, `it`, `de`） | `registerTranslations` によるホスト固有カタログの登録 |

### 機能統合のポリシー

複数プラグイン間に世代差がある場合、分岐オプションで古い挙動を残すのではなく **最新の設計に一本化** します。オプションを設けるのは、ホスト側で構造的に持ち得ない機能差のみです。

## 強制される 2 つのガードレール

### 1. テキスト漏れは型エラーになる

意味を持つ表示用 props（ラベル・説明文・タイトル）は常に必須型であり、ライブラリ内に暗黙の英語デフォルト文字列を持ちません。たとえば `VaultToolOption.description` は必須のため、説明なしで Vault モードを表示することはできません。ホスト側は自身の i18n キーを props に渡します。

### 2. マークアップの重複はテストで失敗する

`obsidian-llm-hub-common/check-markup` は、利用側プラグインのソースコードを走査し、共通 `styles.css` で定義されたクラス名をホスト側で再実装していないか検査します。

各プラグインの `src/ui/components/sharedMarkup.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { findSharedMarkup } from "obsidian-llm-hub-common/check-markup";

const ALLOWLIST: string[] = [
  // 移行中の既存クラスのみ。縮小するのみで新規追加は禁止。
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

## Peer Dependencies と JSX コンパイル

`preact` と `lucide-preact` は `peerDependencies` として宣言されており、各プラグインが単一の Preact インスタンスをバンドルします。

- 共通コンポーネントは `preact/compat` を使用し、JSX は `jsxImportSource: "preact"` でコンパイルされます。
- `obsidian`、`@codemirror/state`、`@codemirror/view` はオプショナルな peer dependency であり、`./core` や `./i18n` などの純粋ロジックは Obsidian なしの Node.js テスト環境で動作します。
- デスクトップ専用機能（音声 speech-popup 等）で必要な Node.js 組み込みモジュールは `core/nodeModule` 経由で動的に読み込むため、Obsidian モバイルビルドを壊しません。

## 導入ステップ

### ステップ 1: 翻訳カタログの登録

プラグインの `onload()` で `initLocale()` と `registerTranslations()` を呼び出します。

```ts
import { initLocale, registerTranslations } from "obsidian-llm-hub-common/i18n";
import { en } from "./i18n/en";
import { ja } from "./i18n/ja";

initLocale();
registerTranslations({ en, ja });
```

後から登録したカタログが優先されるため、ホスト側の文言で共通テキストを上書きできます。

### ステップ 2: 共通スタイルの展開設定

1. 既存の CSS ソースを `styles.source.css` とし、共通チャット CSS を展開したい箇所に `/* @chat-ui-styles */` を配置します。
2. esbuild 設定に `chatStylesPlugin({ classPrefix: "your-prefix" })` を登録します。
3. プラグインのエントリファイルに `import "chat-ui:styles";` を追加して watch 対象に含めます。

詳細は [チャット UI・スタイル・マークアップ検査](/ja/guides/chat-ui.md) を参照してください。

### ステップ 3: ホストインターフェースの実装

利用するサブシステムに応じて以下を実装・登録します。

- **`WorkflowHost`** (`obsidian-llm-hub-common/workflow`): モデル選択肢、RAG インデックス、MCP サーバー、フォルダ構成、チャット実行をワークフローエンジンと `WorkflowPanel` に供給します。
- **`PluginHost`** (`obsidian-llm-hub-common/plugin`): 暗号化、選択範囲管理、ワークフロー移行を橋渡しします。
- **`SettingsContext`** (`obsidian-llm-hub-common/settings`): 共通設定セクション（`addHybridSearchSettings`、`addWebSearchUsageSetting`、`addRagSettings` 等）を `PluginSettingTab` に組み込みます。

### ステップ 4: モバイル対応

Obsidian モバイル向けには `Composer.collapse`、`InputArea.collapsed`、`CollapsedInput` を利用します。キーボード制御やモバイル専用 CSS はホスト側に残し、状態に応じたクラス名を `ChatLayout` / `InputArea` の `modifiers` に渡します。入力ドラフトや添付ファイルはホスト側で保持されるため、コンポーザーを折りたたんでも入力内容は消えません。

## 次のステップ

- 全エクスポートの一覧は [公開 API 一覧](/ja/API.md) を確認してください。
- 各機能の詳細な使い方は [目的別ガイド](/ja/guides/chat-ui.md) へ進んでください。
