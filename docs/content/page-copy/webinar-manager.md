# Webinar manager copy — `/report/webinar` (W3, updated in W4)

**STATUS: PROPOSED — 2 December 2026, updated 12 December 2026 (W4: the
owner’s own emails, the optional page words, promo codes with dashes).** These
are the private Webinar
Manager’s own words: its labels, hints, buttons and answers. They are not the
webinar’s words: those the owner types into the manager, and publishing them
is the owner’s approval. The owner reviews these words in the guide; until
then they stay PROPOSED. The manager is private: only someone with the report
password sees it.

**How this file works.** It mirrors
`src/lib/webinar-campaign/manager-copy.ts` one for one: every string the
manager shows — the `/report/webinar` page and its preview
(`/report/webinar/preview`), the answers of its actions, the seat form’s
one-line note in the preview (`preview.formNote`) and the “Manage the
webinar →” link on `/report` (`report.manageLink`). A string changes here
first, then in the code.

Words in braces are filled in by the site: `{id}` (a webinar’s id, such as
`webinar-2026-12-04`), `{live}` (the id of the webinar that is live now),
`{date}` and `{time}` (in SAST, South Africa’s time, or — where the string
says so — in IST, India Standard Time, UTC+05:30, or in GMT), `{n}` (a
point’s number), `{heading}` (the page’s standard heading for a list),
`{count}` and `{max}` (the characters typed, and the limit), `{tag}` (the
Mailchimp tag that starts email 01, such as `webinar-2026-12-04-0800`),
`{name}` (an email’s or a flow’s name, or the name of a file the owner
chose), `{subject}`, `{preview}`,
`{audience}` and `{when}` (an email’s subject, preview line, audience and
send time), and `{visits}` and `{registrations}` (“12 visits”, “1
registration”, built from the report’s approved `counts` strings in
`webinar-report.md`). In the group `emails`, `{join}`, `{calendar}`,
`{replay}` and `{offer}` are the site’s own addresses, such as
`https://www.bouncing-forward.com/conversation/join`, `{count}` and `{max}`
are sizes in KB, `{state}` is one of the group’s own “state” strings, and
`{code}` is the promo code. In the group `publish`, `{emails}` lists emails
by number, such as “02, 03 and 05”. In `preview.emailsIntro`, `{nameTag}` is
Mailchimp’s tag for the first name, `*|FNAME|*`.

Two kinds of words the manager shows come from elsewhere: the problems with
what the owner typed (a missing Zoom link, a headline that is too long, an
email without its unsubscribe link, …) from
`src/lib/webinar-campaign/manager-model.ts` (`DRAFT_PROBLEM_TEXT`) and
`src/lib/webinar-campaign/own-emails.ts` (`OWN_EMAIL_TEXT`), and
Mailchimp’s step-by-step lines from
`src/lib/webinar-campaign/mailchimp-manager.ts`.

## Strings

### meta

#### meta.title

> Webinar manager

#### meta.previewTitle

> Webinar preview

### page

#### page.eyebrow

> Webinar manager

#### page.heading

> Manage the webinar

#### page.intro

> Set up each webinar here: its date and time, links, offer, words and emails. Save your changes, check the preview, then publish. Nothing on the site changes until you publish.

#### page.modeManager

> The site is using this manager: what you publish here is what visitors see.

#### page.modeClassic

> The site is still using its backup settings, so publishing here doesn’t change the site yet. To switch over, set BF_WEBINAR_MANAGER to on in Vercel and redeploy.

#### page.working

> You’re working on {id}.

#### page.newTab

> (opens in a new tab)

#### page.backToReport

> ← Back to the report

#### page.signOut

> Sign out

### off

#### off.heading

> The webinar manager is switched off.

#### off.body

> It opens once the report’s password, secret and database settings are in place in Vercel.

### failed

#### failed.heading

> We couldn’t reach the webinar database just now.

#### failed.body

> Refresh the page in a minute.

### start

#### start.heading

> Get started

#### start.body

> There’s no webinar here yet. Bring in the current webinar: its date, time, links, offer and words are copied from the site as it is now. Nothing goes live until you publish.

