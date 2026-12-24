CREATE TABLE travel_planner.companion_opt_ins (
  user_id integer PRIMARY KEY REFERENCES travel_planner.users,
  opted_in_at timestamptz NOT NULL
);

-- One score for a pair, kept for the interests it was made from.
CREATE TABLE travel_planner.companion_scores (
  low_user_id integer NOT NULL REFERENCES travel_planner.users,
  high_user_id integer NOT NULL REFERENCES travel_planner.users,
  interests_key text NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  scored_at timestamptz NOT NULL,
  PRIMARY KEY (low_user_id, high_user_id),
  CHECK (low_user_id < high_user_id)
);

CREATE TABLE travel_planner.companion_blocks (
  blocker_id integer NOT NULL REFERENCES travel_planner.users,
  blocked_id integer NOT NULL REFERENCES travel_planner.users,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX companion_blocks_by_blocked ON travel_planner.companion_blocks (blocked_id);

CREATE TABLE travel_planner.companion_reports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  reporter_id integer NOT NULL REFERENCES travel_planner.users,
  reported_id integer NOT NULL REFERENCES travel_planner.users,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL
);

-- One row before each model call, for the daily limit of each caller.
CREATE TABLE travel_planner.companion_model_calls (
  caller_id integer NOT NULL REFERENCES travel_planner.users,
  called_at timestamptz NOT NULL
);
CREATE INDEX companion_model_calls_by_caller ON travel_planner.companion_model_calls (caller_id, called_at);

-- What each call cost. It never says who asked.
CREATE TABLE travel_planner.companion_events (
  recorded_at timestamptz NOT NULL,
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object')
);
CREATE INDEX companion_events_by_time ON travel_planner.companion_events (recorded_at);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT, INSERT, DELETE ON travel_planner.companion_opt_ins TO travel_planner_api;
    GRANT SELECT, INSERT, UPDATE ON travel_planner.companion_scores TO travel_planner_api;
    GRANT SELECT, INSERT, DELETE ON travel_planner.companion_blocks TO travel_planner_api;
    GRANT SELECT, INSERT ON travel_planner.companion_reports TO travel_planner_api;
    GRANT SELECT, INSERT ON travel_planner.companion_model_calls TO travel_planner_api;
    GRANT SELECT, INSERT ON travel_planner.companion_events TO travel_planner_api;
  END IF;
END;
$$;
