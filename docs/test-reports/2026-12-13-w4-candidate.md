# W4 candidate evidence — 13 December 2026

Evidence for the W4 candidate on branch `claude/w4-webinar-emails-and-form`, on
`main` `6306930b73d4346f061a7f24332d130be1ff814d`: the owner's own webinar
emails, the optional page words, the simple form and the promo code. Builder's
evidence only: not an independent review, not a Launch Gate verdict, and nothing
here touched a real Mailchimp, Supabase, Upstash, Stripe or Zoom account.

The commit that holds this code is named in
`docs/code-reviews/W4-webinar-emails-and-form-review.md`. Code Check on Node 22
and the Preview regression run on the pull request.

On 13 December the owner declined a changed `/privacy` paragraph and a newsletter tag
for sign-ups, and both were taken out. The static checks, the unit tests, the
rehearsals and the repository's browser tests below ran after that, on the code of the
pull request. The deliberate mistakes, the random emails and the builder's reviews came
before it.

The independent review's first round then led to nine fixes. After them the static
checks, the unit tests, the rehearsals and the browser tests all ran once more, on the
fixed code. The numbers below are from that run.

## Where it ran

On one Windows computer with Node 24, against the production build (`next start`).
Mailchimp, Upstash and the database's functions (003 and 004) were played by a
local stand-in that keeps their rules: the revision check, the locked start time,
the 64 KB limit, the quarter hours, the campaign states. Every other outside
address was refused. The clock of the server and the browser could be set, so the
day of the webinar was played through. The settings were dummies.

## Static checks

| Check                                                 | Result                         |
| ----------------------------------------------------- | ------------------------------ |
| `pnpm typecheck`                                      | pass                           |
| `pnpm lint`                                           | pass                           |
| `pnpm exec prettier --check --end-of-line auto .`     | pass                           |
| `git diff --check`                                    | pass                           |
| `pnpm run test:unit`                                  | 480 tests, 480 pass, 0 skipped |
| `pnpm build`                                          | pass                           |
| `node scripts/generate-email-templates.mjs --check`   | pass                           |
| `node scripts/webinar-campaign.mjs copy-file --check` | pass (98 strings)              |
| `node scripts/webinar-campaign.mjs self-test`         | pass (57 checks)               |

## Rehearsals in a real browser (Chromium)

All of them on the same final build, one after another. Each works the pages the
way a person does, then looks at what the stand-ins hold.

