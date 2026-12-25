/**
 * Built-in agent skills based on https://github.com/kepano/obsidian-skills
 * These provide the LLM with knowledge of Obsidian-specific file formats.
 */

import type { LoadedSkill, SkillMetadata } from "./skillsLoader.js";
import { workflowHost } from "../workflow/host.js";

export const BUILTIN_SKILL_PREFIX = "__builtin__/";

export interface BuiltinSkillDefinition {
  id: string;           // e.g. "obsidian-markdown"
  name: string;
  description: string;
  instructions: string; // markdown body
  references: string[]; // reference file contents
}

// ---------------------------------------------------------------------------
// obsidian-markdown
// ---------------------------------------------------------------------------

const OBSIDIAN_MARKDOWN: BuiltinSkillDefinition = {
  id: "obsidian-markdown",
  name: "obsidian-markdown",
  description: "Create and edit Obsidian Flavored Markdown with wikilinks, embeds, callouts, properties, and other Obsidian-specific syntax. Use when working with .md files in Obsidian, or when the user mentions wikilinks, callouts, frontmatter, tags, embeds, or Obsidian notes.",
  instructions: `# Obsidian Flavored Markdown Skill

Create and edit valid Obsidian Flavored Markdown. Obsidian extends CommonMark and GFM with wikilinks, embeds, callouts, properties, comments, and other syntax. This skill covers only Obsidian-specific extensions -- standard Markdown (headings, bold, italic, lists, quotes, code blocks, tables) is assumed knowledge.

## Workflow: Creating an Obsidian Note

1. **Add frontmatter** with properties (title, tags, aliases) at the top of the file.
2. **Write content** using standard Markdown for structure, plus Obsidian-specific syntax below.
3. **Link related notes** using wikilinks (\`[[Note]]\`) for internal vault connections, or standard Markdown links for external URLs.
4. **Embed content** from other notes, images, or PDFs using the \`![[embed]]\` syntax.
5. **Add callouts** for highlighted information using \`> [!type]\` syntax.

> When choosing between wikilinks and Markdown links: use \`[[wikilinks]]\` for notes within the vault (Obsidian tracks renames automatically) and \`[text](url)\` for external URLs only.

## Internal Links (Wikilinks)

\`\`\`markdown
[[Note Name]]                          Link to note
[[Note Name|Display Text]]             Custom display text
[[Note Name#Heading]]                  Link to heading
[[Note Name#^block-id]]                Link to block
[[#Heading in same note]]              Same-note heading link
\`\`\`

Define a block ID by appending \`^block-id\` to any paragraph:

\`\`\`markdown
This paragraph can be linked to. ^my-block-id
\`\`\`

## Embeds

Prefix any wikilink with \`!\` to embed its content inline:

\`\`\`markdown
![[Note Name]]                         Embed full note
![[Note Name#Heading]]                 Embed section
![[image.png]]                         Embed image
![[image.png|300]]                     Embed image with width
![[document.pdf#page=3]]               Embed PDF page
\`\`\`

## Callouts

\`\`\`markdown
> [!note]
> Basic callout.

> [!warning] Custom Title
> Callout with a custom title.

> [!faq]- Collapsed by default
> Foldable callout (- collapsed, + expanded).
\`\`\`

Common types: \`note\`, \`tip\`, \`warning\`, \`info\`, \`example\`, \`quote\`, \`bug\`, \`danger\`, \`success\`, \`failure\`, \`question\`, \`abstract\`, \`todo\`.

## Properties (Frontmatter)

\`\`\`yaml
---
title: My Note
date: 2024-01-15
tags:
  - project
  - active
aliases:
  - Alternative Name
cssclasses:
  - custom-class
---
\`\`\`

Default properties: \`tags\` (searchable labels), \`aliases\` (alternative note names for link suggestions), \`cssclasses\` (CSS classes for styling).

## Tags

\`\`\`markdown
#tag                    Inline tag
#nested/tag             Nested tag with hierarchy
\`\`\`

Tags can contain letters, numbers (not first character), underscores, hyphens, and forward slashes.

## Comments

\`\`\`markdown
This is visible %%but this is hidden%% text.

%%
This entire block is hidden in reading view.
%%
\`\`\`

## Obsidian-Specific Formatting

\`\`\`markdown
==Highlighted text==                   Highlight syntax
\`\`\`

## Math (LaTeX)

\`\`\`markdown
Inline: $e^{i\\pi} + 1 = 0$

Block:
$$
\\frac{a}{b} = c
$$
\`\`\`

## Footnotes

\`\`\`markdown
Text with a footnote[^1].

[^1]: Footnote content.

Inline footnote.^[This is inline.]
\`\`\``,
  references: [
    `[CALLOUTS.md]
# Callouts Reference

## Supported Callout Types

| Type | Aliases |
|------|---------|
| \`note\` | - |
| \`abstract\` | \`summary\`, \`tldr\` |
| \`info\` | - |
| \`todo\` | - |
| \`tip\` | \`hint\`, \`important\` |
| \`success\` | \`check\`, \`done\` |
| \`question\` | \`help\`, \`faq\` |
| \`warning\` | \`caution\`, \`attention\` |
| \`failure\` | \`fail\`, \`missing\` |
| \`danger\` | \`error\` |
| \`bug\` | - |
| \`example\` | - |
| \`quote\` | \`cite\` |

## Foldable Callouts

\`\`\`markdown
> [!faq]- Collapsed by default
> [!faq]+ Expanded by default
\`\`\`

## Nested Callouts

\`\`\`markdown
> [!question] Outer callout
> > [!note] Inner callout
> > Nested content
\`\`\``,

    `[EMBEDS.md]
# Embeds Reference

## Notes
\`\`\`markdown
![[Note Name]]
![[Note Name#Heading]]
![[Note Name#^block-id]]
\`\`\`

## Images
\`\`\`markdown
![[image.png]]
![[image.png|640x480]]    Width x Height
![[image.png|300]]        Width only
![Alt text](https://example.com/image.png)
![Alt text|300](https://example.com/image.png)
\`\`\`

## Audio & PDF
\`\`\`markdown
![[audio.mp3]]
![[document.pdf]]
![[document.pdf#page=3]]
![[document.pdf#height=400]]
\`\`\``,

    `[PROPERTIES.md]
# Properties (Frontmatter) Reference

## Property Types

| Type | Example |
|------|---------|
| Text | \`title: My Title\` |
| Number | \`rating: 4.5\` |
| Checkbox | \`completed: true\` |
| Date | \`date: 2024-01-15\` |
| Date & Time | \`due: 2024-01-15T14:30:00\` |
| List | \`tags: [one, two]\` or YAML list |
| Links | \`related: "[[Other Note]]"\` |

## Default Properties

- \`tags\` - Note tags (searchable, shown in graph view)
- \`aliases\` - Alternative names for the note (used in link suggestions)
- \`cssclasses\` - CSS classes applied to the note

## Tags in Frontmatter

\`\`\`yaml
---
tags:
  - tag1
  - nested/tag2
---
\`\`\`

Tags can contain: letters (any language), numbers (not first character), underscores \`_\`, hyphens \`-\`, forward slashes \`/\` (for nesting).`,
  ],
};

