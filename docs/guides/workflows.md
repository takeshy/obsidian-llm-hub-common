# Workflows & Modals

`obsidian-llm-hub-common/workflow` and `obsidian-llm-hub-common/modals` provide a complete YAML-based workflow engine, Mermaid visualization, event triggers, and Obsidian UI modals.

## Supported Node Types (`WORKFLOW_NODE_TYPES`)

The engine defines 27 node types across control flow, AI, vault notes, files, and integrations.

| Category | Node Types |
| --- | --- |
| Variables & Data | `variable`, `set`, `json` |
| Control Flow | `if`, `decision`, `ontology`, `while`, `sleep`, `workflow` |
| AI & RAG | `command`, `rag-sync` |
| Vault Notes | `note`, `note-read`, `note-search`, `note-list`, `folder-list`, `open` |
| Files & Prompts | `dialog`, `prompt-file`, `prompt-selection`, `file-explorer`, `file-save` |
| Integrations | `http`, `mcp`, `obsidian-command`, `script`, `shell` |

Use `isWorkflowNodeType(value)` to validate node types and `workflowToMermaid(workflow)` to render a workflow graph as Mermaid syntax.

## Local rules with `ontology`

Save [Seats.md](../examples/Seats.md) at `Knowledge/Seats.md` in the vault and open [SeatCheck.md](../examples/SeatCheck.md) in the workflow panel. The example prompts for a seat count. Two seats lead to the available branch, zero to full and an omitted count to a follow-up question. All reasoning runs locally, independently of chat settings.

```yaml
- id: check
  type: ontology
  path: Knowledge/Seats.md
  individual: event
  concepts: HasSeats
  facts:
    individuals:
      event: {types: [Event], values: {seatsLeft: 2}}
  saveTo: verdict
  branches: {entailed: available, refuted: full, unknown: ask}
```

Use a vault-relative Markdown ontology, JSON-LD, or JSON schema within the permitted folders. A workflow can supply a facts object or a JSON variable such as `facts: "{{input}}"`. In JSON templates, leave placeholders unquoted for numbers, booleans and objects. Quoted placeholders always become strings, including inside a YAML object. Inside a quoted string, substitutions are escaped automatically. An unquoted variable must hold one complete JSON value and may be wrapped in a ```` ```json ```` fence, as LLM answers often are. Placeholder names support letters, digits, underscores and `.field` or `[index]` paths. Any other `{{...}}` left in the facts stops execution instead of being judged as text. Supply related individuals by ID and mark a relation `closed` only when all links are known. The node ignores test examples in the rules note. Invalid input or inconsistent facts stop execution.

The execution log and history record the facts that were judged, also on errors. History is stored as plain text unless workflow history encryption is enabled. Without that setting, a run that decrypts a file, itself or in a sub-workflow, is not saved, and a notice asks you to turn on **Encrypt workflow execution logs**.

Use `{{verdict.status}}`, `{{verdict.explanation}}`, `{{verdict.missing}}`, `{{verdict.citations}}` and `{{verdict.concepts[0].status}}` downstream. When available, `{{verdict.nextQuestion.question}}` suggests what to ask. A decision table also returns `{{verdict.decision.status}}` and `{{verdict.decision.outcome}}`. Omit `branches` to save the result and continue via `next`. Otherwise specify every route, using `end` to finish.

For multiple candidates, set `concepts: [AskPeers, ShowAnswers]` and `branches: {AskPeers: ask, ShowAnswers: show, unknown: clarify, refuted: end, ambiguous: review}`. Only a unique match selects an action. Use `{{verdict.route}}` for routing. The overall status is entailed if any candidate matches, even when several do. With no matches the route is unknown if any candidate is unresolved, otherwise refuted.

## Implementing `WorkflowHost`

A host plugin registers a `WorkflowHost` implementation so the shared executor and `WorkflowPanel` can query host capabilities without coupling to a specific plugin class:

```ts
import type { WorkflowHost } from "obsidian-llm-hub-common/workflow";

const host: WorkflowHost = {
  getModelOptions: () => modelOptions,
  getRagSettingNames: () => ragNames,
  getMcpServerNames: () => mcpNames,
  getCurrentModel: () => settings.model,
  getLastWorkflowModel: () => settings.lastWorkflowModel,
  setLastWorkflowModel: (model) => { settings.lastWorkflowModel = model; },
  getWorkflowSpecification: () => buildSpec(),
  getWorkspaceFolder: () => settings.workspaceFolder,
  getSkillsFolder: () => settings.skillsFolder,
  notifySkillsChanged: () => reloadSkills(),
  getHistoryEncryption: () => encryptionConfig,
  getPluginVersion: () => manifest.version,
  getWorkflowHotkeys: () => settings.hotkeys,
  setWorkflowHotkeys: (paths) => { settings.hotkeys = paths; },
  getWorkflowEventTriggers: () => settings.triggers,
  setWorkflowEventTriggers: (triggers) => { settings.triggers = triggers; },
  runWorkflowFromHotkey: (path) => runWorkflow(path),
  getLastSelectedWorkflow: () => settings.lastWorkflow,
  // ...additional host callbacks
};
```

### TypeScript Module Augmentation

For host-only context fields, per-step metadata, or callbacks (such as displaying MCP Apps), augment the empty extension interfaces:

```ts
declare module "obsidian-llm-hub-common/workflow" {
  interface WorkflowHostCallbacks {
    showMcpApp?: (mcpApp: McpAppInfo) => Promise<void>;
  }
}
```

### Optional Jev Workflow Controls

A host that supports Jev can implement `WorkflowHost.getRagSearchOptions(name?)`, returning `{ jevEnabled, searchUntilFound }` (omitted `name` = currently selected index).

- Command nodes display **Search until an answer is found** only when `jevEnabled` is true for the selected index.
- Toggling the checkbox stores `ragSearchUntilFound: "true"` or `"false"` in the node properties; omitting it falls back to the host's saved per-index preference.
- Hosts without this hook keep their existing UI unchanged.

## Shared Modals & Panels (`./modals`)

`obsidian-llm-hub-common/modals` exports Obsidian `Modal` subclasses and Preact views (kept separate from `.` so the main entry stays free of Obsidian runtime imports):

- **Workflow UI**: `WorkflowPanel`, `WorkflowExecutionModal`, `WorkflowGenerationModal`, `WorkflowPreviewModal`, `WorkflowSelectorModal`, `AIWorkflowModal`, `NodeEditorModal`, `EventTriggerModal`
- **History & Diffs**: `HistoryModal`, `ExecutionHistorySelectModal`, `EditHistoryModal`, `EditConfirmationModal`, `DiffRenderer`, `lineDiff`
- **User Prompts**: `DialogPromptModal`, `ValuePromptModal`, `SelectionPromptModal`, `FilePromptModal`, `ConfirmModal`, `SlashCommandModal`, `passwordPrompt`
- **Previews & Apps**: `HTMLPreviewModal`, `McpAppModal`, `McpAppRenderer`, `MessageBubbleView`
- **Ontology & Knowledge UI**: `OntologyContext`, `KnowledgeSelector`, `registerOntologyCommands`, `useOntologyChat`
