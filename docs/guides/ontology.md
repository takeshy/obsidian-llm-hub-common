# Ontology Guide

Ontologies let you save rules—such as shipping thresholds, discounts, or approval criteria—in a note so the AI **applies them consistently every time**.  
You don't need to learn any special syntax. **Describe your rules in plain language**, inspect them visually, and test or tweak them right in Obsidian.

## Three Possible Results

Every check returns one of three clear statuses:

| Status | Meaning |
| --- | --- |
| **Applies** | The given facts satisfy the rule |
| **Does not apply** | The given facts do not satisfy the rule |
| **Unknown** | More information is needed (the AI will ask you for the missing details) |

---

## 1. Create Rules in Plain Language

1. Below the chat input, click **Knowledge → `+` → Create an ontology**.
2. Click **Draft with AI** at the top of the dialog.
3. Describe your rules in everyday sentences and send.

The AI drafts the rules and boundary tests, then shows a validation card in chat.

![Natural-language prompt producing a validated ontology card with 3 matching boundary tests](../images/en/ontology-draft-chat.png)

### Ready-to-Use Prompt Examples

- **Free Shipping**
  > Orders of ¥5,000 or more qualify for free shipping. Create the ontology and include tests for ¥4,999, ¥5,000, and a missing total. The expected results are “Does not apply”, “Applies”, and “Unknown”, in that order.
- **Purchase Approval**
  > A purchase request under ¥30,000 that is within budget qualifies for fast-track approval. Include tests for over-limit, unconfirmed budget, and qualifying requests.
- **Member Discount**
  > A buyer with an active membership and at least 5 purchases is a Preferred Member. An order totaling ¥3,000 or more placed by a Preferred Member qualifies for the Member Discount. Include boundary tests and a case with a missing purchase count.

### Review the Diagram and Save

Click **Review and save** on the validation card above the reply (scroll up if the reply is long).

![Review and save dialog showing the concept diagram, file path input, and Save and use in chat button](../images/en/ontology-review-save.png)

1. Check **Concepts and relationships** to make sure the conditions (e.g. `Order total (JPY) ≥ 5000`) match your intent.
2. Enter a save path (e.g. `Knowledge/Free Shipping.md`) and click **Save and use in chat**.

> **Already have a policy note or OKF bundle?**
> - **From an existing note**: Right-click the note in the File explorer on the left → **Generate an ontology from this note**, review the message in the chat box, and send.
> - **From an OKF bundle**: Select the bundle under **Knowledge → `+` → OKF**, enable `okf-ontology`, and ask the AI to create rules with sources. Save the result as `ontology.md` in the same folder to show source citations during chat.

---

## 2. Use Ontologies in Chat

Select one or more ontologies from **Knowledge → `+`** below the chat input.  
Ontologies placed in your configured **Knowledge folder** (default `Knowledge`) appear automatically.

![Knowledge selector popup showing OKF bundles and auto-discovered ontology files](../images/en/ontology-selector-menu.png)

Once selected, just ask a question naturally. A result card appears above the assistant's reply:

![Chat classification card showing Unknown status, Missing facts, and source citation](../images/en/ontology-chat-classify.png)

- Expand the status (**Applies / Does not apply / Unknown**) on the card to view the explanation, **Missing facts**, and sources.
- When required details are missing, the AI doesn't guess—it asks for the exact missing item and re-checks as soon as you reply.

---

## 3. Test and Adjust Rules from the Diagram

Click an ontology name below the chat input—or right-click the file and choose **Test ontology**—to open **Diagram** alongside the test results.  
Tests run completely locally on your device with no AI or API calls.

![Example comparison of expected and actual results](../images/en/ontology-test-result.png)

### View the whole ontology and export a Canvas

1. Open **Overview**, or right-click a file and choose **Show ontology overview**.
2. Arrows point to referenced concepts. Dashed arrows indicate required conditions. Choose **Fit to view** for a large diagram. Select a card to inspect its rules in **Diagram** and choose **← Back** to return.
3. Choose a test result to color the relevant concepts and see the individuals and values involved. Choose **No colors** to export just the rules.
4. **Export to Canvas** saves a new `.canvas` beside the source file and opens it in a new tab. A selected result includes its individuals and values. Existing files are preserved by adding a number to the filename. You can rearrange the exported snapshot without changing the rules.

### Try Changing a Condition

1. Click a condition in **Diagram** (e.g. `≥ 5000`), change it to `4000`, and click **Apply**.
2. Saved expectations stay fixed while the results update, marking any changed rows with `✗`.
3. Click any row to read the explanation. On an **Unknown** row with a question box, enter a value and click **Try value** to preview the outcome without changing your test data.

