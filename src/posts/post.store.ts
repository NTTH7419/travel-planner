import { pageOf, type Page, type PageRequest } from "../shared/input.js";
import {
  published,
  type Post,
  type PostComment,
  type PostKind,
  type PostViewer,
} from "./post.model.js";

export interface PostStore {
  create(
    viewer: PostViewer,
    kind: PostKind,
    text: string,
    at: Date,
  ): Promise<Post>;
  list(viewer: PostViewer, page: PageRequest): Promise<Page<Post>>;
  find(viewer: PostViewer, id: number): Promise<Post | undefined>;
  approve(viewer: PostViewer, id: number, at: Date): Promise<Post>;
  setLike(id: number, userId: number, liked: boolean): Promise<void>;
  comments(id: number, page: PageRequest): Promise<Page<PostComment>>;
  comment(
    id: number,
    userId: number,
    text: string,
    at: Date,
  ): Promise<PostComment>;
}

interface Entry {
  id: number;
  authorId: number;
  kind: PostKind;
  text: string;
  createdAt: string;
  approvedAt: string | null;
  likes: Set<number>;
  comments: (Omit<PostComment, "author"> & { authorId: number })[];
}

function visible(entry: Entry, viewer: PostViewer): boolean {
  return published(entry) || viewer.admin || entry.authorId === viewer.userId;
}

export class MemoryPostStore implements PostStore {
  private readonly posts = new Map<number, Entry>();
  private nextComment = 1;

  constructor(private readonly nameOf: (userId: number) => string) {}

  create(
    viewer: PostViewer,
    kind: PostKind,
    text: string,
    at: Date,
  ): Promise<Post> {
    const id = this.posts.size + 1;
    const row = {
      id,
      authorId: viewer.userId,
      kind,
      text,
      createdAt: at.toISOString(),
      approvedAt: null,
      likes: new Set<number>(),
      comments: [],
    };
    this.posts.set(id, row);
    return Promise.resolve(this.view(row, viewer));
  }

  list(viewer: PostViewer, page: PageRequest): Promise<Page<Post>> {
    const { items, total } = pageOf(
      [...this.posts.values()]
        .reverse()
        .filter((entry) => visible(entry, viewer)),
      page,
    );
    return Promise.resolve({
      total,
      items: items.map((entry) => this.view(entry, viewer)),
    });
  }

  find(viewer: PostViewer, id: number): Promise<Post | undefined> {
    const entry = this.posts.get(id);
    return Promise.resolve(
      entry && visible(entry, viewer) ? this.view(entry, viewer) : undefined,
    );
  }

  approve(viewer: PostViewer, id: number, at: Date): Promise<Post> {
    const entry = this.posts.get(id)!;
    entry.approvedAt ??= at.toISOString();
    return Promise.resolve(this.view(entry, viewer));
  }

  setLike(id: number, userId: number, liked: boolean): Promise<void> {
    const likes = this.posts.get(id)!.likes;
    if (liked) likes.add(userId);
    else likes.delete(userId);
    return Promise.resolve();
  }

  comments(id: number, page: PageRequest): Promise<Page<PostComment>> {
    const { items, total } = pageOf(this.posts.get(id)!.comments, page);
    return Promise.resolve({
      total,
      items: items.map(({ authorId, ...comment }) => ({
        ...comment,
        author: this.author(authorId),
      })),
    });
  }

  comment(
    id: number,
    authorId: number,
    text: string,
    at: Date,
  ): Promise<PostComment> {
    const comment = {
      id: this.nextComment++,
      text,
      createdAt: at.toISOString(),
    };
    this.posts.get(id)!.comments.push({ ...comment, authorId });
    return Promise.resolve({ ...comment, author: this.author(authorId) });
  }

  private author(id: number) {
    return { id, displayName: this.nameOf(id) };
  }

  private view(
    { id, authorId, kind, text, createdAt, approvedAt, likes, comments }: Entry,
    viewer: PostViewer,
  ): Post {
    return {
      id,
      author: this.author(authorId),
      kind,
      text,
      createdAt,
      approvedAt,
      likeCount: likes.size,
      likedByMe: likes.has(viewer.userId),
      commentCount: comments.length,
    };
  }
}
