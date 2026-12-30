import {
  requestDecisionAnswers, type DecisionAnswers, type DecisionQuestions, type DecisionRequestConfig,
} from "./decision.js";

export interface DecisionModel { id: string; name: string }
export interface DecisionRequest {
  modelId: string;
  input: string;
  questions: DecisionQuestions;
  abortSignal?: AbortSignal;
}
export interface DecisionCapabilities {
  listDecisionModels(): Promise<DecisionModel[]>;
  requestDecisions(request: DecisionRequest): Promise<{ answers: DecisionAnswers }>;
}

export type DecisionAccount = DecisionModel & Pick<DecisionRequestConfig, "provider" | "apiKey">;

/** Optional capabilities for a protocol v1 integration. Credentials and transport stay in the host. */
export function createDecisionCapabilities(
  host: { register(cleanup: () => void): void },
  getAccounts: () => DecisionAccount[],
  getTransport: () => typeof fetch,
): DecisionCapabilities {
  let active = true;
  const pending = new Set<AbortController>();
  host.register(() => {
    active = false;
    for (const request of pending) request.abort();
  });
  const available = () => active ? getAccounts().filter(account => account.apiKey?.trim()) : [];
  return {
    async listDecisionModels() {
      return available().map(({ id, name }) => ({ id, name }));
    },
    async requestDecisions({ modelId, input, questions, abortSignal }) {
      abortSignal?.throwIfAborted();
      // Re-resolve the exact account. A settings change must not redirect a saved selection.
      const account = available().find(candidate => candidate.id === modelId);
      if (!account) throw new Error("Decision model unavailable");
      const controller = new AbortController();
      const abort = () => controller.abort();
      abortSignal?.addEventListener("abort", abort, { once: true });
      pending.add(controller);
      try {
        const answers = await requestDecisionAnswers(input, questions, {
          provider: account.provider, apiKey: account.apiKey, fetchImpl: getTransport(),
        }, controller.signal);
        controller.signal.throwIfAborted();
        return { answers };
      } catch {
        controller.signal.throwIfAborted();
        // Do not expose provider errors, request details or credentials to consumers.
        throw new Error("Decision request failed");
      } finally {
        pending.delete(controller);
        abortSignal?.removeEventListener("abort", abort);
      }
    },
  };
}
