// The list of stops, for both modes: search and add a place, drag it or use
// the buttons to reorder, and set times and items for each member. It only
// edits; the server checks and costs whatever Save sends.

import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  api,
  submit,
  type FormProblem,
  type PlaceDetail,
  type PlacePage,
  type PlaceSummary,
  type TripDay,
} from "../api";
import { money } from "../format";
import type { NameOf } from "../members";
import { addStop, moveStop, type EditLine, type EditStop } from "../schedule";
import { Problem } from "./problem";

export type Menus = Record<string, PlaceDetail["menu"]>;

interface EditorProps {
  stops: EditStop[];
  onChange: (stops: EditStop[]) => void;
  menus: Menus;
  onMenu: (placeId: string, menu: PlaceDetail["menu"]) => void;
  days: TripDay[];
  userIds: number[];
  nameOf: NameOf;
  placeName: (placeId: string) => string;
}

export function ScheduleEditor(props: EditorProps) {
  const { stops, onChange, menus, days, userIds, nameOf, placeName } = props;
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const changeStop = (index: number, patch: Partial<EditStop>) =>
    onChange(
      stops.map((stop, at) => (at === index ? { ...stop, ...patch } : stop)),
    );
  const drop = (index: number) => {
    if (dragged !== null) onChange(moveStop(stops, dragged, index));
    setDragged(null);
    setOver(null);
  };

  return (
    <>
      {stops.length === 0 && <p>No stops yet. Search for a place below.</p>}
      {stops.length > 1 && (
        <p className="note">
          Drag a stop by its handle, or use Up and Down, to change the order.
          The times stay in place and the visits move between them.
        </p>
      )}
      <ol className="schedule">
        {stops.map((stop, index) => (
          <li
            key={`${stop.placeId}-${index}`}
            className={over === index ? "drop-target" : undefined}
            onDragOver={(event) => {
              if (dragged === null) return;
              event.preventDefault();
              setOver(index);
            }}
            onDrop={(event) => {
              event.preventDefault();
              drop(index);
            }}
          >
            <div className="row stop-head">
              <span
                className="handle"
                title="Drag to reorder"
                aria-hidden="true"
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", stop.placeId);
                  setDragged(index);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setOver(null);
                }}
              >
                ⠿
              </span>
              <h3>
                <Link to={`/places/${stop.placeId}`}>
                  {placeName(stop.placeId)}
                </Link>
              </h3>
              <button
                type="button"
                disabled={index === 0}
                aria-label={`Move ${placeName(stop.placeId)} up`}
                onClick={() => onChange(moveStop(stops, index, index - 1))}
              >
                Up
              </button>
              <button
                type="button"
                disabled={index === stops.length - 1}
                aria-label={`Move ${placeName(stop.placeId)} down`}
                onClick={() => onChange(moveStop(stops, index, index + 1))}
              >
                Down
              </button>
              <button
                type="button"
                aria-label={`Remove ${placeName(stop.placeId)}`}
                onClick={() => onChange(stops.filter((_, at) => at !== index))}
              >
                Remove stop
              </button>
            </div>
            <div className="row">
              <DayChoice
                days={days}
                value={stop.date}
                onChange={(date) => changeStop(index, { date })}
              />
              <label>
                From
                <input
                  type="time"
                  value={stop.start}
                  onChange={(event) =>
                    changeStop(index, { start: event.target.value })
                  }
                />
              </label>
              <label>
                To
                <input
                  type="time"
                  value={stop.end === "24:00" ? "23:59" : stop.end}
                  onChange={(event) =>
                    changeStop(index, { end: event.target.value })
                  }
                />
              </label>
            </div>
            <Lines
              items={stop.items}
              menu={menus[stop.placeId] ?? []}
              userIds={userIds}
              nameOf={nameOf}
              onChange={(items) => changeStop(index, { items })}
            />
          </li>
        ))}
      </ol>
      <AddPlace {...props} />
    </>
  );
}

function DayChoice({
  days,
  value,
  onChange,
}: {
  days: TripDay[];
  value: string;
  onChange: (date: string) => void;
}) {
  const dates = days.map(({ date }) => date);
  // A date the trip no longer has stays visible, so the user can fix it.
  const options = dates.includes(value) ? dates : [value, ...dates];
  return (
    <label>
      Day
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((date) => (
          <option key={date}>{date}</option>
        ))}
      </select>
    </label>
  );
}

