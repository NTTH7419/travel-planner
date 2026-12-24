// Builds the app the public deployment runs: PostgreSQL and Supabase sign-in.
// It never registers Save v1 or the fixed PA#2 tokens: Save v1 checks only
// that places and items exist, and anyone can read those tokens in this
// repository.

import type { FastifyInstance } from "fastify";
import { createAgent } from "./agent/agent.js";
import type { ModelClient } from "./agent/model.js";
import {
  modelSettingsFrom,
  OpenAiCompatibleModel,
} from "./agent/openai-compatible-model.js";
import { registerApi } from "./api.js";
import {
  supabaseTokens,
  verifiedTokens,
  type VerifyToken,
} from "./auth/supabase.js";
import { PostgresCompanionStore } from "./companions/companion.postgres.js";
import { pooledDatabase, type Database } from "./database/database.js";
import { PostgresGroupStore } from "./groups/group.postgres.js";
import { viewerIdsFrom } from "./observability/observability.service.js";
import { PostgresPlaceCatalog } from "./places/place-catalog.postgres.js";
import { PostgresReleaseStore } from "./places/release.postgres.js";
import { publishedCatalog } from "./places/published-catalog.js";
import { PostgresPlanningStore } from "./plans/planning.postgres.js";
import { PostgresPostStore } from "./posts/post.postgres.js";
import { PostgresProfileStore } from "./profile/profile.postgres.js";
import { PostgresReportStore } from "./reports/report.postgres.js";
import { createHttpApp, type HttpOptions } from "./shared/http.js";
import { PostgresTripStore } from "./trips/trip.postgres.js";
import { PostgresVisitStore } from "./visits/visit.postgres.js";
import { openMeteoWeather } from "./weather/weather.open-meteo.js";

// Public values, so a deployment needs no setting for them.
const SUPABASE_URL = "https://lnvwvnqjuypbjnxpkdlt.supabase.co";
const PUBLIC_ORIGIN = "https://travelplanner-fit.vercel.app";

export interface DeployedAppOptions extends HttpOptions {
  // Tests replace these; the deployment uses its environment.
  database?: Database;
  verifyToken?: VerifyToken;
  now?: () => Date;
  publicOrigin?: string;
  model?: ModelClient;
}

// Without its settings the model refuses every call, so a run answers
// model-unavailable and nothing is shared.
const UNSET_MODEL: ModelClient = {
  name: "unset",
  complete: () => Promise.reject(new Error("The model is not configured")),
};

function modelFrom(env: NodeJS.ProcessEnv): ModelClient {
  const settings = modelSettingsFrom(env);
  return settings.ok
    ? new OpenAiCompatibleModel(settings.settings)
    : UNSET_MODEL;
}

export function createDeployedApp(
  options: DeployedAppOptions = {},
): FastifyInstance {
  const app = createHttpApp(options);
  const { env } = process;
  const database =
    options.database ??
    pooledDatabase(env, (error) =>
      app.log.warn({ error: error.message }, "lost an idle connection"),
    );
  const verifyToken =
    options.verifyToken ?? supabaseTokens(env.SUPABASE_URL ?? SUPABASE_URL);
  const profiles = new PostgresProfileStore(database);
  const now = options.now ?? (() => new Date());
  // Weather from Open-Meteo, chosen here at startup, never by the model.
  const weather = openMeteoWeather();
  const catalog = publishedCatalog();
  const model = options.model ?? modelFrom(env);

  registerApi(app, {
    authenticate: verifiedTokens(verifyToken, profiles),
    releases: new PostgresReleaseStore(database),
    places: new PostgresPlaceCatalog(database),
    profiles,
    visits: new PostgresVisitStore(database),
    posts: new PostgresPostStore(database),
    companions: new PostgresCompanionStore(database),
    matchModel: model,
    groups: new PostgresGroupStore(database),
    trips: new PostgresTripStore(database),
    now,
    publicOrigin: options.publicOrigin ?? env.PUBLIC_ORIGIN ?? PUBLIC_ORIGIN,
    planning: {
      store: new PostgresPlanningStore(database, now),
      reports: new PostgresReportStore(database),
      agent: createAgent({
        catalog,
        weather,
        model,
      }),
      catalog,
      weather,
      runsPerDay: Number(env.RUNS_PER_DAY ?? "") || 10,
      opsViewerIds: viewerIdsFrom(env.OPS_VIEWER_IDS),
    },
  });
  return app;
}
