-- Forward-only conversion: 001 and its checksum remain unchanged.
-- Serialize against imports, then exclude readers/writers while keys change.
SELECT pg_advisory_xact_lock(73031, 2);
LOCK TABLE travel_planner.dataset_versions, travel_planner.places,
  travel_planner.place_opening_days, travel_planner.place_opening_periods,
  travel_planner.menu_items, travel_planner.place_interests,
  travel_planner.place_sources, travel_planner.place_photos,
  travel_planner.travel_times IN ACCESS EXCLUSIVE MODE;

-- These maps live only in this migration transaction, never as catalog aliases.
CREATE TEMP TABLE catalog_place_identity ON COMMIT DROP AS
SELECT id AS old_id, source_id AS original_id, dataset_version_id
FROM travel_planner.places;
ALTER TABLE catalog_place_identity ADD PRIMARY KEY (old_id);
CREATE FUNCTION pg_temp.original_place_id(target integer) RETURNS text
LANGUAGE sql STABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
  SELECT original_id FROM pg_temp.catalog_place_identity WHERE old_id = target
$$;

-- Replace legacy row guards/checks only while the exclusive locks are held.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['places', 'place_opening_days', 'place_opening_periods', 'menu_items'] LOOP
    EXECUTE format('DROP TRIGGER complete_place ON travel_planner.%I', table_name);
  END LOOP;
  FOREACH table_name IN ARRAY ARRAY['places', 'place_opening_days', 'place_opening_periods', 'menu_items', 'place_interests', 'place_sources', 'travel_times'] LOOP
    EXECUTE format('DROP TRIGGER guard_catalog_row ON travel_planner.%I', table_name);
  END LOOP;
END;
$$;

ALTER TABLE travel_planner.place_opening_days DROP CONSTRAINT place_opening_days_place_id_fkey;
ALTER TABLE travel_planner.place_opening_periods DROP CONSTRAINT place_opening_periods_place_id_weekday_fkey;
ALTER TABLE travel_planner.menu_items DROP CONSTRAINT menu_items_place_id_dataset_version_id_fkey;
ALTER TABLE travel_planner.place_interests DROP CONSTRAINT place_interests_place_id_fkey;
ALTER TABLE travel_planner.place_sources DROP CONSTRAINT place_sources_place_id_fkey;
ALTER TABLE travel_planner.place_photos DROP CONSTRAINT place_photos_place_id_fkey;
ALTER TABLE travel_planner.travel_times DROP CONSTRAINT travel_times_from_place_id_dataset_version_id_fkey;
ALTER TABLE travel_planner.travel_times DROP CONSTRAINT travel_times_to_place_id_dataset_version_id_fkey;
-- Rebuild the two-column comparison after both endpoint types have changed.
ALTER TABLE travel_planner.travel_times DROP CONSTRAINT travel_times_check;

-- External dependent FKs deliberately cause a failure here, not CASCADE/data loss.
ALTER TABLE travel_planner.places DROP CONSTRAINT places_pkey,
  DROP CONSTRAINT places_id_dataset_version_id_key,
  DROP CONSTRAINT places_dataset_version_id_source_id_key,
  DROP CONSTRAINT places_id_check;
ALTER TABLE travel_planner.menu_items DROP CONSTRAINT menu_items_pkey,
  DROP CONSTRAINT menu_items_id_place_id_key,
  DROP CONSTRAINT menu_items_dataset_version_id_source_id_key,
  DROP CONSTRAINT menu_items_id_check;
ALTER TABLE travel_planner.place_opening_days DROP CONSTRAINT place_opening_days_pkey;
ALTER TABLE travel_planner.place_opening_periods DROP CONSTRAINT place_opening_periods_pkey;
ALTER TABLE travel_planner.place_interests DROP CONSTRAINT place_interests_pkey;
ALTER TABLE travel_planner.place_photos DROP CONSTRAINT place_photos_place_id_sort_order_key;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['place_opening_days', 'place_opening_periods', 'place_interests', 'place_sources', 'place_photos'] LOOP
    EXECUTE format('ALTER TABLE travel_planner.%I ADD COLUMN dataset_version_id integer', table_name);
    EXECUTE format('UPDATE travel_planner.%I c SET dataset_version_id = m.dataset_version_id FROM pg_temp.catalog_place_identity m WHERE c.place_id = m.old_id', table_name);
    EXECUTE format('ALTER TABLE travel_planner.%I ALTER COLUMN dataset_version_id SET NOT NULL', table_name);
    EXECUTE format('ALTER TABLE travel_planner.%I ALTER COLUMN place_id TYPE text COLLATE "C" USING pg_temp.original_place_id(place_id)', table_name);
  END LOOP;