#### start.zoom

> Zoom link

#### start.zoomHint

> The meeting’s Zoom joining link. Leave it empty only if the site already has one. You can change it later in Details.

#### start.submit

> Bring in the current webinar

#### start.pending

> Bringing it in…

#### start.or

> Or start a different webinar in section 6.

#### start.done

> Brought in {id} as a draft.

### status

#### status.heading

> 1. Status

#### status.live

> On: {id} is live.

#### status.off

> Off: the webinar page is switched off. Visitors see “page not found”.

#### status.classicPublished

> Published here: {id}. The site will show it once the manager is switched on.

#### status.classicNone

> Nothing is published here yet.

#### status.liveSince

> Published {date} at {time} SAST.

#### status.publicPage

> Open the webinar page

#### status.webinars

> Your webinars

#### status.itemLive

> Live

#### status.itemPublished

> Published before

#### status.itemDraft

> Draft, never published

#### status.itemPrepared

> Mailchimp prepared

#### status.itemOpen

> Open

#### status.itemShown

> Shown below

#### status.switchOffHeading

> Switch the webinar page off

#### status.switchOffBody

> The webinar page, its joining link and its calendar file stop working at once. Emails already scheduled in Mailchimp still go out: unschedule them in section 5 if you need to.

#### status.switchOffClassic

> The site is using its backup settings, so this only changes the manager, not the site.

#### status.switchOffConfirm

> Yes, switch the webinar page off

#### status.switchOffSubmit

> Switch the page off

#### status.switchOffPending

> Switching off…

#### status.switchedOff

> Done: the webinar page is off. Visitors see “page not found” within 30 seconds.

#### status.switchedOffClassic

> Done: nothing is published in the manager now.

### details

#### details.heading

> 2. Details

#### details.intro

> The facts of {id}. Times are in SAST (South Africa).

#### details.date

> Date

#### details.dateHint

> The date names this webinar, so it can’t change here. To use another date, start a new webinar in section 6.

#### details.time

> Start time (SAST)

#### details.timeHint

> In quarter hours, like 08:00 or 19:15.

#### details.timeHintPublished

> In quarter hours, like 08:00 or 19:15. Don’t change it once people have registered: they would get none of the later emails, and their email 01 gives the old time.

#### details.timeIst

> That’s {time} IST.

#### details.timeIstOtherDay

> That’s {time} IST on {date}.

#### details.timeLocked

> Locked at {time} SAST because Mailchimp has been prepared. To move the webinar to another date, start a new one in section 6. Another time on the same day isn’t possible from this page: get help first.

#### details.duration

> Length (minutes)

#### details.durationHint

> Between 15 and 480, in steps of 5.

#### details.zoom

> Zoom link

#### details.zoomHint

> The shared Zoom joining link (it has /j/ in it). Visitors never see it: they get the site’s own joining link.

#### details.zoomSavedHint

> A Zoom link is saved. It isn’t shown here, to keep it private. Leave this box empty to keep it, or paste a new joining link (it has /j/ in it) to replace it. Visitors never see it: they get the site’s own joining link.

#### details.replay

> Replay link

#### details.replayHint

> YouTube, Vimeo or Zoom. Leave it empty until the recording is ready. Once it’s here: save, publish, then press “Schedule the emails” again. Emails 05, 06 and 07 go out only after that.

#### details.offerEndsDate

> Offer ends: date

#### details.offerEndsTime

> Offer ends: time (SAST)

#### details.offerEndsGmt

> That’s {date}, {time} GMT.

#### details.offerHint

> Leave both empty for no offer. With an offer, it shows on the replay page until this moment, and emails 06 and 07 go out.

#### details.offerCode

> Promo code (optional)

#### details.offerCodeHint

> Letters, digits and dashes, like BF-Webinar. It needs an offer end, and shows on the replay page and in the standard emails 05 to 07. Create the same code in Stripe: for the Book Package only, ending when the offer ends, and never 100% off.

#### details.emailTwo

> Email 02 time (optional, SAST)

