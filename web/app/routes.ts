import {
  index,
  layout,
  route,
  type RouteConfig,
} from "@react-router/dev/routes";

export default [
  route("sign-in", "routes/sign-in.tsx"),
  route("sign-out", "routes/sign-out.tsx"),
  route("ops", "routes/ops.tsx"),
  layout("routes/signed-in.tsx", [
    index("routes/home.tsx"),
    route("posts", "routes/posts.tsx"),
    route("posts/:postId", "routes/post.tsx"),
    route("companions", "routes/companions.tsx"),
    route("places", "routes/places.tsx"),
    route("places/:placeId", "routes/place.tsx"),
    route("your-places", "routes/your-places.tsx"),
    route("profile", "routes/profile.tsx"),
    route("join", "routes/join.tsx"),
    route("groups/:groupId", "routes/group.tsx"),
    route("trips/new", "routes/trip-new.tsx"),
    route("trips/:tripId", "routes/trip.tsx"),
    route("proposals/:proposalId", "routes/proposal.tsx"),
    route("plans/:planId", "routes/plan.tsx"),
    route("plans/:planId/events", "routes/plan-events.tsx"),
    route("plans/:planId/reports", "routes/plan-reports.tsx"),
    route("runs/:runId/trace", "routes/trace.tsx"),
  ]),
  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