END;
$$;
ALTER TABLE travel_planner.menu_items ALTER COLUMN place_id TYPE text COLLATE "C" USING pg_temp.original_place_id(place_id);
ALTER TABLE travel_planner.travel_times ALTER COLUMN from_place_id TYPE text COLLATE "C" USING pg_temp.original_place_id(from_place_id);
ALTER TABLE travel_planner.travel_times ALTER COLUMN to_place_id TYPE text COLLATE "C" USING pg_temp.original_place_id(to_place_id);

ALTER TABLE travel_planner.places ALTER COLUMN id DROP IDENTITY;
ALTER TABLE travel_planner.places ALTER COLUMN id TYPE text COLLATE "C" USING source_id;
ALTER TABLE travel_planner.places DROP COLUMN source_id;
ALTER TABLE travel_planner.places ADD PRIMARY KEY (dataset_version_id, id),
  ADD CHECK (btrim(id) <> '');
ALTER TABLE travel_planner.menu_items ALTER COLUMN id DROP IDENTITY;
ALTER TABLE travel_planner.menu_items ALTER COLUMN id TYPE text COLLATE "C" USING source_id;
ALTER TABLE travel_planner.menu_items DROP COLUMN source_id;
ALTER TABLE travel_planner.menu_items ADD PRIMARY KEY (dataset_version_id, id),
  ADD UNIQUE (dataset_version_id, id, place_id), ADD CHECK (btrim(id) <> ''),
  ADD FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places;

ALTER TABLE travel_planner.place_opening_days
  ADD PRIMARY KEY (dataset_version_id, place_id, weekday),
  ADD FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places;
ALTER TABLE travel_planner.place_opening_periods
  ADD PRIMARY KEY (dataset_version_id, place_id, weekday, period_no),
  ADD FOREIGN KEY (dataset_version_id, place_id, weekday) REFERENCES travel_planner.place_opening_days;
ALTER TABLE travel_planner.place_interests
  ADD PRIMARY KEY (dataset_version_id, place_id, interest_code),
  ADD FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places;
ALTER TABLE travel_planner.place_sources
  ADD FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places;
ALTER TABLE travel_planner.place_photos
  ADD UNIQUE (dataset_version_id, place_id, sort_order),
  ADD FOREIGN KEY (dataset_version_id, place_id) REFERENCES travel_planner.places;
ALTER TABLE travel_planner.travel_times
  ADD FOREIGN KEY (dataset_version_id, from_place_id) REFERENCES travel_planner.places,
  ADD FOREIGN KEY (dataset_version_id, to_place_id) REFERENCES travel_planner.places,
  ADD CHECK ((from_place_id = to_place_id AND minutes = 0 AND distance_m = 0) OR (from_place_id <> to_place_id AND minutes > 0));
DROP INDEX travel_planner.menu_items_place;
CREATE INDEX menu_items_place ON travel_planner.menu_items (dataset_version_id, place_id);
DROP FUNCTION pg_temp.original_place_id(integer);

DROP FUNCTION travel_planner.check_place_children();
DROP FUNCTION travel_planner.assert_complete_place(integer);
CREATE FUNCTION travel_planner.assert_complete_place(version integer, target text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM places WHERE dataset_version_id = version AND id = target) THEN RETURN; END IF;
  IF (SELECT count(*) FROM place_opening_days WHERE dataset_version_id = version AND place_id = target) <> 7
    OR NOT EXISTS (SELECT 1 FROM menu_items WHERE dataset_version_id = version AND place_id = target)
    OR EXISTS (
      SELECT 1 FROM place_opening_days d WHERE d.dataset_version_id = version AND d.place_id = target
      AND d.closed = EXISTS (SELECT 1 FROM place_opening_periods p WHERE p.dataset_version_id = d.dataset_version_id AND p.place_id = d.place_id AND p.weekday = d.weekday)
    ) OR EXISTS (
      SELECT 1 FROM place_opening_periods a JOIN place_opening_periods b
      ON a.dataset_version_id = b.dataset_version_id AND a.place_id = b.place_id AND a.weekday = b.weekday AND a.period_no < b.period_no
      WHERE a.dataset_version_id = version AND a.place_id = target AND a.opens_minute < b.closes_minute AND b.opens_minute < a.closes_minute
    ) THEN
    RAISE EXCEPTION 'Incomplete place or overlapping opening periods: %/%', version, target USING ERRCODE = '23514';
  END IF;
