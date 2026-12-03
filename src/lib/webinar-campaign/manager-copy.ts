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
      "Set up each webinar here: its date and time, links, offer and words. Save your changes, check the preview, then publish. Nothing on the site changes until you publish.",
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
    timeIst: "That’s {time} IST.",
    timeIstNextDay: "That’s {time} IST, the next day.",
    timeLocked:
      "Locked at {time} SAST because Mailchimp has been prepared. To move the webinar, start a new one in section 6.",
    duration: "Length (minutes)",
    durationHint: "Between 15 and 480, in steps of 5.",
    zoom: "Zoom link",
    zoomHint:
      "The shared Zoom joining link (it has /j/ in it). Visitors never see it: they get the site’s own joining link.",
    zoomSavedHint:
      "A Zoom link is saved. It isn’t shown here, to keep it private. Leave this box empty to keep it, or paste a new joining link (it has /j/ in it) to replace it. Visitors never see it: they get the site’s own joining link.",
    replay: "Replay link",
    replayHint:
      "YouTube, Vimeo or Zoom. Leave it empty until the recording is ready; email 05 waits for it.",
    offerEndsDate: "Offer ends: date",
    offerEndsTime: "Offer ends: time (SAST)",
    offerHint:
      "Leave both empty for no offer. With an offer, it shows on the replay page until this moment, and emails 06 and 07 go out.",
    offerCode: "Promo code (optional)",
    offerCodeHint:
      "3 to 30 letters or digits, shown with the offer. It needs an offer end.",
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
      "Only with an offer. Leave it empty to send “One last note” at 09:00 on the offer’s last day. If you choose a time, pick one after email 06 and before the offer ends, in quarter hours.",
  },
  words: {
    heading: "3. Words",
    intro:
      "Every word on the webinar page and in the offer. The counter under each box shows how many characters you’ve used.",
    pageHeading: "The webinar page",
    offerHeading: "The offer",
    offerIntro:
      "Shown on the replay page and in emails 05 to 07 while the offer is open. The button always goes to the Book Package page.",
    eyebrow: "Small label above the headline",
    headline: "Headline",
    subheadline: "Subheadline",
    host: "Host’s name",
    hostLine: "Host line",
    getHeading: "Heading for “what you’ll get”",
    getList: "What you’ll get: the points",
    getItem: "What you’ll get: point {n}",
    coverHeading: "Heading for “what we’ll cover”",
    coverList: "What we’ll cover: the points",
    coverItem: "What we’ll cover: point {n}",
    listHint: "Fill in 1 to 6 points. Leave the rest empty.",
    formHeading: "Form heading",
    formHelper: "Line under the form heading",
    submit: "Form button",
    closingHeading: "Closing heading",
    closingBody: "Closing line",
    offerTitle: "Offer heading",
    offerBody: "Offer text",
    offerCta: "Offer button",
    counter: "{count}/{max}",
    counterHint: "Up to {max} characters.",
  },
  save: {
    heading: "4. Save, preview and publish",
    submit: "Save draft",
    pending: "Saving…",
    saved: "Saved. Check the preview, then publish when you’re happy.",
    invalid: "Some details need fixing. Each one is marked below.",
    dateFixed:
      "The date names this webinar and can’t change here. To use another date, start a new webinar.",
    timeLocked:
      "The start time is locked because Mailchimp has been prepared. To move the webinar, start a new one.",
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
      "Built from the same saved draft, the way people will receive them. Links in these previews don’t open.",
    emailProblems: "The emails can’t be shown, because of these problems:",
    emailTitle: "Email {id}: {name}",
    subject: "Subject: {subject}",
    previewLine: "Preview line: {preview}",
    audience: "Goes to: {audience}",
    sends: "Sends: {when}",
    frameTitle: "Email {id}, {name}, as people will see it",
  },
  publish: {
    never: "Not published yet.",
    upToDate: "Published {date} at {time} SAST. Your saved draft matches it.",
    changes: "You have saved changes that aren’t published yet.",
    replacesLive:
      "{live} is live now. Publishing this webinar replaces it at once, including its replay page, so wait until the last emails of {live} have gone out.",
    confirm: "I’ve checked the preview. Publish it as the live webinar.",
    submit: "Publish",
    pending: "Publishing…",
    done: "Published. The site shows it within 30 seconds.",
    doneClassic:
      "Published here. The site will show it once the manager is switched on.",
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
    prepare: "Prepare the emails",
    prepareHint:
      "Creates or updates emails 02 to 07 in Mailchimp as unsent drafts, with their subject, sender and words. Nothing is sent or scheduled. After this, the start time is locked.",
    schedule: "Schedule the emails",
    scheduleHint:
      "Schedules each prepared email for its planned time. Email 05 waits until the replay link is saved.",
    check: "Check Mailchimp",
    checkHint: "Reads each email’s state in Mailchimp. Changes nothing.",
    unscheduleHeading: "Unschedule emails",
    unscheduleHint:
      "The chosen emails go back to unsent drafts. Nothing is deleted.",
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
    stepCreate:
      "Go to Automations → Flows and create a new flow from scratch. Don’t reuse the last webinar’s flow: leave it paused.",
    stepTrigger:
      "Choose the starting point “Tag added” and pick the tag {tag}.",
    stepEmail:
      "Add one email, sent straight away: paste in the downloaded HTML, use the subject above, leave the preview text empty, and send from Bouncing Forward, info@bouncing-forward.com, with replies to the same address.",
    stepSettings:
      "In the flow’s settings, let contacts enter only once, and name it “{name}”.",
    stepTurnOn:
      "Turn the flow on before you publish: it only reacts to tags added while it’s on.",
    flowName: "{id} · 01 · You’re in",
    tagWarning:
      "The tag includes the start time. If you change the time, set the flow’s tag again.",
    draftNote:
      "Built from your saved draft. If you change the words, download it again.",
    showHtml: "Show the HTML to copy instead",
    htmlLabel: "Email 01 HTML",
    unavailable: "Email 01 can’t be built from the saved draft:",
  },
  newWebinar: {
    heading: "6. Start a new webinar",
    body: "Pick the new date and start time. The words are copied from {id}; the replay link, offer, promo code and any email times you chose start empty. Nothing goes live until you publish it.",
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
      "Your session has ended. Sign in again on the report page, then come back.",
    confirm: "Tick the box to confirm.",
    invalidRequest:
      "That form couldn’t be read. Reload the page and try again.",
    storeRead:
      "We couldn’t reach the webinar database just now. Try again in a minute.",
    storeWrite:
      "The database didn’t answer, so we can’t confirm the change. Reload the page to check.",
    missing: "That webinar no longer exists. Reload the page.",
    unexpected:
      "Something went wrong on our side. Reload the page and try again.",
    network:
      "We couldn’t reach the site. Check your connection, reload the page and try again.",
  },
  time: {
    sast: "{date} · {time} SAST",
    ist: "{date} · {time} IST",
  },
} as const;
