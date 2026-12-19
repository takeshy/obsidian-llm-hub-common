# Chat UI, Styles & Markup Guard

Every piece of chat UI styled by the shared stylesheet is rendered by `obsidian-llm-hub-common`. Hosts supply state, callbacks, and localized text props, keeping their `ChatView` focused on Obsidian integration.

![LLM Hub chat view built with obsidian-llm-hub-common](../images/en/chat-ui.png)

*Example in **LLM Hub**: header action buttons (`SidebarWidthButton`, `SaveNoteButton`, `HeaderButton`), `Welcome` cards with a file-aware skill suggestion (`fileSkill`), `InputArea` / `Composer`, `VaultToolControl`, `ModelSelector`, `SearchSelector`, and `KnowledgeSelector` ontology chips.*

## Composing a Chat View

All components require `classPrefix` (matching the prefix passed to `buildChatStyles`).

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

### Layout & Mobile Collapse

`ChatLayout` and `InputArea` accept an optional `modifiers` array for host-driven state classes (e.g. mobile keyboard states). To support collapsible input on mobile:

- Pass `collapsed` to `InputArea`
- Pass `collapse={{ collapsed, onToggle, label }}` to `Composer`
- Render `<CollapsedInput classPrefix={p} label={expandLabel} onExpand={handleExpand} />` in `InputArea.footer` when collapsed

Because draft text and attachments live in the host, collapsing never clears user input.

### Message Display

- `MessageBubble`: Renders role, timestamp, copy button, optional read-aloud (`speech`) toggle, and optional conversation fork (`fork`) action.
- `MessageContent`: Renders collapsible `<details>` thinking blocks alongside the Markdown container `ref`.
- `UsageInfo`: Formats elapsed time, input/output/thinking token counts, and optional cost.
- `SourceBadges`, `ToolsUsed`, `ToolIndicator`, `SkillsUsed`, `Attachments`: Display RAG/web sources, tool executions (with optional workflow jump button), active skills, and clickable file attachments.

### Unified Search & Vault Controls

- `SearchSelector`: Combines web search checkbox and RAG index radio selection in a single menu. When a host sets `webSearch.combinable = false`, selecting web search automatically clears RAG (and vice versa), emitting the complete `SearchSelection` via `onChange`. Pass `ownerDocument={activeDocument}` so Obsidian popout windows handle outside-click and Escape properly.
- `VaultToolControl`: Composes vault access modes (`modes` ordered least-restricted first), MCP server toggles, write-approval controls (`writeApproval`), auto tool selection, auto read-aloud with speech rate slider, and `HistoryLimit`.

## Shared Styles (`./styles`)

`styles.css` in this package is the canonical Local LLM Hub chat stylesheet using `chat-ui-` as a placeholder prefix.

1. Keep your plugin-specific CSS and overrides in `styles.source.css` with a single marker:

```css
/* @chat-ui-styles */

/* Host-specific overrides below */
.llm-hub-custom-banner {
  padding: 8px;
}
```

2. Expand the stylesheet during esbuild using `chatStylesPlugin`:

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

3. Import the virtual module `import "chat-ui:styles";` in your plugin entry file. This adds both `styles.source.css` and the package's `styles.css` to esbuild's watch graph without emitting any runtime CSS import.

You can also invoke `buildChatStyles({ source, output, classPrefix })` directly from a build script. `styles.css` in the consumer remains the standard Obsidian release artifact.

## Markup Duplication Guard (`./check-markup`)

To ensure consumer plugins never drift by re-implementing shared chat markup, run `findSharedMarkup` in your test suite:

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

- `sharedStyledClasses()` returns the set of all class suffixes owned by `styles.css`.
- `findSharedMarkup` reports `{ file, line, className }` for every match in `.ts`/`.tsx` files not in `allow`.
- The allowlist should only shrink over time — pair it with a second test that fails when an allowlisted class no longer exists in your source.
