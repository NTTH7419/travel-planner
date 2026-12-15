// The planning store suite on the in-memory store.

import { MemoryPlanningStore } from "../src/plans/planning.memory-store.js";
import { planningStoreSuite } from "./planning-store.suite.js";

planningStoreSuite("planning store in memory", () => {
  let now = new Date(0);
  return Promise.resolve({
    store: new MemoryPlanningStore(() => now),
    setNow: (text: string) => {
      now = new Date(text);
    },
  });
});
