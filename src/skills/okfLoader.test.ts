import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

vi.mock("obsidian", () => ({
  parseYaml: (source: string) => Object.fromEntries(source.split(/\r?\n/).flatMap(line => {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*["']?(.*?)["']?\s*$/);
    return match ? [[match[1], match[2]]] : [];
  })),
}));

import {
  buildBuiltinOkfSystemPrompt,
  buildOkfSystemPrompt,
  configureBuiltinOkf,
  discoverOkfBundles,
  readOkfDocument,
} from "./okfLoader.js";

// Stands in for the help bundle a plugin generates and registers at load.
const BUILTIN_OKF_BUNDLE_ID = "builtin:help";
configureBuiltinOkf({
  id: BUILTIN_OKF_BUNDLE_ID,
  name: "Plugin help",
  documents: [
    {
      path: "index.md",
      type: "index",
      title: "Plugin help",
      description: "What the plugin can do",
      tags: [],
      body: "- [OKF](features/okf.md) — knowledge bundles",
    },
    {
      path: "features/okf.md",
      type: "feature",
      title: "OKF",
      description: "Knowledge bundles",
      tags: ["okf"],
      body: "OKF bundles are progressive-disclosure documents.",
    },
  ],
});
import { executeReadOkfDocumentTool } from "./okfDocumentTool.js";

function makeApp(files: Record<string, string>): App {
  const entries = Object.keys(files).map(path => ({ path, extension: "md" }));
  return { vault: { getFolderByPath: (root: string) => ({ children: entries.filter(f => f.path.startsWith(root + "/")) }), cachedRead: async (file: { path: string }) => files[file.path] } } as unknown as App;
}

describe("dynamic OKF loading", () => {
  let app: App;
  beforeEach(() => {
    app = makeApp({
      "Knowledge/team/index.md": "---\ntitle: Team Guide\ndescription: Main index\n---\n# Team\n\n- [Details](./details.md)\n- [Topics](./topics/)",
      "Knowledge/team/details.md": "---\ntitle: Details\n---\n# Details\n\nFirst paragraph.\n\n- item one\n- item two",
      "Knowledge/team/topics/index.md": "---\ntitle: Topics\n---\n# Topics",
      "Knowledge/team/log.md": "private change history",
    });
  });

  it("injects only a bundle index while preserving Markdown", async () => {
    const prompt = await buildOkfSystemPrompt(app, "Knowledge", ["team"]);
    expect(prompt).toContain("bundleId=team");
    expect(prompt).toContain("# Team\n\n- [Details]");
    expect(prompt).not.toContain("First paragraph");
  });

  it("reads documents and directory indexes on demand", async () => {
    expect((await readOkfDocument(app, "Knowledge", "team", "/details.md"))?.body).toContain("First paragraph.\n\n- item one");
    expect((await readOkfDocument(app, "Knowledge", "team", "./topics/"))?.path).toBe("team/topics/index.md");
  });

  it("distinguishes the configured vault folder from paths for read_okf_document", async () => {
    const root = "Work/Team Library";
    const vault = makeApp({
      "Knowledge/team/index.md": "Old index",
      "Knowledge/team/details.md": "Old rules",
      [`${root}/team/index.md`]: "[Rules](./details.md)",
      [`${root}/team/details.md`]: "Current rules",
      [`${root}/group/second/index.md`]: "Another index",
    });
    const ids = ["team", "group/second"];
    const prompt = await buildOkfSystemPrompt(vault, "Work\\Team Library/", ids);
    expect(prompt).toContain('Knowledge folder (vault-relative): "Work/Team Library"');
    expect(prompt).toContain('Bundle folder (vault-relative): "Work/Team Library/team"');
    expect(prompt).toContain('Bundle folder (vault-relative): "Work/Team Library/group/second"');
    expect(prompt).toContain("bundle-relative");
    expect(prompt).not.toContain("Knowledge/");
    expect(prompt).not.toContain("Old index");
    const result = await executeReadOkfDocumentTool(vault, root, ids, "team", "./details.md");
    expect(result).toMatchObject({ path: "details.md", body: "Current rules" });
    expect(await executeReadOkfDocumentTool(vault, root, ids, "team", result.path as string, 1, 1))
      .toMatchObject({ path: "details.md", body: "Current rules" });
    expect(await executeReadOkfDocumentTool(vault, root, ids, "team", "Knowledge/team/details.md"))
      .toMatchObject({ error: expect.stringContaining("bundle-relative") });
  });

  it("shows an empty bundleId and the folder itself for a root index", async () => {
    const vault = makeApp({ "Docs/index.md": "[Rules](rules.md)", "Docs/rules.md": "Rule" });
    const prompt = await buildOkfSystemPrompt(vault, "Docs", [""]);
    expect(prompt).toContain('bundleId=""');
    expect(prompt).toContain('Bundle folder (vault-relative): "Docs"');
    expect(await executeReadOkfDocumentTool(vault, "Docs", [""], "", "rules.md"))
      .toMatchObject({ path: "rules.md", body: "Rule" });
  });

  it("does not expose nested indexes as bundles", async () => {
    await expect(discoverOkfBundles(app, "Knowledge")).resolves.toEqual([{ id: "team", name: "Team Guide" }]);
  });

  it("rejects logs, traversal, and inactive bundles", async () => {
    await expect(readOkfDocument(app, "Knowledge", "team", "log.md")).resolves.toBeNull();
    await expect(readOkfDocument(app, "Knowledge", "team", "../other.md")).resolves.toBeNull();
    await expect(executeReadOkfDocumentTool(app, "Knowledge", [], "team", "details.md"))
      .resolves.toEqual({ error: "OKF bundle is not active: bundleId=team" });
  });

  it("loads built-in documents on demand", async () => {
    const prompt = buildBuiltinOkfSystemPrompt();
    expect(prompt).toContain(`bundleId=${BUILTIN_OKF_BUNDLE_ID}`);
    expect(prompt).not.toContain("vault-relative):");
    expect(prompt).not.toContain("# OKF knowledge sources");
    const doc = await readOkfDocument(app, null, BUILTIN_OKF_BUNDLE_ID, "features/okf.md");
    expect(doc?.body).toContain("progressive-disclosure documents");
  });

  it("reads an inclusive line range from an OKF document", async () => {
    const result = await executeReadOkfDocumentTool(app, "Knowledge", ["team"], "team", "details.md", 3, 5);

    expect(result).toMatchObject({ body: "First paragraph.\n\n- item one\n", startLine: 3, endLine: 5, totalLines: 6 });
  });
});

describe("external OKF paths", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["/private/example", "C:\\private\\example", "\\\\host\\private\\example"])(
    "keeps %s out of model prompts and file errors",
    async root => {
      const readdir = vi.fn().mockResolvedValue([
        { name: "index.md", isDirectory: () => false, isFile: () => true },
      ]);
      const readFile = vi.fn().mockResolvedValue("External index");
      vi.stubGlobal("window", { require: () => ({ promises: { readdir, readFile } }) });
      const app = makeApp({});
      const prompt = await buildOkfSystemPrompt(app, root, [""]);
      expect(prompt).toContain("External index");
      expect(prompt).not.toContain("private");
      expect(prompt).not.toContain("vault-relative):");

      const error = new Error(`EACCES: ${root}`);
      readFile.mockRejectedValue(error);
      const fileError = await buildOkfSystemPrompt(app, root, [""]);
      expect(fileError).not.toContain("private");
      expect(fileError).toContain("Failed to load");
      const toolError = await executeReadOkfDocumentTool(app, root, [""], "", "index.md");
      expect(toolError.error).toBeTruthy();
      expect(toolError.error).not.toContain("private");
      readdir.mockRejectedValue(error);
      const directoryError = await buildOkfSystemPrompt(app, root, [""]);
      expect(directoryError).not.toContain("private");
      expect(directoryError).toContain("Failed to load");
    },
  );
});
