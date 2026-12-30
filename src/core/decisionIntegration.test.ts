import { describe, expect, it, vi } from "vitest";
import { createDecisionCapabilities, type DecisionAccount } from "./decisionIntegration.js";

const request = {
  modelId: "saved", input: "Lunch",
  questions: { category: { type: "choice" as const, instructions: "Classify", criteria: { food: "Food", other: "Other" } } },
};

function setup(provider: DecisionAccount["provider"] = "gemini") {
  const accounts: DecisionAccount[] = [
    { id: "saved", name: "Personal", provider, apiKey: "first-key" },
    { id: "empty", name: "Empty", provider, apiKey: "  " },
  ];
  const send = vi.fn<typeof fetch>();
  let unload!: () => void;
  const api = createDecisionCapabilities({ register: fn => { unload = fn; } }, () => accounts, () => send);
  return { accounts, api, send, unload };
}

describe("decision capabilities", () => {
  it.each(["gemini", "openrouter", "jev"] as const)("keeps %s credentials in the host and preserves choice confidence", async provider => {
    const { api, send, accounts } = setup(provider);
    expect(await api.listDecisionModels()).toEqual([{ id: "saved", name: "Personal" }]);
    expect(send).not.toHaveBeenCalled();
    accounts[0].apiKey = "rotated";
    send.mockResolvedValueOnce(new Response(JSON.stringify({ answers: {
      category: { type: "choice", choice: "food", confidence: 0.5, probabilities: { food: 0.6, other: 0.4, extraneous: 0 }, extra: "private" },
      unrequested: { type: "boolean", boolean: false },
    } })));
    expect(await api.requestDecisions(request)).toEqual({ answers: {
      category: { type: "choice", choice: "food", confidence: 0.5, probabilities: { food: 0.6, other: 0.4 } },
    } });
    expect(send).toHaveBeenCalledOnce();
    const [url, params] = send.mock.calls[0];
    expect(String(url)).toContain(provider === "gemini" ? "googleapis.com/v1beta/decisions"
      : provider === "openrouter" ? "openrouter.ai/api/v1/decisions" : "api.typesafe.ai/v1/systemone");
    const headers = new Headers(params?.headers);
    expect(headers.get(provider === "gemini" ? "x-goog-api-key" : "authorization"))
      .toBe(provider === "gemini" ? "rotated" : "Bearer rotated");
    expect(String(params?.body)).not.toContain("rotated");
    accounts[0].id = "new-account";
    await expect(api.requestDecisions(request)).rejects.toThrow("unavailable");
    expect(send).toHaveBeenCalledOnce();
  });

  it("cancels in-flight work on abort and unload, and rejects stale adapters", async () => {
    const { api, send, unload } = setup();
    send.mockImplementation(() => new Promise(() => {}));
    const controller = new AbortController();
    const pending = api.requestDecisions({ ...request, abortSignal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow();
    const late = api.requestDecisions(request);
    unload();
    await expect(late).rejects.toThrow();
    expect(await api.listDecisionModels()).toEqual([]);
    await expect(api.requestDecisions(request)).rejects.toThrow("unavailable");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid question types, out-of-range scores and sensitive provider errors", async () => {
    const { api, send } = setup();
    await expect(api.requestDecisions({ ...request, questions: {} })).rejects.toThrow("Decision request failed");
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValueOnce(new Response(JSON.stringify({ answers: {
      category: { type: "choice", choice: "food", confidence: 2 },
    } })));
    await expect(api.requestDecisions(request)).rejects.toThrow("Decision request failed");
    send.mockRejectedValueOnce(new Error("private"));
    await expect(api.requestDecisions(request)).rejects.toThrow(/^Decision request failed$/);
  });
});
