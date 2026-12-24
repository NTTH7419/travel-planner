// A model with a fixed kind of answer, for createApp(): no network, key or
// cost. Never use it on the deployment.

import type { ModelAnswer, ModelClient, ModelRequest } from "../agent/model.js";

export class OfflineMatchModel implements ModelClient {
  readonly name = "offline-model";

  complete(
    request: ModelRequest,
    _signal: AbortSignal,
    onSend?: () => void,
  ): Promise<ModelAnswer> {
    onSend?.();
    const { first, second } = JSON.parse(request.userPrompt) as {
      first: string[];
      second: string[];
    };
    const shared = first.filter((interest) => second.includes(interest));
    const score = shared.length > 0 ? 80 : 30;
    const reason = "The offline model only counts equal interests.";
    const text = JSON.stringify({ score, reason });
    return Promise.resolve({ text });
  }
}