#### details.emailTwoHint

> Leave it empty to send “See you tomorrow” 24 hours before the start. If you choose a time, pick one on the day before the webinar, in quarter hours.

#### details.emailFive

> Email 05 time (optional, SAST)

#### details.emailFiveHint

> Leave it empty to send “Your replay is ready” at 09:00 the day after the webinar. If you choose a time, pick one after the webinar ends (and, with an offer, before the offer ends), in quarter hours. Either way, it waits until the replay link is saved.

#### details.emailSix

> Email 06 time (optional, SAST)

#### details.emailSixHint

> Only with an offer. Leave it empty to send “Your questions, answered” at 09:00 four days after the webinar. If you choose a time, pick one after email 05 and before the offer ends, in quarter hours.

#### details.emailSeven

> Email 07 time (optional, SAST)

#### details.emailSevenHint

> Only with an offer. Leave it empty to send “One last note” at the last 09:00 before the offer ends. If you choose a time, pick one after email 06 and before the offer ends, in quarter hours.

### words

#### words.heading

> 3. Words and emails

#### words.intro

> The words on the webinar page and in the offer, then the emails. Boxes marked “(optional)” can stay empty: that line or section is then left off the page. The counter under a box shows how many characters you’ve used.

#### words.pageHeading

> The webinar page

#### words.offerHeading

> The offer

#### words.offerIntro

> Shown on the replay page, and in the standard emails 05 to 07, while the offer is open. The button always goes to the Book Package page.

#### words.eyebrow

> Small label above the headline (optional)

#### words.headline

> Headline

#### words.subheadline

> Subheadline (optional)

#### words.host

> Host’s name

#### words.hostLine

> Host line (optional)

#### words.getHeading

> Heading for “what you’ll get” (optional)

#### words.getList

> What you’ll get: the points (optional)

#### words.getItem

> What you’ll get: point {n}

#### words.coverHeading

> Heading for “what we’ll cover” (optional)

#### words.coverList

> What we’ll cover: the points (optional)

#### words.coverItem

> What we’ll cover: point {n}

#### words.listHint

> Fill in up to 6 points. Leave them all empty to leave this section off the page.

#### words.headingHint

> Leave it empty to use the standard heading: “{heading}”.

#### words.formHeading

> Form heading

#### words.submit

> Form button

#### words.closingHeading

> Closing heading (optional)

#### words.closingBody

> Closing line (optional)

#### words.offerTitle

> Offer heading

#### words.offerBody

> Offer text

#### words.offerCta

> Offer button

#### words.counter

> {count}/{max}

#### words.counterHint

> Up to {max} characters.

### emails

#### emails.heading

> The emails

#### emails.intro

> Leave an email’s boxes empty to send the standard email, filled in with this webinar’s facts. To send your own, choose its HTML file or paste the HTML. Yours goes out exactly as written, so check its date and times. A new webinar starts with the standard emails again.

#### emails.stateStandard

> Standard email

#### emails.stateSubject

> Standard email, your subject

#### emails.stateOwn

> Your HTML

#### emails.stateUnsaved

> {state}, not saved yet

#### emails.needsFixing

> Needs fixing

#### emails.byHand

> You set this email up by hand in Mailchimp: section 5 has the steps and its finished HTML.

#### emails.offerOnly

> This email goes out only while an offer end is set in Details.

#### emails.linksJoinCalendar

> Don’t add different links. This email links to {join} (the joining button) and {calendar} (the calendar button).

#### emails.linksJoin

> Don’t add different links. This email links to {join} (the joining button).

#### emails.linksReplayOffer

> Don’t add different links. This email links to {replay} (the replay button) and {offer} (the offer button).

#### emails.linksOfferReplay

> Don’t add different links. This email links to {offer} (the offer button) and {replay} (the replay page).

#### emails.subject

> Subject line (optional)

#### emails.subjectHint

> Leave it empty to use the standard one: “{subject}”.

#### emails.subjectHintPlain

> Leave it empty to use the standard one.

#### emails.file

> Choose an HTML file

#### emails.fileReading

> Reading {name}…