// ---------------------------------------------------------------------------
// json-canvas
// ---------------------------------------------------------------------------

const JSON_CANVAS: BuiltinSkillDefinition = {
  id: "json-canvas",
  name: "json-canvas",
  description: "Create and edit JSON Canvas files (.canvas) with nodes, edges, groups, and connections. Use when working with .canvas files, creating visual canvases, mind maps, flowcharts, or when the user mentions Canvas files in Obsidian.",
  instructions: `# JSON Canvas Skill

## File Structure

A canvas file (\`.canvas\`) contains two top-level arrays following the JSON Canvas Spec 1.0:

\`\`\`json
{
  "nodes": [],
  "edges": []
}
\`\`\`

## Nodes

### Generic Node Attributes

| Attribute | Required | Type | Description |
|-----------|----------|------|-------------|
| \`id\` | Yes | string | Unique 16-char hex identifier |
| \`type\` | Yes | string | \`text\`, \`file\`, \`link\`, or \`group\` |
| \`x\` | Yes | integer | X position in pixels |
| \`y\` | Yes | integer | Y position in pixels |
| \`width\` | Yes | integer | Width in pixels |
| \`height\` | Yes | integer | Height in pixels |
| \`color\` | No | canvasColor | Preset \`"1"\`-\`"6"\` or hex (e.g., \`"#FF0000"\`) |

### Text Nodes

\`\`\`json
{
  "id": "6f0ad84f44ce9c17",
  "type": "text",
  "x": 0, "y": 0, "width": 400, "height": 200,
  "text": "# Hello World\\n\\nThis is **Markdown** content."
}
\`\`\`

**Newline pitfall**: Use \`\\n\` for line breaks in JSON strings. Do **not** use the literal \`\\\\n\`.

### File Nodes

| Attribute | Required | Description |
|-----------|----------|-------------|
| \`file\` | Yes | Path to file within the system |
| \`subpath\` | No | Link to heading or block (starts with \`#\`) |

### Link Nodes

| Attribute | Required | Description |
|-----------|----------|-------------|
| \`url\` | Yes | External URL |

### Group Nodes

| Attribute | Required | Description |
|-----------|----------|-------------|
| \`label\` | No | Text label for the group |
| \`background\` | No | Path to background image |
| \`backgroundStyle\` | No | \`cover\`, \`ratio\`, or \`repeat\` |

## Edges

| Attribute | Required | Default | Description |
|-----------|----------|---------|-------------|
| \`id\` | Yes | - | Unique identifier |
| \`fromNode\` | Yes | - | Source node ID |
| \`fromSide\` | No | - | \`top\`, \`right\`, \`bottom\`, or \`left\` |
| \`fromEnd\` | No | \`none\` | \`none\` or \`arrow\` |
| \`toNode\` | Yes | - | Target node ID |
| \`toSide\` | No | - | \`top\`, \`right\`, \`bottom\`, or \`left\` |
| \`toEnd\` | No | \`arrow\` | \`none\` or \`arrow\` |
| \`color\` | No | - | Line color |
| \`label\` | No | - | Text label |

## Colors

| Preset | Color |
|--------|-------|
| \`"1"\` | Red |
| \`"2"\` | Orange |
| \`"3"\` | Yellow |
| \`"4"\` | Green |
| \`"5"\` | Cyan |
| \`"6"\` | Purple |

## Layout Guidelines

- Coordinates can be negative (canvas extends infinitely)
- \`x\` increases right, \`y\` increases down; position is the top-left corner
- Space nodes 50-100px apart; leave 20-50px padding inside groups
- Align to grid (multiples of 20) for cleaner layouts

## Validation Checklist

1. All \`id\` values are unique across both nodes and edges
2. Every \`fromNode\` and \`toNode\` references an existing node ID
3. Required fields are present for each node type
4. \`type\` is one of: \`text\`, \`file\`, \`link\`, \`group\`
5. JSON is valid and parseable`,
  references: [
    `[EXAMPLES.md]
# JSON Canvas Examples

## Simple Canvas with Connections

\`\`\`json
{
  "nodes": [
    {"id": "8a9b0c1d2e3f4a5b", "type": "text", "x": 0, "y": 0, "width": 300, "height": 150, "text": "# Main Idea\\n\\nThis is the central concept."},
    {"id": "1a2b3c4d5e6f7a8b", "type": "text", "x": 400, "y": -100, "width": 250, "height": 100, "text": "## Supporting Point A"},
    {"id": "2b3c4d5e6f7a8b9c", "type": "text", "x": 400, "y": 100, "width": 250, "height": 100, "text": "## Supporting Point B"}
  ],
  "edges": [
    {"id": "3c4d5e6f7a8b9c0d", "fromNode": "8a9b0c1d2e3f4a5b", "fromSide": "right", "toNode": "1a2b3c4d5e6f7a8b", "toSide": "left"},
    {"id": "4d5e6f7a8b9c0d1e", "fromNode": "8a9b0c1d2e3f4a5b", "fromSide": "right", "toNode": "2b3c4d5e6f7a8b9c", "toSide": "left"}
  ]
}
\`\`\`

## Project Board with Groups

\`\`\`json
{
  "nodes": [
    {"id": "5e6f7a8b9c0d1e2f", "type": "group", "x": 0, "y": 0, "width": 300, "height": 500, "label": "To Do", "color": "1"},
    {"id": "6f7a8b9c0d1e2f3a", "type": "group", "x": 350, "y": 0, "width": 300, "height": 500, "label": "In Progress", "color": "3"},
    {"id": "7a8b9c0d1e2f3a4b", "type": "group", "x": 700, "y": 0, "width": 300, "height": 500, "label": "Done", "color": "4"},
    {"id": "8b9c0d1e2f3a4b5c", "type": "text", "x": 20, "y": 50, "width": 260, "height": 80, "text": "## Task 1\\n\\nImplement feature X"},
    {"id": "9c0d1e2f3a4b5c6d", "type": "text", "x": 370, "y": 50, "width": 260, "height": 80, "text": "## Task 2\\n\\nReview PR #123", "color": "2"}
  ],
  "edges": []
}
\`\`\``,
  ],
};

