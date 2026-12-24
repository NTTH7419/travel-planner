import type { ProfileStore } from "../profile/profile.store.js";
import { pageFrom, type ReadBody } from "../shared/input.js";
import { ProblemError } from "../shared/problem-error.js";
import {
  published,
  readComment,
  readPost,
  type PostViewer,
} from "./post.model.js";
import type { PostStore } from "./post.store.js";

export class PostService {
  constructor(
    private readonly posts: PostStore,
    private readonly profiles: Pick<ProfileStore, "roleOf">,
    private readonly now: () => Date,
  ) {}

  async create(userId: number, readBody: ReadBody) {
    const { kind, text } = readPost(readBody());
    const role = await this.profiles.roleOf(userId);
    if (role !== (kind === "moment" ? "member" : "business"))
      throw new ProblemError(
        "forbidden",
        "Your account role cannot create this kind of post",
      );
    return this.posts.create({ userId, admin: false }, kind, text, this.now());
  }

  async list(userId: number, query: unknown) {
    const page = pageFrom(query);
    return {
      ...(await this.posts.list(await this.viewer(userId), page)),
      ...page,
    };
  }

  async detail(userId: number, id: number | undefined, query: unknown) {
    const post = await this.visible(await this.viewer(userId), id);
    const page = pageFrom(query);
    return {
      post,
      comments: { ...(await this.posts.comments(post.id, page)), ...page },
    };
  }

  async approve(userId: number, id: number | undefined) {
    const viewer = await this.viewer(userId);
    const post = await this.visible(viewer, id);
    if (!viewer.admin)
      throw new ProblemError(
        "forbidden",
        "Only an admin can approve a promotion",
      );
    if (post.kind !== "promotional")
      throw new ProblemError(
        "post-not-promotional",
        "Only promotional posts require approval",
      );
    return this.posts.approve(viewer, post.id, this.now());
  }

  async like(userId: number, id: number | undefined, liked: boolean) {
    const postId = await this.interactable(userId, id);
    await this.posts.setLike(postId, userId, liked);
  }

  async comment(userId: number, id: number | undefined, readBody: ReadBody) {
    const postId = await this.interactable(userId, id);
    return this.posts.comment(
      postId,
      userId,
      readComment(readBody()),
      this.now(),
    );
  }

  private async interactable(userId: number, id: number | undefined) {
    const post = await this.visible(await this.viewer(userId), id);
    if (!published(post))
      throw new ProblemError(
        "post-pending",
        "This promotion is awaiting approval",
      );
    return post.id;
  }

  private async visible(viewer: PostViewer, id: number | undefined) {
    const post =
      id === undefined ? undefined : await this.posts.find(viewer, id);
    if (!post) throw new ProblemError("not-found", "No such post");
    return post;
  }

  private async viewer(userId: number): Promise<PostViewer> {
    return { userId, admin: (await this.profiles.roleOf(userId)) === "admin" };
  }
}
