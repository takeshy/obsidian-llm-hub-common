import { FuzzySuggestModal, Notice, TFile, type App, type Menu, type Plugin } from "obsidian";
import { extractOntologyJSON, validateOntology } from "onto-ts";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { BookOpen, Diamond } from "lucide-preact";
import { ChipSelector, type ChipChoice } from "../ChipSelector.js";
import { t } from "../i18n/index.js";
import type { OkfBundle } from "../skills/okfLoader.js";
import { DEFAULT_KNOWLEDGE_FOLDER, knowledgeFiles } from "../skills/knowledgeFolder.js";
import { inspectOntology, OntologyContext, showOntology, type OntologyChat } from "./OntologyPanel.js";

const supported = (file: TFile) => /^(md|jsonld|json)$/i.test(file.extension);
const markedOntology = (app: App, file: TFile) =>
  String(app.metadataCache.getFileCache(file)?.frontmatter?.type).toLowerCase() === "ontology";
const mountedChats = new WeakMap<Plugin, OntologyChat>();

/** File commands also work when the chat was closed. Validation and testing stay local. */
export function registerOntologyCommands(plugin: Plugin, reveal: () => Promise<void>) {
  const { app } = plugin;
  const send = async (run: (chat: OntologyChat) => void) => {
    try {
      await reveal();
      const chat = mountedChats.get(plugin);
      if (chat) run(chat);
      else new Notice(t("ontology.chatError"));
    } catch { new Notice(t("ontology.chatError")); }
  };
  const actions = ["use", "validate", "test", "showOverview", "generate"] as const;
  const run = async (action: typeof actions[number], file: TFile, editorText?: string) => {
    try {
      if (action === "generate") {
        const content = editorText ?? await app.vault.cachedRead(file);
        await send(chat => chat.draft(file.path + "\n\n" + content));
        return;
      }
      await inspectOntology(mountedChats.get(plugin) ?? {
        app, files: [],
        select: chosen => void send(chat => chat.select(chosen)),
        remove: () => {}, draft: () => {},
      }, file, action, action === "showOverview" ? editorText : undefined);
    } catch { new Notice(t("ontology.error")); }
  };
  for (const action of actions) {
    plugin.addCommand({
      id: action === "showOverview" ? "ontology-overview" : "ontology-" + action, name: t("ontology." + action),
      checkCallback(checking) {
        const file = app.workspace.getActiveFile();
        if (!file || !supported(file)) return false;
        if (!checking) void run(action, file);
        return true;
      },
    });
  }
  const addActions = (menu: Menu, file: TFile, editorText?: string) => {
    for (const action of actions) {
      menu.addItem(item => item.setIcon("network").setTitle(plugin.manifest.name + " · " + t("ontology." + action))
        .onClick(() => void run(action, file, editorText)));
    }
  };
  plugin.registerEvent(app.workspace.on("file-menu", (menu, file) => {
    if (file instanceof TFile && supported(file)) addActions(menu, file);
  }));
  plugin.registerEvent(app.workspace.on("editor-menu", (menu, editor, { file }) => {
    if (!file || file.extension !== "md") return;
    const text = editor.getValue();
    if (!markedOntology(app, file)) {
      const definition = extractOntologyJSON(text);
      if (!definition || !validateOntology(definition).ok) return;
    }
    addActions(menu, file, text);
  }));
}

