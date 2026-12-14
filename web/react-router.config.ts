import type { Config } from "@react-router/dev/config";

// A single-page app: Fastify is the only backend.
export default { ssr: false } satisfies Config;
