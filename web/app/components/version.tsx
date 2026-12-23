// The commit this deployment runs. The deploy job writes it to /revision.txt;
// locally there is none, and nothing is shown.

import { useEffect, useState } from "react";

const COMMITS = "https://github.com/NTTH7419/travel-planner/commit";

export function Version() {
  const [commit, setCommit] = useState<string>();
  useEffect(() => {
    void readCommit().then(setCommit);
  }, []);
  if (!commit) return null;
  return (
    <>
      {" "}
      Version <a href={`${COMMITS}/${commit}`}>{commit.slice(0, 7)}</a>.
    </>
  );
}

// A host without the file answers with the app's own page, so the text must
// look like a commit.
async function readCommit(): Promise<string | undefined> {
  try {
    const response = await fetch("/revision.txt", { cache: "no-store" });
    const text = (await response.text()).trim();
    return response.ok && /^[0-9a-f]{40}$/.test(text) ? text : undefined;
  } catch {
    return undefined;
  }
}
