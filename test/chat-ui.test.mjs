import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import React, { useState, createRef } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { useVoiceConversation, configureSpeechPopupRunner } from "../dist/chat/speechPopup.js";
import { readAloud, stopReadingAloud, VOICE_CHAT_MARKER } from "../dist/chat/voiceChat.js";
import { MessageList, MessageBubble, MessageContent, Composer, InputArea, CollapsedInput, HistoryList, Attachments, ModelSelector, filterModelOptions, VaultToolMenu, ChipSelector, VaultToolButton, McpServerToggles, EnabledMcpServers, InputButtons, SearchSelector, ModelDropdown, ModelRow, HistoryLimit, SourceBadges, ToolsUsed, SkillsUsed, VaultToolSection, ChatLayout, HeaderButton, SidebarWidthButton, SaveNoteButton, VaultToolControl, ReadAloudChip, VoiceConversationChip, ChipRow } from "../dist/index.js";
import { getOpenFileAfterApplyPreference, setOpenFileAfterApplyPreference } from "../dist/ui/preferences.js";
const h = React.createElement;
const render = element => { let tree; act(() => { tree = TestRenderer.create(element); }); return tree; };
const buttons = tree => tree.root.findAllByType("button");
const baseComposer = { classPrefix: "gemini-helper", textareaRef: createRef(), textarea: { value: "draft", onChange() {} }, canSend: true, isLoading: false, onSend() {}, sendLabel: "send", stopLabel: "stop" };

test("Vault menu and edit dialog share the persisted open-file checkbox", () => {
  const storage = new Map();
  const app = { loadLocalStorage: key => storage.get(key), saveLocalStorage: (key, value) => storage.set(key, value) };
  const props = { classPrefix: "test", containerRef: createRef(), modes: [], open: true,
    writeApproval: { enabled: true, target: "", app, onToggle() {}, onChooseTarget() {} } };
  const tree = render(h(VaultToolControl, props));
  const writeRows = () => tree.root.findAllByProps({ className: "test-vault-tool-speech-row" }).map(row => row.children[0]);
  assert.deepEqual(writeRows(), ["Auto-approve note creation and edits", "Target", "Open file after applying"]);
  const checkbox = () => tree.root.findAllByType("label").find(row => row.children.includes("Open file after applying")).findByType("input");
  assert.equal(checkbox().props.checked, true);
  act(() => checkbox().props.onChange({ target: { checked: false } }));
  assert.equal(getOpenFileAfterApplyPreference(app), false);
  act(() => tree.update(h(VaultToolControl, { ...props, open: false })));
  act(() => tree.update(h(VaultToolControl, props)));
  assert.equal(checkbox().props.checked, false);
  act(() => setOpenFileAfterApplyPreference(app, true));
  assert.equal(checkbox().props.checked, true);
  act(() => tree.unmount());
});

test("mobile Gemini collapse and expand retain draft and attachments", () => {
  function MobileChat() {
    const [collapsed, setCollapsed] = useState(false);
    const [draft, setDraft] = useState("unsent draft");
    return h(InputArea, {
      classPrefix: "gemini-helper", collapsed, modifiers: ["keyboard-visible"],
      beforeInput: !collapsed && h(Attachments, { classPrefix: "gemini-helper", attachments: [{ type: "pdf", name: "note.pdf" }], pending: true }),
      composer: h(Composer, { ...baseComposer, textarea: { value: draft, onChange: e => setDraft(e.target.value) }, collapse: { collapsed, label: "collapse", onToggle: () => setCollapsed(true) } }),
      footer: collapsed && h(CollapsedInput, { classPrefix: "gemini-helper", label: "expand", onExpand: () => setCollapsed(false) }),
    });
  }
  const tree = render(h(MobileChat));
  act(() => tree.root.findByType("textarea").props.onChange({ target: { value: "edited draft" } }));
  act(() => buttons(tree).find(button => button.props.title === "collapse").props.onClick());
  assert.equal(tree.root.findAllByType("textarea").length, 0);
  assert.deepEqual(buttons(tree).map(button => button.props.title), ["expand"]);
  act(() => buttons(tree)[0].props.onClick());
  assert.equal(tree.root.findByType("textarea").props.value, "edited draft");
  assert.match(JSON.stringify(tree.toJSON()), /note.pdf/);
  act(() => tree.unmount());
});

test("composer switches send, stop and compacting without a mobile toggle by default", () => {
  let sent = 0, stopped = 0;
  const props = { ...baseComposer, onSend: () => sent++, onStop: () => stopped++ };
  const tree = render(h(Composer, props));
  act(() => buttons(tree)[0].props.onClick());
  assert.equal(sent, 1);
  act(() => tree.update(h(Composer, { ...props, isLoading: true })));
  assert.equal(buttons(tree)[0].props.title, "stop");
  act(() => buttons(tree)[0].props.onClick());
  assert.equal(stopped, 1);
  act(() => tree.update(h(Composer, { ...props, isCompacting: true, compactingLabel: "compacting" })));
  assert.equal(buttons(tree).length, 1);
  assert.equal(buttons(tree)[0].props.disabled, true);
  act(() => tree.update(h(Composer, { ...props, canSend: false })));
  assert.equal(buttons(tree)[0].props.disabled, true);
  act(() => tree.unmount());
});

test("expanded mobile composer preserves the draft and returns to the response with stop available", () => {
  const changes = [];
  const props = { ...baseComposer, expand: { label: "expand", closeLabel: "shrink", onToggle: value => changes.push(value) } };
  const tree = render(h(Composer, props));
  const toggle = () => act(() => buttons(tree)[0].props.onClick());
  toggle();
  assert.equal(tree.root.findByProps({ role: "dialog" }).findByType("textarea").props.value, "draft");
  assert.deepEqual(buttons(tree).map(button => button.props.title), ["shrink", "send"]);
  toggle();
  assert.equal(tree.root.findByType("textarea").props.value, "draft");
  assert.deepEqual(changes, [true, false]);
  toggle();
  act(() => tree.update(h(Composer, { ...props, isLoading: true, expand: undefined })));
  assert.equal(tree.root.findAllByProps({ role: "dialog" }).length, 0);
  assert.deepEqual(buttons(tree).map(button => button.props.title), ["stop"]);
  act(() => tree.unmount());
});

test("composer places the context toggle before send and keeps full collapse after it", () => {
  const tree = render(h(Composer, {
    ...baseComposer,
    contextToggle: { hidden: false, label: "hide context", onToggle() {} },
    collapse: { collapsed: false, label: "collapse all", onToggle() {} },
  }));
  assert.deepEqual(buttons(tree).map(button => button.props.title), ["hide context", "send", "collapse all"]);
});