| Part | What was played                                                                                                                                                                                                                                                                                                                                             | Checks | Failed |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------ |
| A    | The version that is live today: it brings in a webinar, refuses the code `BF-Webinar` (the owner's report), publishes, takes a sign-up, prepares and schedules the emails. Its data is what the next part starts from                                                                                                                                       | 8      | 0      |
| B    | The owner's whole job with W4: a new webinar for 20 January 2027, the code, the seven real HTML files, every optional word left empty; save, reload, preview, publish; the public page and form on a phone; a sign-up with the same two tags as on the live version; Prepare and Schedule; the drafts in Mailchimp equal the files, character for character | 76     | 0      |
| C    | Mistakes: a wrong, empty, too big or non-HTML file, a social media link, the same file twice, a Word file, seven emails of 98 KB, the keyboard alone, a session that ended                                                                                                                                                                                  | 37     | 0      |
| D    | The day itself: an hour before the start, during the webinar, after it with the replay link, and after the offer's end                                                                                                                                                                                                                                      | 19     | 0      |
| F    | The upgrade as it will happen: the 20 January webinar published and scheduled on the live version, then W4. The page opens at once; a page opened before the update still signs people up, with the same tags as before; the owner adds the emails and replaces the scheduled ones                                                                          | 44     | 0      |
| G    | The manager page: leaving with something unsaved, two tabs, no connection, refused saves, changed words after scheduling, the offer taken away, widths from 320 to 768 pixels                                                                                                                                                                               | 85     | 0      |
| H    | Slow and lost answers: before the script has loaded, a file that opens slowly, half a date, two actions at once, a database that fails once, a moved email, ten minutes before an email goes out                                                                                                                                                            | 67     | 0      |
| E    | Going back: the live version reads what W4 published. It can't: the page says it isn't available, the joining link and the calendar answer 503, `/webinar` and `/premium` work. This is why `docs/ROLLBACK.md` forbids it while such a webinar is live                                                                                                      | —      | —      |

336 checks, none failed. No page error in any part, and no request to an address the
stand-ins don't know.

H failed at first, for two reasons. The script changed the headline and wrongly
expected no email to change. And the tick beside an email stayed on after
"Unschedule the chosen emails" (so since W3), so the next press took that email back
as well. The ticks now go off once Mailchimp has confirmed, and H checks it.

**The owner's seven emails** for 20 January pass every check without a change. Their
times were compared with the webinar's: 12:00 GMT is 14:00 SAST, and the offer's end
(25 January, 23:59 GMT) is 26 January, 01:59 SAST in the manager.

## The repository's own browser tests, locally

On a second build without a database address, because the preflight refuses any other
database than TEST.

| Specs                                                 | Result                                                            |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| `preflight`                                           | 1 passed                                                          |
| `webinar-campaign`, desktop                           | 13 passed, 3 skipped                                              |
| `webinar-campaign`, phone                             | 6 passed                                                          |
| `webinar-report`                                      | 3 passed, 6 skipped (they need the TEST database on a Preview)    |
| `webinar-campaign` and `webinar-report`, switched off | 5 passed, 19 skipped, 1 failed (WB-001)                           |
| `pages`, desktop                                      | 10 passed, 9 failed                                               |
| `pages`, phone                                        | 10 passed, 8 failed (the same without PG-002, a desktop-only one) |

The last run had one failure more: the test program itself crashed during PG-008 on the
phone size (Windows code 3221226505). Repeated three times, PG-008 passed each time.

Every failure in the table is the same on an unchanged copy of `main` on this computer:

- **Only because it ran locally:** WB-001 (`next start` answers `OPTIONS` by itself;
  Vercel doesn't), PG-001 and PG-009 (`/_vercel/insights/script.js` exists only on
  Vercel), PG-014 and PG-017 (need the saved test logins).
- **The check expects older content than `main` has.** Not caused by W4, not part of a
  pull request's checks, for a small sprint of their own:

  | Check  | It expects                                                          | `main` has                                           |
  | ------ | ------------------------------------------------------------------- | ---------------------------------------------------- |
  | PG-002 | every outside link opens in a new tab                               | the YouTube link on `/webinar` opens in the same one |
  | PG-003 | a 404 page without the words "Scaffold stub — full page arrives in" | those words                                          |
  | PG-010 | the first set of cards on Stories                                   | nine more cards                                      |
  | PG-011 | 14 questions on the FAQ                                             | 13                                                   |
  | PG-018 | a share image on every page                                         | none on `/course`                                    |

## Do the unit tests notice a mistake?

140 deliberate mistakes were put into a copy of the code, one at a time: a limit
removed, a check turned around, a tag left out, an order changed. Seven of them were in
the newsletter tag that was taken out afterwards. The unit tests noticed all but three. Those were gaps in the tests, not faults in the code, and each has a test
now:

- an email 05 that is going out this very minute is left alone;
- no box can be typed in, and no button works, before the page's script has loaded;
- a tag cut off inside a comment hides nothing in the part for Outlook after it, also when
  that part leads to an email address instead of a page.

Six more mistakes about the locked boxes were then tried. The new test noticed five, and
was widened for the sixth (the Zoom link in "Get started"). All 146 are noticed now.

## Can an email lead somewhere it shouldn't?

The check reads an email's HTML the way a browser does. To test the reader itself, more
than 2.1 million random emails were built from tags, comments, quotes, conditions and odd
characters, and read both by the check and by a real Chromium. The check accepted about
110,500 of them. None of those opened or loaded another address, and none lacked a working
main link or unsubscribe link. Left over are a few shapes whose address is cut in the
middle by a tag, inside a part meant for Outlook: they open nothing.

## Reviews by the builder

Three rounds of read-only reviewers, each finding handed to another one to refute: the
whole build, then the fixes, then the fixes of the fixes (39 findings in the second round,
26 in the third, none of them blocking). What they found and what changed is in
`docs/sprint-prompts/W4-webinar-emails-and-form.md`.

## The independent review's first round

Codex reviewed `9608460` and found seven blocking points and three smaller ones
(`docs/code-reviews/W4-webinar-emails-and-form-review.md`). Nine are fixed, one is left for
later. What was checked besides the runs above:

- **The new tests fail on the reviewed code.** The two changed test files were run against
  `9608460`: nine tests fail there, and between them they cover all nine fixes.
- **The reviewer's own examples** were tried on both versions: a link with nothing to
  click, an Outlook button that leads to another page, a Mailchimp tag as an address, a
  picture's address written in CSS escapes, and a link that opens inside the preview. Each
  passed before, and each is refused now (the last one opens nothing).
- **The standard emails** were made by the code on `main` and by the fixed code, with a
  short code, with one of 30 characters and without one: all seven are the same, byte for
  byte.
- **The owner's seven emails** for 20 January still pass without a change.
- **Nothing ordinary is refused.** Seventeen buttons, footers and hidden parts, modelled on
  what Mailchimp, Stripo, Beefree, Unlayer, MJML, Maizzle, Cerberus and Campaign Monitor
  write, were tried on the fixed code: all pass.

## Seen once, not reproduced

React reported a mismatch while the manager page was loading, once in 25 sign-ins during an
early rehearsal. It did not come back in more than 800 page loads made to find it. React
then draws the page again by itself, and the boxes can't be typed in until that is done, so
nothing typed can be lost.

## Not proven here

- **Whether Mailchimp keeps an email's HTML exactly as sent.** If it doesn't, the manager
  says so and refuses to schedule: nothing goes out wrong, but the owner would be stuck.
  The first real Prepare shows it, so it should be done a week or more before the webinar.
- How Mailchimp applies its own conditions (`*|IF:…|*`).
- A real sign-up on Production after the release.
- The manager page on a Preview in manager mode (`docs/ENVIRONMENT-PARITY.md`, the record
  of 13 December).
