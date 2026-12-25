import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { TFile, type App } from "obsidian";
import { decryptFileContent, encryptFileContent, encryptPrivateKey, generateKeyPair, isEncryptedFile } from "../core/crypto.js";
import { cryptoCache } from "../core/cryptoCache.js";
import { WorkflowExecutor } from "./executor.js";
import { configureWorkflowHost, workflowHost, type WorkflowHost } from "./host.js";
import { parseWorkflowFromMarkdown } from "./parser.js";
import type { ExecutionRecord } from "./types.js";

const notices = vi.hoisted(() => [] as string[]);
vi.mock("obsidian", async original => ({
  ...await original<typeof obsidian>(), parseYaml: JSON.parse,
  Notice: class { constructor(message: string) { notices.push(message); } },
}));

const SECRET = "classified";
const markdown = (nodes: unknown[]) => "```workflow\n" + JSON.stringify({ nodes }) + "\n```";
const read = { id: "read", type: "note-read", path: "secret.md", saveTo: "secret" };
const copy = { id: "copy", type: "variable", name: "copy", value: "{{secret}}!" };
const fail = { id: "fail", type: "json", source: "secret", saveTo: "parsed" };
let keys: { publicKey: string; encryptedPrivateKey: string; salt: string };
let previousHost: WorkflowHost;

beforeEach(async () => {
  previousHost = workflowHost();
  const { publicKey, privateKey } = await generateKeyPair();
  keys = { publicKey, ...await encryptPrivateKey(privateKey, "password") };
  cryptoCache.setPassword("password");
  notices.length = 0;
});

afterEach(() => {
  configureWorkflowHost(previousHost);
  cryptoCache.clear();
});

/** Runs with real history storage and returns every history file that was written. */
async function run(nodes: unknown[], options: { encryptHistory?: boolean; file?: string; plain?: boolean; sub?: unknown[] } = {}) {
  configureWorkflowHost({ ...previousHost,
    getHistoryEncryption: () => ({ enabled: true, encryptWorkflowHistory: !!options.encryptHistory, ...keys }) as never });
  const file = options.file ?? "secret.md";
  const contents: Record<string, string> = {
    [file]: options.plain ? SECRET : await encryptFileContent(SECRET, keys.publicKey, keys.encryptedPrivateKey, keys.salt),
    ...(options.sub ? { "sub.md": markdown(options.sub) } : {}),
  };
  const files = new Map(Object.keys(contents).map(path => [path, Object.assign(new TFile(), { path })]));
  const written = new Map<string, string>();
  const app = { vault: {
    getAbstractFileByPath: (path: string) => files.get(path) ?? null,
    read: async (f: TFile) => contents[f.path],
    adapter: {
      exists: async () => true, list: async () => ({ files: [...written.keys()], folders: [] }),
      read: async (path: string) => written.get(path), write: async (path: string, data: string) => { written.set(path, data); },
    },
  } } as unknown as App;
  const error = await new WorkflowExecutor(app).execute(parseWorkflowFromMarkdown(markdown(nodes)), { variables: new Map() }, undefined,
    { workflowPath: "check.md", recordHistory: true }, { promptForFile: async () => file } as never)
    .then(() => undefined, (e: Error) => e);
  return { error, saved: [...written.entries()] };
}

it.each<[string, unknown[], Parameters<typeof run>[1]]>([
  ["a note", [read, copy], {}],
  ["a .md.encrypted note", [read, copy], { file: "secret.md.encrypted" }],
  ["a note before an error", [read, fail], {}],
  ["a file chosen in a prompt", [{ id: "pick", type: "prompt-file", saveTo: "secret" }, copy], {}],
  ["a note in a sub-workflow", [{ id: "sub", type: "workflow", path: "sub.md" }, copy], { sub: [read] }],
  ["a note in a failing sub-workflow", [{ id: "sub", type: "workflow", path: "sub.md" }], { sub: [read, fail] }],
])("does not save history and asks to encrypt it after decrypting %s", async (_name, nodes, options) => {
  const { saved } = await run(nodes, options);
  expect(saved).toEqual([]);
  expect(notices).toEqual([expect.stringContaining('"Encrypt workflow execution logs"')]);
});

it("saves the complete run, including retry data, when history encryption is on", async () => {
  const { error, saved } = await run([read, copy, fail], { encryptHistory: true });
  expect(error).toBeDefined();
  expect(notices).toEqual([]);
  expect(saved).toHaveLength(1);
  const [path, content] = saved[0];
  expect(path).toMatch(/\.json\.encrypted$/);
  expect(isEncryptedFile(content)).toBe(true);
  expect(content).not.toContain(SECRET);
  const record = JSON.parse(await decryptFileContent(content, "password")) as ExecutionRecord;
  expect(record).toMatchObject({ status: "error", errorNodeId: "fail", variablesSnapshot: { secret: SECRET } });
  expect(record.steps.map(step => step.output)).toEqual([SECRET, `${SECRET}!`, undefined]);
});

it("still saves plain-text history without a notice when nothing was decrypted", async () => {
  const { saved } = await run([read, copy], { plain: true });
  expect(notices).toEqual([]);
  expect(saved).toHaveLength(1);
  expect(JSON.parse(saved[0][1])).toMatchObject({ status: "completed", steps: [{ output: SECRET }, { output: `${SECRET}!` }] });
});
