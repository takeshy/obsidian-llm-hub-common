# Skills, OKF & Ontologies

`obsidian-llm-hub-common/skills` manages vault/built-in/external skills, OKF (Obsidian Knowledge Framework) bundles, and `onto-ts`-powered ontology reasoning tools.

## Skill Management

- **Parsing & Loading**: `skillMd`, `skillsLoader`, `builtinSkills`, `externalSkills`, `runtimeSkills`, `agentPlugins`
- **File-Aware Suggestions**: `fileSkills` detects skills matching the currently active editor file (e.g., surfaced on the `Welcome` card via `WelcomeProps.fileSkill`) without enabling them automatically.
- **Tool Access & Selection**: `skillSelection`, `skillTools`, `pathAccess`

## OKF Bundles & Ontology Tools

Standalone ontology notes and an OKF bundle's `ontology.md` use `type: Ontology` frontmatter. The interactive ontology dialog (`OntologyContext`, `KnowledgeSelector` in `./modals`) renders the rules directly from the `jsonld` block evaluated by [onto-ts](https://takeshy.github.io/onto-ts/#/).

### Test Defaults Block

The first `json` block with a top-level `individuals` object supplies editable local test defaults:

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

- **Edit comments** stores one optional `rdfs:comment` on the ontology and each named class (displayed in the diagram; no effect on inference).
- Running tests inside the Knowledge dialog evaluates expectations locally without modifying the note.
- Standalone JSON-LD files can also be selected directly.

### The Three Ontology Tools

`obsidian-llm-hub-common/skills` exports `ONTOLOGY_TOOLS` containing:

| Tool Name | Purpose |
| --- | --- |
| `describe_ontology` | Lists concepts and properties (with types and labels) for an `ontologyId` or `bundleId` so the model can construct accurate facts. |
| `classify_with_ontology` | Evaluates facts against the ontology and returns `entailed` / `refuted` / `unknown` per individual and concept, with explanations, cited bundle sources, and `missingFacts` for unknown outcomes. |
| `validate_ontology` | Validates a compact `onto-schema/1` draft or JSON-LD (reporting JSONPath issues and lint warnings) and returns a ready-to-save Markdown document containing OWL in a `jsonld` block. |

### Wiring Ontology Tools in a Host

```ts
import {
  ONTOLOGY_TOOLS,
  isOntologyToolName,
  executeOntologyTool,
  createOkfOntologyToolContext,
  buildOkfSystemPrompt,
} from "obsidian-llm-hub-common/skills";

// 1. Register ONTOLOGY_TOOLS alongside read_okf_document
const tools = [...vaultTools, readOkfDocumentTool, ...ONTOLOGY_TOOLS];

// 2. Tell the model to use ontology tools in the system prompt
const systemPrompt = buildOkfSystemPrompt(activeBundles, { ontologyTools: true });

// 3. Dispatch ontology tool calls
if (isOntologyToolName(toolName)) {
  const ctx = createOkfOntologyToolContext(app, okfRoot, activeBundleIds);
  const result = await executeOntologyTool(toolName, args, ctx);
}
```

- Compiled `onto-ts` schemas are cached in memory by document content (up to 8 entries) for fast repeated tool calls.
- The built-in `okf-ontology` skill compiles an OKF bundle into an ontology using `read_okf_document`, `validate_ontology`, and `create_note`.
- Keep `onto-ts` in `bundleDependencies` and pin updates with `npm install --save-exact onto-ts@<version>` so consumer archives include the runtime and its license.
