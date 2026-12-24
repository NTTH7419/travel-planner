import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom, jsonBody } from "../shared/input.js";
import type { PostService } from "./post.service.js";

export interface PostControllerDeps {
  authenticate: Authenticate;
  service: PostService;
}

type PostRequest = FastifyRequest<{ Params: { postId: string } }>;

export class PostController {
  constructor(private readonly deps: PostControllerDeps) {}

  list = async (request: FastifyRequest) =>
    this.deps.service.list(await this.user(request), request.query);

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const post = await this.deps.service.create(
      await this.user(request),
      jsonBody(request.body),
    );
    return reply.code(201).send(post);
  };

  detail = async (request: PostRequest) =>
    this.deps.service.detail(
      await this.user(request),
      idFrom(request.params.postId),
      request.query,
    );

  approve = async (request: PostRequest) =>
    this.deps.service.approve(
      await this.user(request),
      idFrom(request.params.postId),
    );

  like = (request: PostRequest, reply: FastifyReply) =>
    this.setLike(request, reply, true);

  unlike = (request: PostRequest, reply: FastifyReply) =>
    this.setLike(request, reply, false);

  comment = async (request: PostRequest, reply: FastifyReply) => {
    const comment = await this.deps.service.comment(
      await this.user(request),
      idFrom(request.params.postId),
      jsonBody(request.body),
    );
    return reply.code(201).send(comment);
  };

  private async setLike(
    request: PostRequest,
    reply: FastifyReply,
    liked: boolean,
  ) {
    await this.deps.service.like(
      await this.user(request),
      idFrom(request.params.postId),
      liked,
    );
    return reply.code(204).send();
  }

  private user(request: FastifyRequest) {
    return requireUser(request, this.deps.authenticate);
  }
}
