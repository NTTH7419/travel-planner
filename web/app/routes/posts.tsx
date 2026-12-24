import { Form, Link, redirect, useNavigation } from "react-router";
import { api, load, submit } from "../api";
import {
  communityPageQuery,
  type CommunityPage,
  type Post,
} from "../community";
import {
  CommunityCaption,
  CommunityPagination,
} from "../components/community-post";
import { Problem } from "../components/problem";
import type { Route } from "./+types/posts";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const [feed, account] = await Promise.all([
    load<CommunityPage<Post>>(`/v1/posts${communityPageQuery(request)}`),
    load<{ role: "member" | "business" | "admin" }>("/v1/me/role"),
  ]);
  return { feed, role: account.role };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const result = await submit(() =>
    api<Post>("/v1/posts", "POST", {
      kind: form.get("kind"),
      text: form.get("text"),
    }),
  );
  return result.ok ? redirect(`/posts/${result.value.id}`) : result;
}

export default function Community({
  loaderData: { feed, role },
  actionData,
}: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const kind = role === "business" ? "promotional" : "moment";
  return (
    <>
      <h1>Community</h1>
      {role !== "admin" && (
        <Form method="post" className="stack">
          <input type="hidden" name="kind" value={kind} />
          <label>
            {kind === "moment" ? "Share a moment" : "New promotion"}
            <textarea name="text" rows={3} required maxLength={2000} />
          </label>
          <button type="submit" disabled={busy} className="primary">
            {kind === "moment" ? "Post moment" : "Submit for approval"}
          </button>
          <Problem
            problem={actionData?.ok === false ? actionData.problem : undefined}
          />
        </Form>
      )}
      <section aria-label="Posts">
        {feed.items.length === 0 && <p>No posts on this page.</p>}
        {feed.items.map((post) => (
          <article key={post.id} className="community-card">
            <CommunityCaption post={post} />
            <p className="community-text">{post.text}</p>
            <div className="row">
              <Link to={`/posts/${post.id}`}>Open post</Link>
              <span>
                {post.likeCount} {post.likeCount === 1 ? "like" : "likes"}
              </span>
              <span>
                {post.commentCount}{" "}
                {post.commentCount === 1 ? "comment" : "comments"}
              </span>
            </div>
          </article>
        ))}
        <CommunityPagination {...feed} />
      </section>
    </>
  );
}