#### emails.fileAdded

> Added {name}. Save the draft to keep it.

#### emails.fileSame

> {name} is the same as the HTML you saved.

#### emails.fileTooBig

> {name} is too big ({count} KB). An email can have up to {max} KB.

#### emails.fileNotHtml

> {name} isn’t an HTML file, so nothing changed. Choose the file whose name ends in .html.

#### emails.fileEmpty

> {name} is empty, so nothing changed.

#### emails.fileFailed

> {name} couldn’t be read. Try again, or paste the HTML instead.

#### emails.html

> Your HTML (optional)

#### emails.htmlHint

> Choose the file above, or paste the whole HTML here. Keep the unsubscribe link in it, and host its pictures in Mailchimp.

#### emails.size

> {count} KB of {max} KB

#### emails.foundBefore

> Found before you changed this email. Save again to check it:

#### emails.noteRecording

> This email doesn’t say that the session is recorded. If you record it, add a line such as “The session is recorded for the replay.”

#### emails.noteCode

> Your promo code {code} isn’t in this email. Add it to the HTML if people should use it.

#### emails.reset

> Use the standard email instead

#### emails.resetDone

> Your subject and HTML are cleared. Save the draft to send the standard email.

### save

#### save.heading

> 4. Save, preview and publish

#### save.submit

> Save draft

#### save.pending

> Saving…

#### save.unsaved

> You have changes that aren’t saved yet.

#### save.saved

> Saved. Check the preview, then publish when you’re happy.

#### save.invalid

> Some details need fixing. Each one is marked in red above.

#### save.dateFixed

> The date names this webinar and can’t change here. To use another date, start a new webinar.

#### save.timeLocked

> The start time is locked because Mailchimp has been prepared. To move the webinar to another date, start a new one. Another time on the same day isn’t possible from this page: get help first.

#### save.stale

> This webinar was saved somewhere else after this page opened (another tab or device). Copy your changes, reload the page, then try again.

#### save.timeLockedNow

> Mailchimp was prepared after this page opened, so the start time is now locked and nothing was saved. Copy your changes, reload the page, then try again without changing the start time.

### preview

#### preview.link

> Preview the saved draft

#### preview.hint

> The preview shows what you last saved, so save first.

#### preview.banner

> Preview

#### preview.bannerBody

> This is the saved draft of {id}, shown the way the webinar page will look. It isn’t live, and its form can’t send.

#### preview.started

> This webinar’s start time has passed, so the live page now says registration has closed. This preview shows the page as it looked while registration was open.

#### preview.formNote

> Preview only: this form can’t send.

#### preview.back

> ← Back to the manager

#### preview.none

> There’s no saved webinar to preview yet.

#### preview.pageProblems

> The page can’t be shown, because of these problems:

#### preview.emailsHeading

> The emails

#### preview.emailsIntro

> The emails from the same saved draft, the way people will receive them. Tags such as {nameTag} show as they are here: Mailchimp fills them in when it sends. Links in these previews don’t open.

#### preview.emailProblems

> The emails can’t be shown, because of these problems:

#### preview.emailTitle

> Email {id}: {name}

#### preview.subject

> Subject: {subject}

#### preview.previewLine

> Preview line: {preview}

#### preview.audience

> Goes to: {audience}

#### preview.sends

> Sends: {when}

#### preview.sourceStandard

> The standard email, filled in with this webinar’s facts.

#### preview.sourceOwn

> Your own HTML, sent exactly as written. Check its dates, times and links.

#### preview.frameTitle

> Email {id}, {name}, as people will see it

### publish

#### publish.never

> Not published yet.

#### publish.upToDate

> Published {date} at {time} SAST. Your saved draft matches it.

#### publish.changes

> You have saved changes that aren’t published yet.

#### publish.replacesLive

> {live} is live now. Publishing this webinar replaces it at once, including its replay page. So wait until the last emails of {live} have gone out, its offer has ended, and people have had a few days to watch the replay. The report switches to this webinar too: to keep the numbers of {live}, take a screenshot of the report first.

#### publish.flowReminder

