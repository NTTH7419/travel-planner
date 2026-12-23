// How the agent reaches a language model. The agent only asks for a JSON
// answer and checks it with a schema itself, so any provider fits behind
// this: a real adapter on the deployment and the CLI, a fake one in tests.
//
// A prompt holds places, aliases and interests, never a name or an email
// address. The key stays inside the adapter, on the server.

export interface ModelRequest {
  readonly systemPrompt: string; // the rules, the same for every run
  readonly userPrompt: string; // this run's data, as JSON
}

// The raw text the model answered, and, when the provider says, why it
// stopped ("stop", "length", a safety stop) and the tokens it counted. Both
// go to the run log only: in the PA#4 CI run o10 got three answers cut off
// mid-JSON and the log could not say why.
export interface ModelAnswer {
  readonly text: string;
  readonly finishReason?: string;
  readonly usage?: TokenUsage;
}

export interface TokenUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
}

export interface ModelClient {
  readonly name: string; // written to the run log, such as "gemini-x-flash"
  // It must stop when the signal aborts at the deadline; RunLimits drops a
  // late answer either way.
  // It calls onSend before each request it sends, retries included: every one
  // counts against the daily quota, even in a call that is cut off.
  complete(
    request: ModelRequest,
    signal: AbortSignal,
    onSend?: () => void,
  ): Promise<ModelAnswer>;
}