test("IME and keyboard events reach the host composer unchanged", () => {
  const seen = [];
  const tree = render(h(Composer, { ...baseComposer, textarea: { ...baseComposer.textarea, onKeyDown: event => seen.push(event) } }));
  const event = { key: "Enter", nativeEvent: { isComposing: true } };
  tree.root.findByType("textarea").props.onKeyDown(event);
  assert.equal(seen[0], event);
  act(() => tree.unmount());
});

test("composer submits a dictated phrase from paste or accessibility input", () => {
  const submitted = [], changed = [];
  const tree = render(h(Composer, {
    ...baseComposer,
    textarea: { value: "draft", onChange: event => changed.push(event.currentTarget.value) },
    voiceSubmit: { enabled: true, phrase: "send it", onSubmit: text => submitted.push(text) },
  }));
  const textarea = tree.root.findByType("textarea");
  let prevented = false;
  act(() => textarea.props.onPaste({
    currentTarget: { value: "draft", selectionStart: 5, selectionEnd: 5 },
    clipboardData: { getData: () => " update, send it." },
    preventDefault: () => { prevented = true; },
  }));
  assert.equal(prevented, true);
  assert.deepEqual(submitted, ["draft update,"]);

  act(() => textarea.props.onChange({
    currentTarget: { value: "Aqua text SEND IT!" },
    nativeEvent: { isComposing: false },
  }));
  assert.deepEqual(submitted, ["draft update,", "Aqua text"]);
  assert.deepEqual(changed, []);

  act(() => textarea.props.onChange({
    currentTarget: { value: "ordinary input" },
    nativeEvent: { isComposing: false },
  }));
  assert.deepEqual(changed, ["ordinary input"]);
  act(() => tree.unmount());
});

test("the composer offers a mic button and answers the conversation by paste", () => {
  const events = [];
  const voiceConversation = {
    available: true, active: false, label: "voice conversation",
    onOpen: () => events.push("open"), onSubmit: text => events.push(`submit:${text}`),
    onEnd: () => events.push("end"), onInsert: text => events.push(`insert:${text}`),
  };
  const tree = render(h(Composer, { ...baseComposer, voiceConversation }));
  const mic = buttons(tree).find(button => button.props.title === "voice conversation");
  act(() => mic.props.onClick());
  assert.deepEqual(events, ["open"]);
  // The mic sits above send, so it is the first button of the column.
  assert.equal(buttons(tree)[0].props.title, "voice conversation");

  const pasted = [];
  const active = render(h(Composer, {
    ...baseComposer,
    textarea: { value: "draft", onChange() {}, onPaste: () => pasted.push("host") },
    voiceConversation: { ...voiceConversation, active: true },
  }));
  const textarea = active.root.findByType("textarea");
  let prevented = 0;
  const paste = text => ({
    currentTarget: { value: "draft", selectionStart: 5, selectionEnd: 5 },
    clipboardData: { getData: () => text },
    preventDefault: () => { prevented++; },
  });
  // The popup marks what it pastes, so this is the user's answer.
  act(() => textarea.props.onPaste(paste(` spoken answer ${VOICE_CHAT_MARKER}`)));
  // The marker alone: the popup was closed without dictating anything.
  act(() => textarea.props.onPaste({ ...paste(VOICE_CHAT_MARKER), currentTarget: { value: "", selectionStart: 0, selectionEnd: 0 } }));
  // An ordinary clipboard paste is left to the host, and so is a blank one.
  act(() => textarea.props.onPaste(paste(" just pasting")));
  act(() => textarea.props.onPaste(paste("  ")));
  assert.equal(prevented, 2);
  assert.deepEqual(pasted, ["host", "host"]);
  assert.deepEqual(events, ["open", "submit:draft spoken answer", "end"]);
  // Clicking the mic during a conversation opens the popup again; it never ends it.
  act(() => buttons(active)[0].props.onClick());
  assert.deepEqual(events.slice(-1), ["open"]);
  assert.match(buttons(active)[0].props.className, /mic-btn-active/);

  // A popup opened for a conversation that has since ended still pastes with its
  // marker: the marker is dropped and the words are kept, not sent.
  const afterEnd = render(h(Composer, {
    ...baseComposer,
    textarea: { value: "", onChange() {} },
    voiceConversation,
  }));
  act(() => afterEnd.root.findByType("textarea").props.onPaste({
    currentTarget: { value: "", selectionStart: 0, selectionEnd: 0 },
    clipboardData: { getData: () => `later thought ${VOICE_CHAT_MARKER}` },
    preventDefault: () => {},
  }));
  assert.deepEqual(events.slice(-1), ["insert:later thought"]);
  act(() => afterEnd.unmount());

  // Without the app installed the column looks as it always did.
  const unavailable = render(h(Composer, { ...baseComposer, voiceConversation: { ...voiceConversation, available: false } }));
  assert.equal(buttons(unavailable).some(button => button.props.title === "voice conversation"), false);
  act(() => tree.unmount());
  act(() => active.unmount());
  act(() => unavailable.unmount());
});

test("chips describing the chat share one row", () => {
  const tree = render(h(ChipRow, { classPrefix: "llm-hub" },
    h(ReadAloudChip, { classPrefix: "llm-hub", label: "reading", removeTitle: "stop reading", onDisable() {} }),
    h(VoiceConversationChip, { classPrefix: "llm-hub", label: "in a conversation", removeTitle: "end", onEnd() {} }),
  ));
  const row = tree.root.findByProps({ className: "llm-hub-chip-row" });
  // Both chips are children of the same row, so they lay out side by side.
  assert.equal(row.findAllByType("span").filter(node => /chip$/.test(node.props.className ?? "")).length, 2);
  act(() => tree.unmount());
});

test("the voice conversation chip ends the conversation", () => {
  let ended = 0;
  const tree = render(h(VoiceConversationChip, {
    classPrefix: "llm-hub", label: "in a voice conversation", removeTitle: "end the voice conversation",
    onEnd: () => ended++,
  }));
  assert.match(JSON.stringify(tree.toJSON()), /in a voice conversation/);
  act(() => buttons(tree).find(button => button.props.title === "end the voice conversation").props.onClick());
  assert.equal(ended, 1);
  act(() => tree.unmount());
});