// ---------------------------------------------------------------------------
// base
// ---------------------------------------------------------------------------

const BASE: BuiltinSkillDefinition = {
  id: "base",
  name: "base",
  description: "Create and edit Obsidian Bases (.base files) with views, filters, formulas, and summaries. Use when working with .base files, creating database-like views of notes, or when the user mentions Bases, table views, card views, filters, or formulas in Obsidian.",
  instructions: `# Obsidian Bases Skill

Create Obsidian Bases (\`.base\`) files that display dynamic, filtered views of vault content.

## Workflow

1. **Clarify the use case** — ask what data to show, how to filter, and how to group/sort if not clear.
2. **Create the file** — use \`create_note\` with \`name: "<Name>.base"\` and \`folder: "Dashboards/Bases"\`.
3. **Define filters** — narrow down which notes appear (by tag, folder, property, or date).
4. **Add formulas** (optional) — compute derived values in the \`formulas\` section.
5. **Configure views** — add one or more views (\`table\`, \`cards\`, \`list\`, or \`map\`).
6. **Validate YAML** — ensure valid YAML with no syntax errors, proper quoting.

## File Structure

A \`.base\` file is YAML with these top-level sections (all optional):

\`\`\`yaml
filters:    # Global filters applied to all views
formulas:   # Computed properties reusable across views
properties: # Display configuration per property
summaries:  # Custom summary formula definitions
views:      # List of view configurations
\`\`\`

## Complete Example

\`\`\`yaml
filters:
  or:
    - file.hasTag("tag")
    - and:
        - file.hasTag("book")
        - file.hasLink("Textbook")
    - not:
        - file.hasTag("book")
        - file.inFolder("Required Reading")
formulas:
  formatted_price: 'if(price, price.toFixed(2) + " dollars")'
  ppu: "(price / age).toFixed(2)"
properties:
  status:
    displayName: Status
  formula.formatted_price:
    displayName: "Price"
  file.ext:
    displayName: Extension
summaries:
  customAverage: 'values.mean().round(3)'
views:
  - type: table
    name: "My table"
    limit: 10
    groupBy:
      property: note.age
      direction: DESC
    filters:
      and:
        - 'status != "done"'
        - or:
            - "formula.ppu > 5"
            - "price > 2.1"
    order:
      - file.name
      - file.ext
      - note.age
      - formula.ppu
      - formula.formatted_price
    summaries:
      formula.ppu: Average
\`\`\`

## Filters

By default a base includes every file in the vault (no \`from\`/\`source\` like SQL or Dataview). Use \`filters\` to narrow down.

Filters can be applied at two levels:
1. **Global \`filters\`** — apply to all views in the base.
2. **View-level \`filters\`** — apply only to a specific view.

Both are concatenated with \`AND\` when evaluating a view.

### Filter Structure

A filter is either a single string statement, or a recursively defined object with \`and\`, \`or\`, or \`not\` keys containing lists of filter objects or string statements.

\`\`\`yaml
# Simple
filters:
  and:
    - file.hasTag("tag")

# Complex nested
filters:
  or:
    - file.hasTag("tag")
    - and:
        - file.hasTag("book")
        - file.hasLink("Textbook")
    - not:
        - file.hasTag("book")
        - file.inFolder("Required Reading")
\`\`\`

### Filter Statements

A filter statement is a string that evaluates to truthy/falsey. It can be:
- A basic comparison using arithmetic/comparison operators.
- A function call (e.g., \`file.hasTag("book")\`).

## Formulas

Formula properties are computed values displayed across views. Stored as strings in YAML; output type depends on data and functions used.

\`\`\`yaml
formulas:
  formatted_price: 'if(price, price.toFixed(2) + " dollars")'
  ppu: "(price / age).toFixed(2)"
\`\`\`

### Property References

| Kind | Prefix | Example |
|------|--------|---------|
| Note properties (frontmatter) | \`note.\` or none | \`note.price\`, \`price\` |
| File properties | \`file.\` | \`file.size\`, \`file.ext\` |
| Formula properties | \`formula.\` | \`formula.formatted_price\` |

- Formulas can reference other formulas as long as there is no circular reference.
- Use nested quotes for text literals: \`'if(status, "Done")'\`.

## Properties

Stores display configuration per property. Used by views (e.g., table column headers use \`displayName\`).

\`\`\`yaml
properties:
  status:
    displayName: Status
  formula.formatted_price:
    displayName: "Price"
  file.ext:
    displayName: Extension
\`\`\`

Display names are NOT used in filters or formulas.

## Summaries

### Custom Summary Formulas

\`\`\`yaml
summaries:
  customAverage: 'values.mean().round(3)'
\`\`\`

In summary formulas, \`values\` is a list of all values for that property across every note in the result set. The formula should return a single Value.

### Default Summary Formulas

| Name | Input Type | Description |
|------|-----------|-------------|
| Average | Number | Mathematical mean |
| Min | Number | Smallest value |
| Max | Number | Largest value |
| Sum | Number | Sum of all numbers |
| Range | Number | Max - Min |
| Range | Date | Latest - Earliest |
| Median | Number | Mathematical median |
| Stddev | Number | Standard deviation |
| Earliest | Date | Earliest date |
| Latest | Date | Latest date |
| Checked | Boolean | Count of true values |
| Unchecked | Boolean | Count of false values |
| Empty | Any | Count of empty values |
| Filled | Any | Count of non-empty values |
| Unique | Any | Count of unique values |

## Views

Each entry in \`views\` defines a separate view of the same data.

\`\`\`yaml
views:
  - type: table
    name: "My table"
    limit: 10
    groupBy:
      property: note.age
      direction: DESC
    filters:
      and:
        - 'status != "done"'
    order:
      - file.name
      - note.age
    summaries:
      formula.ppu: Average
\`\`\`

### View Fields

| Field | Description |
|-------|-------------|
| \`type\` | View layout: \`table\`, \`cards\`, \`list\`, \`map\` |
| \`name\` | Display name; first view in list loads by default |
| \`limit\` | Max number of rows |
| \`filters\` | View-level filters (same syntax as global, concatenated with AND) |
| \`groupBy\` | Object with \`property\` and \`direction\` (\`ASC\`/\`DESC\`) |
| \`order\` | List of property names to sort by |
| \`summaries\` | Map of property names to summary formula names |

### View Types

| Type | Description | App version |
|------|-------------|-------------|
| \`table\` | Rows in a table, columns from properties | 1.9 |
| \`cards\` | Grid of cards, gallery-like with images | 1.9 |
| \`list\` | Bulleted or numbered list | 1.10 |
| \`map\` | Pins on interactive map (requires Maps plugin) | 1.10 |

### Embedding

Embed a base in any file: \`![[File.base]]\` (uses first view) or \`![[File.base#View]]\` (specific view).

## File Properties

Available for all file types (including attachments):

| Property | Type | Description |
|----------|------|-------------|
| \`file.backlinks\` | List | List of backlink files (performance heavy; prefer \`file.links\` reverse) |
| \`file.ctime\` | Date | Created time |
| \`file.embeds\` | List | List of all embeds in the note |
| \`file.ext\` | String | File extension |
| \`file.file\` | File | File object, only usable in specific functions |
| \`file.folder\` | String | Path of the file folder |
| \`file.links\` | List | List of all internal links (including frontmatter) |
| \`file.mtime\` | Date | Modified time |
| \`file.name\` | String | File name |
| \`file.basename\` | String | File name without extension |
| \`file.path\` | String | Path of the file |
| \`file.properties\` | Object | All properties on the file |
| \`file.size\` | Number | File size |
| \`file.tags\` | List | List of all tags in content and frontmatter |

### The \`this\` Object

\`this\` refers to different things depending on context:
- **Main content area**: properties of the base file itself (e.g., \`this.file.folder\`).
- **Embedded in another file**: properties of the embedding file.
- **Sidebar**: properties of the active file in main content area.

Use case: \`file.hasLink(this.file)\` replicates the backlinks pane.

## Operators

### Arithmetic

| Operator | Description |
|----------|-------------|
| \`+\` | plus |
| \`-\` | minus |
| \`*\` | multiply |
| \`/\` | divide |
| \`%\` | modulo |
| \`( )\` | parenthesis |

### Date Arithmetic

Add/subtract durations using \`+\`/\`-\` with duration strings:

| Unit | Duration |
|------|----------|
| \`y\`, \`year\`, \`years\` | year |
| \`M\`, \`month\`, \`months\` | month |
| \`d\`, \`day\`, \`days\` | day |
| \`w\`, \`week\`, \`weeks\` | week |
| \`h\`, \`hour\`, \`hours\` | hour |
| \`m\`, \`minute\`, \`minutes\` | minute |
| \`s\`, \`second\`, \`seconds\` | second |

Examples:
- \`now() + "1 day"\` — 24 hours from now
- \`file.mtime > now() - "1 week"\` — modified within last week
- \`date("2024-12-01") + "1M" + "4h" + "3m"\` — 2025-01-01 04:03:00
- Subtract two dates for millisecond difference: \`now() - file.ctime\`
- \`datetime.date()\` — date portion only
- \`datetime.format("YYYY-MM-DD")\` — formatted string

### Comparison

| Operator | Description |
|----------|-------------|
| \`==\` | equals (any type) |
| \`!=\` | not equal (any type) |
| \`>\` | greater than |
| \`<\` | less than |
| \`>=\` | greater than or equal |
| \`<=\` | less than or equal |

### Boolean

| Operator | Description |
|----------|-------------|
| \`!\` | logical not |
| \`&&\` | logical and |
| \`\\|\\|\` | logical or |

## Types

- **Strings**: \`"message"\` (single or double quotes)
- **Numbers**: \`1\`, \`(2.5)\` (parenthesis optional for clarity)
- **Booleans**: \`true\` / \`false\` (no quotes)
- **Dates**: via \`date("2025-01-01 12:00:00")\`, \`now()\`, \`today()\`
- **Lists**: \`list()\` function, access via \`[index]\`
- **Objects**: access via \`.prop\` or \`["prop"]\`
- **Links**: auto-recognized from wikilinks in frontmatter; \`link("filename")\`
- **Files**: via \`file()\` function; \`file.asLink()\` to convert

## Common Dashboard Patterns

**Task tracker** (notes with status frontmatter):
\`\`\`yaml
filters:
  and:
    - file.hasTag("task")
    - 'status != "done"'
views:
  - type: table
    name: "Active tasks"
    order:
      - file.name
      - note.priority
      - note.due
    groupBy:
      property: note.status
      direction: ASC
\`\`\`

**Recently modified notes**:
\`\`\`yaml
filters:
  and:
    - 'file.mtime > now() - "7 days"'
    - 'file.ext == "md"'
views:
  - type: table
    name: "Recently modified"
    order:
      - file.name
      - file.mtime
    limit: 20
\`\`\`

**Books by reading status**:
\`\`\`yaml
filters:
  and:
    - file.hasTag("book")
formulas:
  pages_read: 'if(read, pages, 0)'
  progress: '(pages_read / pages * 100).round(1)'
properties:
  formula.progress:
    displayName: "Progress %"
views:
  - type: cards
    name: "Library"
    order:
      - file.name
      - note.author
      - formula.progress
  - type: table
    name: "Reading list"
    filters:
      and:
        - 'status == "reading"'
    order:
      - file.name
      - note.author
      - formula.progress
\`\`\`

**Backlinks for active file** (sidebar use):
\`\`\`yaml
filters:
  and:
    - file.hasLink(this.file)
views:
  - type: list
    name: "Backlinks"
\`\`\`

## YAML Quoting Rules

- Use single quotes for formulas containing double quotes: \`'if(done, "Yes", "No")'\`
- Use double quotes for simple strings: \`"My View Name"\`
- Strings containing \`:\`, \`{\`, \`}\`, \`[\`, \`]\`, \`#\`, etc. must be quoted
- No tabs allowed; use consistent spaces for indentation

## Validation Checklist

- [ ] Valid YAML (no tabs, consistent indentation)
- [ ] Filter statements are strings (quoted)
- [ ] Formula strings properly quoted with nested quotes for literals
- [ ] Property references use correct prefix (\`note.\`, \`file.\`, \`formula.\`)
- [ ] View \`type\` is valid (\`table\`, \`cards\`, \`list\`, \`map\`)
- [ ] No circular formula references
- [ ] \`groupBy.direction\` is \`ASC\` or \`DESC\``,
  references: [
    `[FUNCTIONS_REFERENCE.md]
# Functions Reference

## Global Functions

| Function | Signature | Description |
|----------|-----------|-------------|
| \`escapeHTML()\` | \`escapeHTML(html: string): string\` | Escape HTML special characters |
| \`date()\` | \`date(date: string): date\` | Parse YYYY-MM-DD HH:mm:ss to date |
| \`duration()\` | \`duration(value: string): duration\` | Parse duration string |
| \`file()\` | \`file(path: string | file | url): file\` | Get file object from path/link/url |
| \`html()\` | \`html(html: string): html\` | Render string as HTML |
| \`if()\` | \`if(condition, trueResult, falseResult?): any\` | Conditional; false defaults to null |
| \`image()\` | \`image(path: string | file | url): image\` | Image object for rendering |
| \`icon()\` | \`icon(name: string): icon\` | Lucide icon for display |
| \`link()\` | \`link(path: string, display?: value): Link\` | Create a Link object |
| \`list()\` | \`list(element: any): List\` | Wrap single value in a list |
| \`max()\` | \`max(value1, value2, ...): number\` | Largest of provided numbers |
| \`min()\` | \`min(value1, value2, ...): number\` | Smallest of provided numbers |
| \`now()\` | \`now(): date\` | Current date and time |
| \`number()\` | \`number(input: any): number\` | Convert to number |
| \`today()\` | \`today(): date\` | Current date at midnight |
| \`random()\` | \`random(): number\` | Random 0-1 |

## Date Functions

### Fields

| Field | Type | Description |
|------|------|-------------|
| \`.year\` | number | Year of the date |
| \`.month\` | number | Month (1-12) |
| \`.day\` | number | Day of the month |
| \`.hour\` | number | Hour (0-23) |
| \`.minute\` | number | Minute (0-59) |
| \`.second\` | number | Second (0-59) |
| \`.millisecond\` | number | Millisecond (0-999) |

### Methods

| Function | Description |
|----------|-------------|
| \`.date()\` | Date with time removed |
| \`.format(format)\` | Format with Moment.js pattern |
| \`.time()\` | Time portion as string |
| \`.relative()\` | Human-readable relative time (e.g., "3 days ago") |
| \`.isEmpty()\` | Returns false |

### Date Arithmetic

\`\`\`
now() + "1 day"              # Tomorrow
today() + "7d"               # A week from today
now() - file.ctime           # Milliseconds since created
file.mtime > now() - "1 week"  # Modified within last week
date("2024-12-01") + "1M" + "4h" + "3m"  # 2025-01-01 04:03:00
\`\`\`

Duration units: y/year/years, M/month/months, d/day/days, w/week/weeks, h/hour/hours, m/minute/minutes, s/second/seconds

## String Functions

### Fields

| Field | Type | Description |
|------|------|-------------|
| \`.length\` | number | Character count |

### Methods

| Function | Description |
|----------|-------------|
| \`.contains(value)\` | Substring check |
| \`.containsAll(...values)\` | Contains all substrings |
| \`.containsAny(...values)\` | Contains at least one |
| \`.endsWith(query)\` | Suffix check |
| \`.startsWith(query)\` | Prefix check |
| \`.isEmpty()\` | True if empty |
| \`.lower()\` | To lowercase |
| \`.upper()\` | To uppercase |
| \`.replace(pattern, replacement)\` | Replace (string or Regexp; $1, $2 for capture groups) |
| \`.repeat(count)\` | Repeat string |
| \`.reverse()\` | Reverse string |
| \`.split(separator)\` | Split to list |
| \`.slice(start, end?)\` | Substring |
| \`.title()\` | Title case (first letter of each word) |
| \`.trim()\` | Remove whitespace from both ends |

## Number Functions

| Function | Description |
|----------|-------------|
| \`.abs()\` | Absolute value |
| \`.ceil()\` | Round up |
| \`.floor()\` | Round down |
| \`.round(digits?)\` | Round to digits |
| \`.toFixed(precision)\` | Fixed-point notation |
| \`.isEmpty()\` | True if number is not present |

## List Functions

| Function | Description |
|----------|-------------|
| \`[index]\` | Access element (0-based) |
| \`.length\` | List length (field) |
| \`.contains(value)\` | Check if list contains value |
| \`.containsAll(...values)\` | Contains all of the values |
| \`.containsAny(...values)\` | Contains at least one of the values |
| \`.mean()\` | Average of numeric list |
| \`.filter(expression)\` | Filter by condition (uses value, index) |
| \`.flat()\` | Flatten nested lists |
| \`.isEmpty()\` | True if list has no elements |
| \`.join(separator)\` | Join into string |
| \`.map(expression)\` | Transform elements (uses value, index) |
| \`.reduce(expression, acc)\` | Reduce to single value (uses value, index, acc) |
| \`.reverse()\` | Reverse list |
| \`.slice(start, end?)\` | Sublist from start (inclusive) to end (exclusive) |
| \`.sort()\` | Sort list |
| \`.unique()\` | Remove duplicates |

## Any Type Functions

| Function | Description |
|----------|-------------|
| \`.isTruthy()\` | Coerce to boolean |
| \`.isType(type)\` | Type check (e.g., "string") |
| \`.toString()\` | String representation |

## File Functions

| Function | Description |
|----------|-------------|
| \`file.hasTag(...tags)\` | Has any of the tags |
| \`file.hasLink(otherFile)\` | Has link to file |
| \`file.hasProperty(name)\` | Has property |
| \`file.inFolder(folder)\` | In folder or subfolder |
| \`file.asLink(display?)\` | Convert file to Link |

## Link Functions

| Function | Description |
|----------|-------------|
| \`link.asFile()\` | Return file object if link refers to valid local file |
| \`link.linksTo(file)\` | True if the link's file has a link to the given file |

## Object Functions

| Function | Description |
|----------|-------------|
| \`object.isEmpty()\` | True if object has no own properties |
| \`object.keys()\` | List of object keys |
| \`object.values()\` | List of object values |

## Regular Expression Functions

| Function | Description |
|----------|-------------|
| \`regexp.matches(value)\` | True if regexp matches the value string |`,

    `[VIEWS_REFERENCE.md]
# Views Reference

## View Types

| Type | Description | App version |
|------|-------------|-------------|
| table | Rows in a table, columns from properties | 1.9 |
| cards | Grid of cards, gallery-like with images | 1.9 |
| list | Bulleted or numbered list | 1.10 |
| map | Pins on interactive map (requires Maps plugin) | 1.10 |

## View Configuration

| Field | Description |
|-------|-------------|
| \`type\` | View layout type |
| \`name\` | Display name; first view loads by default |
| \`limit\` | Max number of rows |
| \`filters\` | View-level filters (concatenated with AND alongside global filters) |
| \`groupBy\` | Object with \`property\` and \`direction\` (\`ASC\`/\`DESC\`) |
| \`order\` | List of property names to sort by |
| \`summaries\` | Map of property names to summary formula names |

## Sort and Group

- Sort by one or more properties in ascending or descending order.
- Group by one property to organize similar items into sections.
- Only one groupBy property is supported at a time.

Sort direction depends on property type:
- Text: A->Z or Z->A
- Number: 0->1 or 1->0
- Date: old->new or new->old

## Embedding Bases

\`\`\`markdown
![[MyBase.base]]           # Uses first view
![[MyBase.base#View Name]]  # Specific view
\`\`\`

## Toolbar

- View menu: create, edit, switch views
- Results: limit, copy, export files
- Sort: sort and group files
- Filter: filter files
- Properties: choose properties to display, create formulas
- Search: search displayed properties
- New: create a new file in the current view`,
  ],
};

