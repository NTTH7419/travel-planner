-- PA#5 role A: manual plans, plan events, Save keys and problem reports. See
-- docs/contract/schedules.md. identity never reaches a browser.
ALTER TABLE travel_planner.planning_plans
  ADD COLUMN identity jsonb CHECK (jsonb_typeof(identity) = 'object');

CREATE TABLE travel_planner.planning_plan_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id integer REFERENCES travel_planner.planning_plans,
  run_id integer REFERENCES travel_planner.planning_runs,
  recorded_at timestamptz NOT NULL,
  event jsonb NOT NULL CHECK (jsonb_typeof(event) = 'object'),
  CHECK (plan_id IS NOT NULL OR run_id IS NOT NULL)
);
CREATE INDEX planning_plan_events_by_plan ON travel_planner.planning_plan_events (plan_id);
CREATE INDEX planning_plan_events_by_run ON travel_planner.planning_plan_events (run_id);

CREATE TABLE travel_planner.planning_save_keys (
  user_id integer NOT NULL,
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 255),
  fingerprint text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE travel_planner.problem_reports (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  plan_id integer NOT NULL REFERENCES travel_planner.planning_plans,
  group_id integer,
  reporter_id integer NOT NULL,
  created_at timestamptz NOT NULL,
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object')
);
CREATE INDEX problem_reports_by_plan ON travel_planner.problem_reports (plan_id, id);
CREATE INDEX problem_reports_by_group ON travel_planner.problem_reports (group_id, id);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT, INSERT ON travel_planner.planning_plan_events,
      travel_planner.planning_save_keys, travel_planner.problem_reports
      TO travel_planner_api;
  END IF;
END;
$$;
