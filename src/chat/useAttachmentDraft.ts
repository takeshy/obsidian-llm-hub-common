import { useCallback, useLayoutEffect, useRef, useState, type SetStateAction } from "preact/compat";
import type { Attachment } from "../core/message.js";
import type { ChatFork } from "./chatFork.js";

const labels = { image: "Image", pdf: "PDF", text: "File", audio: "Audio", video: "Video" };
export const ATTACHMENT_TOKEN = /(?<!\[)\[(?:Image|PDF|File|Audio|Video) [1-9]\d*\](?!\]|\()/g;

type Draft = ChatFork["draft"] & {
  caret?: number;
};

function withoutReferences(text: string, files: Attachment[]) {
  const references = new Set(files.map(file => file.reference));
  const tokenWithSpace = new RegExp(`(${ATTACHMENT_TOKEN.source}) ?`, "g");
  return text.replace(tokenWithSpace, (match, token: string, index: number) => {
    if (!references.has(token)) return match;
    // Consume a separator when it would otherwise leave double or leading spaces.
    return index && !/\s/.test(text[index - 1]) ? match.slice(token.length) : "";
  });
}

function insert(draft: Draft, tokens: string[], start: number, end: number): Draft {
  const before = draft.text.slice(0, start);
  const after = draft.text.slice(end);
  const prefix = before && !/\s$/.test(before) ? " " : "";
  const suffix = /^\s/.test(after) ? "" : " ";
  const left = before + prefix + tokens.join(" ") + suffix;
  return { ...draft, text: left + after, caret: left.length };
}

/** One draft owns the text and the direct attachments, including across a chat fork. */
export function useAttachmentDraft(onHistoryAdd: (text: string) => void) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<Draft>({ text: "", attachments: [] });
  const { text: input, attachments: pendingAttachments } = draft;
  const generation = useRef(0);
  const reads = useRef(Promise.resolve());

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (textarea && draft.caret !== undefined) {
      textarea.focus();
      textarea.setSelectionRange(draft.caret, draft.caret);
    }
  }, [draft]);

  const setInput = useCallback((value: SetStateAction<string>) => {
    setDraft(prev => ({
      text: typeof value === "function" ? value(prev.text) : value,
      attachments: prev.attachments,
    }));
  }, []);
  const setPendingAttachments = (update: (files: Attachment[]) => Attachment[]) =>
    setDraft(prev => ({ text: prev.text, attachments: update(prev.attachments) }));

  const restoreDraft = (value: ChatFork["draft"]) => {
    generation.current++;
    reads.current = Promise.resolve();
    setDraft(value);
  };

  const selection = () => {
    const field = textareaRef.current;
    return field && { text: field.value, start: field.selectionStart, end: field.selectionEnd };
  };

  const insertReferences = (files: Attachment[], range: ReturnType<typeof selection>, existing?: string) => {
    const latest = selection();
    setDraft(prev => {
      // If the user typed while FileReader ran, preserve the new text. Never
      // replace a selection made after the paste.
      const original = range?.text === prev.text;
      const from = original ? range.start : latest?.text === prev.text ? latest.start : prev.caret ?? prev.text.length;
      const to = original ? range.end : from;
      if (existing) return insert(prev, [existing], from, to);

      // Keep the number on each file even if an earlier attachment is removed.
      const next = new Map<string, number>();
      for (const file of prev.attachments) {
        const number = file.reference?.match(/ (\d+)\]$/);
        if (number) next.set(file.type, Number(number[1]) + 1);
      }
      const added = files.map(file => {
        let n = next.get(file.type) ?? 1;
        let reference: string;
        do {
          reference = `[${labels[file.type]} ${n++}]`;
        } while (prev.text.includes(reference));
        next.set(file.type, n);
        return { ...file, reference };
      });
      return insert({ ...prev, attachments: [...prev.attachments, ...added] },
        added.map(file => file.reference), from, to);
    });
  };

  const addFiles = (files: File[], process: (file: File) => Promise<Attachment | null>) => {
    // Preserve paste order across async FileReader calls. Discard results after send/fork.
    const current = generation.current;
    const range = selection();
    const read = async () => {
      const added: Attachment[] = [];
      for (const file of files) {
        if (current !== generation.current) return;
        const attachment = await process(file);
        if (attachment) added.push(attachment);
      }
      if (added.length && current === generation.current) insertReferences(added, range);
    };
    reads.current = reads.current.then(read, read);
    return reads.current;
  };

  const removeAttachment = (index: number) => {
    setDraft(prev => {
      const file = prev.attachments[index];
      return {
        text: file?.reference ? withoutReferences(prev.text, [file]) : prev.text,
        attachments: prev.attachments.filter((_, i) => i !== index),
      };
    });
  };

  const rememberInput = (text: string) => {
    // Arrow-key history stores text only. A fork restores the actual files as well.
    const prompt = withoutReferences(text, pendingAttachments);
    if (prompt.trim()) onHistoryAdd(prompt);
  };

  return {
    input, setInput, textareaRef, pendingAttachments, setPendingAttachments, addFiles,
    insertReference: (reference: string) => insertReferences([], selection(), reference),
    removeAttachment, rememberInput, restoreDraft,
    clearDraft: () => restoreDraft({ text: "", attachments: [] }),
  };
}
