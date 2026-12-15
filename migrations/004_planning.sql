-- Planning: runs, their events, proposals and PA#3 plans. See
-- docs/contract/planning.md and save-plan-v2.md. Each row keeps its resource
-- as JSON in body, with the columns the store filters, locks and orders on.
-- A run's body holds the immutable alias map; it never reaches a browser.

CREATE TABLE travel_planner.planning_runs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  owner_id integer NOT NULL,
  trip_id integer NOT NULL,
  status text NOT NULL CHECK (status IN ('proposing', 'proposed', 'building', 'finished', 'interrupted')),
  created_at timestamptz NOT NULL,
  lease_token text,
  lease_expires_at timestamptz,
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object')
);
CREATE INDEX planning_runs_by_owner ON travel_planner.planning_runs (owner_id, trip_id, status);
CREATE INDEX planning_runs_by_day ON travel_planner.planning_runs (owner_id, created_at);

-- Every tool call and model answer, as it happened. No names or emails.
CREATE TABLE travel_planner.planning_run_events (
  run_id integer NOT NULL REFERENCES travel_planner.planning_runs,
  recorded_at timestamptz NOT NULL,
  event jsonb NOT NULL
);
CREATE INDEX planning_run_events_by_run ON travel_planner.planning_run_events (run_id);

CREATE TABLE travel_planner.planning_proposals (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  run_id integer NOT NULL UNIQUE REFERENCES travel_planner.planning_runs,
  status text NOT NULL CHECK (status IN ('proposed', 'confirmed')),
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object')
);

-- group_id is null for a personal trip. Only status 'saved' is ever listed
-- for a group.
CREATE TABLE travel_planner.planning_plans (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  owner_id integer NOT NULL,
  group_id integer,
  status text NOT NULL CHECK (status IN ('draft', 'saved')),
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object')
);
CREATE INDEX planning_plans_by_owner ON travel_planner.planning_plans (owner_id, id);
CREATE INDEX planning_saved_by_group ON travel_planner.planning_plans (group_id, id) WHERE status = 'saved';

-- The API reads and writes planning but deletes nothing.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT, INSERT, UPDATE ON travel_planner.planning_runs, travel_planner.planning_proposals, travel_planner.planning_plans TO travel_planner_api;
    GRANT SELECT, INSERT ON travel_planner.planning_run_events TO travel_planner_api;
  END IF;
END;
$$;
