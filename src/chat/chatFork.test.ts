import { describe, expect, it } from "vitest";
import type { Message } from "../core/message.js";
import { forkChatAt } from "./chatFork.js";

const msg = (role: Message["role"], content: string, extra: Partial<Message> = {}): Message => ({ role, content, timestamp: 0, ...extra });

describe("forkChatAt", () => {
  const image = { name: "a.png", type: "image" as const, mimeType: "image/png", data: "AA==" };
  const messages = [
    msg("user", "first question"),
    msg("assistant", "first answer"),
    msg("user", "second question", { attachments: [image] }),
    msg("assistant", "second answer"),
  ];

  it("keeps the history before the message and drafts the message itself", () => {
    const fork = forkChatAt(messages, 2);
    expect(fork?.history).toEqual(messages.slice(0, 2));
    expect(fork?.draft).toEqual({ text: "second question", attachments: [image] });
  });

  it("starts empty when forking from the first message", () => {
    expect(forkChatAt(messages, 0)).toEqual({ history: [], draft: { text: "first question", attachments: [] } });
  });

  it("drops the attachments-only placeholder text", () => {
    expect(forkChatAt([msg("user", "[1 file(s) attached]", { attachments: [image] })], 0)?.draft.text).toBe("");
  });

  it("only forks from user messages", () => {
    expect(forkChatAt(messages, 1)).toBeNull();
    expect(forkChatAt(messages, 9)).toBeNull();
  });
});
