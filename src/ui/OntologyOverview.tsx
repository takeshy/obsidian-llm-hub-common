import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { worldFromFacts, type OntologyTestJSON, type Schema, type SchemaJSON } from "onto-ts";
import { engineCase } from "../skills/decisionTable.js";
import { t } from "../i18n/index.js";
import { overviewBoard, overviewCanvas, ruleGraph, type Board } from "./overviewBoard.js";

function RuleMap({ board, fit, onOpen }: { board: Board; fit: boolean; onOpen(name: string): void }) {
  const map = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [paths, setPaths] = useState<string[]>([]);
  useLayoutEffect(() => {
    const root = map.current!;
    const viewport = root.parentElement!;
    const cards = new Map(Array.from(root.querySelectorAll<HTMLElement>("[data-concept]"), el => [el.dataset.concept, el]));
    function connect() {
      if (!root.offsetWidth) return;
      setScale(Math.min(1, viewport.clientWidth / root.offsetWidth, viewport.clientHeight / root.offsetHeight));
      // Offset coordinates stay in the unscaled SVG coordinate system.
      setPaths(board.links.map(({ from, to }) => {
        const start = cards.get(from)!, end = cards.get(to)!;
        const x = start.offsetLeft + start.offsetWidth, y = start.offsetTop + start.offsetHeight / 2;
        const u = end.offsetLeft - 5, v = end.offsetTop + end.offsetHeight / 2;
        const bend = Math.max(20, (u - x) / 2);
        // Route a cycle through the gap above the cards instead of crossing them.
        const top = Math.min(start.offsetTop, end.offsetTop) - 12;
        const path = u > x ? `C${x + bend} ${y} ${u - bend} ${v} ${u} ${v}`
          : `h16 V${top} H${u - 16} V${v} H${u}`;
        return `M${x} ${y}${path}m-6 -4l6 4l-6 4`;
      }));
    }
    connect();
    const observer = new ResizeObserver(connect);
    observer.observe(viewport);
    observer.observe(root);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [board]);

  return <div className={"ontology-map-scroll" + (fit ? " is-fit" : "")} tabIndex={0} aria-label={t("ontology.overview")}>
    <div className="ontology-map" ref={map} style={fit ? { transform: `scale(${scale})` } : undefined}>
      <svg aria-hidden="true">{board.links.map((link, i) =>
        <path key={i} d={paths[i]} stroke-dasharray={link.required ? "5 4" : undefined} />)}</svg>
      {board.columns.map((column, i) => <div key={i} className="ontology-map-column">
        {column.map(card =>
          <button key={card.name} type="button" data-concept={card.name} data-status={card.status}
            className={"ontology-map-card" + (card.dimmed ? " is-dimmed" : "")} onClick={() => onOpen(card.name)}>
            <strong>{card.label}</strong>
            {card.name !== card.label && <small>{card.name}</small>}
            {card.lines.map(({ text, value }, n) => <span key={n}>{text}
              {value !== undefined && <b>{value}</b>}</span>)}
          </button>)}
      </div>)}
    </div>
  </div>;
}

interface Props {
  model: SchemaJSON;
  schema: Schema;
  result?: { individual: string; concept: string; test: OntologyTestJSON };
  onOpen(name: string): void;
  onExport(json: string): Promise<string>;
  children: preact.ComponentChildren;
}

export function OntologyOverview({ model, schema, result, onOpen, onExport, children }: Props) {
  const [fit, setFit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const graph = useMemo(() => ruleGraph(model), [model]);
  const { test, individual, concept } = result ?? {};
  const board = useMemo(() => {
    if (!test || !individual || !concept) return overviewBoard(graph, model);
    const { expected, ...facts } = engineCase(test);
    const snapshot = worldFromFacts(schema, facts).reason();
    return overviewBoard(graph, model, { snapshot, individual, concept });
  }, [graph, model, schema, test, individual, concept]);

  const save = async () => {
    if (busy) return;
    setBusy(true); setError(""); setSaved("");
    try { setSaved(await onExport(overviewCanvas(board))); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };

  if (!graph.nodes.size) return <p>{t("ontology.noConcepts")}</p>;
  return <div className="ontology-overview">
    <div className="ontology-toolbar">
      {children}
      <button type="button" onClick={() => setFit(!fit)}>{t(fit ? "ontology.fullSize" : "ontology.fitMap")}</button>
      <button type="button" disabled={busy} onClick={() => void save()}>{t("ontology.exportCanvas")}</button>
    </div>
    <small>{t("ontology.overviewHint")} {result && t("ontology.exportTrace")}</small>
    {saved && <div role="status">{t("ontology.canvasSaved")} · {saved}</div>}
    {error && <div role="alert" className="ontology-issue">{error}</div>}
    <RuleMap board={board} fit={fit} onOpen={onOpen} />
  </div>;
}
