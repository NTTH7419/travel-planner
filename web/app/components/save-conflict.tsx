// Someone saved the plan while the user was editing it. Shows both versions
// and waits: neither is dropped until the user picks one.

import type { Plan } from "../api";
import type { NameOf } from "../members";
import { editable, type EditStop } from "../schedule";

export function SaveConflict({
  current,
  mine,
  nameOf,
  placeName,
  itemName,
  busy,
  onTakeTheirs,
  onSaveMine,
}: {
  current: Plan;
  mine: EditStop[];
  nameOf: NameOf;
  placeName: (placeId: string) => string;
  itemName: (placeId: string, itemId: string) => string;
  busy: boolean;
  onTakeTheirs: () => void;
  onSaveMine: () => void;
}) {
  const author =
    current.updatedBy === null ? "Someone" : nameOf(current.updatedBy);
  const list = (stops: EditStop[]) => (
    <ol>
      {stops.map((stop, index) => (
        <li key={index}>
          {stop.date} {stop.start}–{stop.end} {placeName(stop.placeId)}
          <div className="note">
            {stop.items
              .map(
                ({ itemId, qty, forUserIds }) =>
                  `${qty} × ${itemName(stop.placeId, itemId)} for ${forUserIds.map(nameOf).join(", ")}`,
              )
              .join("; ")}
          </div>
        </li>
      ))}
    </ol>
  );
  return (
    <section className="conflict" role="alert">
      <h2>{author} saved this schedule while you were editing</h2>
      <p>
        Your edits are not saved, and are still on this page. Choose which
        version the group keeps.
      </p>
      <div className="columns">
        <div>
          <h3>
            {author}&apos;s version (revision {current.revision})
          </h3>
          {list(editable(current.stops))}
          <button type="button" disabled={busy} onClick={onTakeTheirs}>
            Use this version and drop my edits
          </button>
        </div>
        <div>
          <h3>Your version</h3>
          {list(mine)}
          <button type="button" disabled={busy} onClick={onSaveMine}>
            Save mine over it
          </button>
        </div>
      </div>
    </section>
  );
}
