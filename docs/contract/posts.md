# Community posts API (PA5 B4)

The feed lets signed-in users share moments, read approved promotions, and
interact through likes and comments. P3 requires promotions to be private
to their author and admins until approval. The community store is separate
from catalog, profiles used by the planner, prompts and tools.

## Identity and visibility

Every route authenticates the bearer token. The server resolves the numeric
account ID and [account role](profile.md) independently of group ownership.
A `member` creates moment posts. A `business` creates promotional posts.
Only an `admin` approves a promotion. Visible posts can be read by any signed-in
account. An unpublished promotion can be read by its author and admins.
Only published posts accept likes and comments. These rules apply to direct
reads, approval requests and every interaction.

## Endpoints

| Method and path | Success |
| --- | --- |
| GET /v1/posts | 200 with a page of visible posts, descending numeric ID |
| POST /v1/posts | 201 with the created post |
| GET /v1/posts/{postId} | 200 with `{post, comments}` |
| PUT /v1/posts/{postId}/approval | 200 with the approved promotional post |
| PUT /v1/posts/{postId}/like | 204, records the caller's like once |
| DELETE /v1/posts/{postId}/like | 204, removes the caller's like even if absent |
| POST /v1/posts/{postId}/comments | 201 with the created comment |

Posts and comments use positive numeric IDs. A post has
`{id, kind, text, author, createdAt, approvedAt, likeCount, likedByMe, commentCount}`.
`kind` is `moment` or `promotional`. `author` is `{id, displayName}`.
`createdAt` and non-null `approvedAt` are server times in UTC with milliseconds.
A moment is published on creation and has null `approvedAt`. A promotion starts
pending with null `approvedAt`. Approval is repeatable and preserves the first
approval time. A comment has `{id, text, author, createdAt}`. Counts and
`likedByMe` reflect the post's current interactions.

The feed and a post's comment list use the [Groups pagination rules](groups.md)
with `{items, page, pageSize, total}`. The post detail's query paginates comments,
ordered by ascending numeric ID. Feed totals count visible posts only.

POST /v1/posts accepts `{kind, text}` with 1–1,000 Unicode code points after
trimming and NFC normalization. POST /v1/posts/{postId}/comments accepts
`{text}` with 1–500 code points after the same normalization. Both store
plain text. U+0000 and unpaired surrogates are invalid. Unknown fields are
ignored, including any caller-supplied author ID, role or approval state.

## Errors

Check authentication first. For post-scoped routes check visibility next,
before permission, state, pagination, or body validation. A missing or hidden
post always has 404 `not-found` with detail `No such post`. For creation parse
the JSON and validate fields, then check the role for the requested kind.

| Status and type | Condition |
| --- | --- |
| 401 `unauthenticated` | Missing or rejected bearer token |
| 400 `invalid-json` | Body is malformed JSON |
| 400 `validation` | Invalid body shape, `/kind`, `/text`, or pagination |
| 403 `forbidden` | Role cannot create the requested post kind or approve a visible post |
| 404 `not-found` | Post ID is invalid, absent, or invisible to the caller |
| 409 `post-pending` | Like or comment attempted on a visible pending post |
| 409 `post-not-promotional` | Admin attempted to approve a moment |
| 500 `internal` | Unexpected failure |

Errors are RFC 9457 problems using the project problem type base.
The offline fixture starts with no posts, likes or comments. Its roles are
`user-1` to `user-3` member, `user-4` business and `user-5` admin.
