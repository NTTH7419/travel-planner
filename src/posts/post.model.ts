import { requireObject } from "../shared/input.js";
import { invalid } from "../shared/problem-error.js";

export type PostKind = "moment" | "promotional";

export interface PostViewer {
  readonly userId: number;
  readonly admin: boolean;
}

export interface PostAuthor {
  readonly id: number;
  readonly displayName: string;
}

export interface Post {
  readonly id: number;
  readonly kind: PostKind;
  readonly text: string;
  readonly author: PostAuthor;
  readonly createdAt: string;
  readonly approvedAt: string | null;
  readonly likeCount: number;
  readonly likedByMe: boolean;
  readonly commentCount: number;
}

export interface PostComment {
  readonly id: number;
  readonly text: string;
  readonly author: PostAuthor;
  readonly createdAt: string;
}

export function published(post: Pick<Post, "kind" | "approvedAt">): boolean {
  return post.kind === "moment" || post.approvedAt !== null;
}

function bodyText(value: unknown, limit: number): string {
  if (typeof value === "string" && !/[\0\p{Cs}]/u.test(value)) {
    const text = value.trim().normalize("NFC");
    if (text && [...text].length <= limit) return text;
  }
  throw invalid([
    { pointer: "/text", detail: `must be text of 1 to ${limit} characters` },
  ]);
}

export function readPost(body: unknown): { kind: PostKind; text: string } {
  const { kind, text } = requireObject(body);
  if (kind !== "moment" && kind !== "promotional")
    throw invalid([
      { pointer: "/kind", detail: "must be moment or promotional" },
    ]);
  return { kind, text: bodyText(text, 1000) };
}

export function readComment(body: unknown): string {
  return bodyText(requireObject(body).text, 500);
}