### Try the form without editing the note

![Try form tab showing live input fields, immediate verdict, and Add as test button](../images/en/ontology-try-form.png)

1. Open **Try form** and choose a subject. Enter the facts you know. The result and reasoning update as you type. Use **Add row** for repeated items and confirm a complete list only when all items are present.
2. **Undo** and **Redo** include changes to rows. On a saved note, **Save answers locally** stores one set of answers per note and subject on this device. Use **Restore answers** or **Delete saved answers** when you return. Accounting shares this form and can restore the same answers in the same vault.
3. **Add as test** appends the facts and proposed expectations to the test editor. Check the expected results before saving the Markdown note. For a standalone JSON-LD file, use **Copy test JSON**. **Copy decision report as Markdown** includes the selected subject's inputs, reasoning and available sources.

For mixed expenses in `jp-tax-okf`, enter `50.25` for 50.25% in **Try form**. The JSON test stores `5025` in basis points. Correct any input errors before saving, copying or adding tests. Restoring an invalid snapshot leaves the current answers intact. The report lists rules outside the selected period separately.

Each new decision table test checks the final status and outcome as well as each row. A priority change can now fail a test even when all rows still match. The JSON editor shows `expectedDecisions`. In Markdown, keep the `decision-expected` block directly after its test. Existing tests without this block continue to check their original expectations.

### Add or Edit Test Cases

![Test cases card editor with per-individual inputs and verdicts](../images/en/ontology-cases.png)

- On the **Test cases** tab, use **Duplicate** and **Edit** on any card to adjust inputs and expected results without editing raw JSON.
- Click **＋ Add boundary tests** to generate cases just below, at, and just above numeric or date limits (e.g. 3,999, 4,000, and 4,001 for a 4,000 limit).
- Select a condition and click **Add combination tests** to check up to 24 combinations. The editor skips duplicates. The proposed expectations reflect the current rules, so check them against your policy before saving.
- Expand **Untested items** to find gaps. **Condition coverage** tracks whether each condition has been true and false. **MC/DC** checks whether changing one condition alone can change the result.
- In a Markdown note with a `decision-table` block, check the final outcome and selected rows. A row can match and still lose to a higher-priority row. Missing facts can leave the decision pending.
- Click **Reset to defaults** to restore the saved test cases, or simply close the dialog without saving to discard experiments.

### Add Notes to the Diagram

Click **Edit comments** below the diagram to add plain-language notes to the whole ontology or any concept (comments are for readability only and never change results).

![Inline comment editor for the ontology and each named class](../images/en/ontology-comments.png)

---

## 4. Review Changes and Overwrite an Existing File

Whether you ask the AI to update a rule or tweak it manually in the diagram, you can review the exact diff before saving.

1. Select the ontology in **Knowledge**, ask *"Change the free shipping threshold from ¥5,000 to ¥3,000 and re-test"*, and click **Review and save** on the validation card (or click **Review changes** after editing in the diagram).
2. Under **Save to**, choose the existing file you want to update, then click **Review changes**.
3. The review runs the original saved tests against both versions. Check for regressions, changes to the final decision or its sources, and tests that could no longer run.
4. Compare the removed (`−`) and added (`+`) lines, and click **Overwrite file** when ready.

![Diff review screen comparing before and after lines before overwriting](../images/en/ontology-diff.png)

*(If the file was modified elsewhere while you were reviewing, the plugin cancels the save so nothing is accidentally overwritten.)*

---

## 5. Right-Click & Command Palette Shortcuts

Even when the chat sidebar is closed, these actions are available from the File explorer right-click menu, an ontology note's editor right-click menu, or the Command Palette (search “ontology”).

| Action | What it does |
| --- | --- |
| **Use this ontology in chat** | Adds the ontology to the active chat's Knowledge row |
| **Validate ontology** | Checks for errors and opens the diagram |
| **Test ontology** | Opens the diagram and runs all tests locally |
| **Show ontology overview** | Shows all concepts and their rule dependencies and offers Canvas export |
| **Generate an ontology from this note** | Copies the note into the chat input so you can draft rules from it |

---

## FAQ

- **Why did it say "Unknown" instead of "Does not apply"?**  
  If a rule requires *total ≥ ¥3,000 and at least 5 purchases*, and you only mention the total, the purchase count is unknown—so it reports **Unknown** instead of assuming 0.
- **How do I tweak a rule later?**  
  Ask in chat (e.g. *"Change ¥5,000 to ¥3,000"*) or edit the condition directly in the diagram, then use **Review changes → Overwrite file**.
- **Can I use multiple ontologies at once?**  
  Yes—select multiple chips under **Knowledge**, and the AI will check the relevant rules for each question.
