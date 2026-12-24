export type { Post, PostComment } from "../../src/posts/post.model";

export interface CommunityPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export function communityPageQuery(request: Request): string {
  const params = new URL(request.url).searchParams;
  return params.size ? `?${params}` : "";
}
