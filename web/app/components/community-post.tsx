import { Link } from "react-router";
import type { CommunityPage, Post } from "../community";

export function CommunityCaption({ post }: { post: Post }) {
  return (
    <p className="note">
      {post.author.displayName}
      {" · "}
      <time dateTime={post.createdAt}>
        {new Date(post.createdAt).toLocaleDateString()}
      </time>
      {" · "}
      {post.kind === "moment"
        ? "Moment"
        : post.approvedAt
          ? "Promotion"
          : "Promotion awaiting approval"}
    </p>
  );
}

export function CommunityPagination({
  page,
  pageSize,
  total,
}: CommunityPage<unknown>) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last <= 1 && page <= 1) return null;
  const url = (target: number) => `?page=${target}&pageSize=${pageSize}`;
  return (
    <nav className="row" aria-label="Pages">
      {page > 1 && <Link to={url(page - 1)}>Previous</Link>}
      <span>
        Page {page} of {last}
      </span>
      {page < last && <Link to={url(page + 1)}>Next</Link>}
    </nav>
  );
}
