# ハイブリッド検索・Web 検索・Grounding

`obsidian-llm-hub-common` は、Obsidian 非依存のハイブリッド BM25 + ベクトル検索、Tavily / Brave 外部 Web 検索の正規化、および Google Search Grounding 用のチャット保存制限ポリシーを提供します。

## ハイブリッド BM25 + ベクトル検索 (`./core`, `./settings`)

`./core` は `createSearchTokenizer`, `Bm25Index`, `ChunkBm25Index`, `reciprocalRankFusion`, `collectHybridCandidates`, `normalizeHybridSearchOptions`, `DEFAULT_HYBRID_SEARCH` をエクスポートします。これらには **Obsidian やファイルシステムへの依存がありません**。

### 処理フロー

```mermaid
flowchart LR
  Query["検索クエリ"] --> Vec["ホスト側ベクトル検索<br/>（コサイン閾値を適用）"]
  Query --> Lex["ChunkBm25Index.search()<br/>（BM25 k1=1.2, b=0.75）"]
  Vec --> RRF["collectHybridCandidates()<br/>（RRF k=60, 各 30 件）"]
  Lex --> RRF
  RRF --> Out["上位 Top-K HybridSearchCandidate[]<br/>（vector | bm25 | both）"]
```

### 利用例

```ts
import {
  ChunkBm25Index,
  collectHybridCandidates,
  DEFAULT_HYBRID_SEARCH,
} from "obsidian-llm-hub-common/core";

const bm25 = new ChunkBm25Index();
bm25.update([
  { id: "0", text: "Obsidian hybrid search with BM25 and RRF", revision: "rev-1" },
  { id: "1", text: "オントロジー推論とハイブリッド検索", revision: "rev-1" },
]);

// コサイン類似度閾値はベクトル候補のみに適用する
const lexicalCandidates = bm25.search(query, hybridOptions.hybridCandidateK);
const merged = collectHybridCandidates(
  vectorCandidates,
  lexicalCandidates,
  topK,
  { ...DEFAULT_HYBRID_SEARCH, hybridSearch: true },
);
```

### 主な仕様

- **差分更新**: `Bm25Index.update()` は `{ id, text, revision }` を受け取り、追加・変更されたリビジョンのみ再トークン化し、削除済みドキュメントを自動除去します。
- **トークン化**: クエリとドキュメントで共通の NFKC 正規化＋小文字化を行います。ハイフン・アンダースコア付き識別子は全体と分割パーツの両方を索引化します。CJK 文字列は `Intl.Segmenter("ja", { granularity: "word" })` を用い、利用不可環境では文字バイグラムへフォールバックします。
- **コンパクトなスナップショット**: `ChunkBm25Index` はバージョン付き JSON スナップショットを検証し、現在のチャンク本文と突合します。欠損・破損・旧形式・トークナイザー不一致の場合は再埋め込みなしでテキストから自動再構築します。
- **RRF スコア統合**: `reciprocalRankFusion` はデフォルト `k = 60`（各チャネル 30 候補）で順位を統合します。コサイン類似度と BM25 生スコアは混在させず、RRF ランキングスコアを返します。
- **設定 UI**: `./settings` の `addHybridSearchSettings` が、9 言語対応のオプトイントグルと候補数スライダーを提供します。

## 外部 Web 検索と使用量表示 (`./core`, `./settings`)

- `createWebSearchSession` / `searchWeb` は **Tavily** および **Brave Search** の検索結果をファンクションコール向けに正規化します。プロバイダー選択、認証情報、通信、呼び出し回数予算はホストが管理します。
- `generateWithWebReferences` はネイティブ Grounding なしで画像生成前の検索参照を取得します。
- `fetchTavilyUsage` はオンデマンドでクレジット残量を取得し、Brave のクォータ情報は実際の検索レスポンスヘッダーから追加リクエストなしで読み取ります。
- `addWebSearchUsageSetting`（`./settings`）は Tavily の手動残量確認ボタンまたは Brave の残りリクエスト数行を描画します。設定画面のアンマウント時に返却された observer を必ず dispose してください。使用量スナップショットは API キー単位でメモリ上のみに保持されます。

## Google Grounding とチャット保存制限 (`./chat`, `./core`, `.`)

ホストは `GroundingChatPolicies` を通じて、会話単位の不可逆な `autoSaveDisabledByGrounding` ポリシーを導入できます。

```ts
import { GroundingChatPolicies, messageForPersistence } from "obsidian-llm-hub-common/chat";

const policies = new GroundingChatPolicies();
policies.restrict(chatId); // 一方通行：検索オフやプロバイダー変更でも解除されない

if (policies.canAutoSave(chatId)) {
  // 自動履歴保存を実行
}

// 制限付き会話の手動保存時は Grounding 生データを除外
const safeMessage = messageForPersistence(message, policies.get(chatId));
```

- **自動保存のスキップ**: 制限された会話は自動履歴保存を行わず、共通の `<GroundingAutoSaveNotice />` を常時表示します。
- **手動保存**: 明示的な手動保存は `getManualChatSaveFolder()`（空文字は Vault ルート）へ書き出されます。制限付きエクスポートは復元用の制限フラグを保持しつつ、Search Suggestions・検索ソース・生 Grounding メタデータ・ツール結果・プロバイダー継続データを除外します。
- **Google Search Suggestions**: `./core` の `googleSearchSuggestions` が GenerateContent / Interactions 両形式から SDK 非依存で抽出し、`.` の `<GoogleSearchSuggestions />` がサンドボックス化された HTML で描画します。Markdown には永続化しません。表示可能な UI パスに限定するため `canRenderGoogleSearchSuggestions` を利用してください。
