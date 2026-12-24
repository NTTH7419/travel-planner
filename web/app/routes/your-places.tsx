import { Form, Link, useNavigation } from "react-router";
import { api, load, submit, yourPlacePath, type YourPlaces } from "../api";
import { Problem } from "../components/problem";
import { VisitedMap } from "../components/visited-map";
import type { Route } from "./+types/your-places";

export function clientLoader({ request }: Route.ClientLoaderArgs) {
  const version = new URL(request.url).searchParams.get("datasetVersionId");
  const query =
    version === null
      ? ""
      : `?${new URLSearchParams({ datasetVersionId: version })}`;
  return load<YourPlaces>(`/v1/me/places${query}`);
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  return submit(() =>
    api(
      yourPlacePath(
        String(form.get("placeId")),
        String(form.get("datasetVersionId")),
        "want-to-go",
      ),
      "DELETE",
    ),
  );
}

export default function YourPlacesPage({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { checkIns, wantToGo, datasetVersionId } = loaderData;
  const busy = useNavigation().state !== "idle";
  const linkTo = (id: string) =>
    `/places/${encodeURIComponent(id)}?datasetVersionId=${datasetVersionId}`;

  return (
    <>
      <h1>Your places</h1>
      <section>
        <h2>Want to go</h2>
        {wantToGo.length === 0 ? (
          <p>
            Your list is empty. <Link to="/places">Browse places</Link> to save
            one.
          </p>
        ) : (
          <ul className="stack">
            {wantToGo.map((place) => (
              <li key={place.id}>
                <Form method="post" className="row">
                  <Link to={linkTo(place.id)}>{place.name}</Link>
                  <input type="hidden" name="placeId" value={place.id} />
                  <input
                    type="hidden"
                    name="datasetVersionId"
                    value={datasetVersionId}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    aria-label={`Remove ${place.name} from want-to-go`}
                  >
                    Remove
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        )}
        <Problem
          problem={actionData?.ok === false ? actionData.problem : undefined}
        />
      </section>
      <section>
        <h2>Check-ins</h2>
        {checkIns.length === 0 ? (
          <p>Check in from a place’s detail page to see it on your map.</p>
        ) : (
          <>
            <VisitedMap key={datasetVersionId} places={checkIns} />
            <ul>
              {checkIns.map((place) => (
                <li key={place.id}>
                  <Link to={linkTo(place.id)}>{place.name}</Link>
                  {" · "}
                  <time dateTime={place.checkedInAt}>
                    {new Date(place.checkedInAt).toLocaleDateString()}
                  </time>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
