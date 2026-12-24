-- PA5 B3. Declared PA3 profile visits remain editable in their own table.
CREATE TABLE travel_planner.place_bookmarks (
  user_id integer NOT NULL REFERENCES travel_planner.users,
  dataset_version_id integer NOT NULL,
  place_id text NOT NULL,
  PRIMARY KEY (user_id, dataset_version_id, place_id),
  FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places
);

CREATE TABLE travel_planner.place_check_ins (
  user_id integer NOT NULL REFERENCES travel_planner.users,
  dataset_version_id integer NOT NULL,
  place_id text NOT NULL,
  checked_in_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, dataset_version_id, place_id),
  FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places
);

CREATE TABLE travel_planner.place_reviews (
  user_id integer NOT NULL,
  dataset_version_id integer NOT NULL,
  place_id text NOT NULL,
  stars integer NOT NULL CHECK (stars BETWEEN 1 AND 5),
  PRIMARY KEY (user_id, dataset_version_id, place_id),
  FOREIGN KEY (user_id, dataset_version_id, place_id)
    REFERENCES travel_planner.place_check_ins
);
CREATE INDEX place_reviews_by_place
  ON travel_planner.place_reviews (dataset_version_id, place_id);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT, INSERT, DELETE ON travel_planner.place_bookmarks TO travel_planner_api;
    GRANT SELECT, INSERT ON travel_planner.place_check_ins TO travel_planner_api;
    GRANT SELECT, INSERT, UPDATE (stars) ON travel_planner.place_reviews TO travel_planner_api;
  END IF;
END;
$$;
