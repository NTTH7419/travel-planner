// Search the shared catalog by name, type, district, price level and a time
// the place is open. The search lives in the URL, so a result can be shared
// and the back button returns to it. The API applies every filter.

import { Form, Link } from "react-router";
import { api, load, submit, type PlaceFilters, type PlacePage } from "../api";
import { PlaceImage } from "../components/place-image";
import { Problem } from "../components/problem";
import { hhmm, money, nowInSaigon, priceLevel, WEEKDAY_NAMES } from "../format";
import type { Route } from "./+types/places";

const FIELDS = [
  "q",
  "category",
  "district",
  "priceLevel",
  "openWeekday",
  "openFrom",
  "openTo",
  "page",
] as const;
const PAGE_SIZE = 20;

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const url = new URL(request.url);
  const query = new URLSearchParams();
  for (const name of FIELDS) {
    const value = url.searchParams.get(name)?.trim();
    if (value) query.set(name, value);
  }
  query.set("pageSize", String(PAGE_SIZE));
  const [filters, result] = await Promise.all([
    load<PlaceFilters>("/v1/places/filters"),
    submit(() => api<PlacePage>(`/v1/places?${query}`)),
  ]);
  return { filters, result, query: url.searchParams.toString() };
}

// "Open now" searches the current minute in Ho Chi Minh City.
function openNowLink(search: URLSearchParams): string {
  const { weekday, minute } = nowInSaigon();
  const next = new URLSearchParams(search);
  next.set("openWeekday", weekday);
  next.set("openFrom", hhmm(minute));
  next.set("openTo", minute === 1439 ? "24:00" : hhmm(minute + 1));
  next.delete("page");
  return `?${next}`;
}

export default function Places({ loaderData }: Route.ComponentProps) {
  const { filters, result, query } = loaderData;
  const search = new URLSearchParams(query);
  const value = (name: string) => search.get(name) ?? "";
  const pageLink = (page: number) => {
    const next = new URLSearchParams(search);
    next.set("page", String(page));
    return `?${next}`;
  };

  return (
    <>
      <h1>Places in Ho Chi Minh City</h1>
      {/* key: a new search resets the fields to what the URL says. */}
      <Form method="get" className="stack" key={query}>
        <div className="row">
          <label>
            Name
            <input
              name="q"
              type="search"
              maxLength={200}
              defaultValue={value("q")}
              placeholder="Bến Thành, cafe…"
            />
          </label>
          <label>
            Type
            <select name="category" defaultValue={value("category")}>
              <option value="">Any type</option>
              {filters.categories.map((category) => (
                <option key={category.value} value={category.value}>
                  {category.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            District
            <select name="district" defaultValue={value("district")}>
              <option value="">Any district</option>
              {filters.districts.map((district) => (
                <option key={district} value={district}>
                  {district}
                </option>
              ))}
            </select>
          </label>
          <label>
            Price level
            <select name="priceLevel" defaultValue={value("priceLevel")}>
              <option value="">Any price</option>
              {filters.priceLevels.map((level) => (
                <option key={level} value={level}>
                  {priceLevel(level)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="row">
          <legend>Open at some time in (Ho Chi Minh City time)</legend>
          <label>
            Day
            <select name="openWeekday" defaultValue={value("openWeekday")}>
              <option value="">Any day</option>
              {filters.weekdays.map((day) => (
                <option key={day} value={day}>
                  {WEEKDAY_NAMES[day]}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input
              name="openFrom"
              type="time"
              defaultValue={value("openFrom")}
            />
          </label>
          <label>
            To (earlier means the next day)
            <input name="openTo" type="time" defaultValue={value("openTo")} />
          </label>
          <Link to={openNowLink(search)}>Open now</Link>
        </fieldset>
        <div className="row">
          <button type="submit" className="primary">
            Search
          </button>
          <Link to="/places">Clear</Link>
        </div>
      </Form>

      {result.ok ? (
        <Results page={result.value} pageLink={pageLink} />
      ) : (
        <Problem problem={result.problem} />
      )}
    </>
  );
}

function Results({
  page,
  pageLink,
}: {
  page: PlacePage;
  pageLink: (page: number) => string;
}) {
  const lastPage = Math.max(1, Math.ceil(page.total / page.pageSize));
  if (page.total === 0) return <p>No place matches this search.</p>;
  return (
    <section>
      <p>
        {page.total} {page.total === 1 ? "place" : "places"}
        {lastPage > 1 && `, page ${page.page} of ${lastPage}`}.
      </p>
      <ul className="place-list">
        {page.items.map((place) => (
          <li key={place.id}>
            <Link to={`/places/${encodeURIComponent(place.id)}`}>
              <PlaceImage
                photo={place.thumbnail}
                category={place.category}
                label={place.categoryVi}
                alt={place.name}
              />
              <strong>{place.name}</strong>
            </Link>
            {place.nameEn && <span>{place.nameEn}</span>}
            <span>
              {place.categoryVi} · {place.district} ·{" "}
              {priceLevel(place.priceLevel)}
            </span>
            <span>
              Entry:{" "}
              {place.ticketPriceVnd === 0
                ? "free"
                : money(place.ticketPriceVnd)}
            </span>
          </li>
        ))}
      </ul>
      <nav className="row" aria-label="Pages">
        {page.page > 1 && <Link to={pageLink(page.page - 1)}>Previous</Link>}
        {page.page < lastPage && <Link to={pageLink(page.page + 1)}>Next</Link>}
      </nav>
    </section>
  );
}
