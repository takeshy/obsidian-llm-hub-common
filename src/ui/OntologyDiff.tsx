import { structuredPatch } from "diff";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { checkOntologyRevision, extractOntologyTests } from "onto-ts";
import { validateDocument } from "../skills/decisionTable.js";
import { t } from "../i18n/index.js";
import type { OntologyTarget } from "./ontologyUpdate.js";

/** Replay the original cases even if a proposed edit replaces their expectations. */
export function reviewRevision(before: string, after: string) {
  const original = validateDocument(before), candidate = validateDocument(after);
  if (!original.ok || !candidate.ok) return null;
  return checkOntologyRevision(original.schema, candidate.schema, extractOntologyTests(before), {
    candidateTests: extractOntologyTests(after), failOnBasisChange: true,
  });
}

function Revision({ before, after }: { before: string; after: string }) {
  const review = useMemo(() => {
    try { return reviewRevision(before, after); } catch { return null; }
  }, [before, after]);
  if (!review) return <div className="ontology-issue">{t("ontology.uncomparable")}</div>;
  const { comparison: c, compatibility, coverageDrops } = review;
  const changes = c.comparisons.filter(row => row.changed || row.basisChanged || !row.comparable);
  const decisions = c.decisions;
  const decisionChanges = decisions?.comparisons.filter(row => row.changed || row.basisChanged) ?? [];
  const unavailable = c.uncomparable + (decisions?.errors.length ?? 0);
  const metrics = [
    [t("ontology.changedResults"), c.changed], [t("ontology.regressions"), c.regressions],
    [t("ontology.basisChanges"), c.basisChanges + (decisions?.basisChanges ?? 0)],
    [t("ontology.decisionChanges"), decisions?.changed ?? 0], [t("ontology.uncomparable"), unavailable],
    [t("ontology.coverageDrops"), coverageDrops.length],
  ] as const;
  return <section className="ontology-card">
    <strong>{t("ontology.revision")}</strong>
    {!compatibility.compatible && <div className="ontology-issue">{t("ontology.incompatible")}</div>}
    {!c.before.checks.length && <div>{t("ontology.noBaseline")}</div>}
    {metrics.filter(([, count]) => count > 0).map(([name, count]) =>
      <div key={name} className="ontology-issue">{name} · {count}</div>)}
    {!!c.before.checks.length && <div>{t("ontology.matched", { passed: c.after.passed, total: c.before.checks.length })}</div>}
    {!!decisionChanges.length && <details>
      <summary>{t("ontology.decision")}</summary>
      {decisionChanges.map(row => <div key={JSON.stringify([row.caseNumber, row.individual])}>
        #{row.caseNumber} · {row.individual} · {row.before.outcome ?? t("ontology." + row.before.status)}
        {" → "}{row.after.outcome ?? t("ontology." + row.after.status)}
        {row.basisChanged && " · " + t("ontology.basisChanges")}
        {(row.before.selected.length > 0 || row.after.selected.length > 0) &&
          <div>{row.before.selected.join(", ") || "—"} → {row.after.selected.join(", ") || "—"}</div>}
      </div>)}
    </details>}
    {!!changes.length && <details>
      <summary>{t("ontology.details")}</summary>
      {changes.map(row => <div key={JSON.stringify([row.caseNumber, row.individual, row.concept])}>
        #{row.caseNumber} · {row.individual} / {row.concept} · {row.before ?? "—"} → {row.after ?? "—"}
        {row.basisChanged && " · " + t("ontology.basisChanges")}</div>)}
    </details>}
  </section>;
}

export function OntologyDiff({ target, after }: { target: OntologyTarget; after: string }) {
  const { path, before } = target;
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: "start" });
  }, []);
  const { hunks } = useMemo(() => structuredPatch(path, path, before, after, "", "", { context: 3 }),
    [path, before, after]);
  return <div className="ontology-diff">
    <h3 ref={heading} tabIndex={-1}>{t("ontology.review")}</h3>
    <strong>{path}</strong>
    <Revision before={before} after={after} />
    <div className="ontology-toolbar">
      <span className="ontology-refuted">− {t("ontology.before")}</span>
      <span className="ontology-entailed">+ {t("ontology.after")}</span>
    </div>
    <div className="ontology-diff-lines" tabIndex={0} role="region" aria-label={t("ontology.review")}>
      {hunks.map((hunk, i) => <div key={i}>
        <div className="ontology-hunk">@@ −{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@</div>
        {hunk.lines.map((line, j) => <div key={j}
          className={line.startsWith("+") ? "ontology-insert" : line.startsWith("-") ? "ontology-delete" : undefined}>{line}</div>)}
      </div>)}
    </div>
  </div>;
}
