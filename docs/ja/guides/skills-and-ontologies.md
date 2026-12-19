# スキル・OKF・オントロジー

`obsidian-llm-hub-common/skills` は、Vault スキル・組み込みスキル・外部スキルの読み込み、OKF（Obsidian Knowledge Framework）バンドル連携、および `onto-ts` を利用したオントロジー推論ツールを提供します。

## スキル管理

- **解析・読み込み**: `skillMd`, `skillsLoader`, `builtinSkills`, `externalSkills`, `runtimeSkills`, `agentPlugins`
- **ファイル連動の提案**: `fileSkills` は現在エディタで開いているファイルに適したスキルを判定します（`WelcomeProps.fileSkill` 経由でウェルカムカードに提案表示し、自動有効化はしません）。
- **選択とアクセス制御**: `skillSelection`, `skillTools`, `pathAccess`

## OKF バンドルとオントロジーツール

単体オントロジーノートおよび OKF バンドルの `ontology.md` はフロントマターに `type: Ontology` を持ちます。ナレッジダイアログ（`./modals` の `OntologyContext`, `KnowledgeSelector`）は、[onto-ts](https://takeshy.github.io/onto-ts/#/ja/) が評価するのと同じ `jsonld` ブロックからルール図を描画します。

### テスト用デフォルトブロック

トップレベルに `individuals` を持つ最初の `json` コードブロックが、ダイアログ上で編集・実行できるローカルテストの初期値になります。

```json
{
  "individuals": {
    "exact": { "values": { "total": 5000 } },
    "missing": {}
  },
  "expected": {
    "exact": { "FreeShipping": "entailed" },
    "missing": { "FreeShipping": "unknown" }
  }
}
```

- **Edit comments** ではオントロジー本体と各クラスに任意の `rdfs:comment` を保存できます（図に表示されますが推論結果には影響しません）。
- ダイアログ内でテストを編集・実行しても既存ノートは書き換わりません。
- スタンドアロンの JSON-LD ファイルも直接選択可能です。

### 3 つのオントロジーツール

`obsidian-llm-hub-common/skills` の `ONTOLOGY_TOOLS` は以下を含みます。

| ツール名 | 役割 |
| --- | --- |
| `describe_ontology` | `ontologyId` または `bundleId` で指定されたオントロジーの概念とプロパティ（型・ラベル付き）を一覧し、モデルが正確な事実データを作れるようにする。 |
| `classify_with_ontology` | 事実データをオントロジーで判定し、個体×概念ごとに `entailed` / `refuted` / `unknown`、根拠説明、引用元バンドルソース、`unknown` 時の不足事実（`missingFacts`）を返す。 |
| `validate_ontology` | コンパクトな `onto-schema/1` ドラフトまたは JSON-LD を検証し（JSONPath 付きエラー・lint 警告を返却）、`jsonld` ブロック入りの保存用 Markdown ドキュメントを生成する。 |

### ホストへの組み込み例

```ts
import {
  ONTOLOGY_TOOLS,
  isOntologyToolName,
  executeOntologyTool,
  createOkfOntologyToolContext,
  buildOkfSystemPrompt,
} from "obsidian-llm-hub-common/skills";

// 1. read_okf_document と並べて ONTOLOGY_TOOLS を登録
const tools = [...vaultTools, readOkfDocumentTool, ...ONTOLOGY_TOOLS];

// 2. システムプロンプトでオントロジーツールの使用を指示
const systemPrompt = buildOkfSystemPrompt(activeBundles, { ontologyTools: true });

// 3. ツール呼び出しをディスパッチ
if (isOntologyToolName(toolName)) {
  const ctx = createOkfOntologyToolContext(app, okfRoot, activeBundleIds);
  const result = await executeOntologyTool(toolName, args, ctx);
}
```

- コンパイル済み `onto-ts` スキーマはドキュメント内容ごとにメモリキャッシュ（最大 8 件）され、連続呼び出しを高速化します。
- 組み込みの `okf-ontology` スキルは `read_okf_document`、`validate_ontology`、`create_note` を組み合わせてバンドルからオントロジーをコンパイルします。
- `onto-ts` の更新は `npm install --save-exact onto-ts@<version>` で固定し、`bundleDependencies` に含めたままにすることで利用側アーカイブへランタイムとライセンスを同梱します。