test("a voice conversation reopens the popup after every answer", async () => {
  const calls = [];
  const errors = [];
  let focused = 0;
  let started = 0;
  configureSpeechPopupRunner((command, args) => {
    calls.push(`${command} ${args.join(" ")}`);
    return Promise.resolve({ ok: true, stdout: args[0] === "status" ? "speech-popup 1.0.0\ndaemon:   running\n" : "", stderr: "" });
  });
  let session;
  function Probe({ messages, isLoading }) {
    session = useVoiceConversation(messages, isLoading, {
      command: "/opt/speech-popup",
      reopenDelayMs: 5,
      onError: message => errors.push(message),
      onOpened: () => { focused++; },
      onStarted: () => { started++; },
    });
    return null;
  }
  const answered = [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }];
  let tree;
  await act(async () => { tree = TestRenderer.create(h(Probe, { messages: [], isLoading: false })); });
  assert.equal(session.available, true);
  assert.deepEqual(calls, ["/opt/speech-popup status"]);

  await act(async () => session.open());
  assert.equal(session.active, true);
  assert.deepEqual(calls.slice(1), [`/opt/speech-popup show --append ${VOICE_CHAT_MARKER}`]);
  // Starting a session is what switches reading aloud on; reopening does not.
  assert.equal(started, 1);

  // A finished turn reopens the popup, after a pause so the window does not land
  // on top of the answer the moment it arrives.
  await act(async () => { tree.update(h(Probe, { messages: [{ role: "user", content: "hi" }], isLoading: true })); });
  await act(async () => { tree.update(h(Probe, { messages: answered, isLoading: false })); });
  assert.deepEqual(calls.slice(2), []);
  await act(async () => new Promise(resolve => setTimeout(resolve, 30)));
  assert.deepEqual(calls.slice(2), [`/opt/speech-popup show --append ${VOICE_CHAT_MARKER}`]);
  // Both opens hand focus back, or the transcript would paste into nothing.
  assert.equal(focused, 2);

  // Opening again while it runs just shows the popup; only the chip ends it.
  await act(async () => session.open());
  assert.equal(session.active, true);
  assert.deepEqual(calls.slice(3), [`/opt/speech-popup show --append ${VOICE_CHAT_MARKER}`]);
  assert.equal(started, 1);

  // Ending the session leaves later turns alone. The popup stays open; what it
  // pastes afterwards is recognised by its marker and kept, not sent.
  await act(async () => session.end());
  assert.equal(session.active, false);
  await act(async () => { tree.update(h(Probe, { messages: answered, isLoading: true })); });
  await act(async () => { tree.update(h(Probe, { messages: answered, isLoading: false })); });
  await act(async () => new Promise(resolve => setTimeout(resolve, 30)));
  assert.equal(calls.length, 4);
  assert.equal(started, 1);
  assert.deepEqual(errors, []);
  act(() => tree.unmount());
  configureSpeechPopupRunner(null);
});

test("with reading aloud on, the popup waits for the answer to finish speaking", async () => {
  const calls = [];
  configureSpeechPopupRunner((_command, args) => {
    calls.push(args[0]);
    return Promise.resolve({ ok: true, stdout: args[0] === "status" ? "speech-popup 1.0.0\ndaemon:   running\n" : "", stderr: "" });
  });
  // The plugin's own speech must not be recorded back, so drive a fake engine.
  const spoken = [];
  globalThis.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; this.lang = ""; this.onend = null; this.onerror = null; }
  };
  globalThis.window = { speechSynthesis: { cancel() {}, speak: utterance => spoken.push(utterance) } };
  let session;
  function Probe({ messages, isLoading }) {
    session = useVoiceConversation(messages, isLoading, { readAloud: true, reopenDelayMs: 5 });
    return null;
  }
  let tree;
  await act(async () => { tree = TestRenderer.create(h(Probe, { messages: [], isLoading: false })); });
  await act(async () => session.open());
  assert.deepEqual(calls, ["status", "show"]);

  // The answer lands and starts being read; the microphone stays closed.
  await act(async () => { tree.update(h(Probe, { messages: [{ role: "user", content: "hi" }], isLoading: true })); });
  readAloud("a long spoken answer", "en-US", "message:0");
  await act(async () => {
    tree.update(h(Probe, { messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "a long spoken answer" }], isLoading: false }));
  });
  assert.deepEqual(calls, ["status", "show"]);

  // Reading finishes: only now, and after the pause, is it safe to record again.
  await act(async () => { spoken[0].onend(); });
  await act(async () => new Promise(resolve => setTimeout(resolve, 30)));
  assert.deepEqual(calls, ["status", "show", "show"]);

  act(() => tree.unmount());
  stopReadingAloud();
  configureSpeechPopupRunner(null);
  delete globalThis.window;
  delete globalThis.SpeechSynthesisUtterance;
});

test("a new or different chat ends the conversation, but naming this one does not", async () => {
  const calls = [];
  configureSpeechPopupRunner((_command, args) => {
    calls.push(args[0]);
    return Promise.resolve({ ok: true, stdout: args[0] === "status" ? "speech-popup 1.0.0\ndaemon:   running\n" : "", stderr: "" });
  });
  let session;
  function Probe({ chatId }) {
    session = useVoiceConversation([], false, { chatId });
    return null;
  }
  let tree;
  await act(async () => { tree = TestRenderer.create(h(Probe, { chatId: null })); });
  await act(async () => session.open());
  assert.equal(session.active, true);

  // The first save of this chat only fills in its id; the conversation continues.
  await act(async () => { tree.update(h(Probe, { chatId: "chat-1" })); });
  assert.equal(session.active, true);

  // Opening another chat, or starting a new one, is a different conversation.
  await act(async () => { tree.update(h(Probe, { chatId: "chat-2" })); });
  assert.equal(session.active, false);
  await act(async () => session.open());
  assert.equal(session.active, true);
  await act(async () => { tree.update(h(Probe, { chatId: null })); });
  assert.equal(session.active, false);

  act(() => tree.unmount());
  configureSpeechPopupRunner(null);
});

test("a popup that will not open reports why and stays inactive", async () => {
  const errors = [];
  configureSpeechPopupRunner((_command, args) => Promise.resolve({
    ok: args[0] === "status",
    stdout: args[0] === "status" ? "speech-popup 1.0.0\ndaemon:   not running\n" : "",
    stderr: "the daemon is not listening",
  }));
  let session;
  function Probe() {
    session = useVoiceConversation([], false, { onError: message => errors.push(message) });
    return null;
  }
  let tree;
  await act(async () => { tree = TestRenderer.create(h(Probe)); });
  // Installed but not listening: the button shows, and the failure explains itself.
  assert.equal(session.available, true);
  await act(async () => session.open());
  assert.equal(session.active, false);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /speech-popup/);
  // The command and its own message reach the user, not just a generic sentence.
  assert.match(errors[0], /the daemon is not listening/);
  act(() => tree.unmount());
  configureSpeechPopupRunner(null);
});

