import { createApp } from "../src/app.js";
import { companionsSuite } from "./companions.suite.js";

companionsSuite("companions contract", (matchModel) =>
  createApp({ matchModel }),
);