export function useOntologyChat(plugin: Plugin, draft: OntologyChat["draft"], getKnowledgeFolder?: () => string) {
  const [files, setFiles] = useState<TFile[]>([]);
  const clear = useCallback(() => setFiles([]), []);
  const remove = useCallback((file: TFile) => setFiles(prev => prev.filter(f => f !== file)), []);
  const select = useCallback((file: TFile) => setFiles(prev => prev.includes(file) ? prev : [...prev, file]), []);
  useEffect(() => {
    const vault = plugin.app.vault;
    const deleted = vault.on("delete", file => { if (file instanceof TFile) remove(file); });
    const renamed = vault.on("rename", file => {
      if (file instanceof TFile) setFiles(prev => prev.includes(file) ? prev.filter(supported) : prev);
    });
    return () => { vault.offref(deleted); vault.offref(renamed); };
  }, [plugin, remove]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const folderRef = useRef(getKnowledgeFolder);
  folderRef.current = getKnowledgeFolder;
  const chat = useMemo(() => ({
    knowledgeFolder: () => folderRef.current?.() || DEFAULT_KNOWLEDGE_FOLDER,
    app: plugin.app, files, select, remove, draft: (source?: string) => draftRef.current(source), clear,
  }), [plugin, files, select, remove, clear]);
  useLayoutEffect(() => {
    mountedChats.set(plugin, chat);
    return () => { if (mountedChats.get(plugin) === chat) mountedChats.delete(plugin); };
  }, [plugin, chat]);
  return chat;
}

class PickFile extends FuzzySuggestModal<TFile> {
  constructor(private chat: OntologyChat) {
    super(chat.app);
    this.setPlaceholder(t("ontology.pick"));
  }
  getItems() { return this.app.vault.getFiles().filter(supported); }
  getItemText(file: TFile) { return file.path; }
  onChooseItem(file: TFile) { void inspectOntology(this.chat, file, "use"); }
}

/** Consult cached metadata only when opened. Other notes can always be picked explicitly. */
export function discoverOntologies(app: App, root = DEFAULT_KNOWLEDGE_FOLDER) {
  return knowledgeFiles(app, root).filter(file => {
    if (!supported(file)) return false;
    if (file.extension.toLowerCase() === "jsonld" || /^(?:ontology|.+\.ontology)$/i.test(file.basename) || /(^|\/)Ontologies\//i.test(file.path)) return true;
    return file.extension === "md" && markedOntology(app, file);
  }).sort((a, b) => a.path.localeCompare(b.path));
}

interface Props {
  classPrefix: string;
  bundles: OkfBundle[];
  activeBundleIds: string[];
  onToggleBundle: (id: string) => void;
  disabled?: boolean;
}

export function KnowledgeSelector({ classPrefix: p, bundles, activeBundleIds, onToggleBundle, disabled }: Props) {
  const chat = useContext(OntologyContext);
  const [discovered, setDiscovered] = useState<TFile[]>([]);
  if (!chat) return null;
  const { app, files } = chat;
  const candidates = [...new Set([...files, ...discovered])].filter(f => files.includes(f) || app.vault.getFileByPath(f.path) === f);
  const choices: ChipChoice[] = bundles.map(bundle => ({
    id: "okf:" + bundle.id, name: bundle.name, group: "okf",
    description: bundle.builtin ? t("okf.builtinHelpDescription") : bundle.id || bundle.name,
    chipTitle: bundle.id || bundle.name, badge: bundle.builtin ? "built-in" : bundle.hasOntology ? "Ontology" : undefined,
    removeTitle: t("ontology.remove"),
  }));
  for (const file of candidates) {
    const title = app.metadataCache.getFileCache(file)?.frontmatter?.title;
    choices.push({
      id: "file:" + file.path, group: "files", icon: <Diamond size={12} />,
      name: typeof title === "string" && title ? title : file.basename,
      chipTitle: file.path, description: file.path, removeTitle: t("ontology.remove"),
      open: { title: t("ontology.test"), onOpen: () => void inspectOntology(chat, file, "test") },
    });
  }
  return <ChipSelector classPrefix={p} className={p + "-okf-selector"} ownerDocument={activeDocument}
    icon={<span className="ontology-label"><BookOpen size={14} />{t("ontology.knowledge")}</span>} addLabel={t("ontology.knowledge")} disabled={disabled}
    groups={{ label: t("ontology.knowledge"), all: t("ontology.all"), options: [
      { id: "okf", label: "OKF" }, { id: "files", label: t("ontology.files") },
    ] }}
    choices={choices} activeIds={[...activeBundleIds.map(id => "okf:" + id), ...files.map(file => "file:" + file.path)]}
    onOpen={() => setDiscovered(discoverOntologies(app, chat.knowledgeFolder?.()))} onClose={() => setDiscovered([])}
    actions={[
      { label: t("ontology.pick"), run: () => new PickFile(chat).open() },
      { label: t("ontology.create"), run: () => showOntology(chat) },
    ]}
    onToggle={id => {
      if (id.startsWith("okf:")) return onToggleBundle(id.slice(4));
      const file = candidates.find(f => "file:" + f.path === id);
      if (file && files.includes(file)) chat.remove(file);
      else if (file) void inspectOntology(chat, file, "use");
    }}
  />;
}