test("a configured command keeps the mic button even when status fails", async () => {
  const errors = [];
  configureSpeechPopupRunner(() => Promise.resolve({ ok: false, stdout: "", stderr: "", error: "spawn ENOENT" }));
  let session;
  function Probe() {
    session = useVoiceConversation([], false, { command: "C:\\bad path\\speech-popup.exe", onError: message => errors.push(message) });
    return null;
  }
  let tree;
  await act(async () => { tree = TestRenderer.create(h(Probe)); });
  // Hiding the button would leave nothing to click and no way to see the reason.
  assert.equal(session.available, true);
  await act(async () => session.open());
  assert.equal(session.active, false);
  assert.match(errors[0], /speech-popup\.exe show: spawn ENOENT/);
  act(() => tree.unmount());
  configureSpeechPopupRunner(null);
});

test("list preserves message metadata, source association and streaming thinking", () => {
  const messages = [{ role: "user", content: 'From "folder/source.md": hello', timestamp: 1 }, { role: "assistant", content: "reply", timestamp: 2, extra: "provider-state" }, { role: "user", content: "next", timestamp: 3 }, { role: "assistant", content: "reply2", timestamp: 4 }];
  const seen = [], streamed = [];
  const props = { classPrefix: "llm-hub", messages, streamingContent: "", streamingThinking: "reasoning", isLoading: true, renderMessage: (message, index, source) => { seen.push([message, index, source]); return h("p", null, message.content); }, renderStreamingMessage: message => { streamed.push(message); return h("p", null, message.thinking); } };
  const html = renderToStaticMarkup(h(MessageList, props));
  assert.equal(seen[1][0], messages[1]);
  assert.equal(seen[1][2], "source");
  assert.equal(seen[3][2], null);
  assert.equal(streamed[0].role, "assistant");
  assert.equal(streamed[0].thinking, "reasoning");
  assert.doesNotMatch(html, /loading-dot/);
  assert.match(renderToStaticMarkup(h(MessageList, { ...props, streamingThinking: "" })), /loading-dot/);
});

test("copy is hidden during streaming, thinking stays open while generating", () => {
  const props = { classPrefix: "llm-hub", isUser: false, roleLabel: "model", timeLabel: "12:00", copied: false, copyLabel: "copy", onCopy() {} };
  const content = h(MessageContent, { classPrefix: "llm-hub", contentRef: createRef(), thinking: "reasoning", thinkingLabel: "thinking", thinkingOpen: true });
  const html = renderToStaticMarkup(h(MessageBubble, { ...props, isStreaming: true }, content));
  assert.doesNotMatch(html, /copy-btn/);
  assert.match(html, /<details[^>]*open=""/);
  assert.match(renderToStaticMarkup(h(MessageBubble, props, content)), /copy-btn/);
});

test("fork shows only when offered and not while streaming", () => {
  let forked = 0;
  const props = { classPrefix: "llm-hub", isUser: true, roleLabel: "you", timeLabel: "12:00", copied: false, copyLabel: "copy", onCopy() {} };
  const fork = { label: "fork here", onFork: () => { forked += 1; } };
  assert.doesNotMatch(renderToStaticMarkup(h(MessageBubble, props, "q")), /fork-btn/);
  assert.doesNotMatch(renderToStaticMarkup(h(MessageBubble, { ...props, fork, isStreaming: true }, "q")), /fork-btn/);
  const tree = render(h(MessageBubble, { ...props, fork }, "q"));
  const button = tree.root.find(node => node.props.className === "llm-hub-fork-btn clickable-icon");
  assert.equal(button.props.title, "fork here");
  act(() => button.props.onClick());
  assert.equal(forked, 1);
  act(() => tree.unmount());
});

test("history deletion stops propagation and keeps encrypted entry adapter data", () => {
  const events = [];
  const entry = { id: "id", title: "encrypted", dateLabel: "today", encrypted: true, providerSession: "keep" };
  const tree = render(h(HistoryList, { classPrefix: "llm-hub", entries: [entry], currentId: "id", emptyLabel: "empty", deleteLabel: "delete", onSelect: value => events.push(["select", value]), onDelete: value => events.push(["delete", value]), renderExtra: () => h("input", { type: "password" }), panel: true }));
  buttons(tree)[0].props.onClick({ stopPropagation: () => events.push("stop") });
  assert.deepEqual(events, ["stop", ["delete", entry]]);
  assert.equal(tree.root.findByType("input").props.type, "password");
  act(() => tree.unmount());
});

test("model search supports labels and providers; composing Enter never selects", () => {
  const models = [{ value: "a", label: "Alpha", keywords: "provider-one" }, { value: "b", label: "Beta" }, { value: "a", label: "duplicate" }];
  assert.deepEqual(filterModelOptions(models, " PROVIDER-one "), [models[0]]);
  assert.deepEqual(filterModelOptions(models, "beta"), [models[1]]);
  assert.equal(filterModelOptions(models, "").length, 2);
  const selected = [];
  const tree = render(h(ModelSelector, { classPrefix: "llm-hub", models, value: "a", onChange: value => selected.push(value), filterLabel: "filter", emptyLabel: "empty" }));
  act(() => buttons(tree)[0].props.onClick());
  const input = tree.root.findByType("input");
  act(() => input.props.onChange({ target: { value: "Beta" } }));
  act(() => input.props.onKeyDown({ key: "Enter", nativeEvent: { isComposing: true } }));
  assert.equal(selected.length, 0);
  act(() => input.props.onKeyDown({ key: "Enter", nativeEvent: { isComposing: false }, preventDefault() {} }));
  assert.deepEqual(selected, ["b"]);
  assert.equal(tree.root.findAllByType("input").length, 0);
  act(() => tree.unmount());
});