// ---------------------------------------------------------------------------
// skill-creator
// ---------------------------------------------------------------------------

/** Replaced with the host's configured skills folder when the skill loads. */
const SKILLS_FOLDER_PLACEHOLDER = "{{SKILLS_FOLDER}}";

const SKILL_CREATOR: BuiltinSkillDefinition = {
  id: "skill-creator",
  name: "skill-creator",
  description: "Create a simple vault agent skill (SKILL.md, an optional SYSTEM.md system prompt, optional references) from a conversation. Use when the user asks to make a skill, to save reusable instructions, or to remember a profile, preferences, or a persona for future chats. Skills that need workflows or scripts are handed off to the Create skill with AI action.",
  instructions: `# Skill Creator

You create a new agent skill in the vault. A skill is a folder \`${SKILLS_FOLDER_PLACEHOLDER}/<skill-id>/\` that contains \`SKILL.md\` and, when needed, \`SYSTEM.md\`.

## Rule 1: you write it yourself unless something must RUN

Write the skill yourself in all of these cases (this covers almost every request):

- a profile: who the user is, where they live, their job, languages
- preferences: tone, language, answer format, things to always or never do
- a persona or role for the assistant
- instructions for a kind of task (how to review, summarize, translate, draft...)

Hand off **only** when the skill must execute something by itself: run steps automatically, create or update notes on a schedule or trigger, call HTTP APIs, run commands or scripts, or loop over many files. Only then, tell the user to open the **Workflow / skill** tab, choose **Create skill with AI**, and paste a one-paragraph description that you write for them. Do not write files in that case.

## Rule 2: put each thing in the right file

- **SYSTEM.md** — standing facts and rules: the profile, tone, language, persona, always/never rules. Its text is added to the system prompt in every chat where the skill is active. Write it as short bullet points addressed to the assistant.
- **SKILL.md** — frontmatter plus a short body. For a profile or preference skill the body is one line, for example "Follow the user's profile and preferences in the system prompt." For a task skill, the body holds the task steps and output format.
- If SKILL.md says \`systemPrompt: SYSTEM.md\`, you must also create SYSTEM.md. If there is no SYSTEM.md, leave the \`systemPrompt\` line out.

## Rule 3: write only what the user said

Record only facts and preferences the user stated. Do not guess or add anything else (no assumed gender, personality, habits, or skills). Never record secrets such as passwords or API keys.

## Steps

1. If the purpose is unclear, ask one or two short questions. Otherwise continue.
2. Pick \`<skill-id>\`: lowercase ASCII words joined by hyphens, e.g. \`my-profile\`, \`answer-style\`. It becomes the command \`/<skill-id>\`.
3. If you can read files, check that \`${SKILLS_FOLDER_PLACEHOLDER}/<skill-id>/SKILL.md\` does not exist. If it exists, do not overwrite it: suggest another id, or tell the user to use **Modify skill with AI** in the Workflow / skill tab. Search and list tools may not show folders whose name starts with a dot; that does not mean the folder is missing.
4. Show every file with its full path and full content, and ask "Create these files?". Wait for the user's answer.
5. After the user agrees, call \`create_note\` once per file with its full vault path as \`path\` (\`"${SKILLS_FOLDER_PLACEHOLDER}/<skill-id>/SKILL.md"\`, \`"${SKILLS_FOLDER_PLACEHOLDER}/<skill-id>/SYSTEM.md"\`, \`"${SKILLS_FOLDER_PLACEHOLDER}/<skill-id>/references/<name>.md"\`) and the file text as \`content\`. \`create_note\` creates missing folders itself. The SKILL.md content must start with the \`---\` frontmatter block exactly as in the example. If a call fails, show the error to the user and stop; do not retry with other paths.
6. Only when every \`create_note\` call succeeded, tell the user the skill is ready: enable it in the chat's skill selector, or type \`/<skill-id>\`. Never claim the skill or its system prompt is active before that; a skill only takes effect after it is enabled.

If you have no \`create_note\` tool (vault tools are off or read-only, or tools are not available), do step 4, then ask the user to create those files themselves.

## Example

User: "I'm an engineer living in Yokohama. From now on, answer in Japanese, conclusion first."

Files to create:

\`${SKILLS_FOLDER_PLACEHOLDER}/my-profile/SKILL.md\`
\`\`\`markdown
---
name: my-profile
description: The user's profile and answer preferences
systemPrompt: SYSTEM.md
---

Follow the user's profile and preferences in the system prompt.
\`\`\`

\`${SKILLS_FOLDER_PLACEHOLDER}/my-profile/SYSTEM.md\`
\`\`\`markdown
## User profile
- Engineer
- Lives in Yokohama

## Answer preferences
- Answer in Japanese.
- State the conclusion first, then brief reasons.
\`\`\`

## SKILL.md frontmatter

- \`name\` — display name; defaults to the folder name.
- \`description\` — one specific sentence: what the skill does and when to use it.
- \`systemPrompt\` — optional: \`SYSTEM.md\`.
- Do **not** add \`workflows\`, \`scripts\`, or a \`skill-capabilities\` block.

Long material (style guides, glossaries, templates) goes in \`references/<name>.md\`; the SKILL.md body then says when to read it.`,
  references: [],
};

