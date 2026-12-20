import { structuredPatch } from "diff";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { t } from "../i18n/index.js";
import type { OntologyTarget } from "./ontologyUpdate.js";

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
