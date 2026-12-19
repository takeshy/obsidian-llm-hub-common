# パッケージ配布・開発とテスト

本ライブラリのビルド・テスト方法、利用側プラグイン向けアーカイブの作成手順、およびこのドキュメントサイトのローカルプレビュー手順をまとめます。

## ビルド・テストコマンド

```bash
npm ci
npm run build      # TypeScript (ESM + .d.ts) を dist/ へコンパイル
npm test           # Vitest 単体テスト + Node 組み込みテスト (test/*.test.mjs)
npm run test:unit  # Vitest のみ実行
npm pack           # prepack (build + test) を実行し obsidian-llm-hub-common-<version>.tgz を生成
```

> **ローカル通信テストについて**: ローカル LLM トランスポートの結合テストは一時的なループバック HTTP サーバーを起動します。ローカルソケットへのバインドは必要ですが、外部 API キーや実行中のモデルサーバーは不要です。プラグインのリリース前には実モデルおよび Obsidian 上での動作確認も行ってください。

## 利用側プラグインの更新手順

利用側プラグイン（`obsidian-gemini-helper`, `obsidian-llm-hub`, `obsidian-local-llm-hub`）は、ビルド済み `.tgz` アーカイブを各リポジトリの `vendor/` にピン留めしています。これにより、ソースリポジトリのチェックアウトやビルドなしで `npm ci --ignore-scripts` が完了します。

### リリースチェックリスト

1. パッケージ内容を変更する場合は `package.json` の **バージョンを上げる**。
2. `obsidian-llm-hub-common` 側で **ビルド・テスト・コミット** を行う。
3. **アーカイブを生成する**:
   ```bash
   npm pack
   ```
   （`prepack` が `npm run build && npm test` を自動実行し、`bundleDependencies` により `onto-ts` も同梱されます。）
4. **対象プラグインの `vendor/` にコピー** し、依存ピンを更新する:
   ```bash
   npm install --ignore-scripts --no-audit --no-fund --save-exact ./vendor/obsidian-llm-hub-common-<version>.tgz
   ```
5. 対象プラグインの `vendor/README.md` に **ソースコミット SHA とアーカイブの整合性ハッシュ** を記録する。
6. 対象プラグインでビルド・lint・`sharedMarkup.test.ts`・関連テストを実行し、アーカイブ・`package.json`・ロックファイル・履歴・再生成された `styles.css` をコミットする。

各プラグインはテスト済みのバージョンを個別にピン留めするため、あるプラグインの更新が他のプラグインへ自動影響することはありません。

### オプション: Git 依存の同期 (`sync-plugins`)

vendored アーカイブではなく Git 依存を使う場合は、`npm run sync-plugins` を利用できます。クリーンなローカル `HEAD` が GitHub の `main` と一致することを検証し、指定した利用側プラグインをその正確な Git SHA へ更新します（※Git 依存の場合は `prepare` スクリプト実行が必要です）。

## ドキュメントサイトのローカルプレビューと公開

このドキュメントサイトは `docs/` 配下の [Docsify](https://docsify.js.org/) で構成されており（英語 `/`, 日本語 `/ja/`）、[.github/workflows/docs.yml](https://github.com/takeshy/obsidian-llm-hub-common/blob/main/.github/workflows/docs.yml) により GitHub Pages へ自動デプロイされます。

ローカルで確認するには、`docs/` を静的 HTTP サーバーで配信します。

```bash
npx serve docs
# または
python -m http.server 3000 --directory docs
```

起動後、ブラウザで `http://localhost:3000/#/`（英語）または `http://localhost:3000/#/ja/`（日本語）を開いてください。
