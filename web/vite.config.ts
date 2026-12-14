import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

const api = "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [reactRouter()],
  // The deployment serves both from one origin, so development does too.
  server: { proxy: { "/v1": api, "/v2": api } },
});
