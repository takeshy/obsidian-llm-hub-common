# Core ランナー・プロバイダー・音声チャット

`./core` と `./chat` は、LLM プロバイダーのストリーム処理・ツール呼び出しループ・チャットターン管理・音声チャット機能を提供します。ホストプラグインは SDK クライアントとプロバイダールーティングのみを注入します。

## Gemini ランナー (`./core`)

`obsidian-llm-hub-common/core` が担う機能：

- **Interactions / GenerateContent ランナー**: `geminiInteractionsRunner`, `geminiGenerationRunner`, `geminiChatRunners`, `geminiGenerationClient`, `geminiInteractionStream`, `geminiInteractions`
- **ツールループと実行**: `geminiToolLoop`, `geminiToolExecution`, `geminiTools`, `toolResultAttachments`
- **Thinking・使用量の正規化**: `geminiThinking`, `geminiUsage`, `usage`
- **通信ヘルパー**: `geminiFetch`

SDK の呼び出し自体はホストから注入されます。ネイティブの File Search や事前検索 RAG は明示的なポリシーとして扱われ、固定およびユーザー拡張可能なツール呼び出し回数上限も共通化されています。

## ローカル LLM（Ollama / OpenAI 互換）(`./core`)

ローカルプロバイダーは共通のトランスポートおよびパーサーを利用します。

- `localLlmTransport` / `localLlmProvider`: HTTP フレーミングとリクエスト構築
- `localLlmStream` / `localLlmResponse`: SSE / NDJSON ストリーム解析とレスポンス組み立て
- `thinkTagParser`: ストリーム出力から `<think>...</think>` 思考ブロックを抽出
- `toolCallParser`: 構造化ツール呼び出しおよびインラインツール呼び出しの解析・復旧
- `openAiMessages` / `modelListing`: OpenAI 互換メッセージ整形とモデル一覧取得

OpenCode のルーティングやプロバイダー固有のツール実行はホストプラグイン側に残ります。

## チャットターン管理と永続化 (`./chat`)

`obsidian-llm-hub-common/chat` には会話状態と送信ターンを扱うフック・サービスが含まれます。

- **ストアと履歴**: `chatStore`, `chatHistory`, `chatId`, `chatFork`, `useChatHistories`, `useChatStreamSessions`
- **ターン実行**: `chatTurn`, `streamAccumulator`, `rateLimitRetry`, `confirmingToolExecutor`
- **コンポーザー補助**: `composerAutocomplete`, `fileMentions`, `attachmentFiles`, `commandVariables`, `contextSkills`, `noDiscoveryPrompt`, `localFileLink`

## 音声チャットと Speech Popup (`./chat`, `./core`)

音声関連機能は次の 3 層で共通化されています。

1. **音声入力ペースト送信 (`Composer.voiceSubmit`)**: 入力・ペーストされたテキストから指定の送信フレーズを検出し（`resolveVoiceSubmitText` / `resolveVoiceSubmitPaste`）、フレーズを除いた本文を自動送信します。
2. **回答の読み上げ (`MessageBubble.speech`, `ReadAloudChip`, `VaultToolControl.autoReadAloud`)**: 読み上げ速度スライダーおよび話し言葉向けの回答プロンプトを含みます。
3. **外部 speech-popup アプリとの会話 (`Composer.voiceConversation`, `VoiceConversationChip`, `speechPopup`)**: `core/nodeModule` 経由で外部ディクテーションアプリを起動し（動的ロードのためモバイルビルドには含まれません）、ペーストされた発話を送信、空ペーストまたはチャット ID 変更で会話を終了します。

ホストが渡すのは設定値（`voiceChatSettings`）、エラー通知方法、および現在の `chatId` だけです。