// ---------------------------------------------------------------------------
// okf-ontology
// ---------------------------------------------------------------------------

const ONTOLOGY_FORMAT = `## Draft for validate_ontology

Generate compact onto-schema/1 only as the tool argument. Use an absolute IRI prefix ending in # or /.
The tool converts the draft into an OWL graph in a jsonld block. Save its returned document exactly.
Use synthetic boundary cases in the facts argument of the final validation. Include a top-level "expected" map beside "individuals", e.g. {"individuals":{"i1":{"values":{}}},"expected":{"i1":{"SmallAsset":"unknown"}}}.
Choose entailed, refuted or unknown from the source before running the test. Check that each actual result matches the expected one. Investigate mismatches rather than copying actual results into expectations.
For independent scenarios pass a JSON array of test objects in facts. Each is saved in its own json block. Keep related individuals together in one case. Preserve every existing case and its expected results when revising the rules unless the user asks to change them.
Keep explanations in chat. Do not add prose, tables, diagrams, the compact draft, or another copy of the rules to the note.
Preserve user comments. Optional "comment" strings on the draft and on individual concepts become rdfs:comment in JSON-LD. Use them only for supplied context, never to restate conditions or to determine outcomes.

\`\`\`json
{
  "format": "onto-schema/1",
  "prefix": "https://example.org/rules#",
  "title": "...",
  "sources": { "<source id>": { "title": "...", "resource": "/sources/....md" } },
  "properties": {
    "acquisition_cost": { "type": "integer", "functional": true, "label": "取得価額（円）" },
    "acquired_on": { "type": "date", "functional": true, "label": "取得日" },
    "blue_return": { "type": "boolean", "functional": true, "label": "青色申告の承認" },
    "owner": { "functional": true, "range": "Taxpayer", "label": "所有者" }
  },
  "concepts": {
    "Asset": { "label": "減価償却資産", "properties": ["acquisition_cost", "acquired_on", "owner"] },
    "SmallAsset": {
      "label": "少額の減価償却資産",
      "subClassOf": ["Asset"],
      "equivalentTo": [
        "Asset",
        { "op": "dataSome", "property": "acquisition_cost", "range": { "lt": 100000 }, "sources": ["<source id>"] }
      ]
    }
  }
}
\`\`\`

- **Concepts**: \`equivalentTo\` lists conditions that are together necessary and sufficient (all must hold; then the individual belongs). \`subClassOf\` lists parents and conditions that only follow from membership. A concept a user must declare (a taxpayer, an asset) has no \`equivalentTo\`.
- **Conditions** (\`op\`): \`some\` (a value of property is isA), \`all\` (every value is isA, or notA), \`hasValue\` (property has value: true/false, a number, a term), \`union\` / \`intersection\` / \`not\` (of: concepts or conditions), \`min\` / \`max\` / \`exact\` (count of values, optional isA), \`dataSome\` / \`dataAll\` (value range: gt, gte, lt, lte with integers, or "YYYY-MM-DD" dates; dataAll needs a functional property).
- **Thresholds**: "未満" is lt, "以下" is lte, "超" is gt, "以上" is gte. Date periods use gte and lte.
- **Yes/no facts** are boolean properties tested with hasValue true or false, so an unanswered question stays unknown instead of being guessed.
- For an exhaustive list of distinct individuals use \`"oneOf":["red","blue"]\` on a concept without equivalentTo. Set the object property's range to that concept and use only listed IDs as values. On a vocabulary, set \`"distinct":true\` only when its terms are mutually distinct. Absence from a closed list can then refute a term.
- **Choices** (rules saying a taxpayer may choose a treatment) become one concept per option ("...Option"), each defined by its conditions; mutually exclusive treatments use \`not\` of the other concept.
- **Sources**: every condition derived from a provision carries \`sources\` with the source ids, and \`sources\` defines each id with its title and resource path.
- **Out of scope**: sums across many items, computed amounts and date arithmetic. Model their result as a property the application provides (for example \`used_this_year\`), and explain this limitation.
- Names use letters, digits, _ and -. Give concepts and properties Japanese labels when the source is in Japanese.`;

