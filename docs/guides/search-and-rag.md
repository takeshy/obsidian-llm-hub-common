# Hybrid Retrieval & Web Search

`obsidian-llm-hub-common` provides pure-TypeScript hybrid BM25 + vector retrieval, normalized external web search (Tavily & Brave), and Google Search Grounding storage policies.

## Hybrid BM25 + Vector Retrieval (`./core`, `./settings`)

The `./core` entry exports `createSearchTokenizer`, `Bm25Index`, `ChunkBm25Index`, `reciprocalRankFusion`, `collectHybridCandidates`, `normalizeHybridSearchOptions`, and `DEFAULT_HYBRID_SEARCH`. These modules have **zero Obsidian or filesystem dependencies**.

### Architecture

```mermaid
flowchart LR
  Query["User Query"] --> Vec["Host Vector Search<br/>(cosine threshold applied)"]
  Query --> Lex["ChunkBm25Index.search()<br/>(BM25 k1=1.2, b=0.75)"]
  Vec --> RRF["collectHybridCandidates()<br/>(RRF k=60, 30/channel)"]
  Lex --> RRF
  RRF --> Out["Top-K HybridSearchCandidate[]<br/>(vector | bm25 | both)"]
```

### Usage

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

// Apply your cosine threshold only to vector candidates
const lexicalCandidates = bm25.search(query, hybridOptions.hybridCandidateK);
const merged = collectHybridCandidates(
  vectorCandidates,
  lexicalCandidates,
  topK,
  { ...DEFAULT_HYBRID_SEARCH, hybridSearch: true },
);
```

### Key Behaviors

- **Incremental updates**: `Bm25Index.update()` accepts `{ id, text, revision }` documents and only re-tokenizes added or modified revisions, removing deleted documents automatically.
- **Tokenization**: Query and document tokenization share NFKC normalization and lowercasing. Hyphenated and underscored identifiers are indexed both whole and split into parts. CJK runs use `Intl.Segmenter("ja", { granularity: "word" })` with a fallback to overlapping Unicode character bigrams when unavailable.
- **Compact versioned snapshots**: `ChunkBm25Index` validates persisted snapshots and reconciles them against current chunk text. Missing, malformed, obsolete, or differently tokenized snapshots rebuild automatically from text without re-embedding.
- **RRF scoring**: `reciprocalRankFusion` merges ranked lists using `k = 60` by default (30 candidates per channel). Raw cosine and BM25 scores are never mixed; returned scores are RRF ranking scores.
- **Settings UI**: `addHybridSearchSettings` in `./settings` provides the opt-in toggle and candidate-count slider in all 9 locales.

## External Web Search & Usage (`./core`, `./settings`)

- `createWebSearchSession` and `searchWeb` normalize **Tavily** and **Brave Search** responses for LLM function calling. Hosts own provider selection, API keys, transport, and function-call budgets.
- `generateWithWebReferences` retrieves search references prior to image generation without native grounding.
- `fetchTavilyUsage` fetches credit allowances on demand, while Brave quota windows are parsed passively from real search response headers.
- `addWebSearchUsageSetting` (`./settings`) renders a manual Tavily credits button or passive Brave remaining-requests row. Dispose the returned observer when the settings view unmounts. Snapshots are API-key-scoped and kept in memory only.

## Google Grounding & Chat Storage Policy (`./chat`, `./core`, `.`)

Hosts can opt into an irreversible per-conversation `autoSaveDisabledByGrounding` policy via `GroundingChatPolicies`:

```ts
import { GroundingChatPolicies, messageForPersistence } from "obsidian-llm-hub-common/chat";

const policies = new GroundingChatPolicies();
policies.restrict(chatId); // One-way: cannot be cleared by toggling search or switching providers

if (policies.canAutoSave(chatId)) {
  // Perform automatic history write
}

// Strip opaque grounding metadata on restricted manual exports
const safeMessage = messageForPersistence(message, policies.get(chatId));
```

- **Auto-save restriction**: Restricted conversations skip automatic history writes and display `<GroundingAutoSaveNotice />`.
- **Manual save**: Explicit saves write to `getManualChatSaveFolder()` (empty string = vault root). Restricted exports preserve the restriction flag for restoration while omitting Search Suggestions, search sources, raw grounding metadata, tool results, and provider continuation data.
- **Google Search Suggestions**: Extracted with SDK-neutral helpers in `./core` (`googleSearchSuggestions`) and rendered via `<GoogleSearchSuggestions />` in a sandboxed HTML container. Suggestions are runtime display data only and are never persisted to Markdown. Use `canRenderGoogleSearchSuggestions` to gate native grounding to UI paths that can display them.
