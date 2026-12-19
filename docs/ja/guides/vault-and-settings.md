# Vault・MCP・プラグイン・設定

チャット UI やワークフロー以外にも、Vault ツール実行・MCP クライアント管理・プラグイン補助・共通設定ビルダー・ダッシュボード・9 言語 i18n を提供しています。

## Vault ツール (`./vault`)

`obsidian-llm-hub-common/vault` は Obsidian Vault 操作と共通ツールエグゼキューターを提供します。

- **ノート・検索**: `notes`, `search`, `fileTypes`, `timelineReader`
- **PDF 読取**: `pdfText`, `pdfSelection`（`pdf-lib` を使用）
- **ツール実行・書き込み承認**: `toolExecutor`, `writeLiveNote`, `writeApprovalTarget` — `VaultToolControl.writeApproval` や `WriteApprovalChip` と連動し、特定パス／フォルダに限定した書き込み自動承認を実現します。

## MCP 連携 (`./mcp`)

`obsidian-llm-hub-common/mcp` は Model Context Protocol の接続とツールガバナンスを担います。

- **クライアント生成・通信**: `factory`, `httpClient`, `commandLine`, `clientInfo`, `clientUtils`
- **ツール承認・セキュリティ**: `approval`, `tools`, `appCsp`（`McpAppRenderer` / `McpAppModal` で表示する MCP App 向けの CSP ヘルパー）

## プラグインヘルパー (`./plugin`)

`obsidian-llm-hub-common/plugin` には再利用可能な Obsidian プラグインマネージャーがまとまっています。

- `host`: 共通プラグインホスト契約
- `workflowManager` / `workflowMigration`: ワークフローのホットキー、トリガー、複数ブロック移行管理
- `encryptionManager`, `CryptView`, `CryptEditor`: 暗号化ノート・履歴の閲覧と編集
- `selectionManager` / `selectionHighlight`: コンポーザーから参照されるエディタ選択範囲の追跡とハイライト

## 共通設定ビルダー (`./settings`)

プラグイン間で重複しがちな Obsidian `Setting` の記述を、`PluginSettingTab` から呼び出せる共通ビルダーに集約しています。

- `addHybridSearchSettings`: 9 言語対応のハイブリッド検索オプトイントグルと候補数スライダー
- `addWebSearchUsageSetting`: Tavily の手動クレジット確認ボタン、または Brave の残りリクエスト数表示行（アンマウント時に返却 observer を dispose してください）
- `ragSettings` / `RagSettingNameModal`: RAG インデックス設定
- `encryptionSettings`, `editHistorySettings`, `workspaceSettings`, `voiceChatSettings`, `externalSkillSettings`, `McpServerModal`, `controls`

## 国際化 (`./i18n`)

`obsidian-llm-hub-common/i18n` は **9 言語**（`en`, `ja`, `es`, `fr`, `zh`, `ko`, `pt`, `it`, `de`）のカタログを内蔵しています。

```ts
import { initLocale, registerTranslations, setLocale, t } from "obsidian-llm-hub-common/i18n";

initLocale(); // window.moment.locale() または navigator.language を参照
registerTranslations({
  en: { "my.custom.key": "Hello {{name}}" },
  ja: { "my.custom.key": "こんにちは {{name}}" },
});

t("my.custom.key", { name: "Obsidian" });
```

未定義キーは英語カタログへフォールバックし、そこにも無ければキー文字列そのものを返すため、翻訳漏れをすぐ発見できます。

## ダッシュボード・Obsidian 互換 (`./dashboard`, `./obsidian`)

- `./dashboard`: ダッシュボード契約 (`contract`)、プロンプト (`prompts`)、`workflowRunner`、`timelineAnswer`。
- `./obsidian`: Obsidian API の小さな互換ヘルパー (`buttonCompat`)。
