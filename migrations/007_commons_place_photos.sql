-- Older deployments read place_photos and render text-only credits. Keep
-- new Commons galleries separate until the frontend with source links ships.
CREATE TABLE travel_planner.commons_place_photos (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  dataset_version_id integer NOT NULL,
  place_id text NOT NULL,
  url text NOT NULL CHECK (url LIKE 'https://commons.wikimedia.org/wiki/Special:FilePath/%'),
  attribution text NOT NULL CHECK (btrim(attribution) <> ''),
  license text NOT NULL CHECK (btrim(license) <> ''),
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  UNIQUE (dataset_version_id, place_id, sort_order),
  FOREIGN KEY (dataset_version_id, place_id)
    REFERENCES travel_planner.places (dataset_version_id, id)
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'travel_planner_api') THEN
    GRANT SELECT ON travel_planner.commons_place_photos TO travel_planner_api;
  END IF;
END;
$$;
