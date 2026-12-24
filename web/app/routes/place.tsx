// One place: description, photos, map, opening hours and the menu with prices.

import { Form, Link, useNavigation } from "react-router";
import {
  api,
  load,
  submit,
  yourPlacePath,
  type PlaceActivity,
  type PlaceDetail,
  type Weekday,
} from "../api";
import { PlaceImage } from "../components/place-image";
import { Problem } from "../components/problem";
import { clock, money, priceLevel, WEEKDAY_NAMES } from "../format";
import type { Route } from "./+types/place";

export async function clientLoader({
  params,
  request,
}: Route.ClientLoaderArgs) {
  const version = new URL(request.url).searchParams.get("datasetVersionId");
  const query =
    version === null
      ? ""
      : `?${new URLSearchParams({ datasetVersionId: version })}`;
  const place = await load<PlaceDetail>(
    `/v1/places/${encodeURIComponent(params.placeId)}${query}`,
  );
  const activity = await load<PlaceActivity>(
    yourPlacePath(place.id, place.datasetVersion.id),
  );
  return { place, activity };
}

export async function clientAction({
  params,
  request,
}: Route.ClientActionArgs) {
  const form = await request.formData();
  const version = String(form.get("datasetVersionId") ?? "");
  const id = params.placeId;
  return submit(async () => {
    switch (form.get("intent")) {
      case "save":
        await api(yourPlacePath(id, version, "want-to-go"), "PUT");
        break;
      case "remove":
        await api(yourPlacePath(id, version, "want-to-go"), "DELETE");
        break;
      case "check-in":
        await api(yourPlacePath(id, version, "check-in"), "PUT");
        break;
      case "review":
        await api(yourPlacePath(id, version, "review"), "PUT", {
          stars: Number(form.get("stars")),
        });
        break;
      default:
        throw new Response("Unknown place action", { status: 400 });
    }
  });
}

const KINDS: Record<string, string> = {
  ticket: "Ticket",
  food: "Food",
  drink: "Drink",
  service: "Service",
};

export default function Place({
  loaderData: { place, activity },
  actionData,
}: Route.ComponentProps) {
  const photos = place.photos.length > 0 ? place.photos : [null];
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <p>
        <Link to="/places">← All places</Link>
      </p>
      <h1>{place.name}</h1>
      {place.nameEn && <p className="subtitle">{place.nameEn}</p>}
      <p>
        {place.categoryVi} · {place.district} · {priceLevel(place.priceLevel)} ·{" "}
        {place.indoorOutdoor === "indoor" ? "Indoors" : "Outdoors"} · about{" "}
        {place.typicalDurationMin} minutes
      </p>

      <div className="gallery">
        {photos.map((photo, index) => (
          <PlaceImage
            key={photo?.url ?? "placeholder"}
            photo={photo}
            category={place.category}
            label={place.categoryVi}
            alt={`${place.name}, photo ${index + 1}`}
          />
        ))}
      </div>

      <p>{place.description}</p>

      <section>
        <h2>Your activity</h2>
        <Form method="post" className="row">
          <input
            type="hidden"
            name="datasetVersionId"
            value={activity.datasetVersionId}
          />
          <button
            type="submit"
            name="intent"
            value={activity.wantToGo ? "remove" : "save"}
            disabled={busy}
          >
            {activity.wantToGo ? "Remove from want-to-go" : "Want to go"}
          </button>
          {activity.checkedInAt ? (
            <Link
              to={`/your-places?datasetVersionId=${activity.datasetVersionId}`}
            >
              View your check-ins
            </Link>
          ) : (
            <button
              type="submit"
              name="intent"
              value="check-in"
              disabled={busy}
            >
              Check in
            </button>
          )}
        </Form>
        <h3>Ratings</h3>
        <p>
          {activity.rating.averageStars === null
            ? "No ratings yet."
            : `${activity.rating.averageStars.toFixed(1)} / 5 · ${activity.rating.count} ${activity.rating.count === 1 ? "rating" : "ratings"}`}
        </p>
        {activity.checkedInAt ? (
          <Form method="post" className="row">
            <input
              type="hidden"
              name="datasetVersionId"
              value={activity.datasetVersionId}
            />
            <label>
              Your rating
              <select
                name="stars"
                defaultValue={activity.myStars ?? ""}
                key={activity.myStars ?? 0}
                required
              >
                <option value="" disabled>
                  Select stars
                </option>
                {[1, 2, 3, 4, 5].map((stars) => (
                  <option key={stars} value={stars}>
                    {stars} {stars === 1 ? "star" : "stars"}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" name="intent" value="review" disabled={busy}>
              Save rating
            </button>
          </Form>
        ) : (
          <p>Check in to rate this place.</p>
        )}
        <Problem
          problem={actionData?.ok === false ? actionData.problem : undefined}
        />
      </section>

      <div className="columns">
        <section>
          <h2>Opening hours</h2>
          <OpeningHours hours={place.openingHours} />
          {place.openingHoursNote && <p>{place.openingHoursNote}</p>}
        </section>

        <section>
          <h2>Menu and prices</h2>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Kind</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              {place.menu.map((item) => (
                <tr key={item.itemId}>
                  <td>{item.name}</td>
                  <td>{KINDS[item.kind] ?? item.kind}</td>
                  <td className="price">
                    {item.priceVnd === 0 ? "Free" : money(item.priceVnd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            Prices were checked on {place.datasetVersion.checkedAt} and may have
            changed.
          </p>
        </section>
      </div>

      <section>
        <h2>Where</h2>
        <p>{place.address}</p>
        <PlaceMap place={place} />
      </section>

      <section>
        <h2>Sources</h2>
        <ul>
          {place.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} rel="noreferrer" target="_blank">
                {new URL(source.url).hostname}
              </a>
              {source.covers.length > 0 && ` (${source.covers.join(", ")})`}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function OpeningHours({ hours }: { hours: PlaceDetail["openingHours"] }) {
  return (
    <table>
      <tbody>
        {(Object.keys(WEEKDAY_NAMES) as Weekday[]).map((day) => (
          <tr key={day}>
            <th scope="row">{WEEKDAY_NAMES[day]}</th>
            <td>
              {hours[day].length === 0
                ? "Closed"
                : hours[day]
                    .map(([opens, closes]) => `${opens}–${clock(closes)}`)
                    .join(", ")}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// OpenStreetMap's own embed: no key, and the credit stays on the map.
function PlaceMap({ place }: { place: PlaceDetail }) {
  const span = 0.006;
  const bbox = [
    place.lon - span,
    place.lat - span,
    place.lon + span,
    place.lat + span,
  ].join(",");
  const marker = `${place.lat},${place.lon}`;
  return (
    <figure className="map">
      <iframe
        title={`Map of ${place.name}`}
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${marker}`}
        loading="lazy"
      />
      <figcaption>
        {place.coordPrecision === "street" &&
          "The marker shows the street, not the exact door. "}
        <a
          href={`https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lon}#map=18/${place.lat}/${place.lon}`}
          rel="noreferrer"
          target="_blank"
        >
          Open in OpenStreetMap
        </a>{" "}
        · Map data ©{" "}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>{" "}
        contributors
      </figcaption>
    </figure>
  );
}
