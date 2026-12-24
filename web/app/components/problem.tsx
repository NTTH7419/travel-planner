import type { FormProblem } from "../api";

export function Problem({ problem }: { problem: FormProblem | undefined }) {
  if (!problem) return null;
  return (
    <div className="problem" role="alert">
      <p>{problem.message}</p>
      {problem.fields.length > 0 && (
        <ul>
          {problem.fields.map(({ pointer, detail }) => (
            <li key={pointer + detail}>
              {fieldName(pointer)} {detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const NAMES: Record<string, string> = {
  displayName: "Name",
  interests: "Interests",
  name: "Name",
  totalBudgetVnd: "Total budget",
  capVnd: "Cap",
  amountVnd: "Budget",
  date: "Date",
  startTime: "Start time",
  endTime: "End time",
  startPlaceId: "Starting point",
  q: "Name",
  category: "Type",
  district: "District",
  priceLevel: "Price level",
  openWeekday: "Day",
  openFrom: "From",
  openTo: "To",
  page: "Page",
};

// "/days/1/endTime" becomes "Day 2: End time".
function fieldName(pointer: string): string {
  const parts = pointer.split("/").filter(Boolean);
  const day = parts[0] === "days" && parts[1] ? Number(parts[1]) + 1 : 0;
  const known = parts.findLast((part) => part in NAMES);
  const name = known ? NAMES[known] : "";
  if (parts[0] === "stops" && parts[1]) return `Stop ${Number(parts[1]) + 1}:`;
  return day ? `Day ${day}: ${name}` : (name ?? "");
}
