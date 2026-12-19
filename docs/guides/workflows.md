# Workflows & Modals

`obsidian-llm-hub-common/workflow` and `obsidian-llm-hub-common/modals` provide a complete YAML-based workflow engine, Mermaid visualization, event triggers, and Obsidian UI modals.

## Supported Node Types (`WORKFLOW_NODE_TYPES`)

The engine defines 26 node types across control flow, AI, vault notes, files, and integrations:

| Category | Node Types |
| --- | --- |
| Variables & Data | `variable`, `set`, `json` |
| Control Flow | `if`, `decision`, `while`, `sleep`, `workflow` |
| AI & RAG | `command`, `rag-sync` |
| Vault Notes | `note`, `note-read`, `note-search`, `note-list`, `folder-list`, `open` |
| Files & Prompts | `dialog`, `prompt-file`, `prompt-selection`, `file-explorer`, `file-save` |
| Integrations | `http`, `mcp`, `obsidian-command`, `script`, `shell` |

Use `isWorkflowNodeType(value)` to validate node types and `workflowToMermaid(workflow)` to render a workflow graph as Mermaid syntax.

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
