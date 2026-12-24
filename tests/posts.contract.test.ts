import { createApp } from "../src/app.js";
import { postsSuite } from "./posts.suite.js";

postsSuite("community posts contract", () => createApp());
