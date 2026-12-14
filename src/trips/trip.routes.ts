// The trip routes. Registered by api.ts under the /v1 prefix.

import type { FastifyPluginAsync } from "fastify";
import { TripController, type TripControllerDeps } from "./trip.controller.js";

export const tripRoutes: FastifyPluginAsync<TripControllerDeps> = async (
  app,
  deps,
) => {
  const trips = new TripController(deps);

  app.post("/trips", trips.create);
  app.get("/trips", trips.listPersonal);
  app.get("/trips/:tripId", trips.get);
  app.patch("/trips/:tripId", trips.update);
  app.get("/groups/:groupId/trips", trips.listOfGroup);
};