> Is the flow for email 01 on in Mailchimp (section 5)? People who register while it’s off never get email 01.

#### publish.unsaved

> Save your changes first: what goes live is your last saved draft.

#### publish.confirm

> I’ve checked the preview. Publish it as the live webinar.

#### publish.submit

> Publish

#### publish.pending

> Publishing…

#### publish.done

> Published. The site shows it within 30 seconds.

#### publish.doneClassic

> Published here. The site will show it once the manager is switched on.

#### publish.emailsChanged

> Changed emails: {emails}. If they’re already scheduled in Mailchimp, unschedule them in section 5. Then prepare the emails and schedule them again.

#### publish.emailsTooLate

> Too late for the new send time: {emails}. If an email is already scheduled in Mailchimp for another time, leave it there for now, or nobody gets it. First choose a later time in section 2, save and publish again.

#### publish.emailOneChanged

> Email 01 changed. In this webinar’s own flow in Mailchimp, replace the email’s HTML and subject line with the ones in section 5, and make sure the flow is on. Don’t make a second flow.

#### publish.emailOneTag

> The start time changed, so each new registration now gets the tag {tag}. Set email 01’s flow in Mailchimp to start from that tag, or nobody who registers gets email 01. People who registered while another start time was set get none of the later emails.

#### publish.emailsGone

> No longer part of this webinar: {emails}. If they’re scheduled in Mailchimp, unschedule them in section 5, or they’ll still go out.

#### publish.replayAdded

> The replay link is in. Press “Schedule the emails” in section 5 again, or {emails} won’t go out.

#### publish.replayRemoved

> The replay link is gone, so the replay page has no replay to show. Emails that need it: {emails}. If they’re already scheduled in Mailchimp, unschedule them in section 5 now, or put the link back and publish.

#### publish.checkMailchimp

> To be sure, press “Check Mailchimp” in section 5: it names each of emails 02 to 07 that still has older words or another time, or isn’t scheduled yet. It can’t see email 01’s flow: compare that one with section 5 yourself.

#### publish.stale

> This draft changed after this page opened. Reload the page, check the preview again, then publish.

### mailchimp

#### mailchimp.heading

> 5. Mailchimp

#### mailchimp.intro

> Emails 02 to 07 are Mailchimp campaigns: prepare them, then schedule them. Email 01 you set up once by hand (below).

#### mailchimp.notAvailable

> Mailchimp isn’t used from this copy of the site, because it isn’t the live site. To allow it here, set BF_MANAGER_MAILCHIMP to on in Vercel.

#### mailchimp.classic

> The site is still using its backup settings, so prepare and schedule the emails with the operations tool for now.

#### mailchimp.publishFirst

> Publish this webinar first: the emails use the published words.

#### mailchimp.publishChanges

> Publish your saved changes first, so the emails match the page.

#### mailchimp.notLive

> Only the live webinar’s emails can be prepared or scheduled.

#### mailchimp.prepareFirst

> Prepare the emails first.

#### mailchimp.unsaved

> Save and publish your changes first, so the emails match the page.

#### mailchimp.prepare

> Prepare the emails

#### mailchimp.prepareHint

> Creates or updates emails 02 to 07 in Mailchimp as unsent drafts, with their subject, sender and words. Nothing is sent or scheduled. After this, the start time is locked.

#### mailchimp.schedule

> Schedule the emails

#### mailchimp.scheduleHint

> Schedules each prepared email for its planned time. Emails 05, 06 and 07 wait for the replay link: once you’ve published it, press this again.

#### mailchimp.check

> Check Mailchimp

#### mailchimp.checkHint

> Reads each email’s state in Mailchimp. Changes nothing.

#### mailchimp.unscheduleHeading

> Unschedule emails

#### mailchimp.unscheduleHint

> The chosen emails go back to unsent drafts. Nothing is deleted. If you took the offer away after scheduling, choose 06 and 07 here.

#### mailchimp.unschedule

> Unschedule the chosen emails

#### mailchimp.chooseEmails

> Choose at least one email to unschedule.

#### mailchimp.pending

> Working…

