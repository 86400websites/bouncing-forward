# Webinar report copy — `/report` (W2)

**STATUS: APPROVED — 1 December 2026.** The owner approved these words ("approve
all", after reviewing the report's key strings on the approval page). The
report is private: only someone with the report password sees them, and only
once the report’s settings are in place. After the independent review, four
strings were changed on 2 Dec 2026 for accuracy and are PROPOSED until the owner approves them: `loadFailed.body` and
`startAgainNotices.failed` no longer claim what the site cannot know ("Nothing
has been lost", "Nothing was deleted"), and `counting.on` and `counting.off`
are new, so the report says whether counting is switched on.

**How this file works.** It mirrors `src/lib/webinar-campaign/report-copy.ts`
one for one: every string the private report shows — the `/report` and
`/report/start-again` pages, the copy buttons, and the plain-text answers of
the report’s sign-in, sign-out and reset handlers. A string changes here first,
then in the code; the unit tests fail if the two ever differ.

Words in braces are filled in by the site: `{date}`, `{time}` and `{zone}` (the
webinar’s session, as on `/conversation`), `{host}` (the address of the
database the numbers come from), `{title}` (the webinar’s headline), `{count}`
(a number, such as “1,204”), and `{visits}` and `{registrations}` (“12 visits”,
“1 registration”, built from the `counts` strings below).

The `notices` appear on `/report` after a sign-in, sign-out or reset; the
`startAgainNotices` appear on `/report/start-again`. Each one is chosen by a
fixed code in the address (`?m=wrong`, `?m=reset-done`, …), never by text the
visitor typed. Once the report’s numbers have loaded, one `counting` line sits
under its title: `counting.on` while visits and registrations are being
recorded, otherwise `counting.off`.

## Strings

### meta

#### meta.title

> Webinar report

#### meta.startAgainTitle

> Start again for a new webinar

### page

#### page.eyebrow

> Webinar report

#### page.sessionLine

> {date} · {time} {zone}

### counting

#### counting.on

> Counting is switched on: new visits and registrations are recorded while registration is open.

#### counting.off

> Counting is off: nothing new is being recorded. Set BF_REPORT_COLLECT to on in Vercel, then redeploy, to start.

### off

#### off.heading

> The report is switched off.

### signIn

#### signIn.heading

> Sign in to see the report

#### signIn.password

> Report password

#### signIn.submit

> Sign in

### notices

#### notices.wrong

> That password didn’t work. Try again.

#### notices.limited

> Too many attempts. Wait 15 minutes, then try again.

#### notices.unavailable

> We couldn’t check the password just now. Try again in a few minutes.

#### notices.signedOut

> You’ve signed out.

#### notices.expired

> Your session ended. Sign in again.

#### notices.resetDone

> The numbers were cleared. New visits and registrations will appear here.

### summary

#### summary.visits

> Visits

#### summary.registered

> Registered

#### summary.conversion

> Conversion

### table

#### table.caption

> By platform

#### table.platform

> Platform

#### table.visits

> Visits

#### table.registered

> Registered

#### table.conversion

> Conversion

#### table.total

> Total

#### table.noVisits

> No visits yet

#### table.explainer

> A visit is one browser tab opening the webinar page. Registered counts each person once, credited to the first link they registered from.

#### table.limits

> Some browsers block counting, so a row can show more registrations than visits.

### rows

#### rows.linkedin

> LinkedIn

#### rows.instagram

> Instagram

#### rows.facebook

> Facebook

#### rows.whatsapp

> WhatsApp

#### rows.newsletter

> Email newsletter

#### rows.meta_ads

> Instagram & Facebook ads

#### rows.linkedin_ads

> LinkedIn ads

#### rows.other

> Other / unknown

### links

#### links.heading

> Your tracked links

#### links.helper

> Share one link per platform so each visit is credited to the right row.

#### links.copy

> Copy link

#### links.copied

> Copied

#### links.copyFailed

> Couldn’t copy. Select the link and copy it yourself.

### actions

#### actions.dataFrom

> Data from {host}

#### actions.startAgain

> Start again for a new webinar

#### actions.signOut

> Sign out

### loadFailed

#### loadFailed.heading

> We couldn’t load the numbers just now.

#### loadFailed.body

> Refresh the page in a minute.

### startAgain

#### startAgain.heading

> Start again for a new webinar

#### startAgain.body

> The {visits} and {registrations} recorded for “{title}” will be permanently deleted.

#### startAgain.untouched

> Mailchimp, the webinar emails and everyone’s saved seats are not touched.

#### startAgain.tip

> Want to keep these numbers? Take a screenshot of the report first.

#### startAgain.confirm

> Yes, delete these numbers

#### startAgain.password

> Retype the report password

#### startAgain.submit

> Delete and start again

#### startAgain.keep

> Keep the numbers

#### startAgain.back

> Back to the report

### counts

#### counts.visitOne

> 1 visit

#### counts.visitMany

> {count} visits

#### counts.registrationOne

> 1 registration

#### counts.registrationMany

> {count} registrations

### startAgainNotices

#### startAgainNotices.stale

> The numbers changed after this page opened. Go back to the report, check them, then try again.

#### startAgainNotices.wrong

> That password didn’t work.

#### startAgainNotices.confirm

> Tick the box to confirm.

#### startAgainNotices.failed

> We couldn’t confirm the reset: the database didn’t answer. Reload the report to see the current numbers.

### responses

#### responses.forbidden

> This request isn’t allowed.

#### responses.unsupportedMediaType

> Please send the form from the report page.

#### responses.invalidRequest

> That form couldn’t be read. Go back and try again.

#### responses.methodNotAllowed

> Method not allowed.
