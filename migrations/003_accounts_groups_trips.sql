-- Accounts, groups and trip requests. See docs/database-design.md.
-- Passwords and email addresses stay in Supabase Auth; only its UUID is here.

CREATE TABLE travel_planner.users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  auth_subject uuid NOT NULL UNIQUE,
  display_name text CHECK (char_length(display_name) BETWEEN 1 AND 100), -- null: shown as "User {id}"
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE travel_planner.user_interests (
  user_id integer NOT NULL REFERENCES travel_planner.users,
  interest text NOT NULL CHECK (char_length(interest) BETWEEN 1 AND 100),
  position integer NOT NULL CHECK (position >= 1),
  PRIMARY KEY (user_id, interest),
  UNIQUE (user_id, position)
);

CREATE TABLE travel_planner.user_visited_places (
  user_id integer NOT NULL REFERENCES travel_planner.users,
  dataset_version_id integer NOT NULL,
  place_id text NOT NULL,
  position integer NOT NULL CHECK (position >= 1),
  PRIMARY KEY (user_id, dataset_version_id, place_id),
  UNIQUE (user_id, dataset_version_id, position),
  FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places (dataset_version_id, id)
);

CREATE TABLE travel_planner.groups (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  created_by integer NOT NULL REFERENCES travel_planner.users,
  total_budget_vnd bigint NOT NULL CHECK (total_budget_vnd BETWEEN 0 AND 9007199254740991),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL,
  UNIQUE (id, created_by)
);

CREATE TABLE travel_planner.group_members (
  group_id integer NOT NULL REFERENCES travel_planner.groups,
  user_id integer NOT NULL REFERENCES travel_planner.users,
  cap_vnd bigint CHECK (cap_vnd BETWEEN 0 AND 9007199254740991), -- null: no cap
  joined_at timestamptz NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_by_user ON travel_planner.group_members (user_id, group_id);

CREATE TABLE travel_planner.group_invites (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  group_id integer NOT NULL,
  created_by integer NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  revoked_at timestamptz,
  -- Only the group's owner invites.
  FOREIGN KEY (group_id, created_by) REFERENCES travel_planner.groups (id, created_by)
);
CREATE INDEX group_invites_by_group ON travel_planner.group_invites (group_id);

CREATE TABLE travel_planner.trips (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  created_by integer NOT NULL REFERENCES travel_planner.users,
  group_id integer, -- null: a personal trip
  dataset_version_id integer NOT NULL REFERENCES travel_planner.dataset_versions,
  individual_budget_vnd bigint CHECK (individual_budget_vnd BETWEEN 0 AND 9007199254740991),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (id, dataset_version_id),
  -- A group trip spends the group's total and never has an amount of its own.
  CHECK ((group_id IS NULL) = (individual_budget_vnd IS NOT NULL)),
  -- Only the group's owner creates its trips.
  FOREIGN KEY (group_id, created_by) REFERENCES travel_planner.groups (id, created_by)
);
CREATE INDEX personal_trips ON travel_planner.trips (created_by, id) WHERE group_id IS NULL;
CREATE INDEX group_trips ON travel_planner.trips (group_id, id) WHERE group_id IS NOT NULL;

CREATE TABLE travel_planner.trip_days (
  trip_id integer NOT NULL,
  dataset_version_id integer NOT NULL,
  local_date date NOT NULL,
  starts_minute integer NOT NULL,
  ends_minute integer NOT NULL,
  start_place_id text NOT NULL,
  PRIMARY KEY (trip_id, local_date),
  CHECK (0 <= starts_minute AND starts_minute < ends_minute AND ends_minute <= 1440),
  FOREIGN KEY (trip_id, dataset_version_id) REFERENCES travel_planner.trips (id, dataset_version_id),
  FOREIGN KEY (dataset_version_id, start_place_id) REFERENCES travel_planner.places (dataset_version_id, id)
);

-- The API's login reads and writes these tables but cannot delete an account,
-- a group or a trip. A database without that login, such as the one in the
-- tests, has nothing to grant.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT, INSERT, UPDATE ON travel_planner.users, travel_planner.groups, travel_planner.group_members, travel_planner.group_invites, travel_planner.trips TO travel_planner_api;
    GRANT SELECT, INSERT, DELETE ON travel_planner.user_interests, travel_planner.user_visited_places, travel_planner.trip_days TO travel_planner_api;
  END IF;
END;
$$;
