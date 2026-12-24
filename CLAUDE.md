# market-tracker-frontend: notes for Claude Code sessions

The web UI for the FG market tracker (Pokémon / Riftbound / MTG prices, graded
copies, watchlists, deals, timing, sealed). It is a static single-page app that
talks to the Go API in `FG-CollectLabs/market-tracker-backend`.

**This repo is public.** Everything in it, and everything baked into the build,
can be read by anyone.

## Stack

React 18 + TypeScript + Vite + Tailwind. Routing is `HashRouter` (GitHub Pages
has no server rewrites). No state library: pages fetch with the helpers in
`src/lib/api.ts` and keep state in `useState`/`useEffect`.

## Layout

- `src/App.tsx`: routes and the top nav. The nav renders from `src/lib/nav.ts`
  (menu data, highlighting, game switch, Jump to… search): add a new page
  there and it shows in both the menu and Jump to….
- `src/pages/`: one file per route (`*Page.tsx`).
- `src/components/`: shared widgets and the larger boards (e.g. `ConsignerBoard.tsx`).
- `src/lib/api.ts`: **all** API types and fetch helpers. New endpoints get a
  typed helper here; pages never call `fetch` directly. Admin calls go through
  `adminFetch`, which adds the signed-in user's Firebase ID token.
- `src/lib/auth.ts`: Firebase Google sign-in.
- `src/lib/*.ts`: pure helpers (freshness, ROI, grade EV, centering bands, prefs).
- `src/content/`: static docs pages (APIs, architecture, infra, roadmap). Update
  the architecture/infra pages when a change alters how the system fits together.
- `docs/brand.md`: colours and type. Follow it for new UI.

## Run and test

```sh
npm ci
npm run dev         # http://localhost:5173, API from VITE_API_URL
npm run lint        # eslint src (one known warning in SealedReprintsPage.tsx; exits 0)
npm run typecheck   # tsc --noEmit
npm test            # vitest run
npm run build       # tsc -b && vite build -> dist/
```

None of these need secrets, network services or a running backend. Without
`VITE_API_URL` set, the dev server's API calls fail; that is fine for lint,
typecheck, test and build.

Env vars (build time, all optional for checks): `VITE_API_URL`,
`VITE_GRADING_URL`, `VITE_GRADING_API_URL`, `VITE_GH_PAGES`. The production
values are in `.github/workflows/deploy-pages.yml`.

## Tests

Vitest, node environment. Put tests next to the code as `*.test.ts`
(see `src/lib/freshness.test.ts`). Test pure logic in `src/lib/` first: date
maths, money/ROI, grade EV, parsing. Use `vi.useFakeTimers()` +
`vi.setSystemTime(...)` for anything that reads the clock. There is no DOM
test setup yet; if a component test is needed, add `jsdom` and
`@testing-library/react` in the same PR and say so.

## Conventions

- Match the surrounding code: function components, Tailwind classes inline,
  no CSS modules.
- Money from the API is in cents (`*_cents`); format at render time.
- Keep new API fields optional in types until the backend PR that adds them
  is merged and deployed; backend and frontend deploy separately.
- Board pages are cached server-side by URL; adding a query param to a board
  fetch means the backend's warm list may need the same URL.
- Short user-facing text, plain words, no marketing tone.

## Hard rules

- **Never commit secrets.** No API tokens, admin keys or passwords in code,
  docs, `.env*` files or workflow files. `VITE_*` values end up in the public
  bundle, so a secret must never be put in one. Admin calls authenticate with
  the signed-in user's Firebase ID token, never a key in the bundle.
- **No writes to production.** Don't point a dev server at the production API
  and click admin actions, and don't run scripts against it.
- Merging to `main` deploys to GitHub Pages. Don't push to `main`; open a PR.
  Phil merges.
- Backend schema changes are migrations in the backend repo, written there and
  applied by Phil. This repo never touches a database.
