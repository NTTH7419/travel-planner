import { createApp } from "../src/app.js";
import { yourPlacesSuite } from "./your-places.suite.js";

yourPlacesSuite("your places contract", () => ({ app: createApp() }));
