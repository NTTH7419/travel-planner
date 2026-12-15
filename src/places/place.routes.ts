// GET /v1/places, /v1/places/filters and /v1/places/{placeId}. Registered by
// api.ts under the /v1 prefix. The static /filters path wins over {placeId}.

import type { FastifyPluginAsync } from "fastify";
import {
  PlaceController,
  type PlaceControllerDeps,
} from "./place.controller.js";

export const placeRoutes: FastifyPluginAsync<PlaceControllerDeps> = async (
  app,
  deps,
) => {
  const places = new PlaceController(deps);

  app.get("/places", places.search);
  app.get("/places/filters", places.filters);
  app.get("/places/:placeId", places.detail);
};
