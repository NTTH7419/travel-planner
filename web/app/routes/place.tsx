// One place: description, photos, map, opening hours and the menu with prices.

import { Link } from "react-router";
import { load, type PlaceDetail, type Weekday } from "../api";
import { PlaceImage } from "../components/place-image";
import { clock, money, priceLevel, WEEKDAY_NAMES } from "../format";
import type { Route } from "./+types/place";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  return load<PlaceDetail>(`/v1/places/${encodeURIComponent(params.placeId)}`);
}

const KINDS: Record<string, string> = {
  ticket: "Ticket",
  food: "Food",
  drink: "Drink",
  service: "Service",
};

export default function Place({ loaderData: place }: Route.ComponentProps) {
  const photos = place.photos.length > 0 ? place.photos : [null];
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