#### mailchimp.lockFailed

> We couldn’t lock the start time in the database, so nothing was sent to Mailchimp. Try again in a minute.

#### mailchimp.changed

> This webinar was saved somewhere else after this page opened (another tab or device), so nothing was sent to Mailchimp. Reload the page, publish if it asks you to, then prepare again.

#### mailchimp.done

> Done. Here’s what happened:

#### mailchimp.refused

> Nothing was changed in Mailchimp. Here’s why:

#### mailchimp.failed

> Something went wrong in Mailchimp, so we can’t confirm everything worked. Here’s what happened (check again in a minute):

#### mailchimp.emailsUnavailable

> The emails can’t be built from the published words:

#### mailchimp.tableCaption

> The emails for {id}

#### mailchimp.colEmail

> Email

#### mailchimp.colSubject

> Subject

#### mailchimp.colAudience

> Goes to

#### mailchimp.colSast

> Planned (SAST)

#### mailchimp.colIst

> Planned (IST)

#### mailchimp.colStatus

> In Mailchimp

#### mailchimp.notChecked

> Not checked yet

#### mailchimp.byHand

> Set up by hand

#### mailchimp.straightAway

> Straight away

#### mailchimp.waitsForReplay

> Waits for the replay link

#### mailchimp.audienceJourney

> Each new registration (tag {tag})

#### mailchimp.audienceRegistered

> Everyone registered

#### mailchimp.audienceNonBuyers

> Registered, not yet buyers

#### mailchimp.statusDraft

> Draft, not scheduled

#### mailchimp.statusDraftOld

> Draft with older words: prepare the emails again

#### mailchimp.statusScheduled

> Scheduled

#### mailchimp.statusScheduledAt

> Scheduled for {when}

#### mailchimp.statusScheduledElsewhere

> Scheduled for {when}, not its planned time: see the note above

#### mailchimp.statusScheduledOld

> Scheduled with older words: unschedule it, prepare, then schedule it again

#### mailchimp.statusScheduledLate

> Scheduled for {when} with older words: too late to change, so leave it as it is

#### mailchimp.statusScheduledMissed

> Scheduled with older words, and too late for its new time: see the note above before you unschedule it

#### mailchimp.statusScheduledWrong

> Scheduled, but not for the right people: unschedule it now (see the note above)

#### mailchimp.statusSending

> Sending

#### mailchimp.statusSent

> Sent

#### mailchimp.statusPaused

> Paused

#### mailchimp.statusCanceled

> Cancelled

#### mailchimp.statusArchived

> Archived

#### mailchimp.statusMissing

> Not in Mailchimp yet

#### mailchimp.statusUnknown

> Unknown

### journey

#### journey.heading

> Email 01: “You’re in” (set up by hand)

#### journey.body

> Mailchimp can’t build this email from here. It goes out the moment someone saves a seat, through an automation (a flow) you set up once for each webinar.

#### journey.subject

> Subject: {subject}

#### journey.tag

> Trigger tag: {tag}

#### journey.download

> Download email 01 (HTML file)

#### journey.stepsHeading

> Five steps in Mailchimp

#### journey.keepFlow

> Does this webinar already have its flow? Keep it: replace its email’s HTML and subject line with the ones here, then make sure the flow is on again. People who register while it’s off never get email 01, so have the new HTML ready first. Never make a second flow on the same tag, or people get email 01 twice.

#### journey.stepCreate

> Go to Automations → Flows and create a new flow from scratch. Don’t reuse the last webinar’s flow: leave it paused.

#### journey.stepTrigger

> Choose the starting point “Tag added” and pick the tag {tag}. If it isn’t in the list yet, create it first in Mailchimp under Audience → Tags, spelled exactly like this.

#### journey.stepEmail

> Add one email, sent straight away: paste in the downloaded HTML, use the subject above, leave the preview text empty, and send from Bouncing Forward, info@bouncing-forward.com, with replies to the same address.

#### journey.stepSettings

> In the flow’s settings, let contacts enter only once, and name it “{name}”.

#### journey.stepTurnOn

