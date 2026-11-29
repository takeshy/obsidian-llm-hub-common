import type { Attachment, Message } from "../core/message.js";

/** What a fork starts with: the history before the message, and that message to edit. */
export interface ChatFork {
  history: Message[];
  draft: { text: string; attachments: Attachment[] };
}

const ATTACHMENTS_ONLY_PLACEHOLDER = /^\[\d+ file\(s\) attached\]$/;

/**
 * Forking from a user message starts a new chat that carries over everything
 * before it and puts that message back in the input, so it can be edited and
 * sent again while the original chat stays as it was. Returns null for
 * anything but a user message.
 */
export function forkChatAt(messages: readonly Message[], index: number): ChatFork | null {
  const message = messages[index];
  if (!message || message.role !== "user") return null;
  const attachments = message.attachments ?? [];
  // A message sent with only attachments shows a placeholder instead of text.
  const text = attachments.length > 0 && ATTACHMENTS_ONLY_PLACEHOLDER.test(message.content.trim())
    ? ""
    : message.content;
  return { history: messages.slice(0, index), draft: { text, attachments: [...attachments] } };
}
