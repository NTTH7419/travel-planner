import { readFileSync } from "node:fs";
import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";

const api = "http://127.0.0.1:3000";

// The names of the published places, for choosing a starting point. The places
// API replaces this once it exists.
function placeNames(): Plugin {
  const id = "virtual:place-names";
  const file = new URL("../data/places.json", import.meta.url);
  return {
    name: "place-names",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(source) {
      if (source !== `\0${id}`) return undefined;
      const places = JSON.parse(readFileSync(file, "utf8")) as {
        id: string;
        name: string;
        district: string;
      }[];
      const names = places.map(({ id, name, district }) => ({
        id,
        name,
        district,
      }));
      return `export default ${JSON.stringify(names)}`;
    },
  };
}

export default defineConfig({
  plugins: [placeNames(), reactRouter()],
  // The deployment serves both from one origin, so development does too.
  server: { proxy: { "/v1": api, "/v2": api } },
});
