import type { FastifyPluginAsync } from "fastify";
import {
  VisitController,
  type VisitControllerDeps,
} from "./visit.controller.js";

export const visitRoutes: FastifyPluginAsync<VisitControllerDeps> = async (
  app,
  deps,
) => {
  const visits = new VisitController(deps);
  const place = "/me/places/:placeId";
  app.get("/me/places", visits.list);
  app.get(place, visits.activity);
  app.put(`${place}/want-to-go`, visits.addBookmark);
  app.delete(`${place}/want-to-go`, visits.removeBookmark);
  app.put(`${place}/check-in`, visits.checkIn);
  app.put(`${place}/review`, visits.review);
};
