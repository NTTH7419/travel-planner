import { Form, Link, useNavigation } from "react-router";
import type {
  Companion,
  CompanionReport,
  PersonName,
} from "../../../src/companions/companion.model";
import { api, load, submit } from "../api";
import { communityPageQuery, type CommunityPage } from "../community";
import { CommunityPagination } from "../components/community-post";
import { Problem } from "../components/problem";
import type { Route } from "./+types/companions";

type CompanionPage = CommunityPage<Companion> & { optedIn: boolean };

function reportPageOf(request: Request): string {
  return new URL(request.url).searchParams.get("reportPage") ?? "1";
}

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const [page, blocks, account] = await Promise.all([
    load<CompanionPage>(`/v1/companions${communityPageQuery(request)}`),
    load<{ items: PersonName[] }>("/v1/companions/blocks"),
    load<{ role: "member" | "business" | "admin" }>("/v1/me/role"),
  ]);
  const reports =
    account.role === "admin"
      ? await load<CommunityPage<CompanionReport>>(
          `/v1/companions/reports?page=${reportPageOf(request)}`,
        )
      : null;
  return { page, blocked: blocks.items, reports };
}

export async function clientAction({ request }: Route.ClientActionArgs) {
  const form = await request.formData();
  const action = String(form.get("action"));
  const person = `/v1/companions/${String(form.get("userId"))}`;
  const requests: Record<string, () => Promise<unknown>> = {
    "opt-in": () => api("/v1/companions/me", "PUT"),
    "opt-out": () => api("/v1/companions/me", "DELETE"),
    match: () => api(`${person}/match`, "PUT"),
    block: () => api(`${person}/block`, "PUT"),
    unblock: () => api(`${person}/block`, "DELETE"),
    report: () =>
      api(`${person}/reports`, "POST", { reason: form.get("reason") }),
  };
  const result = await submit(requests[action]!);
  return { ...result, action, userId: Number(form.get("userId")) };
}

function MatchView({ person }: { person: Companion }) {
  const { match } = person;
  switch (match.status) {
    case "scored":
      return (
        <p>
          <strong>{match.score}% match</strong> (scored by AI): {match.reason}
        </p>
      );
    case "no-interests":
      return (
        <p className="note">
          A match score needs interests from both of you.{" "}
          <Link to="/profile">Edit your interests</Link>
        </p>
      );
    case "unscored":
      return (
        <PersonAction userId={person.id} action="match">
          Get AI match score
        </PersonAction>
      );
  }
}

function PersonAction({
  userId,
  action,
  children,
}: {
  userId: number;
  action: string;
  children: string;
}) {
  const busy = useNavigation().state !== "idle";
  return (
    <Form method="post">
      <input type="hidden" name="userId" value={userId} />
      <button type="submit" name="action" value={action} disabled={busy}>
        {children}
      </button>
    </Form>
  );
}

function CompanionCard({
  person,
  result,
}: {
  person: Companion;
  result: Route.ComponentProps["actionData"];
}) {
  const mine = result?.userId === person.id ? result : undefined;
  const { interests, sharedInterests } = person;
  return (
    <article className="community-card">
      <h2>{person.displayName}</h2>
      <p>Interests: {interests.join(", ") || "none yet"}</p>
      {sharedInterests.length > 0 && (
        <p>You both like: {sharedInterests.join(", ")}</p>
      )}
      <MatchView person={person} />
      {mine?.ok === false && <Problem problem={mine.problem} />}
      {mine?.ok && mine.action === "report" && (
        <p role="status">Report sent to the admins.</p>
      )}
      <div className="row">
        <PersonAction userId={person.id} action="block">
          Block
        </PersonAction>
        <details>
          <summary>Report</summary>
          <Form method="post" className="stack">
            <input type="hidden" name="userId" value={person.id} />
            <label>
              What is wrong?
              <textarea name="reason" rows={2} required maxLength={500} />
            </label>
            <button type="submit" name="action" value="report">
              Send report
            </button>
          </Form>
        </details>
      </div>
    </article>
  );
}

function ReportPages({
  page,
  pageSize,
  total,
}: CommunityPage<CompanionReport>) {
  return (
    <nav className="row" aria-label="Report pages">
      {page > 1 && <Link to={`?reportPage=${page - 1}`}>Newer reports</Link>}
      {page * pageSize < total && (
        <Link to={`?reportPage=${page + 1}`}>Older reports</Link>
      )}
    </nav>
  );
}

export default function Companions({
  loaderData: { page, blocked, reports },
  actionData,
}: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  // A person can leave the list while the caller presses a button on them.
  const listed = page.items.some(({ id }) => id === actionData?.userId);
  const pageProblem =
    actionData?.ok === false && !listed ? actionData.problem : undefined;
  const optAction = page.optedIn ? "opt-out" : "opt-in";
  return (
    <>
      <h1>Travel companions</h1>
      <p>
        {page.optedIn
          ? "You are visible to other people who opted in."
          : "Opt in to find people with similar interests. Your name and interests will be shown to other people who opted in. You can opt out at any time."}
      </p>
      <Form method="post">
        <button
          type="submit"
          name="action"
          value={optAction}
          disabled={busy}
          className={page.optedIn ? undefined : "primary"}
        >
          {page.optedIn ? "Opt out" : "Opt in"}
        </button>
      </Form>
      <Problem problem={pageProblem} />
      {page.optedIn && (
        <section aria-label="People">
          {page.items.length === 0 && <p>Nobody else is here yet.</p>}
          {page.items.map((person) => (
            <CompanionCard
              key={person.id}
              person={person}
              result={actionData}
            />
          ))}
          <CommunityPagination {...page} />
        </section>
      )}
      {blocked.length > 0 && (
        <section>
          <h2>People you blocked</h2>
          {blocked.map((person) => (
            <div key={person.id} className="row">
              <span>{person.displayName}</span>
              <PersonAction userId={person.id} action="unblock">
                Unblock
              </PersonAction>
            </div>
          ))}
        </section>
      )}
      {reports && (
        <section>
          <h2>Reports ({reports.total})</h2>
          {reports.items.map((report) => (
            <article key={report.id} className="community-card">
              <p className="note">
                {report.reporter.displayName} reported{" "}
                {report.reported.displayName} (user {report.reported.id})
              </p>
              <p className="community-text">{report.reason}</p>
            </article>
          ))}
          <ReportPages {...reports} />
        </section>
      )}
    </>
  );
}
