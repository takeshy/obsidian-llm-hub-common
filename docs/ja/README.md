# obsidian-llm-hub-common

`obsidian-gemini-helper`、`obsidian-llm-hub`、`obsidian-local-llm-hub` の 3 つの Obsidian AI プラグインで共有される Preact チャット UI・ワークフローエンジン・ハイブリッド検索・OKF オントロジーツール・コアサービスを提供する npm ライブラリです。  
ビジュアルの基準は **Local LLM Hub** です。各プラグインにバンドルして利用するため、独立した Obsidian プラグインや実行時プラグイン検出は必要ありません。

> **クイックリンク**: [オントロジーの使い方（キャプチャ付き）](/ja/guides/ontology.md) · [導入マニュアル](/ja/MANUAL.md) · [公開 API 一覧](/ja/API.md)

![LLM Hub で描画された共通チャット UI](../images/chat-ui.png)

## 主な機能

- **統一された Preact チャット UI (`.`)**: メッセージ一覧、ウェルカムカード、バブルヘッダー、思考（Thinking）表示、トークン使用量、添付チップ、ツール実行インジケーター、コンポーザー、オートコンプリート、モデル検索、履歴リスト、検索セレクター、Vault ツールメニューを提供。
- **ドリフト防止の自動ガード**:
  - **テキスト漏れは型エラー**: 意味を持つ表示用 props は必須（オプショナルにしない）で、デフォルト文字列を持ちません。
  - **マークアップ重複はテスト失敗**: `obsidian-llm-hub-common/check-markup` が共通スタイル定義のクラス名を走査し、ホスト側での UI 再実装を防止します。
- **共通コア・プロバイダーサービス (`./core`, `./chat`)**: Gemini Interactions / GenerateContent のツールループ、ローカル Ollama / OpenAI 互換の HTTP フレーミング・インラインツール復旧、チャットターン管理、音声チャット・外部 speech-popup 連携、不可逆な Grounding 自動保存制限ポリシー。
- **ハイブリッド BM25 + ベクトル検索 (`./core`, `./settings`)**: Obsidian 非依存の `Bm25Index`、`ChunkBm25Index`、NFKC + `Intl.Segmenter` 日本語対応トークナイザー、RRF 統合（`reciprocalRankFusion` / `collectHybridCandidates`）、9 言語対応の設定 UI。
- **ワークフローエンジン & モーダル (`./workflow`, `./modals`)**: 26 種類のノード（`command`, `if`, `decision`, `while`, `http`, `note*`, `mcp`, `script`, `shell` 等）、YAML / コードブロック同期、Mermaid 出力、イベントトリガー、各種 Obsidian モーダル。
- **スキル・OKF バンドル・オントロジー (`./skills`)**: スキル読み込み、OKF ドキュメントツール、`onto-ts` ベースの `describe_ontology` / `classify_with_ontology` / `validate_ontology` ツール。
- **9 言語 i18n レジストリ (`./i18n`)**: `en`, `ja`, `es`, `fr`, `zh`, `ko`, `pt`, `it`, `de` を同梱し、ホスト側のカタログで文言を上書き可能。

## アーキテクチャ概要

```mermaid
flowchart TB
  subgraph Host["利用側 Obsidian プラグイン（ホスト）"]
    ChatView["ChatView・ホスト側アダプター"]
    Providers["SDK クライアント・プロバイダールーティング"]
    StylesSrc["styles.source.css"]
  end

  subgraph Common["obsidian-llm-hub-common"]
    UI["Preact チャット UI (.) & モーダル (./modals)"]
    Chat["チャット制御・音声 (./chat)"]
    Core["Core ランナー・ローカル LLM・BM25/RRF (./core)"]
    Workflow["ワークフローエンジン (./workflow)"]
    Skills["スキル・OKF・onto-ts (./skills)"]
    Vault["Vault・MCP・プラグイン・設定"]
    Styles["スタイル生成 (./styles) & マークアップ検査 (./check-markup)"]
  end

  ChatView --> UI
  ChatView --> Chat
  Providers --> Core
  ChatView --> Workflow
  ChatView --> Skills
  ChatView --> Vault
  StylesSrc --> Styles
```

