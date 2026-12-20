// Package the exact form used by the chat workbench, without its chat or workflow dependencies.
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const target = resolve(process.argv[2] ?? ".");
const { version, license, dependencies, peerDependencies } = JSON.parse(await readFile("package.json", "utf8"));
const dir = await mkdtemp(join(tmpdir(), "obsidian-form-"));
try {
  await writeFile(join(dir, "package.json"), JSON.stringify({
    name: "obsidian-ontology-form", version, license, type: "module", main: "index.js", types: "index.d.ts",
    peerDependencies: { "onto-ts": dependencies["onto-ts"], preact: peerDependencies.preact },
  }, null, 2) + "\n");
  await copyFile("LICENSE", join(dir, "LICENSE"));
  await copyFile("ontology-form.css", join(dir, "styles.css"));
  for (const module of ["index", "fields", "decisionTable", "model", "jpTax"]) {
    for (const ext of [".js", ".d.ts"]) {
      await copyFile("dist/ontology-form/" + module + ext, join(dir, module + ext));
    }
  }
  execFileSync(process.execPath, [process.env.npm_execpath, "pack", "--ignore-scripts", "--pack-destination", target],
    { cwd: dir, stdio: "inherit" });
} finally {
  await rm(dir, { recursive: true, force: true });
}
