import type { Database, SqlSession } from "../database/database.js";
import { pageOffset, type Page, type PageRequest } from "../shared/input.js";
import type { Post, PostComment, PostKind, PostViewer } from "./post.model.js";
import type { PostStore } from "./post.store.js";

type CommentRow = {
  id: number;
  body: string;
  author_id: number;
  display_name: string;
  created_at: Date | string;
};
type PostRow = CommentRow & {
  kind: PostKind;
  approved_at: Date | string | null;
  like_count: number;
  liked_by_me: boolean;
  comment_count: number;
};

function commentOf(row: CommentRow): PostComment {
  return {
    id: row.id,
    text: row.body,
    author: { id: row.author_id, displayName: row.display_name },
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function postOf(row: PostRow): Post {
  return {
    ...commentOf(row),
    kind: row.kind,
    approvedAt:
      row.approved_at === null ? null : new Date(row.approved_at).toISOString(),
    likeCount: row.like_count,
    likedByMe: row.liked_by_me,
    commentCount: row.comment_count,
  };
}

const VISIBLE =
  "(p.kind = 'moment' OR p.approved_at IS NOT NULL OR p.author_id = $1 OR $2::boolean)";
const DISPLAY_NAME =
  "coalesce(u.display_name, 'User ' || u.id) AS display_name";
const POST_COLUMNS = `p.*, ${DISPLAY_NAME},
  (SELECT count(*)::integer FROM travel_planner.community_likes WHERE post_id = p.id) AS like_count,
  EXISTS(SELECT 1 FROM travel_planner.community_likes WHERE post_id = p.id AND user_id = $1) AS liked_by_me,
  (SELECT count(*)::integer FROM travel_planner.community_comments WHERE post_id = p.id) AS comment_count`;

async function findPost(db: SqlSession, viewer: PostViewer, id: number) {
  const { rows } = await db.query<PostRow>(
    `SELECT ${POST_COLUMNS} FROM travel_planner.community_posts p
      JOIN travel_planner.users u ON u.id = p.author_id
      WHERE p.id = $3 AND ${VISIBLE}`,
    [viewer.userId, viewer.admin, id],
  );
  return rows[0] && postOf(rows[0]);
}

export class PostgresPostStore implements PostStore {
  constructor(private readonly db: Database) {}

  create(
    viewer: PostViewer,
    kind: PostKind,
    text: string,
    at: Date,
  ): Promise<Post> {
    return this.db.transaction(async (db) => {
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO travel_planner.community_posts (author_id, kind, body, created_at)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [viewer.userId, kind, text, at],
      );
      return (await findPost(db, viewer, rows[0]!.id))!;
    });
  }

  list(viewer: PostViewer, page: PageRequest): Promise<Page<Post>> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ total: number; items: PostRow[] }>(
        `WITH visible AS (
           SELECT p.id FROM travel_planner.community_posts p WHERE ${VISIBLE}
         ), requested AS (
           SELECT ${POST_COLUMNS} FROM (
             SELECT id FROM visible ORDER BY id DESC LIMIT $3 OFFSET $4
           ) selected
           JOIN travel_planner.community_posts p ON p.id = selected.id
           JOIN travel_planner.users u ON u.id = p.author_id
         )
         SELECT (SELECT count(*)::integer FROM visible) AS total,
                coalesce((SELECT json_agg(requested ORDER BY id DESC) FROM requested), '[]'::json) AS items`,
        [viewer.userId, viewer.admin, page.pageSize, pageOffset(page)],
      );
      const { total, items } = rows[0]!;
      return { total, items: items.map(postOf) };
    });
  }

  find(viewer: PostViewer, id: number): Promise<Post | undefined> {
    return this.db.use((db) => findPost(db, viewer, id));
  }

  approve(viewer: PostViewer, id: number, at: Date): Promise<Post> {
    return this.db.transaction(async (db) => {
      await db.query(
        `UPDATE travel_planner.community_posts SET approved_at = $2, approved_by = $3
          WHERE id = $1 AND kind = 'promotional' AND approved_at IS NULL`,
        [id, at, viewer.userId],
      );
      return (await findPost(db, viewer, id))!;
    });
  }

  setLike(id: number, userId: number, liked: boolean): Promise<void> {
    return this.db.use(async (db) => {
      await db.query(
        liked
          ? `INSERT INTO travel_planner.community_likes (post_id, user_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`
          : `DELETE FROM travel_planner.community_likes WHERE post_id = $1 AND user_id = $2`,
        [id, userId],
      );
    });
  }

  comments(id: number, page: PageRequest): Promise<Page<PostComment>> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ total: number; items: CommentRow[] }>(
        `WITH comments AS (
           SELECT id, author_id, body, created_at FROM travel_planner.community_comments WHERE post_id = $1
         ), requested AS (
           SELECT c.*, ${DISPLAY_NAME} FROM (
             SELECT * FROM comments ORDER BY id LIMIT $2 OFFSET $3
           ) c JOIN travel_planner.users u ON u.id = c.author_id
         )
         SELECT (SELECT count(*)::integer FROM comments) AS total,
                coalesce((SELECT json_agg(requested ORDER BY id) FROM requested), '[]'::json) AS items`,
        [id, page.pageSize, pageOffset(page)],
      );
      const { total, items } = rows[0]!;
      return { total, items: items.map(commentOf) };
    });
  }

  comment(
    id: number,
    userId: number,
    text: string,
    at: Date,
  ): Promise<PostComment> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<CommentRow>(
        `WITH added AS (
           INSERT INTO travel_planner.community_comments (post_id, author_id, body, created_at)
           VALUES ($1, $2, $3, $4) RETURNING id, author_id, body, created_at
         )
         SELECT added.*, ${DISPLAY_NAME}
           FROM added JOIN travel_planner.users u ON u.id = added.author_id`,
        [id, userId, text, at],
      );
      return commentOf(rows[0]!);
    });
  }
}
