import { Form, Link, useNavigation } from "react-router";
import { api, load, submit } from "../api";
import {
  communityPageQuery,
  type CommunityPage,
  type Post,
  type PostComment,
} from "../community";
import {
  CommunityCaption,
  CommunityPagination,
} from "../components/community-post";
import { Problem } from "../components/problem";
import type { Route } from "./+types/post";

export async function clientLoader({
  params,
  request,
}: Route.ClientLoaderArgs) {
  const path = `/v1/posts/${encodeURIComponent(params.postId)}`;
  const [detail, account] = await Promise.all([
    load<{ post: Post; comments: CommunityPage<PostComment> }>(
      `${path}${communityPageQuery(request)}`,
    ),
    load<{ role: "member" | "business" | "admin" }>("/v1/me/role"),
  ]);
  return { ...detail, role: account.role };
}

export async function clientAction({
  params,
  request,
}: Route.ClientActionArgs) {
  const form = await request.formData();
  const path = `/v1/posts/${encodeURIComponent(params.postId)}`;
  return submit(async () => {
    switch (form.get("intent")) {
      case "approve":
        await api(`${path}/approval`, "PUT");
        break;
      case "like":
        await api(`${path}/like`, "PUT");
        break;
      case "unlike":
        await api(`${path}/like`, "DELETE");
        break;
      case "comment":
        await api(`${path}/comments`, "POST", { text: form.get("text") });
        break;
      default:
        throw new Response("Unknown post action", { status: 400 });
    }
  });
}

export default function PostDetail({
  loaderData: { post, comments, role },
  actionData,
}: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  const published = post.kind === "moment" || post.approvedAt !== null;
  return (
    <>
      <p>
        <Link to="/posts">← Community</Link>
      </p>
      <h1>{post.kind === "moment" ? "Moment" : "Promotion"}</h1>
      <CommunityCaption post={post} />
      <p className="community-text">{post.text}</p>
      {published ? (
        <>
          <Form method="post" className="row">
            <button
              type="submit"
              name="intent"
              value={post.likedByMe ? "unlike" : "like"}
              disabled={busy}
              aria-pressed={post.likedByMe}
            >
              {post.likedByMe ? "Unlike" : "Like"} ({post.likeCount})
            </button>
          </Form>
          <section>
            <h2>Comments ({comments.total})</h2>
            <ul>
              {comments.items.map((comment) => (
                <li className="community-card" key={comment.id}>
                  <strong>{comment.author.displayName}</strong>
                  <p className="community-text">{comment.text}</p>
                </li>
              ))}
            </ul>
            <CommunityPagination {...comments} />
            <Form method="post" className="stack" key={comments.total}>
              <label>
                Comment
                <textarea name="text" rows={2} required maxLength={1000} />
              </label>
              <button
                type="submit"
                name="intent"
                value="comment"
                disabled={busy}
              >
                Post comment
              </button>
            </Form>
          </section>
        </>
      ) : role === "admin" ? (
        <Form method="post">
          <button
            type="submit"
            name="intent"
            value="approve"
            disabled={busy}
            className="primary"
          >
            Approve promotion
          </button>
        </Form>
      ) : null}
      <Problem
        problem={actionData?.ok === false ? actionData.problem : undefined}
      />
    </>
  );
}