test("vault tool menu renders a description per mode and ignores disabled modes", () => {
  const chosen = [];
  const options = [
    { id: "all", label: "Vault: all", description: "Find, read and modify notes", selected: true },
    { id: "readOnly", label: "Vault: read only", description: "Search and read without writing" },
    { id: "none", label: "Vault: off", description: "Disable all built-in vault tools", disabled: true },
  ];
  const tree = render(h(VaultToolMenu, { classPrefix: "llm-hub", options, onSelect: id => chosen.push(id) },
    h("div", { className: "llm-hub-vault-tool-separator" })));
  const items = tree.root.findAll(node => node.props.className?.split(" ")[0] === "llm-hub-vault-tool-item");
  assert.deepEqual(items.map(item => item.props.className), [
    "llm-hub-vault-tool-item selected",
    "llm-hub-vault-tool-item",
    "llm-hub-vault-tool-item disabled",
  ]);
  const descriptions = tree.root.findAll(node => node.props.className === "llm-hub-vault-tool-item-desc");
  assert.deepEqual(descriptions.map(desc => desc.props.children), options.map(option => option.description));
  act(() => items[1].props.onClick());
  assert.equal(items[2].props.onClick, undefined);
  assert.deepEqual(chosen, ["readOnly"]);
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-vault-tool-separator").length, 1);
  act(() => tree.unmount());
});

