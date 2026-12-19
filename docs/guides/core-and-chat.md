# Core Runners, Providers & Voice

The `./core` and `./chat` entry points encapsulate provider streaming, tool-call loops, chat-turn lifecycles, and voice chat so hosts only inject SDK clients and provider routing.

## Gemini Runners (`./core`)

`obsidian-llm-hub-common/core` owns:

- **Interactions & GenerateContent runners**: `geminiInteractionsRunner`, `geminiGenerationRunner`, `geminiChatRunners`, `geminiGenerationClient`, `geminiInteractionStream`, `geminiInteractions`
- **Tool loops & execution**: `geminiToolLoop`, `geminiToolExecution`, `geminiTools`, `toolResultAttachments`
- **Thinking & usage normalization**: `geminiThinking`, `geminiUsage`, `usage`
- **Fetch & transport helpers**: `geminiFetch`

SDK calls are injected by the host. Native File Search and pre-retrieved RAG are modeled as explicit policies, alongside fixed and user-extendable tool call limits.

## Local LLM (Ollama & OpenAI-Compatible) (`./core`)

Local providers share a single transport and parsing pipeline:

- `localLlmTransport` & `localLlmProvider`: HTTP framing and request construction
- `localLlmStream` & `localLlmResponse`: SSE/NDJSON stream decoding and response assembly
- `thinkTagParser`: Extracts `<think>...</think>` reasoning blocks from streamed text
- `toolCallParser`: Parses structured and inline tool calls, including recovery for malformed inline tool calls
- `openAiMessages` & `modelListing`: OpenAI-compatible message formatting and model discovery

OpenCode routing and provider-specific tool execution stay in the host plugin.

## Chat Turn Lifecycle & Persistence (`./chat`)

`obsidian-llm-hub-common/chat` provides reusable hooks and services for managing conversations:

- **Store & History**: `chatStore`, `chatHistory`, `chatId`, `chatFork`, `useChatHistories`, `useChatStreamSessions`
- **Turn Execution**: `chatTurn`, `streamAccumulator`, `rateLimitRetry`, `confirmingToolExecutor`
- **Composer Helpers**: `composerAutocomplete`, `fileMentions`, `attachmentFiles`, `commandVariables`, `contextSkills`, `noDiscoveryPrompt`, `localFileLink`

## Voice Chat & Speech Popup (`./chat`, `./core`)

Voice features live in the shared library across three layers:

1. **Dictated-paste submission (`Composer.voiceSubmit`)**: Detects a configured command phrase in typed or pasted text (`resolveVoiceSubmitText`, `resolveVoiceSubmitPaste`) and submits the cleaned message automatically.
2. **Reading answers aloud (`MessageBubble.speech`, `ReadAloudChip`, `VaultToolControl.autoReadAloud`)**: Includes speech-rate controls and the spoken-shaped answer prompt.
3. **External speech-popup conversation (`Composer.voiceConversation`, `VoiceConversationChip`, `speechPopup`)**: Opens an external dictation app via `core/nodeModule` (loaded dynamically so mobile builds never bundle Node.js built-ins), submits pasted utterances, and ends the session on an empty paste or chat ID change.

Hosts supply only the persisted voice settings (`voiceChatSettings`), an error notification callback, and the current `chatId`.
