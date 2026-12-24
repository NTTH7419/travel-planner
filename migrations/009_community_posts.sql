CREATE TABLE travel_planner.community_posts (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  author_id integer NOT NULL REFERENCES travel_planner.users,
  kind text NOT NULL CHECK (kind IN ('moment', 'promotional')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL,
  approved_at timestamptz,
  approved_by integer REFERENCES travel_planner.users,
  CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
  CHECK (kind = 'promotional' OR approved_at IS NULL)
);

CREATE TABLE travel_planner.community_likes (
  post_id integer NOT NULL REFERENCES travel_planner.community_posts,
  user_id integer NOT NULL REFERENCES travel_planner.users,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE travel_planner.community_comments (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  post_id integer NOT NULL REFERENCES travel_planner.community_posts,
  author_id integer NOT NULL REFERENCES travel_planner.users,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL
);
CREATE INDEX community_comments_by_post ON travel_planner.community_comments (post_id, id);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT, INSERT (author_id, kind, body, created_at),
      UPDATE (approved_at, approved_by) ON travel_planner.community_posts TO travel_planner_api;
    GRANT SELECT, INSERT, DELETE ON travel_planner.community_likes TO travel_planner_api;
    GRANT SELECT, INSERT ON travel_planner.community_comments TO travel_planner_api;
  END IF;
END;
$$;
