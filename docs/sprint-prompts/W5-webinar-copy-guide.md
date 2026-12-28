# Sprint record — W5 — copy the webinar system to another website

## What the owner asked for (12 December 2026, together with W4)

"…then prepare a full instruction for us to copy the exact webinar system end to end from the report, webinar manager, email automations etc so that I can apply this to my other websites too." W4's record announced it as a pull request of its own.

## Sprint / Branch

W5 — copy the webinar system to another website. Branch `claude/w5-webinar-copy-guide` from `main` at `63f5e014f770957a0cf61ccbd533d886b914c9e1` (W4 merged).

## Goal

The owner settles a website's details, pastes one message into Claude Code in that website's folder, sets up the accounts, and runs a trial webinar there. No code, no guessing, and nothing of Bouncing Forward's left in the copy.

## Not this sprint

Any change to this website: no page, setting, database, dependency or workflow is touched. The other websites themselves, and their accounts. Websites that aren't made with Next.js: the guide sends those to a small website of their own on a subdomain. The classic mode's tools: `scripts/webinar-campaign.mjs` and the `/webinar` skill aren't copied.

## Files

New:

- `docs/WEBINAR-SYSTEM-COPY-GUIDE.md`: the instruction. A, D, E and F are the owner's parts (details, accounts, a trial webinar, every webinar), B and C are Claude Code's, G to I are the rules, what to do when something is wrong, and updates;
- `scripts/copy-webinar-system.mjs`: the tool;
- `tests/unit/webinar-copy-tool.test.mjs`: its unit test;
- this record.

Changed:

- `docs/WEBINAR-CAMPAIGN.md`: W4 is live; a pointer to the guide; and what to do about the cases the owner accepted in W4's second review round (22.6, 22.9 and 22.12). One line promised a warning that comes later than it said: a new send time is called too late at 5 minutes, not at 15;
- W4's closing records: `docs/code-reviews/W4-webinar-emails-and-form-review.md`, `docs/sprint-prompts/W4-webinar-emails-and-form.md`, `docs/PROJECT-STATUS.md`, `docs/ROADMAP.md`.

## Design

- **A tool, not a list of edits.** It reads the system from this repository, puts the other website's values in place in one pass, and writes 80 files. The same settings file always gives the same copy, so an update is the same command with `--update`.
- **It asks before it writes.** `--check` only says what would happen and what the website still needs. Without `--update` it never replaces a file that says something else.
- **Nobody edits a copied file.** An improvement is made and tested here, then copied to every website.
- **Nothing of Bouncing Forward's stays behind.** The tool looks for every value of its own (names, addresses, the offer, the time zone) in what it is about to write, and writes nothing if it finds one.
- **It changes no file the website already has.** The copy brings its own small helpers (buttons, fade-in, the list of trusted addresses).
- **Any time zone.** This site's fixed +02:00 becomes the offset of the website's own zone on that date, summer time included.
- **Safe by default.** The copied starter words are not approved, so a copy shows no page before its owner publishes a webinar in the manager.
- **It stays in step.** The unit test makes copies from the code as it is, so a change here that the tool doesn't fit fails in that change's own pull request.

## Safety

The tool uses Node's own modules only. It reads this repository and the one folder it is given, sends nothing anywhere, and neither asks for nor prints a secret: the settings file holds none. The guide keeps every secret in Vercel and has the owner type them there. It tells Claude Code never to open an environment file, and never to touch Supabase, Upstash, Mailchimp, Zoom, Vercel or the checkout.

## Verification

- The essential checks: `pnpm typecheck`, `pnpm lint`, `prettier --check --end-of-line auto .`, `git diff --check`, `pnpm run test:unit`, `node scripts/generate-email-templates.mjs --check`, `node scripts/webinar-campaign.mjs copy-file --check`, `pnpm build`. Results are in the pull request.
- **Two practice websites** on this computer, both made with Next.js 15, with stand-ins for every account and the outside network refused:
  - one with `src/app` and pnpm: copied, updated, types, lint and build; then a webinar in a real browser, from "not found" before the first one to the report with its first visit and registration (30 checks, 0 failed);
  - one with `app/` and npm: a Claude Code agent that had only the message of part B and the guide did parts B and C by itself. It was brought to the final version afterwards: types, lint and build pass.
- **The guide itself** was read as its owner would read it, and compared with the code. Another reader tried to refute each finding; what held up is worked in. Every message it quotes exists in the code.
- **A last look at the finished tool and guide.** One agent tried to break the tool with made-up websites. It found one real fault: the tool replaced some of the website's own values a second time, so a website whose main time zone is India's got the second zone instead, and its manager refused every webinar. That is corrected, and so are three smaller points: settings the copied emails would refuse are now named before anything is copied, every file an update would replace is listed, and the tool also answers when it is started through a linked folder. Each has a test that fails on the tool as it was, and a website in India is now one of the test's four copies. Another agent played the guide's trial webinar through on a copy, against stand-ins: every email went out at its time to the right people. Its one tip is worked in: register first, then schedule.
- **Not tried:** real accounts (Supabase, Upstash, Mailchimp, Zoom, Vercel). Part E of the guide is that test.

## Git action policy

- Commit and Push: YES. It is the last item of what the owner outlined on 12 December, and on 13 December 2026 the owner said to commit and push that. Branch `claude/w5-webinar-copy-guide` only, with a pull request into `main`.
- Never to `main`, never force-push. Merging waits for the owner's word.

## Status (13 December 2026)

Pull request #64. No independent review was asked for: no code of this website changes.
