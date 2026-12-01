# W1 candidate evidence — 1 December 2026

Evidence for the W1 candidate on branch `claude/w1-webinar-journey` (draft
PR #56). Implementation evidence only: not an independent review, not a
Launch Gate verdict, not a real-provider rehearsal. Values are never
recorded; settings appear by name.

## Revision

- Head `133cabe` (first push), on `main` `de9d7d0`. Later commits in this PR
  update the operator tool, the email templates and the runbook; this record
  is extended with their head when they land.

## Code Check on Node 20 (GitHub Actions run 46653050469, head `133cabe`)

- Node `v20.20.2` on Ubuntu; every step green: typecheck, lint, format,
  unit tests, build, `pnpm audit --prod --audit-level=critical`, gitleaks.
- The unit step ran `node --test tests/unit/*.test.mjs` (the shell expanded the
  glob into the three files): **# tests 53 · # pass 53 · # fail 0** — the 12
  existing tests plus 41 new ones. This is the Node 20 discovery proof for
  `test:unit` (decision A12).

## Local checks (Windows, Node 24)

- `pnpm typecheck`, `pnpm lint`, `pnpm exec prettier --check --end-of-line auto .`
  and `pnpm build` pass. The build lists `/conversation`,
  `/conversation/join`, `/conversation/calendar.ics`, `/conversation/replay` and
  `/api/conversation` as dynamic (rendered per request).
- `pnpm run test:unit`: 53 passed.

## Local runtime (`next start` on the candidate build)

| State                                                                          | Result                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Switched off (no `BF_WEBINAR_STARTS_AT`)                                       | every new route answers 404, including OPTIONS/POST on join and calendar and every method on the API; `/webinar` 307 → `/`; `POST /api/webinar` 410 "This webinar has taken place. Registration is closed."; `/` and `/premium` 200                                                     |
| Settings present, event not approved                                           | join and calendar 503 (plain text), API 503 `not_configured`, `/conversation` the neutral "not available" page (noindex, `Cache-Control: private, no-cache, no-store`); the log names the problem ("event facts are pending approval"), never a value                                   |
| Open (local-only approval, start Fri 4 Dec 2026 19:00 SAST, a dummy Zoom link) | landing page 200; `/conversation/join` 307 to the configured Zoom host; `/conversation/calendar.ics` 200 `text/calendar; charset=utf-8`, attachment `bouncing-forward-webinar-2026-12-04-main.ics`. The local approval was reverted immediately (`EVENT.approved: false` in the commit) |

Screenshots of the open page at 390 px and 1440 px are kept in the gitignored
`qa-evidence/w1-local/` folder (not committed). A first 390 px capture showed
the "What you'll get" card blank below the fold — it was waiting for a
scroll-triggered fade-in; the card is now rendered without the animation.

## Not yet run

- Preview smoke/proofs/full suite and the W1 acceptance specs: the WB-001 to
  WB-016 lines await the owner's approval, and Preview requests need the
  owner's bypass and fixture settings.
- Any real Mailchimp, Upstash or Zoom interaction (owner rehearsal, decision
  sheet C6).