END;
$$;
CREATE FUNCTION travel_planner.check_place_children() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
DECLARE old_id text; new_id text; old_version integer; new_version integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_version := OLD.dataset_version_id;
    IF TG_TABLE_NAME = 'places' THEN old_id := OLD.id; ELSE old_id := OLD.place_id; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_version := NEW.dataset_version_id;
    IF TG_TABLE_NAME = 'places' THEN new_id := NEW.id; ELSE new_id := NEW.place_id; END IF;
  END IF;
  IF old_id IS NOT NULL THEN PERFORM assert_complete_place(old_version, old_id); END IF;
  IF new_id IS NOT NULL AND (new_version, new_id) IS DISTINCT FROM (old_version, old_id) THEN
    PERFORM assert_complete_place(new_version, new_id);
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION travel_planner.assert_complete_release(target integer) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
DECLARE place_count bigint; place_row record;
BEGIN
  SELECT count(*) INTO place_count FROM places WHERE dataset_version_id = target;
  IF place_count = 0 OR (SELECT count(*) FROM travel_times WHERE dataset_version_id = target) <> place_count * place_count THEN
    RAISE EXCEPTION 'Empty release or incomplete travel matrix' USING ERRCODE = '23514';
  END IF;
  FOR place_row IN SELECT id FROM places WHERE dataset_version_id = target LOOP
    PERFORM assert_complete_place(target, place_row.id);
    IF NOT EXISTS (SELECT 1 FROM place_sources WHERE dataset_version_id = target AND place_id = place_row.id) THEN
      RAISE EXCEPTION 'Place has no provenance' USING ERRCODE = '23514';
    END IF;
  END LOOP;
END;
$$;
CREATE OR REPLACE FUNCTION travel_planner.guard_catalog_row() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, travel_planner AS $$
DECLARE row_data jsonb; version_id integer; release_status text;
BEGIN
  FOR row_data IN
    SELECT value FROM jsonb_array_elements(
      CASE WHEN TG_OP = 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
           WHEN TG_OP = 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
           ELSE jsonb_build_array(to_jsonb(OLD), to_jsonb(NEW)) END)
    ORDER BY (value->>'dataset_version_id')::integer
  LOOP
    version_id := (row_data->>'dataset_version_id')::integer;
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
DECLARE table_name text; release_row record;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['places', 'place_opening_days', 'place_opening_periods', 'menu_items'] LOOP
    EXECUTE format('CREATE CONSTRAINT TRIGGER complete_place AFTER INSERT OR UPDATE OR DELETE ON travel_planner.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION travel_planner.check_place_children()', table_name);
  END LOOP;
  FOREACH table_name IN ARRAY ARRAY['places', 'place_opening_days', 'place_opening_periods', 'menu_items', 'place_interests', 'place_sources', 'travel_times'] LOOP
    EXECUTE format('CREATE TRIGGER guard_catalog_row BEFORE INSERT OR UPDATE OR DELETE ON travel_planner.%I FOR EACH ROW EXECUTE FUNCTION travel_planner.guard_catalog_row()', table_name);
  END LOOP;
  -- Revalidate every migrated place and published release before commit.
  FOR release_row IN SELECT dataset_version_id, id FROM travel_planner.places LOOP
    PERFORM travel_planner.assert_complete_place(release_row.dataset_version_id, release_row.id);
  END LOOP;
  FOR release_row IN SELECT id FROM travel_planner.dataset_versions WHERE status = 'ready' LOOP
    PERFORM travel_planner.assert_complete_release(release_row.id);
  END LOOP;
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA travel_planner FROM PUBLIC;