test("shared markup check reports host copies of library UI and honors the allowlist", async () => {
  const { findSharedMarkup, sharedStyledClasses } = await import("../scripts/check-markup.mjs");
  const dir = await mkdtemp(join(tmpdir(), "chat-ui-markup-"));
  try {
    await writeFile(join(dir, "Host.tsx"), [
      'const menu = <div className="llm-hub-vault-tool-menu" />;',
      'const own = <div className="llm-hub-host-only-thing" />;',
      'const btn = <button className="llm-hub-vault-tool-btn" />;',
    ].join("\n"));
    assert.ok((await sharedStyledClasses()).has("vault-tool-menu"));
    assert.ok((await sharedStyledClasses()).has("search-selector-menu"));
    assert.ok((await sharedStyledClasses()).has("search-selector-option"));
    const findings = await findSharedMarkup({ dir, classPrefix: "llm-hub" });
    assert.deepEqual(findings.map(finding => [finding.className, finding.line]), [["llm-hub-vault-tool-menu", 1], ["llm-hub-vault-tool-btn", 3]]);
    const allowed = await findSharedMarkup({ dir, classPrefix: "llm-hub", allow: ["vault-tool-menu", "vault-tool-btn"] });
    assert.deepEqual(allowed, []);
    assert.deepEqual(await findSharedMarkup({ dir, classPrefix: "gemini-helper" }), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("chip selector shows active chips, links only openable ones and toggles from the chip", () => {
  const toggled = [];
  const opened = [];
  const choices = [
    { id: "skills/writing", name: "Writing", description: "Editing helpers", chipTitle: "Editing helpers", open: { title: "open Writing", onOpen: () => opened.push("Writing") } },
    { id: "builtin/search", name: "Search", description: "Bundled skill", chipTitle: "Bundled skill", badge: "built-in" },
  ];
  const ownerDocument = { addEventListener() {}, removeEventListener() {}, body: {} };
  const props = { classPrefix: "llm-hub", ownerDocument, icon: h("svg", null), addLabel: "add skill", choices, activeIds: ["skills/writing", "builtin/search"], onToggle: id => toggled.push(id) };
  const tree = render(h(ChipSelector, props));
  const chipNames = tree.root.findAll(node => node.props.className?.startsWith("llm-hub-skill-chip-name"));
  assert.deepEqual(chipNames.map(chip => chip.props.className), ["llm-hub-skill-chip-name llm-hub-tool-clickable", "llm-hub-skill-chip-name is-static"]);
  act(() => chipNames[0].props.onClick());
  assert.deepEqual(opened, ["Writing"]);
  assert.equal(chipNames[1].props.onClick, undefined);
  act(() => buttons(tree)[0].props.onClick());
  assert.deepEqual(toggled, ["skills/writing"]);
  const addButton = buttons(tree).at(-1);
  assert.equal(addButton.props.title, "add skill");
  assert.equal(addButton.props["aria-label"], undefined, "use the native title as the sole tooltip on the add button");
  act(() => tree.update(h(ChipSelector, { ...props, activeIds: [] })));
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-skill-chip").length, 0);
  act(() => tree.update(h(ChipSelector, { ...props, choices: [] })));
  assert.equal(tree.toJSON(), null);
  act(() => tree.update(h(ChipSelector, props)));
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-skill-icon").length, 1);
  act(() => tree.unmount());
});

test("mcp controls list servers, disable in place and mute every toggle at once", () => {
  const toggled = [], disabled = [];
  const servers = [
    { id: "notes", name: "Notes", enabled: true, hint: "3 tools", toolsTitle: "read, write, list" },
    { id: "web", name: "Web", enabled: false, hint: "", toolsTitle: "" },
  ];
  const toggles = render(h(McpServerToggles, { classPrefix: "llm-hub", servers, onToggle: (id, enabled) => toggled.push([id, enabled]) }));
  const inputs = toggles.root.findAllByType("input");
  assert.deepEqual(inputs.map(input => input.props.checked), [true, false]);
  assert.equal(toggles.root.findAll(node => node.props.className === "llm-hub-mcp-tool-hint").length, 1);
  act(() => inputs[1].props.onChange({ target: { checked: true } }));
  assert.deepEqual(toggled, [["web", true]]);
  act(() => toggles.update(h(McpServerToggles, { classPrefix: "llm-hub", servers, onToggle() {}, disabled: true })));
  const muted = toggles.root.findAll(node => node.props.className?.startsWith("llm-hub-mcp-server-item"));
  assert.deepEqual(muted.map(item => item.props.className), ["llm-hub-mcp-server-item is-disabled", "llm-hub-mcp-server-item is-disabled"]);
  assert.deepEqual(toggles.root.findAllByType("input").map(input => input.props.checked), [false, false]);
  act(() => toggles.unmount());

  const chips = render(h(EnabledMcpServers, { classPrefix: "llm-hub", servers: [{ id: "notes", name: "Notes", title: "Notes is enabled", removeTitle: "disable Notes" }], onDisable: id => disabled.push(id) }));
  act(() => buttons(chips)[0].props.onClick());
  assert.deepEqual(disabled, ["notes"]);
  act(() => chips.update(h(EnabledMcpServers, { classPrefix: "llm-hub", servers: [], onDisable() {} })));
  assert.equal(chips.toJSON(), null);
  act(() => chips.unmount());
});

test("vault tool button marks a narrowed scope and holds the menu it opens", () => {
  let opened = 0;
  const props = { classPrefix: "llm-hub", title: "vault tools", active: false, containerRef: createRef(), onClick: () => opened++ };
  const tree = render(h(VaultToolButton, props, h("div", { className: "llm-hub-vault-tool-menu" })));
  assert.equal(buttons(tree)[0].props.className, "llm-hub-vault-tool-btn");
  act(() => buttons(tree)[0].props.onClick());
  assert.equal(opened, 1);
  act(() => tree.update(h(VaultToolButton, { ...props, active: true, disabled: true })));
  assert.equal(buttons(tree)[0].props.className, "llm-hub-vault-tool-btn active");
  assert.equal(buttons(tree)[0].props.disabled, true);
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-vault-tool-menu").length, 0);
  act(() => tree.unmount());
});

test("attachment chips link only where the host provides a destination", () => {
  const opened = [], removed = [];
  const attachments = [
    { type: "pdf", name: "spec.pdf" },
    { type: "text", name: "note.md", open: { title: "view source", onOpen: () => opened.push("note.md") } },
  ];
  const tree = render(h(Attachments, { classPrefix: "llm-hub", attachments, pending: true, removeLabel: "remove", onRemove: index => removed.push(index) }));
  const chips = tree.root.findAll(node => node.props.className?.startsWith("llm-hub-pending-attachment") && node.type === "span");
  assert.deepEqual(chips.map(chip => chip.props.className), ["llm-hub-pending-attachment", "llm-hub-pending-attachment llm-hub-clickable"]);
  assert.equal(chips[0].props.onClick, undefined);
  act(() => chips[1].props.onClick());
  assert.deepEqual(opened, ["note.md"]);
  act(() => buttons(tree)[0].props.onClick({ stopPropagation() {} }));
  assert.deepEqual(removed, [0]);
  act(() => tree.unmount());
});

test("input buttons wire the paperclip to the hidden file input and keep host buttons beside it", () => {
  let picked = 0;
  const selected = [];
  const inputRef = createRef();
  const attach = { title: "attach", accept: ".md,.pdf", inputRef, onOpenPicker: () => picked++, onSelect: event => selected.push(event.target.files) };
  const tree = render(h(InputButtons, { classPrefix: "llm-hub", attach }, h("button", { title: "vault tools" })));
  const file = tree.root.findByType("input");
  assert.equal(file.props.className, "llm-hub-hidden-input");
  assert.equal(file.props.accept, ".md,.pdf");
  act(() => file.props.onChange({ target: { files: ["note.md"] } }));
  assert.deepEqual(selected, [["note.md"]]);
  assert.deepEqual(buttons(tree).map(button => button.props.title), ["attach", "vault tools"]);
  act(() => buttons(tree)[0].props.onClick());
  assert.equal(picked, 1);
  act(() => tree.update(h(InputButtons, { classPrefix: "llm-hub", attach: { ...attach, disabled: true } })));
  assert.equal(buttons(tree)[0].props.disabled, true);
  act(() => tree.unmount());
});

const searchOwnerDocument = { addEventListener() {}, removeEventListener() {} };
const searchLabels = { webSearch: "Web search", rag: name => `RAG: ${name}`, ragNone: "RAG: none", none: "No search" };
const searchProps = (overrides = {}) => ({
  classPrefix: "llm-hub", ownerDocument: searchOwnerDocument, labels: searchLabels,
  webSearch: { checked: false, disabled: false, combinable: true },
  rag: { settings: ["notes", "papers"], selected: null, disabled: false },
  ...overrides,
});

test("search selector summarises the active sources and drops web search for hosts without it", () => {
  const changes = [];
  const props = searchProps({ onChange: selection => changes.push(selection) });
  const tree = render(h(SearchSelector, props));
  const button = () => buttons(tree)[0];
  assert.equal(button().props.children[0], "No search");
  act(() => button().props.onClick());
  const options = tree.root.findAllByType("input");
  assert.deepEqual(options.map(input => input.props.type), ["checkbox", "radio", "radio", "radio"]);
  act(() => options[0].props.onChange({ target: { checked: true } }));
  assert.deepEqual(changes, [{ webSearch: true, ragSetting: null }]);
  act(() => options[3].props.onChange());
  assert.deepEqual(changes[1], { webSearch: false, ragSetting: "papers" });
  act(() => tree.update(h(SearchSelector, { ...props, webSearch: { ...props.webSearch, checked: true }, rag: { ...props.rag, selected: "papers" } })));
  assert.equal(button().props.children[0], "Web search + papers");
  act(() => tree.update(h(SearchSelector, { ...props, webSearch: undefined, rag: { ...props.rag, selected: "notes" } })));
  assert.equal(button().props.children[0], "RAG: notes");
  assert.deepEqual(tree.root.findAllByType("input").map(input => input.props.type), ["radio", "radio", "radio"]);
  act(() => tree.unmount());
});

test("a host that cannot combine web search and RAG is never handed both", () => {
  // Gemini's provider takes one or the other; the selector reports the whole
  // selection so the host cannot be left holding a pair it will not honour.
  const changes = [];
  const props = searchProps({
    webSearch: { checked: true, disabled: false, combinable: false },
    rag: { settings: ["notes", "papers"], selected: null, disabled: false },
    onChange: selection => changes.push(selection),
  });
  const tree = render(h(SearchSelector, props));
  act(() => buttons(tree)[0].props.onClick());
  const options = tree.root.findAllByType("input");

  act(() => options[2].props.onChange());
  assert.deepEqual(changes[0], { webSearch: false, ragSetting: "notes" });

  act(() => tree.update(h(SearchSelector, { ...props, webSearch: { ...props.webSearch, checked: false }, rag: { ...props.rag, selected: "notes" } })));
  act(() => tree.root.findAllByType("input")[0].props.onChange({ target: { checked: true } }));
  assert.deepEqual(changes[1], { webSearch: true, ragSetting: null });

  // Turning RAG off does not switch web search back on by itself.
  act(() => tree.root.findAllByType("input")[1].props.onChange());
  assert.deepEqual(changes[2], { webSearch: false, ragSetting: null });
  act(() => tree.unmount());
});

test("a host that can combine web search and RAG keeps both", () => {
  const changes = [];
  const props = searchProps({
    webSearch: { checked: true, disabled: false, combinable: true },
    rag: { settings: ["notes"], selected: null, disabled: false },
    onChange: selection => changes.push(selection),
  });
  const tree = render(h(SearchSelector, props));
  act(() => buttons(tree)[0].props.onClick());
  act(() => tree.root.findAllByType("input")[2].props.onChange());
  assert.deepEqual(changes[0], { webSearch: true, ragSetting: "notes" });
  act(() => tree.unmount());
});

test("model row wraps the picker and its dropdowns, labelling the row only when asked", () => {
  const chosen = [];
  const dropdown = h(ModelDropdown, { classPrefix: "llm-hub", value: "high", title: "Reasoning effort", className: "llm-hub-effort-select",
    options: [{ value: "low", label: "low" }, { value: "high", label: "high" }], onChange: value => chosen.push(value) });
  const tree = render(h(ModelRow, { classPrefix: "llm-hub" }, dropdown));
  const select = tree.root.findByType("select");
  assert.equal(select.props.className, "llm-hub-model-dropdown llm-hub-effort-select");
  assert.equal(select.props.value, "high");
  assert.deepEqual(select.props.children.map(option => option.props.value), ["low", "high"]);
  act(() => select.props.onChange({ target: { value: "low" } }));
  assert.deepEqual(chosen, ["low"]);
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-model-label").length, 0);
  act(() => tree.update(h(ModelRow, { classPrefix: "llm-hub", label: "Model" }, dropdown)));
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-model-label").length, 1);
  act(() => tree.unmount());
});

test("history limit offers every count up to the cap and reports numbers, not strings", () => {
  const chosen = [];
  const tree = render(h(HistoryLimit, { classPrefix: "llm-hub", label: "History", value: 4, max: 9, onChange: count => chosen.push(count) }));
  const select = tree.root.findByType("select");
  assert.equal(select.props.children.length, 10);
  assert.equal(select.props.value, 4);
  act(() => select.props.onChange({ target: { value: "7" } }));
  assert.deepEqual(chosen, [7]);
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-vault-tool-separator").length, 1);
  act(() => tree.unmount());
});

test("message indicators open their sources and mark bundled skills as static", () => {
  const opened = [];
  const badges = render(h(SourceBadges, { classPrefix: "llm-hub", icon: "📚", label: "Semantic search",
    sources: [{ label: "📄 note", title: "notes/note.md", onOpen: () => opened.push("note") }] }));
  const source = badges.root.findByProps({ className: "llm-hub-rag-source llm-hub-tool-clickable" });
  act(() => source.props.onClick());
  assert.deepEqual(opened, ["note"]);
  act(() => badges.update(h(SourceBadges, { classPrefix: "llm-hub", icon: "🎨", label: "Image generated" })));
  assert.equal(badges.root.findAll(node => node.props.className === "llm-hub-rag-sources").length, 0);
  act(() => badges.unmount());

  const tools = render(h(ToolsUsed, { classPrefix: "llm-hub", errorHint: "a workflow failed" }, h("span", null, "read_note")));
  assert.equal(tools.root.findAll(node => node.props.className === "llm-hub-workflow-error-hint").length, 1);
  act(() => tools.update(h(ToolsUsed, { classPrefix: "llm-hub" }, h("span", null, "read_note"))));
  assert.equal(tools.root.findAll(node => node.props.className === "llm-hub-workflow-error-hint").length, 0);
  act(() => tools.unmount());

  const skills = render(h(SkillsUsed, { classPrefix: "llm-hub", label: "Skills", skills: [
    { name: "writing", title: "open writing", open: { onOpen: () => opened.push("writing") } },
    { name: "search", title: "search" },
  ] }));
  const chips = skills.root.findAll(node => node.props.className?.startsWith("llm-hub-skill-chip"));
  assert.deepEqual(chips.map(chip => chip.props.className), ["llm-hub-skill-chip llm-hub-tool-clickable", "llm-hub-skill-chip is-static"]);
  act(() => chips[0].props.onClick());
  assert.deepEqual(opened, ["note", "writing"]);
  assert.equal(chips[1].props.onClick, undefined);
  act(() => skills.unmount());
});

test("vault tool section titles the group it introduces", () => {
  const tree = render(h(VaultToolSection, { classPrefix: "llm-hub", label: "MCP servers" }, h("label", null, "Notes")));
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-vault-tool-divider").length, 1);
  assert.equal(tree.root.findByProps({ className: "llm-hub-vault-tool-section-label" }).props.children, "MCP servers");
  act(() => tree.unmount());
});

test("chat shell composes its own class names and header buttons", () => {
  let saved = 0, toggled = 0;
  const tree = render(h(ChatLayout, { classPrefix: "llm-hub", modifiers: ["keyboard-visible", false, undefined] },
    h(SidebarWidthButton, { classPrefix: "llm-hub", wide: false, title: "widen", onClick: () => toggled++ }),
    h(SaveNoteButton, { classPrefix: "llm-hub", state: "idle", title: "save", onClick: () => saved++ }),
    h(HeaderButton, { classPrefix: "llm-hub", title: "new chat", onClick() {} }, "+")));
  assert.equal(tree.toJSON().props.className, "llm-hub-chat keyboard-visible");
  assert.deepEqual(buttons(tree).map(button => button.props.className), [
    "llm-hub-header-btn llm-hub-sidebar-width-btn", "llm-hub-header-btn", "llm-hub-header-btn",
  ]);
  act(() => buttons(tree)[0].props.onClick());
  act(() => buttons(tree)[1].props.onClick());
  assert.deepEqual([toggled, saved], [1, 1]);
  act(() => tree.update(h(ChatLayout, { classPrefix: "llm-hub" },
    h(SaveNoteButton, { classPrefix: "llm-hub", state: "saving", title: "saving", onClick() {} }))));
  assert.equal(tree.toJSON().props.className, "llm-hub-chat");
  assert.equal(buttons(tree)[0].props.disabled, true);
  assert.equal(tree.root.findAll(node => node.props.className === "llm-hub-spin").length, 1);
  act(() => tree.unmount());
});

const vaultModes = [
  { id: "all", label: "All", description: "every tool" },
  { id: "noSearch", label: "No discovery", description: "no vault-wide scans" },
  { id: "readOnly", label: "Read only", description: "no writes" },
  { id: "none", label: "Off", description: "no vault tools" },
];

test("vault tool control locks every mode but the one it is held to", () => {
  const chosen = [];
  const props = {
    classPrefix: "llm-hub", containerRef: createRef(), title: "vault tools", open: true,
    onToggle() {}, modes: vaultModes, mode: "none", onModeChange: mode => chosen.push(mode),
    lockedTo: "none",
  };
  const tree = render(h(VaultToolControl, props));
  // "-item-desc" shares the prefix, so match the item class exactly.
  const items = tree.root.findAll(node => typeof node.props.className === "string"
    && /^llm-hub-vault-tool-item( |$)/.test(node.props.className));
  // Rendering the modes twice is how one of them lost this restriction before.
  assert.deepEqual(items.map(item => item.props.className.includes("disabled")), [true, true, true, false]);
  act(() => items[0].props.onClick?.());
  assert.deepEqual(chosen, []);
  act(() => items[3].props.onClick());
  assert.deepEqual(chosen, ["none"]);
  act(() => tree.unmount());
});

test("vault tool control keeps the history limit whether or not servers are configured", () => {
  const base = {
    classPrefix: "llm-hub", containerRef: createRef(), title: "vault tools", open: true,
    onToggle() {}, modes: vaultModes, mode: "all", onModeChange() {},
    historyLimit: { label: "history", value: 3, onChange() {} },
  };
  const selects = tree => tree.root.findAllByType("select");
  const tree = render(h(VaultToolControl, base));
  assert.equal(selects(tree).length, 1);
  act(() => tree.update(h(VaultToolControl, {
    ...base,
    mcp: { label: "servers", onToggle() {}, servers: [{ id: "a", name: "a", enabled: true, hint: "", toolsTitle: "" }] },
  })));
  // The second panel a host used to swap in here had no history row at all.
  assert.equal(selects(tree).length, 1);
  assert.equal(tree.root.findAllByType("input").length, 1);
  act(() => tree.unmount());
});

test("vault tool control exposes the auto-read-aloud switch and its speed", () => {
  const changed = [];
  const props = enabled => ({
    classPrefix: "llm-hub", containerRef: createRef(), title: "vault tools", open: true,
    onToggle() {}, modes: vaultModes, mode: "all", onModeChange() {},
    autoReadAloud: {
      label: "read responses", enabled, onChange: value => changed.push(value),
      rate: { label: "speed", value: 1.4, min: 0.5, max: 5, step: 0.1, onChange: rate => changed.push(rate) },
    },
  });
  const tree = render(h(VaultToolControl, props(false)));
  const checkbox = tree.root.findByType("input");
  assert.equal(checkbox.props.checked, false);
  // The speed only matters once answers are read, so it appears with the switch.
  assert.equal(tree.root.findAllByType("input").length, 1);
  act(() => checkbox.props.onChange({ target: { checked: true } }));

  const reading = render(h(VaultToolControl, props(true)));
  const slider = reading.root.findAllByType("input").find(node => node.props.type === "range");
  assert.equal(slider.props.max, 5);
  act(() => slider.props.onChange({ target: { value: "2.5" } }));
  assert.deepEqual(changed, [true, 2.5]);
  assert.match(JSON.stringify(reading.toJSON()), /1\.4x/);
  act(() => tree.unmount());
  act(() => reading.unmount());
});

test("the read-aloud chip sits outside the chat and switches reading off", () => {
  let disabled = 0;
  const tree = render(h(ReadAloudChip, {
    classPrefix: "llm-hub", label: "reading answers aloud", removeTitle: "turn read-aloud off",
    onDisable: () => disabled++,
  }));
  assert.match(JSON.stringify(tree.toJSON()), /reading answers aloud/);
  const remove = buttons(tree).find(button => button.props.title === "turn read-aloud off");
  act(() => remove.props.onClick());
  assert.equal(disabled, 1);
  act(() => tree.unmount());
});

test("an assistant bubble reads its own answer aloud and stops it mid-speech", () => {
  const calls = [];
  const speech = {
    speaking: false, readLabel: "read aloud", stopLabel: "stop reading",
    onRead: () => calls.push("read"), onStop: () => calls.push("stop"),
  };
  const props = { classPrefix: "llm-hub", isUser: false, roleLabel: "Model", timeLabel: "12:00", copied: false, copyLabel: "copy", onCopy() {} };
  const tree = render(h(MessageBubble, { ...props, speech }, "reply"));
  const speechButton = buttons(tree).find(button => button.props.title === "read aloud");
  act(() => speechButton.props.onClick());
  assert.deepEqual(calls, ["read"]);

  const speaking = render(h(MessageBubble, { ...props, speech: { ...speech, speaking: true } }, "reply"));
  const stopButton = buttons(speaking).find(button => button.props.title === "stop reading");
  assert.match(stopButton.props.className, /speech-btn-speaking/);
  act(() => stopButton.props.onClick());
  assert.deepEqual(calls, ["read", "stop"]);

  // A user bubble and a streaming bubble carry no speech control.
  assert.equal(renderToStaticMarkup(h(MessageBubble, props, "reply")).includes("speech-btn"), false);
  assert.equal(renderToStaticMarkup(h(MessageBubble, { ...props, speech, isStreaming: true }, "reply")).includes("speech-btn"), false);
  act(() => tree.unmount());
  act(() => speaking.unmount());
});

test("vault tool button reports only a narrowed Vault mode, regardless of MCP state", () => {
  const base = {
    classPrefix: "llm-hub", containerRef: createRef(), title: "vault tools", open: false,
    onToggle() {}, modes: vaultModes, mode: "all", onModeChange() {},
  };
  const tree = render(h(VaultToolControl, base));
  assert.equal(buttons(tree)[0].props.className, "llm-hub-vault-tool-btn");
  act(() => tree.update(h(VaultToolControl, { ...base, mode: "readOnly" })));
  assert.equal(buttons(tree)[0].props.className, "llm-hub-vault-tool-btn active");
  act(() => tree.update(h(VaultToolControl, {
    ...base,
    mcp: { label: "servers", onToggle() {}, servers: [{ id: "a", name: "a", enabled: false, hint: "", toolsTitle: "" }] },
  })));
  assert.equal(buttons(tree)[0].props.className, "llm-hub-vault-tool-btn");
  act(() => tree.unmount());
});

test("vault tool control tells the host when the menu opens", () => {
  let opens = 0, toggles = [];
  const props = {
    classPrefix: "llm-hub", containerRef: createRef(), title: "vault tools", open: false,
    onToggle: next => toggles.push(next), onOpen: () => opens++,
    modes: vaultModes, mode: "all", onModeChange() {},
  };
  const tree = render(h(VaultToolControl, props));
  act(() => buttons(tree)[0].props.onClick());
  assert.deepEqual([toggles, opens], [[true], 1]);
  act(() => tree.update(h(VaultToolControl, { ...props, open: true })));
  act(() => buttons(tree)[0].props.onClick());
  assert.deepEqual([toggles, opens], [[true, false], 1]);
  act(() => tree.unmount());
});