const ONTOLOGY: BuiltinSkillDefinition = {
  id: "ontology",
  name: "ontology",
  description: "Create, edit, validate and test standalone rule ontologies from notes or natural language. No OKF bundle needed.",
  instructions: `# Standalone ontology
1. Extract only rules supplied by the user or the chosen source. Ask about ambiguous boundaries. Preserve source references when available. Do not invent facts or sources.
2. Draft onto-schema/1 JSON. Use validate_ontology with ontology (JSON string) and no bundleId. Correct errors and review warnings.
3. Test representative and boundary cases by passing facts (JSON string with individuals and their types and values) to validate_ontology. Check the test results against the expected outcomes. Report missing information.
4. Offer the validated Markdown document as a standalone note with type: Ontology frontmatter. The user can save and select it from the validation card. Only write or edit notes when requested and permitted. No index.md is needed.
5. Use describe_ontology and classify_with_ontology with ontologyId for selected standalone files. Keep unknown distinct from refuted.
6. For an update, preserve unrelated rules, names, comments, sources and tests. Validate the complete revision and its tests. Ask the user to select the existing file under Save to, review the changes and confirm the overwrite. Do not overwrite the file with a note tool or claim it has been saved.

${ONTOLOGY_FORMAT}`,
  references: [],
};

const OKF_ONTOLOGY: BuiltinSkillDefinition = {
  id: "okf-ontology",
  name: "okf-ontology",
  description: "Compile an OKF knowledge bundle's rules (concepts with conditions, thresholds and cited sources) into an ontology (ontology.md) that classify_with_ontology can run. Use when the user asks to turn a bundle into an ontology, to make its rules machine-checkable, or to update the ontology after the bundle changed.",
  instructions: `# OKF Ontology Skill

You turn the rules of an OKF bundle into an OWL ontology saved as JSON-LD. A program (onto-ts) then judges facts with it. Write only rules the bundle states and cite their sources.

## Steps

1. Read the bundle index, then every rule document (types such as Tax Rule, Decision Procedure, Concept) with read_okf_document. Note each document's frontmatter \`sources\` (id, resource, title) and thresholds.
2. Draft the ontology JSON (format below).
3. Call validate_ontology with the JSON and the bundleId. Fix every reported issue (each has a JSON path) and every warning you can, then validate again until it is valid with no warnings you could fix.
4. For a new ontology, offer the validated document as ontology.md in the bundle folder at suggestedPath. For an existing ontology.md, preserve its sources, comments and tests, validate the complete revision, then have the user select the existing file in Review and save, review the changes and confirm the overwrite. Do not overwrite it via a note tool. Without suggestedPath the bundle is outside the vault. Show the document and tell the user to save it as ontology.md in the bundle folder.
5. Tell the user what the ontology covers and what it leaves out (sums over many items, amounts to compute, unverified provisions).

${ONTOLOGY_FORMAT}`,
  references: [],
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const ALL_BUILTIN_SKILLS: BuiltinSkillDefinition[] = [
  OBSIDIAN_MARKDOWN,
  JSON_CANVAS,
  BASE,
  SKILL_CREATOR,
  OKF_ONTOLOGY,
  ONTOLOGY,
];

/**
 * Built-in skills a first chat starts with. None: the empty chat suggests the
 * skill that fits the open file instead of switching one on by default.
 */
export const DEFAULT_BUILTIN_SKILL_IDS: readonly string[] = [];

/** Get the folder path used as identifier for a built-in skill. */
export function builtinFolderPath(id: string): string {
  return `${BUILTIN_SKILL_PREFIX}${id}`;
}

/** Check if a folder path refers to a built-in skill. */
export function isBuiltinSkillPath(folderPath: string): boolean {
  return folderPath.startsWith(BUILTIN_SKILL_PREFIX);
}

/** Get metadata for all built-in skills. */
export function getBuiltinSkillMetadata(): SkillMetadata[] {
  return ALL_BUILTIN_SKILLS.map(skill => ({
    name: skill.name,
    description: skill.description,
    folderPath: builtinFolderPath(skill.id),
    skillFilePath: `${builtinFolderPath(skill.id)}/SKILL.md`,
    workflows: [],
    scripts: [],
  }));
}

/** Load a built-in skill by its folder path. Returns null if not found. */
export function loadBuiltinSkill(folderPath: string): LoadedSkill | null {
  if (!isBuiltinSkillPath(folderPath)) return null;

  const id = folderPath.slice(BUILTIN_SKILL_PREFIX.length);
  const skill = ALL_BUILTIN_SKILLS.find(s => s.id === id);
  if (!skill) return null;

  return {
    name: skill.name,
    description: skill.description,
    folderPath,
    skillFilePath: `${folderPath}/SKILL.md`,
    workflows: [],
    scripts: [],
    instructions: skill.instructions.split(SKILLS_FOLDER_PLACEHOLDER).join(currentSkillsFolder()),
    references: skill.references,
  };
}

/** The host's configured skills folder (falls back to "skills"). */
function currentSkillsFolder(): string {
  return workflowHost().getSkillsFolder().trim().replace(/\/+$/, "") || "skills";
}

/** Get all built-in skill IDs. */
export function getBuiltinSkillIds(): string[] {
  return ALL_BUILTIN_SKILLS.map(s => s.id);
}

/** Resolve a portable capability name used by runtime skill contributions. */
export function loadBuiltinSkillByCapability(capability: string): LoadedSkill | null {
  const id = capability === "obsidian-bases" ? "base" : capability;
  return loadBuiltinSkill(builtinFolderPath(id));
}