## クイックスタート

### 1. 利用側プラグインにビルド済みアーカイブをインストール

各プラグインは `vendor/` に配置したビルド済み `.tgz` をピン留めすることで、`--ignore-scripts` かつソースチェックアウトなしでインストールできます。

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

### 2. esbuild に共通 CSS を組み込む

プラグインの `styles.source.css` に `/* @chat-ui-styles */` マーカーを置き、esbuild 設定に `chatStylesPlugin` を追加します。

```ts
import { chatStylesPlugin } from "obsidian-llm-hub-common/styles";

// esbuild.config.mjs:
plugins: [
  chatStylesPlugin({
    source: "styles.source.css",
    output: "styles.css",
    classPrefix: "llm-hub",
  }),
]
```

プラグインのエントリポイントに `import "chat-ui:styles";` を記述しておくと、開発時の watch グラフに両方のスタイルシートが含まれます。

### 3. i18n を初期化してチャット UI を描画

```tsx
import { initLocale, registerTranslations } from "obsidian-llm-hub-common/i18n";
import { ChatLayout, ChatHeader, MessageList, InputArea, Composer } from "obsidian-llm-hub-common";

// プラグインの onload() 内:
initLocale();
registerTranslations({ en: hostEnCatalogue, ja: hostJaCatalogue });

// Preact の ChatView コンポーネント内:
<ChatLayout classPrefix="llm-hub">
  <ChatHeader classPrefix="llm-hub" title="チャット">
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
        textarea={{ value: input, onChange: handleChange, placeholder: "質問を入力..." }}
        isLoading={isLoading}
        canSend={Boolean(input.trim())}
        onSend={handleSend}
        onStop={handleStop}
        sendLabel="送信"
        stopLabel="停止"
      />
    }
  />
</ChatLayout>
```

## コマンド一覧

```bash
npm ci
npm run build
npm test
npm pack
```

## 目的別ガイド

初めて導入する場合は [導入マニュアル](/ja/MANUAL.md) から、特定のエクスポートを探す場合は [公開 API 一覧](/ja/API.md) をご覧ください。

| やりたいこと | ガイド |
| --- | --- |
| オントロジーの考え方、ルール図、コメント編集、ローカルテスト、チャット連携 | [オントロジーの使い方（ルール図・テスト）](/ja/guides/ontology.md) |
| チャット画面の組み立て、共通 CSS の展開、マークアップ重複検査 | [チャット UI・スタイル・マークアップ検査](/ja/guides/chat-ui.md) |
| Gemini ランナー、ローカル LLM ストリーム、チャットターン、音声チャット連携 | [Core ランナー・プロバイダー・音声チャット](/ja/guides/core-and-chat.md) |
| ハイブリッド BM25 + ベクトル検索、Tavily/Brave 検索、Google Grounding 制限 | [ハイブリッド検索・Web 検索・Grounding](/ja/guides/search-and-rag.md) |
| YAML ワークフローの実行・編集、`WorkflowHost` 実装、各種モーダル | [ワークフロー・モーダル](/ja/guides/workflows.md) |
| スキル管理、OKF バンドル、`onto-ts` オントロジー推論ツール連携 | [スキル・OKF・オントロジー](/ja/guides/skills-and-ontologies.md) |
| Vault ツール、MCP クライアント、プラグインヘルパー、設定タブ、i18n | [Vault・MCP・プラグイン・設定](/ja/guides/vault-and-settings.md) |
| `.tgz` パッケージ化、利用側プラグイン更新、テスト・ローカルプレビュー | [パッケージ配布・開発とテスト](/ja/guides/development.md) |

## ライセンス

MIT License で公開されています。詳細は [LICENSE](https://github.com/takeshy/obsidian-llm-hub-common/blob/main/LICENSE) をご覧ください。
