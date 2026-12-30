// @vitest-environment happy-dom
import { h, render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Attachments, Composer } from "../index.js";
import { buildGeminiInteractionInput } from "../core/geminiInteractions.js";
import { buildOpenAiMessages } from "../core/openAiMessages.js";
import type { Attachment, Message } from "../core/message.js";
import { forkChatAt } from "./chatFork.js";
import { messagesForModel } from "./fileMentions.js";
import { useAttachmentDraft } from "./useAttachmentDraft.js";

const image: Attachment = { name: "image.png", mimeType: "image/png", data: "YQ==", type: "image" };
const second = { ...image, data: "Yg==" };
const pdf: Attachment = { ...image, name: "report.pdf", type: "pdf", mimeType: "application/pdf" };
const text: Attachment = { ...image, name: "メモ.txt", type: "text", mimeType: "text/plain", data: "5pel5pys6Kqe" };
const history = vi.fn();
let draft: ReturnType<typeof useAttachmentDraft>;
function ChatInput() {
  draft = useAttachmentDraft(history);
  return h("div", {}, [
    h(Composer, {
      classPrefix: "hub", textareaRef: draft.textareaRef, textarea: { value: draft.input },
      attachments: draft.pendingAttachments, onSelectionHover: () => {}, isLoading: false,
      canSend: true, onSend() {}, sendLabel: "Send", stopLabel: "Stop",
    }),
    h(Attachments, { classPrefix: "hub", pending: true, attachments: draft.pendingAttachments,
      onInsertReference: draft.insertReference, onRemove: draft.removeAttachment }),
  ]);
}

function mount(value = "") {
  act(() => render(h(ChatInput, {}), document.body));
  act(() => draft.setInput(value));
  return draft.textareaRef.current!;
}
async function add(...files: (Attachment | null)[]) {
  let index = 0;
  await act(async () => {
    await draft.addFiles(files.map(() => new File([], "test")), async () => files[index++]);
  });
}
afterEach(() => {
  act(() => render(null, document.body));
  history.mockClear();
});

describe("attachment references", () => {
  it("replaces the selection, highlights real tokens and supports reinsertion and removal", async () => {
    const input = mount("Compare this with {selection} [[Note]]");
    input.setSelectionRange(8, 12);
    await add(image, null, pdf, second);
    expect(input.value).toBe("Compare [Image 1] [PDF 1] [Image 2] with {selection} [[Note]]");
    expect(input.selectionStart).toBe(input.value.indexOf(" with"));
    expect(document.querySelectorAll(".hub-selection-token")).toHaveLength(4);
    expect(document.querySelectorAll("[data-selection]")).toHaveLength(1);
    input.setSelectionRange(0, 0);
    act(() => document.querySelector<HTMLElement>('[role="button"]')!.click());
    expect(input.value).toMatch(/^\[Image 1\] Compare/);
    act(() => document.querySelector<HTMLButtonElement>(".hub-pending-attachment-remove")!.click());
    expect(input.value).toBe("Compare [PDF 1] [Image 2] with {selection} [[Note]]");
    expect(input.value).toContain("[PDF 1] [Image 2]");
    expect(draft.pendingAttachments.map(file => file.data)).toEqual([pdf.data, second.data]);
    await add(image);
    expect(draft.pendingAttachments.at(-1)?.reference).toBe("[Image 3]");
    draft.rememberInput(input.value);
    expect(history.mock.calls[0][0].trim()).toMatch(/^Compare\s+with \{selection\} \[\[Note\]\]$/);
  });

  it("ignores unlabelled RAG attachments, avoids literal text collisions and restores a fork", async () => {
    mount("literal [Image 1] ");
    act(() => draft.setPendingAttachments(() => [pdf]));
    await add(image, text, { ...image, type: "audio" }, { ...image, type: "video" });
    expect(draft.pendingAttachments.map(file => file.reference)).toEqual([
      undefined, "[Image 2]", "[File 1]", "[Audio 1]", "[Video 1]",
    ]);
    const message: Message = { role: "user", timestamp: 1, content: draft.input, attachments: draft.pendingAttachments };
    act(() => draft.clearDraft());
    await add(second);
    expect(draft.input).toBe("[Image 1] ");
    act(() => draft.restoreDraft(forkChatAt([message], 0)!.draft));
    expect(draft.input).toBe(message.content);
    expect(draft.pendingAttachments).toEqual(message.attachments);
  });

  it("uses the original caret after a slow read and protects wikilinks and Markdown links", async () => {
    const input = mount("before after");
    input.setSelectionRange(7, 7);
    await act(async () => {
      const pending = draft.addFiles([new File([], "image.png")], async () => image);
      input.setSelectionRange(0, 6);
      await pending;
    });
    expect(draft.input).toBe("before [Image 1] after");
    act(() => draft.setInput("[Image 1] [[Image 1]] [Image 1](url)"));
    act(() => draft.removeAttachment(0));
    expect(draft.input).toBe("[[Image 1]] [Image 1](url)");
  });

  it("keeps paste order and discards pending reads once the draft changes", async () => {
    mount();
    const files = [new File([], "paste.png")];
    await act(async () => {
      await Promise.all([draft.addFiles(files, async () => image), draft.addFiles(files, async () => second)]);
    });
    expect(draft.input).toBe("[Image 1] [Image 2] ");
    await act(async () => {
      const pending = draft.addFiles(files, async () => pdf);
      draft.clearDraft();
      await pending;
    });
    expect(draft.pendingAttachments).toEqual([]);
    expect(draft.input).toBe("");
  });

  it("maps the remaining image by actual position on the wire, with no display or history mutation", async () => {
    mount();
    await add(image, pdf, second, text);
    act(() => draft.removeAttachment(0));
    const message: Message = { role: "user", timestamp: 1, content: draft.input,
      llmContent: "Compare [Image 2] and [File 1]", attachments: draft.pendingAttachments };
    const [gemini] = messagesForModel([message]);
    expect(gemini.content).toContain('[Image 2] = image #1 ("image.png")');
    expect(gemini.content).toContain('[PDF 1] = pdf #1 ("report.pdf")');
    expect(gemini.content).not.toContain("日本語");
    const parts = JSON.stringify(buildGeminiInteractionInput(gemini));
    expect(parts).toContain("日本語");
    expect(parts).toContain(second.data);
    const openai = buildOpenAiMessages(messagesForModel([message], { inlineTextAttachments: true }));
    expect(JSON.stringify(openai)).toContain("日本語");
    expect(JSON.stringify(openai)).toContain("data:image/png;base64,Yg==");
    expect(message.content).not.toContain("image.png");
    expect(message.llmContent).toBe("Compare [Image 2] and [File 1]");
  });
});
