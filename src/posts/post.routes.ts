import type { FastifyPluginAsync } from "fastify";
import { PostController, type PostControllerDeps } from "./post.controller.js";

export const postRoutes: FastifyPluginAsync<PostControllerDeps> = async (
  app,
  deps,
) => {
  const posts = new PostController(deps);
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "private, no-store");
  });
  app.get("/posts", posts.list);
  app.post("/posts", posts.create);
  app.get("/posts/:postId", posts.detail);
  app.put("/posts/:postId/approval", posts.approve);
  app.put("/posts/:postId/like", posts.like);
  app.delete("/posts/:postId/like", posts.unlike);
  app.post("/posts/:postId/comments", posts.comment);
};
