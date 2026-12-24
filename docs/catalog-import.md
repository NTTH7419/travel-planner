# Catalog migration and import

The catalog store/importer implements original string place/menu IDs from
the revised [database design](database-design.md). Migration 001 remains
unchanged; forward migration 002 upgrades its numeric catalog in place.
Accounts, groups, trips, planning storage and the production HTTP store are
subsequent work. `createApp()` and every PA#2 Save fixture remain unchanged.

## Commands

Install with `npm ci`, using Node.js 24 or newer. Verify the pinned published
copy without a database or network:

```sh
npm run catalog:check
```

It verifies the exact bytes of `README.md`, `places.json`, `menu_items.json`
and `travel_time_matrix.json`, parses those same bytes, validates references,
prices, coordinates, hours and matrix dimensions, and checks 150 places,
602 menu items and 22,500 travel cells. The trusted hashes are in
`src/places/catalog.release.ts` and match the repository README. They are
the hashes of the product owners' files at commit `08efff7`. The manifest
identity is SHA-256 of UTF-8 JSON encoding of `[filename, hash]` pairs in
`CATALOG_FILES` order. The check date is not an official publisher version.

Supply `DATABASE_URL` through the invoking process or secret manager, using
a dedicated migration/import login. No command loads `.env`. Do not paste
credentials into tracked files or command arguments. Run against a disposable
database first:

```sh
npm run db:migrate
npm run catalog:import
npm run catalog:activate -- --id <returned-dataset-version-id>
```

Alternatively, `npm run catalog:import -- --activate` imports and explicitly
activates in the same transaction. Without that flag, import leaves the new
release ready but inactive. Reimport returns the same numeric dataset version
without reinserting catalog rows or changing activation unless requested.
The command prints datasetVersionId, manifestSha256, reused and active; no
source-to-numeric map exists. Catalog place/menu IDs and parent/matrix keys
are the published strings. Import/activation reject the old numeric schema
with an instruction to run db:migrate, even when the manifest already exists.

Both check/import accept `--data <directory>` and `--manifest <trusted.json>`.
For a genuinely new publisher copy, independently review the four hashes
and counts, then provide a manifest with this shape:

```json
{
  "label": "Description of the checked publisher copy",
  "checkedAt": "2026-11-24",
  "publisherVersion": null,
  "fileHashes": {
    "README.md": "<64 lowercase hex characters>",
    "places.json": "<64 lowercase hex characters>",
    "menu_items.json": "<64 lowercase hex characters>",
    "travel_time_matrix.json": "<64 lowercase hex characters>"
  },
  "counts": { "places": 150, "menuItems": 602, "travelTimes": 22500 }
}
```

The command does not silently trust fresh hashes of arbitrary input. Changed
source bytes require an explicit trusted manifest and create a separate
release. Existing releases, IDs and future pinned trips remain intact.

## PA5 place photos

The PO repository documents `data/images/` but publishes the photo metadata
in `places.json` without the image files. For a ready release using the
pinned places file, use the catalog operator's database connection:

```sh
npm run db:migrate
npm run catalog:photos -- --id <dataset-version-id>
```

Check the active release ID in `GET /v1/places/filters` using a marking
account. The command imports credited Wikimedia Commons images in publisher
order, relying on the open-license metadata from the pinned dataset. It
skips other providers, unclear licenses and places with an existing gallery.
It can be run again to fill empty galleries. It prints the number of photos
and places added without activating a release or writing any source file.
Migration 007 creates `travel_planner.commons_place_photos`. The import
writes to that table while the previous API still reads `place_photos`.
This lets the operator load the rows before deploying the API and frontend
that display the new galleries with links to the source and license.

Before merge, verify the dataset's imported row count in the SQL editor:

```sql
SELECT count(*) AS photos, count(DISTINCT place_id) AS places
FROM travel_planner.commons_place_photos
WHERE dataset_version_id = 1;
```

After deploying a fresh API instance,
open `p001` to check its photos and credits, then `p006` for the placeholder.
Use two marking accounts to verify invite links, the shared total and the
individual cap on each account. Verify profile interests survive a reload.

## Database safety

- Ordered migrations live in `migrations/`. The runner stores their SHA-256
  and rejects modified, missing or reordered applied history. All pending
  migrations and their history records commit together. Make later schema
  changes in new migrations; never edit an applied migration.
- Validation completes before import starts a transaction. One transaction
  contains release creation, every catalog row, completeness checks,
  publication and optional activation. Failure rolls everything back;
  identity sequences may have gaps after rollback.
- PostgreSQL advisory transaction locks serialize migration runs separately
  from catalog import/activation. Each operation keeps a single checked-out
  driver connection. Publication additionally locks the release against
  competing catalog writes. The partial unique index allows at most one
  active ready release.