function Lines({
  items,
  menu,
  userIds,
  nameOf,
  onChange,
}: {
  items: EditLine[];
  menu: PlaceDetail["menu"];
  userIds: number[];
  nameOf: NameOf;
  onChange: (items: EditLine[]) => void;
}) {
  const change = (index: number, patch: Partial<EditLine>) =>
    onChange(
      items.map((line, at) => (at === index ? { ...line, ...patch } : line)),
    );
  const toggle = (line: EditLine, userId: number) =>
    userIds.filter((id) =>
      id === userId
        ? !line.forUserIds.includes(id)
        : line.forUserIds.includes(id),
    );
  const first = menu[0];
  return (
    <ul>
      {items.map((line, index) => (
        <li key={index} className="row">
          <select
            aria-label="Item"
            value={line.itemId}
            onChange={(event) => change(index, { itemId: event.target.value })}
          >
            {menu.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {item.name} ({money(item.priceVnd)})
              </option>
            ))}
            {!menu.some((item) => item.itemId === line.itemId) && (
              <option value={line.itemId}>{line.itemId}</option>
            )}
          </select>
          <label className="choice">
            ×
            <input
              type="number"
              min={1}
              value={line.qty}
              onChange={(event) =>
                change(index, { qty: Number(event.target.value) })
              }
            />
            each, for
          </label>
          {userIds.map((userId) => (
            <label key={userId} className="choice">
              <input
                type="checkbox"
                checked={line.forUserIds.includes(userId)}
                onChange={() =>
                  change(index, { forUserIds: toggle(line, userId) })
                }
              />
              {nameOf(userId)}
            </label>
          ))}
          <button
            type="button"
            onClick={() => onChange(items.filter((_, at) => at !== index))}
          >
            Remove item
          </button>
        </li>
      ))}
      {first && (
        <li>
          <button
            type="button"
            onClick={() =>
              onChange([
                ...items,
                { itemId: first.itemId, qty: 1, forUserIds: [...userIds] },
              ])
            }
          >
            Add an item
          </button>
        </li>
      )}
    </ul>
  );
}

function AddPlace({ stops, onChange, onMenu, days, userIds }: EditorProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [date, setDate] = useState(days[0]?.date ?? "");
  const [found, setFound] = useState<PlaceSummary[]>();
  const [problem, setProblem] = useState<FormProblem>();
  const [busy, setBusy] = useState(false);

  // Loads outside the router, so a sign-in redirect is followed here.
  async function run<T>(request: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await submit(request);
      if (result.ok) return result.value;
      setProblem(result.problem);
    } catch (error) {
      if (error instanceof Response) {
        await navigate(error.headers.get("Location") ?? "/sign-in");
      } else {
        setProblem({ message: "The server cannot be reached.", fields: [] });
      }
    } finally {
      setBusy(false);
    }
    return undefined;
  }

  const search = async () => {
    const params = new URLSearchParams({ q: query, pageSize: "10" });
    const page = await run(() => api<PlacePage>(`/v1/places?${params}`));
    if (page) setFound(page.items);
  };
  const add = async (placeId: string) => {
    const day = days.find((entry) => entry.date === date);
    const place = await run(() =>
      api<PlaceDetail>(`/v1/places/${encodeURIComponent(placeId)}`),
    );
    if (!day || !place) return;
    onMenu(placeId, place.menu);
    const item = place.menu[0]?.itemId;
    onChange(addStop(stops, day, placeId, item, userIds));
  };

  return (
    <section>
      <h3>Add a place</h3>
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <label>
          Place name
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <DayChoice days={days} value={date} onChange={setDate} />
        <button type="submit" disabled={busy}>
          Search
        </button>
        <Link to="/places" target="_blank">
          Search with filters
        </Link>
      </form>
      <Problem problem={problem} />
      {found?.length === 0 && <p>No place has that name.</p>}
      <ul className="found">
        {found?.map((place) => (
          <li key={place.id} className="row">
            <button
              type="button"
              disabled={busy}
              aria-label={`Add ${place.name}`}
              onClick={() => void add(place.id)}
            >
              Add
            </button>
            <span>
              {place.name}{" "}
              <span className="note">
                {place.categoryVi}, {place.district},{" "}
                {place.indoorOutdoor === "indoor" ? "indoors" : "outdoors"},
                usually {place.typicalDurationMin} minutes
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
