-- Private backend schema: do not add it to Supabase's exposed schemas.
CREATE SCHEMA travel_planner;
REVOKE ALL ON SCHEMA travel_planner FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA travel_planner REVOKE ALL ON TABLES FROM PUBLIC;

CREATE TABLE travel_planner.dataset_versions (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  label text NOT NULL CHECK (btrim(label) <> ''),
  publisher_version text,
  checked_at date NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  manifest_sha256 text NOT NULL UNIQUE CHECK (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  file_hashes jsonb NOT NULL CHECK (jsonb_typeof(file_hashes) = 'object'),
  matrix_metadata jsonb NOT NULL CHECK (jsonb_typeof(matrix_metadata) = 'object'),
  status text NOT NULL DEFAULT 'importing' CHECK (status IN ('importing', 'ready')),
  is_active boolean NOT NULL DEFAULT false CHECK (NOT is_active OR status = 'ready')
);
CREATE UNIQUE INDEX one_active_dataset ON travel_planner.dataset_versions (is_active) WHERE is_active;

CREATE TABLE travel_planner.places (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  dataset_version_id integer NOT NULL REFERENCES travel_planner.dataset_versions,
  source_id text NOT NULL CHECK (btrim(source_id) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  name_en text,
  category text NOT NULL CHECK (category IN ('art_culture', 'cafe', 'entertainment', 'landmark', 'market', 'museum', 'nightlife', 'park_nature', 'religious_site', 'restaurant', 'shopping_mall', 'street_food')),
  category_vi text NOT NULL,
  district text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon double precision NOT NULL CHECK (lon BETWEEN -180 AND 180),
  coord_precision text NOT NULL CHECK (coord_precision IN ('poi', 'street')),
  description text NOT NULL,
  indoor_outdoor text NOT NULL CHECK (indoor_outdoor IN ('indoor', 'outdoor')),
  ticket_price_vnd integer NOT NULL CHECK (ticket_price_vnd >= 0),
  price_level integer NOT NULL CHECK (price_level BETWEEN 1 AND 4),
  typical_duration_min integer NOT NULL CHECK (typical_duration_min > 0),
  opening_hours_note text,
  UNIQUE (dataset_version_id, source_id),
  UNIQUE (id, dataset_version_id)
);
CREATE INDEX places_category ON travel_planner.places (dataset_version_id, category);
CREATE INDEX places_district ON travel_planner.places (dataset_version_id, district);
CREATE INDEX places_price_level ON travel_planner.places (dataset_version_id, price_level);

CREATE TABLE travel_planner.place_opening_days (
  place_id integer NOT NULL REFERENCES travel_planner.places,
  weekday integer NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  closed boolean NOT NULL,
  PRIMARY KEY (place_id, weekday)
);
CREATE TABLE travel_planner.place_opening_periods (
  place_id integer NOT NULL,
  weekday integer NOT NULL,
  period_no integer NOT NULL CHECK (period_no > 0),
  opens_minute integer NOT NULL CHECK (opens_minute BETWEEN 0 AND 1439),
  closes_minute integer NOT NULL CHECK (closes_minute > opens_minute AND closes_minute <= 1560),
  PRIMARY KEY (place_id, weekday, period_no),
  FOREIGN KEY (place_id, weekday) REFERENCES travel_planner.place_opening_days
);
CREATE TABLE travel_planner.menu_items (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  dataset_version_id integer NOT NULL,
  source_id text NOT NULL CHECK (btrim(source_id) <> ''),
  place_id integer NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  kind text NOT NULL CHECK (kind IN ('ticket', 'food', 'drink', 'service')),
  price_vnd integer NOT NULL CHECK (price_vnd >= 0),
  UNIQUE (dataset_version_id, source_id),
  UNIQUE (id, place_id),
  FOREIGN KEY (place_id, dataset_version_id) REFERENCES travel_planner.places (id, dataset_version_id)
);
CREATE INDEX menu_items_place ON travel_planner.menu_items (place_id);
CREATE TABLE travel_planner.place_interests (
  place_id integer NOT NULL REFERENCES travel_planner.places,
  interest_code text NOT NULL CHECK (interest_code IN ('history', 'culture', 'art', 'architecture', 'religion', 'nature', 'photography', 'food', 'street_food', 'cafe', 'nightlife', 'shopping', 'entertainment', 'local_life', 'family', 'music', 'view')),
  PRIMARY KEY (place_id, interest_code)
);
CREATE TABLE travel_planner.place_sources (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  place_id integer NOT NULL REFERENCES travel_planner.places,
  url text NOT NULL CHECK (btrim(url) <> ''),
  covers text[] NOT NULL CHECK (covers <@ ARRAY['hours', 'prices', 'menu', 'address', 'status']::text[] AND array_position(covers, NULL) IS NULL)
);
CREATE TABLE travel_planner.place_photos (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY CHECK (id > 0),
  place_id integer NOT NULL REFERENCES travel_planner.places,
  url text NOT NULL,
  attribution text NOT NULL,
  license text NOT NULL,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  UNIQUE (place_id, sort_order)
);
CREATE TABLE travel_planner.travel_times (
  dataset_version_id integer NOT NULL REFERENCES travel_planner.dataset_versions,
  from_place_id integer NOT NULL,
  to_place_id integer NOT NULL,
  minutes integer NOT NULL CHECK (minutes >= 0),
  distance_m integer NOT NULL CHECK (distance_m >= 0),
  PRIMARY KEY (dataset_version_id, from_place_id, to_place_id),
  FOREIGN KEY (from_place_id, dataset_version_id) REFERENCES travel_planner.places (id, dataset_version_id),
  FOREIGN KEY (to_place_id, dataset_version_id) REFERENCES travel_planner.places (id, dataset_version_id),
  CHECK ((from_place_id = to_place_id AND minutes = 0 AND distance_m = 0) OR (from_place_id <> to_place_id AND minutes > 0))
);

CREATE FUNCTION travel_planner.assert_complete_place(target integer) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM places WHERE id = target) THEN RETURN; END IF;
  IF (SELECT count(*) FROM place_opening_days WHERE place_id = target) <> 7
    OR NOT EXISTS (SELECT 1 FROM menu_items WHERE place_id = target)
    OR EXISTS (
      SELECT 1 FROM place_opening_days d WHERE d.place_id = target
      AND d.closed = EXISTS (SELECT 1 FROM place_opening_periods p WHERE p.place_id = d.place_id AND p.weekday = d.weekday)
    ) OR EXISTS (
      SELECT 1 FROM place_opening_periods a JOIN place_opening_periods b
      ON a.place_id = b.place_id AND a.weekday = b.weekday AND a.period_no < b.period_no
      WHERE a.place_id = target AND a.opens_minute < b.closes_minute AND b.opens_minute < a.closes_minute
    ) THEN
    RAISE EXCEPTION 'Incomplete place or overlapping opening periods: %', target USING ERRCODE = '23514';
  END IF;
END;
$$;

-- Check both parents if a child is moved. These checks run at transaction
-- completion, allowing a place and its mandatory children to be inserted together.
CREATE FUNCTION travel_planner.check_place_children() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
DECLARE old_id integer; new_id integer;
BEGIN
  IF TG_TABLE_NAME = 'places' THEN
    IF TG_OP <> 'INSERT' THEN old_id := OLD.id; END IF;
    IF TG_OP <> 'DELETE' THEN new_id := NEW.id; END IF;
  ELSE
    IF TG_OP <> 'INSERT' THEN old_id := OLD.place_id; END IF;
    IF TG_OP <> 'DELETE' THEN new_id := NEW.place_id; END IF;
  END IF;
  IF old_id IS NOT NULL THEN PERFORM assert_complete_place(old_id); END IF;
  IF new_id IS NOT NULL AND new_id IS DISTINCT FROM old_id THEN PERFORM assert_complete_place(new_id); END IF;
  RETURN NULL;
END;
$$;
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['places', 'place_opening_days', 'place_opening_periods', 'menu_items'] LOOP
    EXECUTE format('CREATE CONSTRAINT TRIGGER complete_place AFTER INSERT OR UPDATE OR DELETE ON travel_planner.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION travel_planner.check_place_children()', table_name);
  END LOOP;
END;
$$;

CREATE FUNCTION travel_planner.assert_complete_release(target integer) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
DECLARE place_count bigint; place_row record;
BEGIN
  SELECT count(*) INTO place_count FROM places WHERE dataset_version_id = target;
  IF place_count = 0 OR (SELECT count(*) FROM travel_times WHERE dataset_version_id = target) <> place_count * place_count THEN
    RAISE EXCEPTION 'Empty release or incomplete travel matrix' USING ERRCODE = '23514';
  END IF;
  FOR place_row IN SELECT id FROM places WHERE dataset_version_id = target LOOP
    PERFORM assert_complete_place(place_row.id);
    IF NOT EXISTS (SELECT 1 FROM place_sources WHERE place_id = place_row.id) THEN
      RAISE EXCEPTION 'Place has no provenance' USING ERRCODE = '23514';
    END IF;
  END LOOP;
END;
$$;

CREATE FUNCTION travel_planner.guard_release() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status <> 'importing' THEN
    RAISE EXCEPTION 'A release must be imported before publication' USING ERRCODE = '23514';
  END IF;
  IF TG_OP <> 'INSERT' AND OLD.status = 'ready' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Published releases are immutable' USING ERRCODE = '23514';
    END IF;
    IF (to_jsonb(NEW) - 'is_active') IS DISTINCT FROM (to_jsonb(OLD) - 'is_active') THEN
      RAISE EXCEPTION 'Published releases are immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'ready' AND OLD.status = 'importing' THEN
    PERFORM assert_complete_release(NEW.id);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_release BEFORE INSERT OR UPDATE OR DELETE ON travel_planner.dataset_versions FOR EACH ROW EXECUTE FUNCTION travel_planner.guard_release();

-- Lock the parent release before every write: publication cannot race a writer.
CREATE FUNCTION travel_planner.guard_catalog_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
DECLARE row_data jsonb; version_id integer; release_status text;
BEGIN
  FOR row_data IN
    SELECT value FROM jsonb_array_elements(
      CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
           WHEN TG_OP = 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
           ELSE jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW)) END)
  LOOP
    version_id := (row_data->>'dataset_version_id')::integer;
    IF version_id IS NULL THEN
      SELECT dataset_version_id INTO version_id FROM places WHERE id = (row_data->>'place_id')::integer;
    END IF;
    SELECT status INTO release_status FROM dataset_versions WHERE id = version_id FOR UPDATE;
    IF release_status = 'ready' THEN
      RAISE EXCEPTION 'Published catalog rows are immutable' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['places', 'place_opening_days', 'place_opening_periods', 'menu_items', 'place_interests', 'place_sources', 'travel_times'] LOOP
    EXECUTE format('CREATE TRIGGER guard_catalog_row BEFORE INSERT OR UPDATE OR DELETE ON travel_planner.%I FOR EACH ROW EXECUTE FUNCTION travel_planner.guard_catalog_row()', table_name);
  END LOOP;
END;
$$;

-- Functions normally grant EXECUTE to PUBLIC. A schema-local default REVOKE
-- cannot override that global default, so revoke explicitly after creation.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA travel_planner FROM PUBLIC;
