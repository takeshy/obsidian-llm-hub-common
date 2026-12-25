import type { ClassificationStatus, SchemaJSON, Snapshot } from "onto-ts";
// Studio 1.5 ships the browser model without a public subpath. Keep this import
// isolated and pin/bundle Studio alongside onto-ts so it resolves in dist too.
import { overview, traceOverview, type Overview } from "../../node_modules/onto-ts-studio/dist/editor-overview-model.js";
import { getLocale, t } from "../i18n/index.js";

interface Card {
  name: string;
  label: string;
  lines: { text: string; value?: string }[];
  status?: ClassificationStatus;
  dimmed: boolean;
}
interface Link { from: string; to: string; required: boolean }
export interface Board { columns: Card[][]; links: Link[] }

export function ruleGraph(model: SchemaJSON): Overview {
  const graph = overview(model, getLocale() === "ja" ? "ja" : "en");
  // Keep even standalone classes visible, including ontologies with no rules.
  const nodes = new Map(graph.nodes);
  for (const name of graph.others) {
    nodes.set(name, { name, label: model.concepts[name].label || name, lines: [], refs: [] });
  }
  const columns = graph.columns.map(names => [...names]);
  if (graph.others.length) (columns[0] ??= []).push(...graph.others);
  return { ...graph, nodes, columns };
}

export function overviewBoard(graph: Overview, model: SchemaJSON,
  result?: { snapshot: Snapshot; individual: string; concept: string }): Board {
  const trace = result && traceOverview(graph, result.snapshot, result.individual, result.concept);
  const links: Link[] = [];
  const columns = graph.columns.map(names => names.map(name => {
    const node = graph.nodes.get(name)!;
    const hit = trace?.get(name);
    const states = hit?.individuals ?? [];
    const status = states.every(s => s.status === states[0].status) ? states[0]?.status : undefined;
    const lines: Card["lines"] = node.lines.map(({ text }, i) => {
      const values = hit?.values[i];
      if (values === undefined) return { text };
      const value = values === null ? t("ontology.unset") : values.length ? values.join(", ") : t("ontology.emptyValue");
      return { text, value };
    });
    for (const prop of model.concepts[name].properties ?? []) {
      const spec = model.properties?.[prop];
      const range = spec?.range;
      const type = range ? model.concepts[range]?.label || range : spec?.vocabulary || spec?.type || "object";
      lines.push({ text: (spec?.label || prop) + " → " + type });
    }
    if (hit && !states.length) lines.push({ text: t("ontology.noSubject") });
    for (const state of states) lines.push({ text: state.id + " · " + t("ontology." + state.status) });
    // Different paths to a concept matter for tracing, but need only one arrow.
    const targets = new Map<string, boolean>();
    for (const { to, required } of node.refs) {
      if (graph.nodes.has(to)) targets.set(to, (targets.get(to) ?? true) && required);
    }
    for (const [to, required] of targets) links.push({ from: name, to, required });
    return { name, label: node.label, lines, status, dimmed: !!trace && !hit };
  }));
  return { columns, links };
}

// Canvas text nodes render Markdown. Keep labels, literals and case data as plain text.
const escapeText = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/[\\`*_{}\[\]()<>#+.!|~$^=-]/g, "\\$&");
const colors = { entailed: "4", refuted: "1", unknown: "3" };
function lineCount(text: string) {
  const units = Array.from(text).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 1 : 2), 0);
  return Math.max(1, Math.ceil(units / 34));
}

export function overviewCanvas({ columns, links }: Board) {
  const ids = new Map<string, string>();
  const nodes = columns.flatMap((column, x) => {
    let y = 0;
    return column.map(({ name, label, status, lines }) => {
      const id = "n" + ids.size;
      ids.set(name, id);
      const body = lines.map(({ text, value }) => value === undefined ? text : text + " · " + value);
      if (label !== name) body.unshift(name);
      const text = ["**" + escapeText(label) + "**", ...body.map(escapeText)].join("  \n");
      const height = 54 + 26 * [label, ...body].reduce((n, s) => n + lineCount(s), 0);
      const node = { id, type: "text", text, x: x * 460, y, width: 360, height, color: status && colors[status] };
      y += height + 36;
      return node;
    });
  });
  const edges = links.map(({ from, to, required }, i) => ({
    id: "e" + i, fromNode: ids.get(from), toNode: ids.get(to), fromSide: "right", toSide: "left", toEnd: "arrow",
    ...(required ? { label: t("ontology.necessary") } : {}),
  }));
  return JSON.stringify({ nodes, edges }, null, 2);
}