- Deferred constraint triggers enforce seven opening days, a nonempty menu,
  closed/open consistency and nonoverlapping periods at transaction completion.
  Publication also requires a complete directed matrix and source provenance.
  Row constraints enforce nonnegative prices, coordinates, enum values and
  references within the same release. Ready catalog rows and release metadata
  are immutable; activation is the only mutable published release field.
- Closing at `26:00` is stored as 1560 minutes. Closed weekdays remain explicit.
  Matrix rows use the matrix's `place_ids` mapping, including diagonal zeroes,
  asymmetric travel and zero-distance positive-duration trips. Matrix method,
  source, computation date and units are stored in release metadata. No photos
  or extra admission charges are invented.

The private `travel_planner` schema must stay outside Supabase's exposed
schemas. Migrations revoke PUBLIC schema access, default table privileges
and execution rights on all created functions. Future migrations that add
functions must also revoke their default PUBLIC execution rights explicitly.
Provision a separate backend login through your database
administration tooling. As the schema owner, grant it catalog reads only:

```sql
GRANT USAGE ON SCHEMA travel_planner TO travel_planner_api;
GRANT SELECT ON ALL TABLES IN SCHEMA travel_planner TO travel_planner_api;
```

The example assumes that `travel_planner_api` already exists. Do not grant
browser roles access or use the migration login for HTTP requests. Later
mutable application tables need specific grants in their own migrations. Migration 003 grants its own tables when `travel_planner_api` exists; create
the login before running it.

Connections use a bounded pool of one connection for these administrative
commands. TLS verifies the server certificate by default; optionally supply
`DATABASE_CA_FILE` through the process for a private CA. SSL query parameters
in `DATABASE_URL` are rejected to prevent overriding verification. Only local
loopback development can use `DATABASE_SSL=disable`. Use the appropriate
Supabase pooler connection with the correct certificate chain in deployment.

## Verification and remaining integration

`npm test` includes disposable embedded PostgreSQL (PGlite), with no server,
network or deployment credentials. It executes the SQL and importer against
the full published catalog, checks all published place/menu/opening/matrix
values, stable reimports, explicit activation, new releases, rollback,
immutability and SQL integrity checks. The existing PA#2 tests run unchanged.

Before production, also run the commands on disposable native PostgreSQL to
verify network/TLS, configured roles and simultaneous imports/activations
through separate connections. The embedded checks do not prove those
deployment properties. No live Supabase schema has been changed by this work.

The future production Places store must resolve one ready release per
response; the HTTP/offline composition, auth/groups/trips persistence and
their contract tests remain separate implementation steps. Import never runs
on startup or inside an HTTP request.

## Databases imported before 12 December 2026

Earlier revisions of this branch pinned re-indented copies of the published
files, and then a copy with a locally added `checked_at`. A database that
imported either one keeps that release. Importing the published files creates
a new immutable release; activate it explicitly. Trips already pinned to an
old release do not move. No SQL migration is needed.

## Original-ID migration required

For a database created with 001, run db:migrate before the new importer or
activation command. The heading is retained for existing documentation links;
002 now implements this upgrade, not just a proposed future change.

002 acquires the catalog advisory lock and exclusive table locks, records
transaction-local legacy-to-original IDs, adds version scope to every catalog
child, converts place/menu IDs and all references to text and rebuilds keys,
foreign keys and version-aware completeness/immutability guards. It preserves
release IDs, manifest/hash metadata, activation, all published fields, hours,
menus, directed matrix values, source/photo metadata row IDs and table grants.
It removes numeric catalog identity sequences and duplicate source_id fields;
the temporary conversion map/helper do not remain as aliases after commit.
Publication/completeness are revalidated before the migration commits.

The migration runner applies pending SQL and records checksums atomically;
001 history is never rewritten. No CASCADE or truncation is used. Unexpected
external dependencies on old numeric catalog columns fail the upgrade so
its transaction rolls back; review such dependencies and provide an explicit
forward migration rather than discarding them. Run on disposable native
PostgreSQL with a backup and the migration role before production rollout.
No live database is migrated by the application startup or by these tests.

The embedded migration test seeds two complete legacy releases with reverse
numeric IDs, snapshots every catalog table, runs 002 and compares every row
under original-ID references. It also checks old-schema refusal, preserved
history/activation/grants, idempotent reruns and original-ID reimport. Store
and importer tests check exact IDs, ordinal ordering, version isolation,
unchanged validation guards and published catalog bytes. These tests are
not evidence of a live Supabase deployment or a Places HTTP implementation.
Legacy Save v1 numeric fixtures and application user/group/trip/plan IDs are
separate and unchanged.
