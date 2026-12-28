// The site's /version.json (collectibles-hq#192): the commit this build came from, so the Command Center
// can tell whether a merged change is live. Pure: the caller passes the commit (the build passes
// process.env.GITHUB_SHA, which GitHub Actions sets), so tests don't depend on the environment.
const FULL_COMMIT = /^[0-9a-f]{40}$/i;

/** {"commit":"<40 lower-case hex>"} plus a newline, or "unknown" when the input isn't a full commit. */
export function versionJson(commit: string | undefined): string {
  const c = (commit ?? "").trim();
  return JSON.stringify({ commit: FULL_COMMIT.test(c) ? c.toLowerCase() : "unknown" }) + "\n";
}
