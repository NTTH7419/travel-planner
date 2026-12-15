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

export interface ModelClient {
  readonly name: string; // written to the run log, such as "gemini-x-flash"
  // The raw text the model answered. It must stop when the signal aborts at
  // the deadline; RunLimits drops a late answer either way.
  complete(request: ModelRequest, signal: AbortSignal): Promise<string>;
}
