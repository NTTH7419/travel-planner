-- No assignment means member, including for users created by older releases.
CREATE TABLE travel_planner.account_roles (
  user_id integer PRIMARY KEY REFERENCES travel_planner.users ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('business', 'admin'))
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    REVOKE ALL ON travel_planner.account_roles FROM travel_planner_api;
    GRANT SELECT ON travel_planner.account_roles TO travel_planner_api;
  END IF;
END;
$$;
