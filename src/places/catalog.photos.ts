import { z } from "zod";
import { transaction, type SqlSession } from "../database/database.js";
import { verifyCatalogFiles } from "./catalog.release.js";
import { commonsImageUrl, isOpenCommonsLicense } from "./commons-photo.js";

const image = z.object({
  author: z.string(),
  license: z.string(),
  license_url: z.string().nullable(),
  page: z.string(),
});
const publishedPlaces = z.array(
  z.object({ id: z.string(), images: z.array(image) }),
);

export async function importCatalogPhotos(
  db: SqlSession,
  directory: string,
  datasetVersionId: number,
) {
  const verified = verifyCatalogFiles(directory);
  const photos = publishedPlaces
    .parse(verified.publishedPlaces)
    .flatMap(({ id, images }) => {
      const seen = new Set<string>();
      return images.flatMap((entry, sort_order) => {
        const attribution = entry.author.trim();
        const url = commonsImageUrl(entry.page);
        if (
          !url ||
          !attribution ||
          !isOpenCommonsLicense(entry.license, entry.license_url) ||
          seen.has(url)
        )
          return [];
        seen.add(url);
        return [
          {
            place_id: id,
            url,
            attribution,
            license: entry.license,
            sort_order,
          },
        ];
      });
    });
  return transaction(db, async () => {
    await db.query("SELECT pg_advisory_xact_lock(73031, 2)");
    const version = await db.query<{ id: number }>(
      `SELECT id FROM travel_planner.dataset_versions
        WHERE id = $1 AND status = 'ready' AND file_hashes->>'places.json' = $2
        FOR UPDATE`,
      [datasetVersionId, verified.manifest.fileHashes["places.json"]],
    );
    if (version.rows.length !== 1)
      throw new Error(
        "Select a ready dataset version with the published places file",
      );

    const { rows } = await db.query<{ imported: number; places: number }>(
      `WITH added AS (
         INSERT INTO travel_planner.commons_place_photos
           (dataset_version_id, place_id, url, attribution, license, sort_order)
         SELECT $1, photo.place_id, photo.url, photo.attribution, photo.license, photo.sort_order
           FROM jsonb_to_recordset($2::jsonb) AS photo(
             place_id text, url text, attribution text, license text, sort_order integer)
          WHERE NOT EXISTS (
            SELECT 1 FROM travel_planner.place_photos existing
            WHERE existing.dataset_version_id = $1 AND existing.place_id = photo.place_id
            UNION ALL
            SELECT 1 FROM travel_planner.commons_place_photos existing
            WHERE existing.dataset_version_id = $1 AND existing.place_id = photo.place_id
          )
         ON CONFLICT (dataset_version_id, place_id, sort_order) DO NOTHING
         RETURNING place_id
       )
       SELECT count(*)::integer AS imported, count(DISTINCT place_id)::integer AS places
         FROM added`,
      [datasetVersionId, JSON.stringify(photos)],
    );
    return { datasetVersionId, ...rows[0]! };
  });
}
