# Ontology Guide (Rules, Diagrams & Testing)

Ontologies let you define business rules, eligibility criteria, or classification logic as structured data so the AI **never guesses the rules itself**. Instead, the [onto-ts](https://takeshy.github.io/onto-ts/#/) reasoning engine evaluates facts deterministically and tells the AI (and you) **why** a rule passed, failed, or needs more information.

## Why Use an Ontology with AI?

LLMs are great at extracting facts from natural language, but unreliable at applying multi-step conditional rules (thresholds, exceptions, date ranges, combinations). Splitting the work solves this:

```mermaid
flowchart LR
  User["User Question"] --> LLM["AI Model<br/>Extracts facts & asks follow-ups"]
  LLM -->|"describe_ontology / classify_with_ontology"| Engine["onto-ts Engine<br/>Deterministic 3-valued reasoning"]
  Engine -->|"entailed / refuted / unknown<br/>+ explanation + missing facts + citations"| LLM
  LLM --> Card["Chat Reply + Ontology Result Card"]
```

### 3-Valued Logic (`entailed` / `refuted` / `unknown`)

Unlike ordinary `if/else` code that treats missing fields as `false`, an ontology uses the **Open-World Assumption**:

| Status | Meaning | What the AI Does |
| --- | --- | --- |
| **Applies** (`entailed`) | The given facts mathematically satisfy the rule. | Reports the conclusion with the explanation and rule citations. |
| **Does not apply** (`refuted`) | The given facts contradict the rule (e.g. amount is below threshold). | Explains which condition was not met. |
| **Unknown** (`unknown`) | Not enough facts were provided to decide yet. | Reads the structured **missing facts** list and asks the user for the exact missing information. |

---

## 1. Selecting Ontologies in Knowledge

At the bottom of the chat composer, the **Knowledge** row lets you attach OKF bundles and standalone ontology files (`◇` diamond chips) to the current conversation.

![Knowledge selector popup showing OKF bundles and auto-discovered ontology files](../images/en/ontology-selector-menu.png)

- Click **`+`** to open the Knowledge selector:
  - **OKF**: Built-in or vault OKF bundles (bundles that include `ontology.md` show an `Ontology` badge).
  - **Ontologies**: Auto-discovered ontology files in your vault (any `.jsonld` file, files under an `Ontologies/` folder, files named `ontology` / `*.ontology`, or Markdown notes with `type: Ontology` frontmatter).
  - **Choose a vault file (`.md`, `.jsonld` or `.json`)**: Pick any file in the vault manually.
  - **Create an ontology**: Open the Ontology Workbench modal to write, validate, or ask AI to draft a new ontology.
- Click **`×`** on a chip to detach it from the conversation.
- Click the **chip name** itself (e.g. `Sample 01 Free Shipping`) to open the **Ontology Workbench** modal for visual inspection and local testing.

---

## 2. Format of an Ontology Note

A standalone ontology note (or an OKF bundle's `ontology.md`) is a normal Obsidian Markdown note with:

1. `type: Ontology` in YAML frontmatter (optional `title:` sets the chip display name).
2. One ```` ```jsonld ```` code block holding the OWL rules in JSON-LD 1.1.
3. Optionally, one ```` ```json ```` code block with a top-level `"individuals"` object (and optional `"expected"` map) for local test defaults.

````markdown
---
type: Ontology
title: Sample 01 Free Shipping
---

```jsonld
{
  "@context": { ... },
  "@graph": [ ... ]
}
```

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
````

> **Tip**: You do not have to hand-write JSON-LD. Use **Create new → Draft with AI** (or right-click an existing policy note and choose **Generate ontology**) to let the AI draft and validate it with `validate_ontology`.

---

## 3. Reading the Rule Diagram & Editing Comments

Clicking an ontology chip (or running **Validate ontology** from the file menu / command palette) opens the **Ontology Workbench** modal:

![Ontology Workbench showing validation status and the concept rule diagram](../images/en/ontology-diagram.png)

- **Validation status**: Shows `✓ Valid` along with any schema errors (with JSONPath locations) or lint warnings (such as uncited rules or unused properties).
- **Rule diagram (`OntologyGraph`)**: Draws every concept directly from the parsed `jsonld` block:
  - **Conditions (`equivalentTo`)**: Necessary and sufficient rules displayed as a readable condition tree (`≥`, `≤`, `<`, `>`, `=`, `all`, `some`, `not`, references to other concepts).
  - **Necessary conditions (`subClassOf`)** and **Exclusions (`disjointWith`)**.
  - When an ontology has more than 5 concepts, a dropdown lets you focus on one concept at a time; clicking a referenced concept jumps straight to it.
- **Edit comments (`rdfs:comment`)**: Click **Edit comments** below the diagram to add human-readable notes to the ontology itself and each named class. Comments appear right inside the diagram and are saved back into the `jsonld` block **without affecting inference**.

![Inline comment editor for the ontology and each named class](../images/en/ontology-comments.png)

---

## 4. Testing Rules Locally

Inside the **Test** section of the Ontology Workbench modal:

![Local ontology test runner showing expected vs. actual results](../images/en/ontology-test-result.png)

1. The **Test data (JSON)** editor loads the note's `json` test block automatically (if present), and lists available property names and types right above the editor.
2. Click **Run locally** to evaluate locally via `onto-ts` (no LLM call, no API cost, and **the existing note is not modified**).
3. If `"expected"` is included, a **comparison table** shows `✓` / `✗` for each `(individual, concept)` pair alongside the total pass count (e.g. `3 of 3 matched`).
4. Expand **Results and explanations** to inspect per-concept status badges (`Applies` / `Does not apply` / `Unknown`), human-readable explanations, **missing facts**, and **source citations**.
5. Click **Reset** at any time to restore the note's original test JSON.

---

## 5. Using Ontologies in Chat

Once one or more ontologies are selected in **Knowledge**, just ask a question in natural language:

1. The AI calls `describe_ontology` to inspect exact concept and property names.
2. The AI translates your question into a facts JSON and calls `classify_with_ontology`.
3. Under the assistant's message, an **Ontology Result Card** renders the deterministic judgment, expandable explanations, missing facts, source citations, and a button to open the ontology note.
4. When the AI drafts or edits an ontology via `validate_ontology`, the card shows validation errors/warnings, test results, and a **Preview draft** button that opens the Ontology Workbench so you can inspect the diagram and save it to your vault.

---

## 6. File Menu & Command Palette Shortcuts

Right-click any `.md`, `.jsonld`, or `.json` file (or open the Command Palette while viewing one) for four quick actions:

| Action | What it does |
| --- | --- |
| **Use ontology** | Validates the file and attaches it to the active chat's Knowledge row (opens the Workbench if invalid). |
| **Validate ontology** | Opens the Workbench modal showing validation, lint warnings, and the rule diagram. |
| **Test ontology** | Opens the Workbench modal with the local Test Runner expanded. |
| **Generate ontology** | Sends the active note's content to chat so the AI can draft an ontology from it. |
