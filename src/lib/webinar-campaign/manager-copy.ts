/**
 * W3 Webinar Manager — every string the private manager shows: the
 * /report/webinar page and its preview, the answers of its actions, the
 * seat form's preview note and the "Manage the webinar" link on /report.
 * Mirrored one-for-one from docs/content/page-copy/webinar-manager.md.
 *
 * STATUS: PROPOSED. The owner reviews these words (they are the manager's
 * own UI words, not the webinar's: those are typed into the manager and
 * published by the owner). Change wording in the copy file first, then here.
 *
 * Two levels only (`group.key` → one string), so a mirror test can match
 * every string to its heading in the copy file. Placeholders in braces
 * ({id}, {date}, {time}, …) are filled with fill() from copy.ts.
 *
 * Browser-safe and pure: no imports, no Node APIs, no setting values. The
 * manager's client components import it. The public seat form does NOT: the
 * preview page hands it SEAT_PREVIEW_NOTE as a prop (previewNote), so
 * /conversation's script never carries the manager's words.
 */

/** The seat form's one-line note in the manager's preview. */
export const SEAT_PREVIEW_NOTE = "Preview only: this form can’t send.";

export const MANAGER_COPY = {
  meta: {
    title: "Webinar manager",
    previewTitle: "Webinar preview",
  },
  page: {
    eyebrow: "Webinar manager",
    heading: "Manage the webinar",
    intro:
      "Set up each webinar here: its date and time, links, offer, words and emails. Save your changes, check the preview, then publish. Nothing on the site changes until you publish.",
    modeManager:
      "The site is using this manager: what you publish here is what visitors see.",
    modeClassic:
      "The site is still using its backup settings, so publishing here doesn’t change the site yet. To switch over, set BF_WEBINAR_MANAGER to on in Vercel and redeploy.",
    working: "You’re working on {id}.",
    newTab: "(opens in a new tab)",
    backToReport: "← Back to the report",
    signOut: "Sign out",
  },
  off: {
    heading: "The webinar manager is switched off.",
    body: "It opens once the report’s password, secret and database settings are in place in Vercel.",
  },
  failed: {
    heading: "We couldn’t reach the webinar database just now.",
    body: "Refresh the page in a minute.",
  },
  start: {
    heading: "Get started",
    body: "There’s no webinar here yet. Bring in the current webinar: its date, time, links, offer and words are copied from the site as it is now. Nothing goes live until you publish.",
    zoom: "Zoom link",
    zoomHint:
      "The meeting’s Zoom joining link. Leave it empty only if the site already has one. You can change it later in Details.",
    submit: "Bring in the current webinar",
    pending: "Bringing it in…",
    or: "Or start a different webinar in section 6.",
    done: "Brought in {id} as a draft.",
  },
  status: {
    heading: "1. Status",
    live: "On: {id} is live.",
    off: "Off: the webinar page is switched off. Visitors see “page not found”.",
    classicPublished:
      "Published here: {id}. The site will show it once the manager is switched on.",
    classicNone: "Nothing is published here yet.",
    liveSince: "Published {date} at {time} SAST.",
    publicPage: "Open the webinar page",
    webinars: "Your webinars",
    itemLive: "Live",
    itemPublished: "Published before",
    itemDraft: "Draft, never published",
    itemPrepared: "Mailchimp prepared",
    itemOpen: "Open",
    itemShown: "Shown below",
    switchOffHeading: "Switch the webinar page off",
    switchOffBody:
      "The webinar page, its joining link and its calendar file stop working at once. Emails already scheduled in Mailchimp still go out: unschedule them in section 5 if you need to.",
    switchOffClassic:
      "The site is using its backup settings, so this only changes the manager, not the site.",
    switchOffConfirm: "Yes, switch the webinar page off",
    switchOffSubmit: "Switch the page off",
    switchOffPending: "Switching off…",
    switchedOff:
      "Done: the webinar page is off. Visitors see “page not found” within 30 seconds.",
    switchedOffClassic: "Done: nothing is published in the manager now.",
  },
  details: {
    heading: "2. Details",
    intro: "The facts of {id}. Times are in SAST (South Africa).",
    date: "Date",
    dateHint:
      "The date names this webinar, so it can’t change here. To use another date, start a new webinar in section 6.",
    time: "Start time (SAST)",
    timeHint: "In quarter hours, like 08:00 or 19:15.",
    timeHintPublished:
      "In quarter hours, like 08:00 or 19:15. Don’t change it once people have registered: they would get none of the later emails, and their email 01 gives the old time.",
    timeIst: "That’s {time} IST.",
    timeIstOtherDay: "That’s {time} IST on {date}.",
    timeLocked:
      "Locked at {time} SAST because Mailchimp has been prepared. To move the webinar to another date, start a new one in section 6. Another time on the same day isn’t possible from this page: get help first.",
    duration: "Length (minutes)",
    durationHint: "Between 15 and 480, in steps of 5.",
    zoom: "Zoom link",
    zoomHint:
      "The shared Zoom joining link (it has /j/ in it). Visitors never see it: they get the site’s own joining link.",
    zoomSavedHint:
      "A Zoom link is saved. It isn’t shown here, to keep it private. Leave this box empty to keep it, or paste a new joining link (it has /j/ in it) to replace it. Visitors never see it: they get the site’s own joining link.",
    replay: "Replay link",
    replayHint:
      "YouTube, Vimeo or Zoom. Leave it empty until the recording is ready. Once it’s here: save, publish, then press “Schedule the emails” again. Emails 05, 06 and 07 go out only after that.",
    offerEndsDate: "Offer ends: date",
    offerEndsTime: "Offer ends: time (SAST)",
    offerEndsGmt: "That’s {date}, {time} GMT.",
    offerHint:
      "Leave both empty for no offer. With an offer, it shows on the replay page until this moment, and emails 06 and 07 go out.",
    offerCode: "Promo code (optional)",
    offerCodeHint:
      "Letters, digits and dashes, like BF-Webinar. It needs an offer end, and shows on the replay page and in the standard emails 05 to 07. Create the same code in Stripe: for the Book Package only, ending when the offer ends, and never 100% off.",
    emailTwo: "Email 02 time (optional, SAST)",
    emailTwoHint:
      "Leave it empty to send “See you tomorrow” 24 hours before the start. If you choose a time, pick one on the day before the webinar, in quarter hours.",
    emailFive: "Email 05 time (optional, SAST)",
    emailFiveHint:
      "Leave it empty to send “Your replay is ready” at 09:00 the day after the webinar. If you choose a time, pick one after the webinar ends (and, with an offer, before the offer ends), in quarter hours. Either way, it waits until the replay link is saved.",
    emailSix: "Email 06 time (optional, SAST)",
    emailSixHint:
      "Only with an offer. Leave it empty to send “Your questions, answered” at 09:00 four days after the webinar. If you choose a time, pick one after email 05 and before the offer ends, in quarter hours.",
    emailSeven: "Email 07 time (optional, SAST)",
    emailSevenHint:
      "Only with an offer. Leave it empty to send “One last note” at the last 09:00 before the offer ends. If you choose a time, pick one after email 06 and before the offer ends, in quarter hours.",
  },
  words: {
    heading: "3. Words and emails",
    intro:
      "The words on the webinar page and in the offer, then the emails. Boxes marked “(optional)” can stay empty: that line or section is then left off the page. The counter under a box shows how many characters you’ve used.",
    pageHeading: "The webinar page",
    offerHeading: "The offer",
    offerIntro:
      "Shown on the replay page, and in the standard emails 05 to 07, while the offer is open. The button always goes to the Book Package page.",
    eyebrow: "Small label above the headline (optional)",
    headline: "Headline",
    subheadline: "Subheadline (optional)",
    host: "Host’s name",
    hostLine: "Host line (optional)",
    getHeading: "Heading for “what you’ll get” (optional)",
    getList: "What you’ll get: the points (optional)",
    getItem: "What you’ll get: point {n}",
    coverHeading: "Heading for “what we’ll cover” (optional)",
    coverList: "What we’ll cover: the points (optional)",
    coverItem: "What we’ll cover: point {n}",
    listHint:
      "Fill in up to 6 points. Leave them all empty to leave this section off the page.",
    headingHint: "Leave it empty to use the standard heading: “{heading}”.",
    formHeading: "Form heading",
    submit: "Form button",
    closingHeading: "Closing heading (optional)",
    closingBody: "Closing line (optional)",
    offerTitle: "Offer heading",
    offerBody: "Offer text",
    offerCta: "Offer button",
    counter: "{count}/{max}",
    counterHint: "Up to {max} characters.",
  },
  emails: {
    heading: "The emails",
    intro:
      "Leave an email’s boxes empty to send the standard email, filled in with this webinar’s facts. To send your own, choose its HTML file or paste the HTML. Yours goes out exactly as written, so check its date and times. A new webinar starts with the standard emails again.",
    stateStandard: "Standard email",
    stateSubject: "Standard email, your subject",
    stateOwn: "Your HTML",
    stateUnsaved: "{state}, not saved yet",
    needsFixing: "Needs fixing",
    byHand:
      "You set this email up by hand in Mailchimp: section 5 has the steps and its finished HTML.",
    offerOnly: "This email goes out only while an offer end is set in Details.",
    linksJoinCalendar:
      "Don’t add different links. This email links to {join} (the joining button) and {calendar} (the calendar button).",
    linksJoin:
      "Don’t add different links. This email links to {join} (the joining button).",
    linksReplayOffer:
      "Don’t add different links. This email links to {replay} (the replay button) and {offer} (the offer button).",
    linksOfferReplay:
      "Don’t add different links. This email links to {offer} (the offer button) and {replay} (the replay page).",
    subject: "Subject line (optional)",
    subjectHint: "Leave it empty to use the standard one: “{subject}”.",
    subjectHintPlain: "Leave it empty to use the standard one.",
    file: "Choose an HTML file",
    fileReading: "Reading {name}…",
    fileAdded: "Added {name}. Save the draft to keep it.",
    fileSame: "{name} is the same as the HTML you saved.",
    fileTooBig:
      "{name} is too big ({count} KB). An email can have up to {max} KB.",
    fileNotHtml:
      "{name} isn’t an HTML file, so nothing changed. Choose the file whose name ends in .html.",
    fileEmpty: "{name} is empty, so nothing changed.",
    fileFailed:
      "{name} couldn’t be read. Try again, or paste the HTML instead.",
    html: "Your HTML (optional)",
    htmlHint:
      "Choose the file above, or paste the whole HTML here. Keep the unsubscribe link in it, and host its pictures in Mailchimp.",
    size: "{count} KB of {max} KB",
    foundBefore: "Found before you changed this email. Save again to check it:",
    noteRecording:
      "This email doesn’t say that the session is recorded. If you record it, add a line such as “The session is recorded for the replay.”",
    noteCode:
      "Your promo code {code} isn’t in this email. Add it to the HTML if people should use it.",
    reset: "Use the standard email instead",
    resetDone:
      "Your subject and HTML are cleared. Save the draft to send the standard email.",
  },
  save: {
    heading: "4. Save, preview and publish",
    submit: "Save draft",
    pending: "Saving…",
    unsaved: "You have changes that aren’t saved yet.",
    saved: "Saved. Check the preview, then publish when you’re happy.",
    invalid: "Some details need fixing. Each one is marked in red above.",
    dateFixed:
      "The date names this webinar and can’t change here. To use another date, start a new webinar.",
    timeLocked:
      "The start time is locked because Mailchimp has been prepared. To move the webinar to another date, start a new one. Another time on the same day isn’t possible from this page: get help first.",
    stale:
      "This webinar was saved somewhere else after this page opened (another tab or device). Copy your changes, reload the page, then try again.",
    timeLockedNow:
      "Mailchimp was prepared after this page opened, so the start time is now locked and nothing was saved. Copy your changes, reload the page, then try again without changing the start time.",
  },
  preview: {
    link: "Preview the saved draft",
    hint: "The preview shows what you last saved, so save first.",
    banner: "Preview",
    bannerBody:
      "This is the saved draft of {id}, shown the way the webinar page will look. It isn’t live, and its form can’t send.",
    started:
      "This webinar’s start time has passed, so the live page now says registration has closed. This preview shows the page as it looked while registration was open.",
    formNote: SEAT_PREVIEW_NOTE,
    back: "← Back to the manager",
    none: "There’s no saved webinar to preview yet.",
    pageProblems: "The page can’t be shown, because of these problems:",
    emailsHeading: "The emails",
    emailsIntro:
      "The emails from the same saved draft, the way people will receive them. Tags such as {nameTag} show as they are here: Mailchimp fills them in when it sends. Links in these previews don’t open.",
    emailProblems: "The emails can’t be shown, because of these problems:",
    emailTitle: "Email {id}: {name}",
    subject: "Subject: {subject}",
    previewLine: "Preview line: {preview}",
    audience: "Goes to: {audience}",
    sends: "Sends: {when}",
    sourceStandard: "The standard email, filled in with this webinar’s facts.",
    sourceOwn:
      "Your own HTML, sent exactly as written. Check its dates, times and links.",
    frameTitle: "Email {id}, {name}, as people will see it",
  },
  publish: {
    never: "Not published yet.",
    upToDate: "Published {date} at {time} SAST. Your saved draft matches it.",
    changes: "You have saved changes that aren’t published yet.",
    replacesLive:
      "{live} is live now. Publishing this webinar replaces it at once, including its replay page. So wait until the last emails of {live} have gone out, its offer has ended, and people have had a few days to watch the replay. The report switches to this webinar too: to keep the numbers of {live}, take a screenshot of the report first.",
    flowReminder:
      "Is the flow for email 01 on in Mailchimp (section 5)? People who register while it’s off never get email 01.",
    unsaved:
      "Save your changes first: what goes live is your last saved draft.",
    confirm: "I’ve checked the preview. Publish it as the live webinar.",
    submit: "Publish",
    pending: "Publishing…",
    done: "Published. The site shows it within 30 seconds.",
    doneClassic:
      "Published here. The site will show it once the manager is switched on.",
    emailsChanged:
      "Changed emails: {emails}. If they’re already scheduled in Mailchimp, unschedule them in section 5. Then prepare the emails and schedule them again.",
    emailsTooLate:
      "Too late for the new send time: {emails}. If an email is already scheduled in Mailchimp for another time, leave it there for now, or nobody gets it. First choose a later time in section 2, save and publish again.",
    emailOneChanged:
      "Email 01 changed. In this webinar’s own flow in Mailchimp, replace the email’s HTML and subject line with the ones in section 5, and make sure the flow is on. Don’t make a second flow.",
    emailOneTag:
      "The start time changed, so each new registration now gets the tag {tag}. Set email 01’s flow in Mailchimp to start from that tag, or nobody who registers gets email 01. People who registered while another start time was set get none of the later emails.",
    emailsGone:
      "No longer part of this webinar: {emails}. If they’re scheduled in Mailchimp, unschedule them in section 5, or they’ll still go out.",
    replayAdded:
      "The replay link is in. Press “Schedule the emails” in section 5 again, or {emails} won’t go out.",
    replayRemoved:
      "The replay link is gone, so the replay page has no replay to show. Emails that need it: {emails}. If they’re already scheduled in Mailchimp, unschedule them in section 5 now, or put the link back and publish.",
    checkMailchimp:
      "To be sure, press “Check Mailchimp” in section 5: it names each of emails 02 to 07 that still has older words or another time, or isn’t scheduled yet. It can’t see email 01’s flow: compare that one with section 5 yourself.",
    stale:
      "This draft changed after this page opened. Reload the page, check the preview again, then publish.",
  },
  mailchimp: {
    heading: "5. Mailchimp",
    intro:
      "Emails 02 to 07 are Mailchimp campaigns: prepare them, then schedule them. Email 01 you set up once by hand (below).",
    notAvailable:
      "Mailchimp isn’t used from this copy of the site, because it isn’t the live site. To allow it here, set BF_MANAGER_MAILCHIMP to on in Vercel.",
    classic:
      "The site is still using its backup settings, so prepare and schedule the emails with the operations tool for now.",
    publishFirst:
      "Publish this webinar first: the emails use the published words.",
    publishChanges:
      "Publish your saved changes first, so the emails match the page.",
    notLive: "Only the live webinar’s emails can be prepared or scheduled.",
    prepareFirst: "Prepare the emails first.",
    unsaved:
      "Save and publish your changes first, so the emails match the page.",
    prepare: "Prepare the emails",
    prepareHint:
      "Creates or updates emails 02 to 07 in Mailchimp as unsent drafts, with their subject, sender and words. Nothing is sent or scheduled. After this, the start time is locked.",
    schedule: "Schedule the emails",
    scheduleHint:
      "Schedules each prepared email for its planned time. Emails 05, 06 and 07 wait for the replay link: once you’ve published it, press this again.",
    check: "Check Mailchimp",
    checkHint: "Reads each email’s state in Mailchimp. Changes nothing.",
    unscheduleHeading: "Unschedule emails",
    unscheduleHint:
      "The chosen emails go back to unsent drafts. Nothing is deleted. If you took the offer away after scheduling, choose 06 and 07 here.",
    unschedule: "Unschedule the chosen emails",
    chooseEmails: "Choose at least one email to unschedule.",
    pending: "Working…",
    lockFailed:
      "We couldn’t lock the start time in the database, so nothing was sent to Mailchimp. Try again in a minute.",
    changed:
      "This webinar was saved somewhere else after this page opened (another tab or device), so nothing was sent to Mailchimp. Reload the page, publish if it asks you to, then prepare again.",
    done: "Done. Here’s what happened:",
    refused: "Nothing was changed in Mailchimp. Here’s why:",
    failed:
      "Something went wrong in Mailchimp, so we can’t confirm everything worked. Here’s what happened (check again in a minute):",
    emailsUnavailable: "The emails can’t be built from the published words:",
    tableCaption: "The emails for {id}",
    colEmail: "Email",
    colSubject: "Subject",
    colAudience: "Goes to",
    colSast: "Planned (SAST)",
    colIst: "Planned (IST)",
    colStatus: "In Mailchimp",
    notChecked: "Not checked yet",
    byHand: "Set up by hand",
    straightAway: "Straight away",
    waitsForReplay: "Waits for the replay link",
    audienceJourney: "Each new registration (tag {tag})",
    audienceRegistered: "Everyone registered",
    audienceNonBuyers: "Registered, not yet buyers",
    statusDraft: "Draft, not scheduled",
    statusDraftOld: "Draft with older words: prepare the emails again",
    statusScheduled: "Scheduled",
    statusScheduledAt: "Scheduled for {when}",
    statusScheduledElsewhere:
      "Scheduled for {when}, not its planned time: see the note above",
    statusScheduledOld:
      "Scheduled with older words: unschedule it, prepare, then schedule it again",
    statusScheduledLate:
      "Scheduled for {when} with older words: too late to change, so leave it as it is",
    statusScheduledMissed:
      "Scheduled with older words, and too late for its new time: see the note above before you unschedule it",
    statusScheduledWrong:
      "Scheduled, but not for the right people: unschedule it now (see the note above)",
    statusSending: "Sending",
    statusSent: "Sent",
    statusPaused: "Paused",
    statusCanceled: "Cancelled",
    statusArchived: "Archived",
    statusMissing: "Not in Mailchimp yet",
    statusUnknown: "Unknown",
  },
  journey: {
    heading: "Email 01: “You’re in” (set up by hand)",
    body: "Mailchimp can’t build this email from here. It goes out the moment someone saves a seat, through an automation (a flow) you set up once for each webinar.",
    subject: "Subject: {subject}",
    tag: "Trigger tag: {tag}",
    download: "Download email 01 (HTML file)",
    stepsHeading: "Five steps in Mailchimp",
    keepFlow:
      "Does this webinar already have its flow? Keep it: replace its email’s HTML and subject line with the ones here, then make sure the flow is on again. People who register while it’s off never get email 01, so have the new HTML ready first. Never make a second flow on the same tag, or people get email 01 twice.",
    stepCreate:
      "Go to Automations → Flows and create a new flow from scratch. Don’t reuse the last webinar’s flow: leave it paused.",
    stepTrigger:
      "Choose the starting point “Tag added” and pick the tag {tag}. If it isn’t in the list yet, create it first in Mailchimp under Audience → Tags, spelled exactly like this.",
    stepEmail:
      "Add one email, sent straight away: paste in the downloaded HTML, use the subject above, leave the preview text empty, and send from Bouncing Forward, info@bouncing-forward.com, with replies to the same address.",
    stepSettings:
      "In the flow’s settings, let contacts enter only once, and name it “{name}”.",
    stepTurnOn:
      "Turn the flow on before you publish: it only reacts to tags added while it’s on.",
    flowName: "{id} · 01 · You’re in",
    tagWarning:
      "The tag includes the start time. If you change the time, set the flow’s tag again. People who registered before the change get none of the later emails.",
    draftNote:
      "Built from your saved draft. If you change the words, download it again.",
    unsaved:
      "You have changes that aren’t saved yet. This is still the email from your last save.",
    showHtml: "Show the HTML to copy instead",
    htmlLabel: "Email 01 HTML",
    unavailable: "Email 01 can’t be built from the saved draft:",
  },
  newWebinar: {
    heading: "6. Start a new webinar",
    body: "Pick the new date and start time. The words are copied from the last saved draft of {id}; the replay link, offer, promo code, any email times you chose and your own emails start empty. Nothing goes live until you publish it.",
    bodyFirst:
      "Pick the date and start time. The words are copied from the site’s current webinar. Nothing goes live until you publish it.",
    date: "Date",
    time: "Start time (SAST)",
    zoom: "Zoom link",
    zoomHint:
      "Leave it empty to keep the Zoom link of {id}, or paste a new joining link. You can change it later in Details.",
    zoomHintFirst:
      "Leave it empty only if the site already has a Zoom link. You can change it later in Details.",
    submit: "Create the new webinar",
    pending: "Creating…",
    created: "Created {id} as a draft.",
    open: "Open it",
    exists:
      "There’s already a webinar on that date. Open it from “Your webinars” in section 1.",
    past: "Choose a date and start time that haven’t passed yet.",
    dateFormat: "Choose a date.",
    timeFormat: "Choose a start time, like 08:00.",
    problems: "The new webinar couldn’t be created:",
  },
  clear: {
    heading: "Clear the previous webinar’s numbers",
    body: "The {visits} and {registrations} recorded in the report for {id} will be permanently deleted.",
    untouched:
      "Mailchimp, the emails and everyone’s saved seats are not touched.",
    tip: "Want to keep these numbers? Take a screenshot of the report first.",
    confirm: "Yes, delete the numbers for {id}",
    submit: "Delete the numbers",
    pending: "Deleting…",
    done: "The numbers for {id} were cleared.",
    stale:
      "The numbers changed after this page opened. Reload the page, check them, then try again.",
    failed:
      "We couldn’t confirm the reset: the database didn’t answer. Reload the page to see the numbers.",
    loadFailed:
      "We couldn’t load the numbers for {id} just now. Refresh the page in a minute.",
    none: "There’s no earlier webinar with numbers to clear.",
  },
  report: {
    heading: "7. Report",
    body: "Visits and registrations for the live webinar.",
    link: "Open the webinar report →",
    manageLink: "Manage the webinar →",
    noLiveHeading: "No webinar is live right now.",
    noLiveBody:
      "The report shows the live webinar’s numbers, so there’s nothing to show until you publish one in the manager.",
  },
  errors: {
    signedOut:
      "Your session has ended. Sign in again on the report page in another tab, then try again here.",
    confirm: "Tick the box to confirm.",
    invalidRequest:
      "That form couldn’t be read. Reload the page and try again.",
    storeRead:
      "We couldn’t reach the webinar database just now. Try again in a minute.",
    storeWrite:
      "The database didn’t answer, so we can’t confirm the change. Copy your changes, then reload the page to check.",
    missing: "That webinar no longer exists. Reload the page.",
    unexpected:
      "Something went wrong on our side. Reload the page and try again.",
    network:
      "We couldn’t reach the site. Keep this page open, check your connection and try again. If it keeps happening, copy your changes, then reload the page.",
  },
  time: {
    sast: "{date} · {time} SAST",
    ist: "{date} · {time} IST",
  },
} as const;