> Turn the flow on before you publish: it only reacts to tags added while it’s on.

#### journey.flowName

> {id} · 01 · You’re in

#### journey.tagWarning

> The tag includes the start time. If you change the time, set the flow’s tag again. People who registered before the change get none of the later emails.

#### journey.draftNote

> Built from your saved draft. If you change the words, download it again.

#### journey.unsaved

> You have changes that aren’t saved yet. This is still the email from your last save.

#### journey.showHtml

> Show the HTML to copy instead

#### journey.htmlLabel

> Email 01 HTML

#### journey.unavailable

> Email 01 can’t be built from the saved draft:

### newWebinar

#### newWebinar.heading

> 6. Start a new webinar

#### newWebinar.body

> Pick the new date and start time. The words are copied from the last saved draft of {id}; the replay link, offer, promo code, any email times you chose and your own emails start empty. Nothing goes live until you publish it.

#### newWebinar.bodyFirst

> Pick the date and start time. The words are copied from the site’s current webinar. Nothing goes live until you publish it.

#### newWebinar.date

> Date

#### newWebinar.time

> Start time (SAST)

#### newWebinar.zoom

> Zoom link

#### newWebinar.zoomHint

> Leave it empty to keep the Zoom link of {id}, or paste a new joining link. You can change it later in Details.

#### newWebinar.zoomHintFirst

> Leave it empty only if the site already has a Zoom link. You can change it later in Details.

#### newWebinar.submit

> Create the new webinar

#### newWebinar.pending

> Creating…

#### newWebinar.created

> Created {id} as a draft.

#### newWebinar.open

> Open it

#### newWebinar.exists

> There’s already a webinar on that date. Open it from “Your webinars” in section 1.

#### newWebinar.past

> Choose a date and start time that haven’t passed yet.

#### newWebinar.dateFormat

> Choose a date.

#### newWebinar.timeFormat

> Choose a start time, like 08:00.

#### newWebinar.problems

> The new webinar couldn’t be created:

### clear

#### clear.heading

> Clear the previous webinar’s numbers

#### clear.body

> The {visits} and {registrations} recorded in the report for {id} will be permanently deleted.

#### clear.untouched

> Mailchimp, the emails and everyone’s saved seats are not touched.

#### clear.tip

> Want to keep these numbers? Take a screenshot of the report first.

#### clear.confirm

> Yes, delete the numbers for {id}

#### clear.submit

> Delete the numbers

#### clear.pending

> Deleting…

#### clear.done

> The numbers for {id} were cleared.

#### clear.stale

> The numbers changed after this page opened. Reload the page, check them, then try again.

#### clear.failed

> We couldn’t confirm the reset: the database didn’t answer. Reload the page to see the numbers.

#### clear.loadFailed

> We couldn’t load the numbers for {id} just now. Refresh the page in a minute.

#### clear.none

> There’s no earlier webinar with numbers to clear.

### report

#### report.heading

> 7. Report

#### report.body

> Visits and registrations for the live webinar.

#### report.link

> Open the webinar report →

#### report.manageLink

> Manage the webinar →

#### report.noLiveHeading

> No webinar is live right now.

#### report.noLiveBody

> The report shows the live webinar’s numbers, so there’s nothing to show until you publish one in the manager.

### errors

#### errors.signedOut

> Your session has ended. Sign in again on the report page in another tab, then try again here.

#### errors.confirm

> Tick the box to confirm.

#### errors.invalidRequest

> That form couldn’t be read. Reload the page and try again.

#### errors.storeRead

> We couldn’t reach the webinar database just now. Try again in a minute.

#### errors.storeWrite

> The database didn’t answer, so we can’t confirm the change. Copy your changes, then reload the page to check.

#### errors.missing

> That webinar no longer exists. Reload the page.

#### errors.unexpected

> Something went wrong on our side. Reload the page and try again.

#### errors.network

> We couldn’t reach the site. Keep this page open, check your connection and try again. If it keeps happening, copy your changes, then reload the page.

### time

#### time.sast

> {date} · {time} SAST

#### time.ist

> {date} · {time} IST
