# Ontology Guide (Drafting in Plain Language, Diagrams & Testing)

Ontologies let you define business rules, eligibility criteria, or classification logic as structured data so the AI **never guesses the rules itself**. Instead, the [onto-ts](https://takeshy.github.io/onto-ts/#/) reasoning engine evaluates facts deterministically and returns the verdict, explanation, source citations, and missing facts.  
You do **not** need to write JSON-LD or OWL by hand — **describe your rules in plain language**, and the AI drafts, validates, and tests the ontology note for you.

## Why Use an Ontology with AI?

LLMs excel at extracting facts from natural language, but are unreliable at consistently applying multi-step conditional rules (thresholds, date ranges, exceptions). Splitting the work keeps every verdict consistent:

```mermaid
flowchart LR
  User["User Question"] --> LLM["AI Model<br/>Extracts facts & asks follow-ups"]
  LLM -->|"describe_ontology / classify_with_ontology"| Engine["onto-ts Engine<br/>Deterministic 3-valued reasoning"]
  Engine -->|"Applies / Does not apply / Unknown<br/>+ explanation + missing facts + citations"| LLM
  LLM --> Card["Chat Reply + Classification Card"]
```

### 3-Valued Logic (`Applies` / `Does not apply` / `Unknown`)

Unlike ordinary `if/else` code that treats missing fields as `false`, an ontology uses the **Open-World Assumption**:

| Status | Meaning | What the AI Does |
| --- | --- | --- |
| **Applies** (`entailed`) | The given facts mathematically satisfy the rule. | Reports the conclusion with the explanation and rule citations. |
| **Does not apply** (`refuted`) | The given facts contradict the rule (e.g. amount is below threshold). | Explains which condition was not met. |
| **Unknown** (`unknown`) | Not enough facts were provided to decide yet. | Reads the structured **Missing facts** list and asks the user for the exact missing information. |

---

## 1. Create an Ontology in Plain Language (Easiest Way to Start)

You don't need to know JSON-LD syntax. Draft directly in chat using everyday sentences.

### Step 1: Open "Draft with AI"

1. Below the chat composer, click **Knowledge → `+` → Create an ontology**.
2. Click **Draft with AI** at the top of the modal. This automatically enables the built-in `ontology` skill and pre-fills a drafting prompt.

### Step 2: Describe Your Rules in Chat

Send your rules and boundary test cases in plain language. The AI drafts the ontology, runs `validate_ontology` with your tests, and displays a **Validation Card** right in chat.

![Natural-language prompt producing a validated ontology card with 3 matching boundary tests](../images/en/ontology-draft-chat.png)

#### Ready-to-Use Prompt Examples

- **Simple threshold (Free Shipping)**
  > Orders of ¥5,000 or more qualify for free shipping. Create the ontology and include tests for ¥4,999, ¥5,000, and a missing total. The expected results are “Does not apply”, “Applies”, and “Unknown”, in that order.
- **Multiple conditions (Purchase Approval)**
  > A purchase request under ¥30,000 that is within budget (`within_budget = true`) qualifies for fast-track approval. Include tests for over-limit, unconfirmed budget, and qualifying requests.
- **Relationships across concepts (Member Discount)**
  > A buyer with an active membership and at least 5 purchases is a Preferred Member. An order totaling ¥3,000 or more placed by a Preferred Member qualifies for the Member Discount. Include boundary tests and a case with a missing purchase count.

### Step 3: Review the Diagram and Save to Your Vault

Click **Review and save** on the validation card above the reply. Scroll up if the reply is long.

![Review and save dialog showing the concept diagram, file path input, and Save and use in chat button](../images/en/ontology-review-save.png)

1. Check **Concepts and relationships** to verify that the parsed condition (e.g. `Order total (JPY) ≥ 5000`) matches your intent.
2. Optionally click **Edit comments** to add human-readable notes.
3. Enter a **New note path (`.md`)** (e.g. `Knowledge/Free Shipping.md`) and click **Save and use in chat** to save the note and attach it to the current chat in one step.

---

## 2. Generate from an Existing Note or OKF Bundle

If you already have policy or handbook notes in your vault, you don't need to retype them:

- **From an existing Markdown note** — Right-click the note in the File explorer on the left and choose **Generate an ontology from this note**. Review the instructions and note text in the chat input, edit as needed, then send the message.
- **From an OKF bundle (with source citations)**: Select the bundle under **Knowledge → `+` → OKF**, enable the `okf-ontology` skill, and ask the AI to compile rules from the bundle's documents with citations. Save the validated note as `ontology.md` next to the bundle's `index.md` so classification cards cite the original policy documents.

---

## 3. Selecting Ontologies in Knowledge

Attach saved ontologies or OKF bundles to any conversation from the **Knowledge** row below the composer (you can select multiple at once).

![Knowledge selector popup showing OKF bundles and auto-discovered ontology files](../images/en/ontology-selector-menu.png)

- Click **`+`** to open the Knowledge selector:
  - **All / OKF / Ontologies**: Filter by type or search by keyword.
  - **OKF**: Built-in or vault OKF bundles (bundles that include `ontology.md` show an `Ontology` badge).
  - **Ontologies**: Ontology files under the shared **Knowledge folder** (default `Knowledge`), including subfolders (`.jsonld` files, files under `Ontologies/`, files named `ontology` / `*.ontology`, or Markdown notes with `type: Ontology` frontmatter). The list is available even when OKF is off.
  - **Choose a vault file (`.md`, `.jsonld` or `.json`)**: Pick any file in the vault manually.
  - **Create an ontology**: Open the Ontology Workbench modal to write or draft a new ontology.
- Click **`×`** on a chip to remove it from the chat.
- Click the **chip name** itself (e.g. `Sample 01 Free Shipping`) to open the **Ontology Workbench** modal.

---

## 4. Asking Questions in Chat (Classification Cards & Missing Facts)

With one or more ontologies active in **Knowledge**, just ask a question naturally:

![Chat classification card showing Unknown status, Missing facts, and source citation](../images/en/ontology-chat-classify.png)

1. The AI calls `describe_ontology` to inspect exact concept and property names.
2. It translates your question into a facts JSON and calls `classify_with_ontology`.
3. In the **Classification Card** above the reply, expand the status (`Applies` / `Does not apply` / `Unknown`) to see the explanation and any missing facts or sources. For a selected standalone note, the card also shows **Open ontology**.
4. When a required fact is missing (as above), the AI does not guess — it reports **Unknown** and asks for the exact missing detail (purchase count). Once you reply with the missing value, it re-runs the engine and returns **Applies** or **Does not apply**.

---

## 5. Reading the Rule Diagram & Editing Comments

Clicking an ontology chip (or running **Validate ontology** from the file menu / command palette) opens the **Ontology Workbench** modal:

![Ontology Workbench showing validation status and the concept rule diagram](../images/en/ontology-diagram.png)

- **Validation status**: Shows `✓ Valid ontology` along with any schema errors (with JSONPath locations) or lint warnings (such as uncited rules or unused properties).
- **Concepts and relationships (`OntologyGraph`)**: Draws every concept directly from the parsed `jsonld` block:
  - **Conditions (`equivalentTo`)**: Necessary and sufficient rules displayed as a readable tree (`≥`, `≤`, `<`, `>`, `=`, `Every value`, `Some value`, `Not`, references to other concepts).
  - **Required (`subClassOf`)** and **Disjoint with (`disjointWith`)** relations.
  - When an ontology has more than 5 concepts, a dropdown lets you focus on one concept at a time; clicking a referenced concept jumps straight to it.
- **Edit comments (`rdfs:comment`)**: Click **Edit comments** below the diagram to add human-readable notes to the **Whole ontology** and each named class. Comments appear right inside the diagram and are saved back into the `jsonld` block **without affecting inference**.

![Inline comment editor for the ontology and each named class](../images/en/ontology-comments.png)

---

## 6. Testing rules in the diagram

Right-click an ontology note and select **Test ontology** to open **Diagram** alongside the results. All test cases in the note run on your device without AI or API calls.

### Try a different free shipping threshold

1. In the example from section 1, an order of 4,999 does not qualify, 5,000 qualifies and a missing total is unknown. All three results match their expectations.
2. Click `≥ 5000` in **Diagram**, change it to `4000` and choose **Apply**. The expected results stay fixed. Only the order of 4,999 changes to **Applies**, so its row now shows ✗.
3. Select a result to see the explanation and any sources. If an **Unknown** result shows a question, enter a total and click **Try value**. This leaves the test data unchanged.

![Example comparison of expected and actual results](../images/en/ontology-test-result.png)

### Add test cases

![Test cases card editor with per-individual inputs and verdicts](../images/en/ontology-cases.png)

- In **Test cases**, select **Duplicate** and then **Edit** on a card to change the inputs and expected results. **JSON** accepts a single test object or an array of cases.
- **＋ Add boundary tests** generates cases just below, at and just above a number or date boundary. A threshold of 4,000 gives 3,999, 4,000 and 4,001. The current rules supply the proposed expectations. Check them against the requirements before saving.
- **Rule coverage** and **Concept coverage** show how much your assertions exercise. Expand **Untested items** to see what remains.

**Reset to defaults** restores the test data and keeps your rule edits. Select **Review changes** → **Overwrite file** to save. If you edited only the test JSON, click **Edit rules and tests** first. Close without saving to discard your experiments.

---

## 7. Format of an Ontology Note (Reference)

Notes generated by AI are plain Obsidian Markdown files with three parts:

1. `type: Ontology` in YAML frontmatter (optional `title:` sets the chip display name).
2. One ```` ```jsonld ```` code block holding the OWL rules in JSON-LD 1.1.
3. Optionally, one ```` ```json ```` code block per test case with a top-level `"individuals"` object and an optional `"expected"` map. Each block is independent. An ID reused in another block refers to a different individual.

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
    "below": { "values": { "total": 4999 } },
    "exact": { "values": { "total": 5000 } },
    "unspecified": {}
  },
  "expected": {
    "below": { "FreeShipping": "refuted" },
    "exact": { "FreeShipping": "entailed" },
    "unspecified": { "FreeShipping": "unknown" }
  }
}
```
````

---

## 8. File Menu & Command Palette Shortcuts

These four actions are available even when the chat sidebar is closed.

- **File explorer** — Right-click a `.md`, `.jsonld`, or `.json` file in the list on the left. Use this menu to start from an ordinary note.
- **Markdown editor** — Right-click in the note body. The four actions appear only in notes with `type: Ontology` in frontmatter or a valid ontology definition in a code block.
- **Command Palette** — Open the file and search for “ontology”.

| Action | What it does |
| --- | --- |
| **Use this ontology in chat** | Validates the file and attaches it to the active chat's Knowledge row (opens the Workbench if invalid). |
| **Validate ontology** | Opens the Workbench modal showing validation, lint warnings, and the concept diagram. |
| **Test ontology** | Opens the diagram and runs every test case in the note. |
| **Generate an ontology from this note** | Fills the chat input with the note and instructions for you to review before sending. |

## 9. Review and overwrite an existing ontology

1. Select the ontology under **Knowledge** and ask “Change the free shipping threshold from ¥5,000 to ¥3,000 and re-test.”
2. Click **Review and save** on the validation card. Under **Save to**, switch from **New note** to the file you want to update. Check the path if several files are selected.
3. Click **Review changes**. Compare the removed (−) and added (+) lines and check the results of the tests that will be saved. Choose **Back to editing** to revise the draft.
4. Click **Overwrite file** to apply the reviewed changes. If the file changes during review, the plugin stops the save. Reopen it to compare against the latest version.

![Diff review screen comparing before and after lines before overwriting](../images/en/ontology-diff.png)

To edit manually, click the note name in **Knowledge** or choose **Validate ontology**, then click **Edit rules and tests** and continue from step 3. Markdown properties and surrounding text are preserved. Leave test data blank to keep the existing tests. Files ending in `.jsonld` or `.json` store rules only.

---

## FAQ

- **Why did it return "Unknown" instead of "Does not apply"?**  
  Suppose a rule requires `total >= 3000` **and** `purchases >= 5`. If you only provide `total = 4500`, the buyer might actually have 10 purchases. Under the Open-World Assumption, missing data is never assumed to be `0` or `false` — the engine returns **Unknown** and lists the exact missing fact so the AI can ask for it.
- **How do I update a rule later?**  
  Follow section 9 to review the changes and confirm the overwrite. For annotations alone, use **Edit comments** in the Workbench.
- **Can I select multiple ontologies at the same time?**  
  Yes — select multiple chips in the **Knowledge** row, and the AI will consult the relevant ontology for each question.
