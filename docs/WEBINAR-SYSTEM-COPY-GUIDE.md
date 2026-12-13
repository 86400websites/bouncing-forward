# Copy the webinar system to another website

This guide takes the whole webinar system of Bouncing Forward to another of your
websites, from the sign-up page to the last email. You do it once for each
website. After that, you run every webinar there from one private page.

You don't write any code. Claude Code does that part (B and C). You settle the
details, set up the accounts and try it out.

| Part                                   | Who         | Time                                                                |
| -------------------------------------- | ----------- | ------------------------------------------------------------------- |
| A. Settle the website's details        | You         | 30 minutes                                                          |
| B and C. Copy the code and make it fit | Claude Code | 1 to 2 hours, mostly without you                                    |
| D. Set up the accounts                 | You         | 1 to 2 hours                                                        |
| E. A trial webinar with yourself       | You         | Two days: an hour or two on the first, then a few minutes at a time |
| F. Every webinar                       | You         | About an hour each time, plus writing the new emails                |

Parts G, H and I are for later: the rules that prevent damage, what to do when
something is wrong, and how to bring improvements to every copy.

Nothing shows on the website before you publish a webinar. Until then, visitors
who open the webinar's address see "page not found".

The examples belong to an invented website, Quiet Hour.

## What the website gets

| Address                      | What it is                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/conversation`              | The webinar page with its sign-up form (first name and email address)                                                                                                      |
| `/conversation/join`         | The joining link: the same for every webinar, and in emails 01 to 04. It opens the current Zoom meeting, and from two hours after the planned end it opens the replay page |
| `/conversation/calendar.ics` | The calendar file                                                                                                                                                          |
| `/conversation/replay`       | The replay, with the offer until it ends                                                                                                                                   |
| `/report`                    | Private, behind a password: how many people came from each platform, and how many registered                                                                               |
| `/report/webinar`            | Private, behind the same password: the Webinar Manager, where you run everything                                                                                           |

And seven emails, sent by Mailchimp:

| Email                       | When it goes out                                         | To whom                       |
| --------------------------- | -------------------------------------------------------- | ----------------------------- |
| 01 You're in                | The moment someone registers                             | That person                   |
| 02 See you tomorrow         | 24 hours before the start                                | Everyone registered           |
| 03 We start in one hour     | 1 hour before the start                                  | Everyone registered           |
| 04 We're live — join now    | At the start                                             | Everyone registered           |
| 05 Your replay is ready     | 09:00 the day after, once the replay link is in          | Everyone registered           |
| 06 Your questions, answered | 09:00 four days after. Only with an offer                | Registered, hasn't bought yet |
| 07 One last note            | The last 09:00 before the offer ends. Only with an offer | Registered, hasn't bought yet |

Each email has a standard version that fills itself in. For any of them you can
add your own HTML instead, separately for every webinar.

## Is the website suitable?

The system runs inside a website made with Next.js (version 15 or later, with an
`app` folder), React 19, TypeScript and Tailwind CSS 4, on Vercel. Claude Code
checks this first in part B.

For any other website (WordPress, Wix, Webflow, Shopify), have Claude Code make a
small separate Next.js website on a subdomain, such as `webinar.example.com`, and
put the system there. Your main website then only links to it.

## What each website needs of its own

| Account      | Of its own?                                                                                                         | What it costs                                                                                                                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Supabase     | **Yes, its own project.** Two webinar systems in one project would mix                                              | The free plan is enough for [2 active projects](https://supabase.com/pricing) in all, those of your other websites included. For more you need a paid plan. The free plan also [pauses a project with little activity in a week](https://supabase.com/docs/guides/platform/free-project-pausing) |
| Mailchimp    | **Yes, its own audience.** In one audience, the people of two websites would mix                                    | A paid plan: the free one can't schedule emails or run the flow for email 01. Essentials allows 3 audiences, Standard 5 ([plans](https://mailchimp.com/help/about-mailchimp-pricing-plans/)). Someone in two audiences counts twice towards your contacts                                        |
| Upstash      | No. One database can serve all your websites: each keeps its counts under its name                                  | The free plan is enough                                                                                                                                                                                                                                                                          |
| Zoom         | No                                                                                                                  | On the free plan a meeting ends after 40 minutes, and the recording is saved on the host's computer                                                                                                                                                                                              |
| YouTube      | No                                                                                                                  | Free. Make a channel and [confirm your phone number](https://support.google.com/youtube/answer/71673) before your first webinar: without that, a video can't be longer than 15 minutes                                                                                                           |
| Vercel       | The website's own project, as it is                                                                                 | Nothing extra                                                                                                                                                                                                                                                                                    |
| The checkout | Only if you make an offer. It can be anything that can add a tag to a Mailchimp contact, or you add the tag by hand | Nothing extra                                                                                                                                                                                                                                                                                    |

## A. Settle the website's details (you)

Write these down. You paste them into the message in part B.

| Detail           | What it is                                                                                                                                                                                                                                                                               | Example                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Name             | The website's name: in page titles, in the emails, and as their sender                                                                                                                                                                                                                   | Quiet Hour                                            |
| Tagline          | The short line at the top of every standard email                                                                                                                                                                                                                                        | One hour for what matters.                            |
| Live address     | Exactly as the browser shows it once the page has opened, with or without `www`. It must be at a domain of your own: the emails refuse a `vercel.app` address                                                                                                                            | `https://www.quiet-hour.example`                      |
| Other addresses  | Every other address the website answers at, Vercel's own one too                                                                                                                                                                                                                         | `quiet-hour.example`, `quiet-hour.vercel.app`         |
| Sender           | The address the emails come from, at a domain of your own (not Gmail or Outlook). Replies go there as well, so you must be able to open its mailbox                                                                                                                                      | `hello@quiet-hour.example`                            |
| Logo             | Upload it in Mailchimp (Content studio), open the menu beside **View Details** and copy its URL. The emails show it 216 pixels wide, so use a picture of at least 432                                                                                                                    | `https://mcusercontent.com/…/logo.png`                |
| Email colours    | Optional, five codes: dark (headings, buttons), accent (the line at the top), link, soft background, soft border. Dark, and links, must be easy to read on white. Left out, the emails keep Bouncing Forward's blues                                                                     | `#1f2933`, `#d97706`, `#b45309`, `#fffbeb`, `#fde68a` |
| Offer page       | The page the offer button opens. It must be on this website: if you sell somewhere else, make a page here that forwards to it. Any name but `/join`, which the emails keep for the joining link. No offer? Name any page, such as `/about`: people only see it when you set an offer end | `/course`                                             |
| Offer name       | What you sell there. No offer? The name of that page, such as About us                                                                                                                                                                                                                   | Evening Course                                        |
| Buyer tag        | The Mailchimp tag that buyers get, so that they don't receive emails 06 and 07. Small letters, digits and dashes; it can't start with "webinar". No offer? Write `customer`                                                                                                              | `customer`                                            |
| Host             | Who usually hosts. You can change it for each webinar                                                                                                                                                                                                                                    | Jane Example                                          |
| Time zone        | The zone you plan in and people read: its full name, and the short name people see                                                                                                                                                                                                       | `Asia/Qatar`, "Doha time"                             |
| Second time zone | Shown beside the first one in your private pages only, to help you. The zone you live in is a good choice                                                                                                                                                                                | `Asia/Kolkata`, "India time"                          |
| Newsletter       | Yes or no. With yes, the form says "You’ll also receive our occasional newsletter. Unsubscribe anytime.", and you send it to them too (D3). With no, it says "We’ll email you about this webinar. Unsubscribe anytime."                                                                  | yes                                                   |

## B. Copy the code (Claude Code)

**You:** open the other website's folder in Claude Code and paste this message,
with your details filled in.

```text
Copy the webinar system of Bouncing Forward into this website.

1. Clone https://github.com/86400websites/bouncing-forward (branch main) into a
   new folder OUTSIDE this project. Read docs/WEBINAR-SYSTEM-COPY-GUIDE.md there
   first, then do its parts B and C. The other parts are mine.
2. Work on a new branch from an up-to-date main.
3. This website's details:
   Name:
   Tagline:
   Live address:
   Other addresses:
   Sender:
   Logo:
   Email colours (dark, accent, link, soft background, soft border):
   Offer page and offer name:
   Buyer tag:
   Host:
   Time zone and its short name:
   Second time zone and its short name:
   Newsletter (yes or no):
   Ask me for anything that is missing. Don't invent anything.
4. Besides the files the tool copies, you may change only: docs/webinar-site.json,
   package.json and its lock file, tsconfig.json, the CSS file with the theme
   colours, the privacy page and, where part C says so, the middleware, the
   security headers, the ignore lists of the linter and the formatter, and a
   layout for /conversation and /report. If anything else seems to need a
   change, stop and ask me.
5. Never open or print an .env file or a secret. Don't touch Supabase, Upstash,
   Mailchimp, Zoom, Vercel or the checkout: I do that in part D.
6. Commit: YES. Push: YES, this branch only. Open a pull request. Don't merge it.
7. At the end, tell me in plain words what you did, what the checks said and what
   I have to decide.
```

(If Bouncing Forward's repository is private by then, Claude Code needs your
GitHub login on this computer to clone it.)

The rest of parts B and C is written for Claude Code. With `app/` outside `src/`,
read every path in them without `src/`.

1. **Look first.** The website needs Next.js 15 or later with `app/` or
   `src/app/`, React 19, TypeScript and Tailwind CSS 4. `/conversation`,
   `/api/conversation` and `/report` must be free, and so must
   `src/lib/webinar-campaign` and `src/components/webinar`. If something doesn't
   fit, stop and tell the owner.
2. **Write the settings file.** In the clone,
   `node scripts/copy-webinar-system.mjs --example` prints an example. Write the
   website's own values to `docs/webinar-site.json` in the website, as plain
   UTF-8. `emailColours` may be left out; `newsletter` is `true` or `false`. An
   apostrophe is written as ’, and quotation marks are left out. The file holds
   no secret.
3. **Ask the tool what would happen:**
   `node scripts/copy-webinar-system.mjs --to <the website's folder> --check`.
   It writes nothing, names every setting that isn't right, and lists what the
   website still needs.
4. **Copy:** the same command without `--check`. It never overwrites a file that
   says something else.
5. **Commit the copied files and `docs/webinar-site.json` by themselves** before any
   other change, and name Bouncing Forward's commit in the message ("Add the webinar
   system, copied from bouncing-forward 1a2b3c4"). Later updates compare with this one.

**Never edit a copied file.** A change that every website should have is made in
Bouncing Forward first and copied again (part I).

## C. Make it fit the website (Claude Code)

1. **Packages:** add `clsx`, `tailwind-merge`, `lucide-react` and `framer-motion`
   with the website's own package manager, in the versions Bouncing Forward's
   `package.json` names. (`prettier` is needed only by
   `scripts/generate-email-templates.mjs`, when a standard email changes.)
2. **The path `@/*`** in `tsconfig.json` must lead to `./src/*`, or to `./*` when
   the website keeps `app/` outside `src/`.
3. **Colours.** The pages use fifteen colour names. Define the ones the website
   doesn't have yet, with its own colours, as `--color-<name>` in the `@theme`
   block of its CSS:

   | Name                                                   | Where it shows                                                                                                                                                                                          |
   | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `background`, `foreground`                             | The page and its text                                                                                                                                                                                   |
   | `card`                                                 | The boxes on the page, the form's too                                                                                                                                                                   |
   | `primary`, `primary-foreground`, `brand-primary-hover` | The main buttons, and the band near the end of the webinar page; the text on them; a main button under the pointer. `primary` is also the text and the edge of the other buttons, on `card` and `muted` |
   | `muted`, `muted-foreground`                            | Quiet backgrounds; small text on `background`, `card` and `muted`                                                                                                                                       |
   | `border`, `input`, `ring`                              | Lines; the edges of the form's boxes; the outline around whatever the keyboard has reached                                                                                                              |
   | `brand-accent`, `brand-accent-text`                    | Ticks and icons; coloured text on `background`, `card` and `muted`                                                                                                                                      |
   | `destructive`, `destructive-foreground`                | Error messages and the buttons that delete or switch off; the text on those buttons                                                                                                                     |

   Text needs a contrast of at least 4.5 to 1 on its background, also in dark mode
   if the website has one. If headings have a font of their own, set
   `--font-display` to it; without it they use the page's font.

4. **The frame around the pages.** They use the website's own header and footer.
   If the website's layout has no `<main>`, add `conversation/layout.tsx` and
   `report/layout.tsx` beside the copied pages, each with a `<main>` around its
   children.
5. **Nothing in the way.** `/conversation`, `/api/conversation` and `/report` must
   answer without a login, a language in the address or a redirect. Check the
   middleware (`proxy.ts` from Next.js 16 on). `/report` has its own password.
6. **Security headers.** If the website sends a Content-Security-Policy, it must
   allow pictures from `mcusercontent.com`, Google Fonts (`fonts.googleapis.com`
   for styles, `fonts.gstatic.com` for fonts), frames from the website itself and, on
   `/report/webinar/preview`, inline styles (`'unsafe-inline'` in `style-src`, without
   a nonce or hash beside it): the manager's preview shows the emails that way.
7. **Hidden on purpose.** The pages tell search engines to stay away. Don't add
   them to the menu, the sitemap or `robots.txt`.
8. **Ignore lists.** Put the copied paths on the linter's and the formatter's
   ignore lists, so that the website's own rules never change a copied file:

   ```text
   src/app/conversation
   src/app/api/conversation
   src/app/report
   src/lib/webinar-campaign
   src/components/webinar
   docs/content/webinar-emails
   docs/WEBINAR-SYSTEM-COPY-GUIDE.md
   scripts/generate-email-templates.mjs
   supabase/sql/003_webinar_report.up.sql
   supabase/sql/003_webinar_report.down.sql
   supabase/sql/004_webinar_manager.up.sql
   supabase/sql/004_webinar_manager.down.sql
   ```

9. **Privacy page.** Add what the system does, in the page's own style. No privacy
   page yet? Make a small one at `/privacy`, and say in the pull request that it is new
   and needs a link, for example in the footer. This text is a model; leave out what
   doesn't apply here (the newsletter, the offer, the recording):

   > **Free webinars.** When you save a seat for one of our free webinars, we use
   > your first name and email address to send your joining link, reminders, the
   > replay, and up to three emails about an offer for attendees. You’ll also
   > receive our occasional newsletter. Every email lets you unsubscribe. The
   > session is recorded for the replay.
   >
   > **How people find our webinars.** When you open a webinar page, we count the
   > visit and note which platform the link came from, such as LinkedIn or our
   > newsletter. If you save a seat, we record that too, under a scrambled code
   > instead of your email address, so we can see which platforms people register
   > from. These counts never include your name, email address, IP address or
   > device details.
   >
   > **Who we share it with.** Mailchimp sends our webinar emails. Supabase stores
   > our webinar counts. Upstash briefly keeps scrambled counts that protect our
   > forms from abuse; they are deleted within an hour. Zoom runs our live
   > webinars: when you join, you leave our site and Zoom’s own privacy policy
   > applies. Vercel hosts the website.
   >
   > **How long we keep it.** Webinar sign-ups: until you unsubscribe. Webinar
   > visit counts: until we clear them before a new webinar.

   Put this text in the pull request and say that it waits for the owner's
   approval.

10. **Check:** types, lint and build. Then start the built website without any of
    the settings from part D: `/conversation` says "page not found", `/report` says
    "The report is switched off." and `/report/webinar` says "The webinar manager
    is switched off." The website's own pages must work as before.
11. **Look at the webinar page in the website's colours.** It needs no account for
    this, only a change you throw away afterwards. In
    `src/lib/webinar-campaign/event.ts`, set `approved` to `true`, the date in `id`
    to a day next month, and add a few words to the two empty lists, to
    `closingHeading` and to `closingBody`. Start the development server with these four
    set for that one command (the same date, 08:00, with the time zone's own offset):
    `BF_WEBINAR_STARTS_AT=2027-03-10T08:00:00+03:00`,
    `BF_WEBINAR_OFFER_ENDS_AT=2027-03-15T20:00:00+03:00`,
    `BF_WEBINAR_ZOOM_URL=https://us06web.zoom.us/j/1234567890` and
    `BF_WEBINAR_REPLAY_URL=https://youtu.be/abcdefghijk` (the offer shows only once
    there is a replay link). Look at `/conversation` and `/conversation/replay`, 360,
    768 and 1440 pixels wide, and put `event.ts` back with git.
12. **Open the pull request:** what was copied and from which commit, what else
    changed, what the checks said, and the privacy text for approval.

**You:** read the privacy text. Ask a new Claude Code conversation to review the pull
request, and have what it finds fixed. Then merge it on GitHub (**Merge pull request**).

## D. Set up the accounts (you, once)

Keep a private note open for the values that go into Vercel in D6, and delete it
afterwards. Never paste one into a chat, an email or a document.

### D1. Supabase

1. Create a project for this website at [supabase.com](https://supabase.com/dashboard).
   If the website already has one of its own, use that.
2. Open **SQL Editor**, paste the whole file
   `supabase/sql/003_webinar_report.up.sql` (open it in the website's repository on
   GitHub and press the copy button above it) and press **Run**. Then the same with
   `004_webinar_manager.up.sql`. Each file once, in this order. If Supabase warns that
   the query can delete something, run it: the file only describes how to clear a
   webinar's numbers when you ask for it.
3. **Never run the two files whose names end in `.down.sql`.** They delete every
   webinar.
4. Check the result. Paste this and run it; it changes nothing:

   ```sql
   select
     (select count(*) from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relrowsecurity
         and c.relname in ('webinar_report_visits', 'webinar_report_people',
                           'webinar_manager_events', 'webinar_manager_current')) as tables_closed,
     (select count(*) from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.proname like 'webinar\_%') as functions_there,
     (select count(*) from pg_proc p, (values ('anon'), ('authenticated')) as r (who)
       where p.pronamespace = 'public'::regnamespace and p.proname like 'webinar\_%'
         and has_function_privilege(r.who::name, p.oid, 'EXECUTE'))
     + (select count(*) from pg_class c, (values ('anon'), ('authenticated')) as r (who),
           (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as w (what)
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'webinar\_%'
         and has_table_privilege(r.who::name, c.oid, w.what)) as open_to_visitors,
     (select count(*) from public.webinar_manager_current) as switch_rows;
   ```

   It must answer **4, 13, 0, 1**. The 0 matters most: visitors can't reach any of
   it. With any other answer, stop and ask Claude.

5. Note two values: the **project URL** (press **Connect** at the top; it looks like
   `https://abcdefghijklmnopqrst.supabase.co`) and a **secret key**
   ([Settings → API Keys](https://supabase.com/docs/guides/getting-started/api-keys);
   it starts with `sb_secret_`).

### D2. Upstash

Do your other websites already use Upstash for their webinars? Then use the same
two values (in the Upstash console, open that database → **Connect** → **REST**) and go
on to D3.

Otherwise, in the [Upstash console](https://console.upstash.com): **Redis** →
**+ Create Database** → a name, the region nearest the website's Vercel functions
(Vercel → the project → Settings → Functions shows it), the free plan
([steps](https://upstash.com/docs/redis/overall/getstarted)). Open the database's
**Connect** section, tab **REST**, and note the `HTTPS` address and the token. Leave the
"Read-Only Token" switch off.

### D3. Mailchimp

1. **The audience.** The website's own one: Audience → More options → Audience
   settings → Manage audiences → **Create audience**
   ([help](https://mailchimp.com/help/create-audience/)).
2. **The first name's stand-in.** Audience → More options → Audience fields and merge
   tags → the three dots beside `FNAME` → Edit → default merge tag value `friend` →
   Save ([help](https://mailchimp.com/help/set-default-merge-values/)). An email of
   your own that greets people by name then says "Hi friend" to someone without one.
3. **The sender's domain.** Profile icon → Account & billing → Domains → Add & Verify
   Domain, then **Start authentication**
   ([help](https://mailchimp.com/help/set-up-email-domain-authentication/)). Mailchimp
   shows you what to add where you bought the domain. It can take up to two days, so do
   this first, and start the trial (part E) only when Mailchimp shows the domain as
   authenticated.
4. **The tags.** Audience → Tags → **Create new tag**
   ([help](https://mailchimp.com/help/create-add-remove-tags/)). Make
   `webinar`, spelled exactly like this, and your buyer tag. The manager never makes
   these two: **Prepare** stops while one of them is missing.
5. **Who gets your other emails.** People who register get the tag `webinar`, unless they
   were subscribed to this audience already: they asked for the webinar, not for
   everything. So from now on:
   - Send your other emails to a segment without them, **"Everyone except webinar-only
     people"** (Audience → Segments → Create segment;
     [help](https://mailchimp.com/help/create-and-send-to-a-segment/)). It matches **any**
     of these: contact is not tagged `webinar`; contact is tagged with a tag your website
     gives to people who asked for your emails (one line for each such tag). Having bought
     something is not asking for your emails, so the buyer tag isn't one of them.
   - Does your form promise the newsletter (part A)? Then send the newsletter, and nothing
     else, to the whole audience.
   - Does an automation of yours write to every new contact, such as a welcome email? Let
     it skip people with the tag `webinar`.
6. **Note two values.** The **audience ID**: Audience → More options → Audience settings
   → "Audience ID" ([help](https://mailchimp.com/help/find-audience-id/)). An **API
   key**: profile icon → Profile → Extras → API keys → **Create A Key**
   ([help](https://mailchimp.com/help/about-api-keys/)). A new key stops working after
   one year: put the date in your calendar, make a new one in time and replace it in
   Vercel, or sign-ups stop.

### D4. Zoom

The joining link takes anyone who has it into the meeting, so set this once in the Zoom
web portal (Settings → Meeting):

- Screen sharing: host only. Participants are muted when they join and can't unmute or
  rename themselves.
- Chat: with the host or with everyone, never privately between participants.
- The waiting room off for a small audience. For a large one keep it on, with someone who
  lets people in.
- Recording: the active speaker only, without saving the chat or a transcript. On the
  free plan, press Record → Record on this computer, in Speaker view.

For trouble during the session: **Host tools → Suspend participant activities** stops
everyone's video, sound and sharing at once.

### D5. The offer (only if you make one)

1. **The offer page** from part A is live and sells the product.
2. **The promo code**, if you use one, exists in your checkout: spelled the same, for this
   product only, ending when the offer ends, never 100% off. The checkout must accept
   promotion codes (in Stripe, `allow_promotion_codes`).
3. **Buyers get the buyer tag** in this website's Mailchimp audience, best by itself
   through your checkout. If yours can't do that, part F shows how to do it by hand. A
   buyer without the tag still gets emails 06 and 07.

### D6. Vercel

Merge the pull request from part C first. Then open the website's project →
**Environment Variables** and add these, each for **Production** only. A preview of the
website must never reach your real audience.

| Name                       | Value                                                                                             | Type   |
| -------------------------- | ------------------------------------------------------------------------------------------------- | ------ |
| `NEXT_PUBLIC_SUPABASE_URL` | The project URL from D1, without a slash at the end                                               | Config |
| `SUPABASE_SECRET_KEY`      | The secret key from D1                                                                            | Secret |
| `UPSTASH_REDIS_REST_URL`   | The `HTTPS` address from D2                                                                       | Config |
| `UPSTASH_REDIS_REST_TOKEN` | The token from D2                                                                                 | Secret |
| `MAILCHIMP_AUDIENCE_ID`    | The audience ID from D3                                                                           | Config |
| `MAILCHIMP_API_KEY`        | The API key from D3, with its ending (such as `-us6`)                                             | Secret |
| `BF_REPORT_PASSWORD`       | The password for your private pages: at least 12 characters, such as four or five unrelated words | Secret |
| `BF_REPORT_SECRET`         | A long random text that nobody ever types. How to make it is under this table                     | Secret |
| `BF_REPORT_COLLECT`        | `on` (counts visits and registrations)                                                            | Config |
| `BF_WEBINAR_MANAGER`       | `on`                                                                                              | Config |

For `BF_REPORT_SECRET`, let your password manager make a password of 60 letters and
digits. No password manager? Open **PowerShell** (Windows) or **Terminal** (Mac) yourself,
not through Claude Code. Paste this line, press Enter and copy the line it prints (the
computer needs Node.js for it):

```text
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

- The names start with `BF_` on every website. Use them exactly as they are.
- If the website already has one of these names for something else, stop and ask Claude. If
  it already uses `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` for a project of its
  own, keep them and run D1 in that project.
- If it has a setting `NEXT_PUBLIC_SITE_URL`, that must be the live address from part A.
- Not on Vercel? Then add `BF_MANAGER_MAILCHIMP` = `on` as well, on the live website only.

Then redeploy, because a setting works only from the next deployment on: **Deployments** →
the three dots beside the current production deployment → **Redeploy**
([help](https://vercel.com/docs/deployments/managing-deployments)).

### D7. A first look

1. `/conversation` says "page not found". That is right: no webinar is published.
2. `/report` asks for your password and then says "No webinar is live right now."
3. **Manage the webinar →** opens the Webinar Manager, with "Get started". Bookmark it.

If it says "switched off" or "We couldn't reach the webinar database", part H has the
reasons.

## E. A trial webinar with yourself (you, once)

Two days: an hour or two on the first, then a few minutes at a time. It proves every link
and every email before anyone else sees them. Tell nobody about it.

Say it is Tuesday, 15:00. (All times here and in the manager are in the website's own time
zone.) These times let every email go out by Wednesday evening:

| What                         | When            |
| ---------------------------- | --------------- |
| The webinar, 15 minutes long | Wednesday 17:00 |
| Email 02 (by itself)         | Tuesday 17:00   |
| Email 03 (by itself)         | Wednesday 16:00 |
| Email 04 (by itself)         | Wednesday 17:00 |
| Email 05: your own time      | Wednesday 18:30 |
| Email 06: your own time      | Wednesday 19:30 |
| Email 07: your own time      | Wednesday 20:30 |
| The offer ends               | Wednesday 22:00 |

The start must be at least 26 hours away, or email 02 has no time left. Emails 06 and 07
exist only with an offer: without one, leave their times and the offer's end empty, and
skip what this part says about them.

**Tuesday**

1. Create the Zoom meeting and copy its joining link (it has `/j/` in it).
2. In the manager, section 6: the date, the start time and the Zoom link → **Create the new
   webinar**. It opens by itself.
3. Section 2: the length, the offer's end and code, and the times for 05, 06 and 07. Section
   3: the real words of your first webinar, because the next webinar starts as a copy of
   these. If you will send emails of your own, try one now (see "Your own emails" in part
   F). **Save draft**, then **Preview the saved draft**: read the page and every email, on
   your phone too.
4. Section 5, the Email 01 box: follow its five steps in Mailchimp, until the flow is on.
5. Section 4: tick, **Publish**, and read the answer.
6. Register at `/conversation` with two addresses of your own, both without the buyer tag.
   Email 01 must arrive at each, once, within a few minutes. Open its links, but not
   **Unsubscribe**: that address would get no more emails. (Clicked it? Use another address.)
7. Section 5, now that the emails have someone to go to: **Prepare the emails** →
   **Schedule the emails** → **Check Mailchimp**. 02, 03 and 04 say "Scheduled for …"; 05,
   06 and 07 are drafts for now. Do this before 16:50. Too late? First give 02 its own time
   in section 2, later that evening, then save and publish again.
8. With an offer: in Mailchimp, give the second address the tag
   `webinar-<date of the webinar>-no-offer`, such as `webinar-2027-03-10-no-offer`. It
   stands for someone who already bought.

**Wednesday**

9. The emails arrive at their times. At 17:00 the joining link opens Zoom. Record half a
   minute, and end the meeting.
10. Upload the recording to YouTube as **Unlisted**. In section 2, paste its link in **Replay
    link** → **Save draft** → **Publish** → **Prepare the emails** → **Schedule the
    emails**. Do this before 18:20.
11. Email 05 arrives at both addresses, and its button opens the replay page with the offer.
    06 and 07 arrive only at the first address.
12. From 19:15 (two hours after the planned end), the joining link opens the replay page.
13. `/report` shows your visits and two registrations.

**Afterwards:** section 1 → **Switch the page off** until your first real webinar, and turn
the trial's flow off in Mailchimp. When you start the next webinar, clear the trial's
numbers (at the bottom of section 6).

## F. Every webinar (you)

1. **Check the accounts.** Upstash: the database is there and active (a free one is archived
   after a month without visitors). Supabase: the project isn't paused (**Resume project** if
   it is).
2. **Zoom:** create the meeting, with a joining link that has `/j/` in it. Check how many
   people your Zoom plan lets in.
3. **Section 6:** the new date, time and Zoom link → **Create the new webinar** → **Open
   it**. It starts with the last webinar's words. The replay link, the offer, the code, your
   own email times and your own emails start empty. When the last webinar is over, clear its
   numbers at the bottom of section 6: your privacy page promises it. To keep them, take a
   screenshot of `/report` first.
4. **Section 2:** the length (at most 40 minutes on Zoom's free plan: then the meeting ends
   for everyone), and the offer's end and code. Make the code in your checkout again for
   every webinar, ending when this offer ends. The page shows the offer's end in GMT as well,
   in case an email of your own gives it in GMT.
5. **Section 3:** the new words. Only the headline, the host, the form's heading and its button
   are needed, and the offer's words when there is an offer. Everything marked "(optional)"
   can stay empty: that part is then left off the page. Then your own emails, below.
6. **Save draft → Preview the saved draft.** Read the page and every email. Check every
   date and time in your own HTML: it goes out exactly as written.
7. **Email 01:** follow the five steps in section 5's Email 01 box. A new flow for each
   webinar, with the tag shown there. Turn it on before you publish, and turn the last
   webinar's flow off.
8. **Publish.** The page is live within 30 seconds. Register once with an address that isn't
   registered for this webinar yet: email 01 must arrive, once.
9. **Prepare the emails → Schedule the emails → Check Mailchimp.**
10. **Share the tracked links** from `/report`: each platform has its own, with a **Copy
    link** button, so the report knows where people came from. **The day before the webinar,
    and again an hour before,** open the joining link yourself: it must open your Zoom
    meeting.
11. **During the webinar, press Record.** No recording means no replay, and no emails 05, 06
    and 07. **After the webinar:** upload the recording (the .mp4 file, to YouTube, as
    Unlisted), paste its link in section 2 → **Save draft** → **Publish** → **Prepare the
    emails** → **Schedule the emails**, at least 5 minutes before 05's time. **Without this
    second Schedule, emails 05, 06 and 07 never go out.** Too late for 05's time? Do it
    anyway: 05 then goes out within half an hour, and the answer says if 06 or 07 needs a
    later time.
12. **The day before 06, and again before 07:** compare the list of buyers with the people who
    registered (in Mailchimp: Audience → Segments → `webinar-<date>: registered`). Someone who
    paid with another email address than they registered with, or who didn't get the buyer tag,
    gets the tag `webinar-<date>-no-offer` by hand (open the person in Mailchimp → Tags).
    Otherwise they receive an offer for what they already bought.
13. **Publish the next webinar only when** this one's last email has gone out, its offer has
    ended and people have had a few days for the replay. Publishing replaces everything at
    once, the replay page too.

### Your own emails

In section 3, under "The emails", open an email, choose its HTML file (or paste the HTML) and
type a subject line. Each email belongs to this one webinar: the next one starts with the
standard emails again.

**The links never change.** Every webinar uses the same addresses, and the website sends
people on to the right Zoom meeting, replay or offer. Put these in your templates once (with
your own live address) and keep them:

| Email     | Its links                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01 and 02 | The joining button: `https://www.quiet-hour.example/conversation/join`. The calendar: `https://www.quiet-hour.example/conversation/calendar.ics` |
| 03 and 04 | The joining button: `https://www.quiet-hour.example/conversation/join`                                                                           |
| 05        | The replay button: `https://www.quiet-hour.example/conversation/replay`. The offer: `https://www.quiet-hour.example/course`                      |
| 06 and 07 | The offer button: `https://www.quiet-hour.example/course`. The replay: `https://www.quiet-hour.example/conversation/replay`                      |
| Every one | The unsubscribe link: a link whose address is `*\|UNSUB\|*`. Mailchimp fills it in                                                               |

When you have someone write an email, give them this rule: **don't add other links.** The
manager refuses links to anywhere else (social media and email addresses too), an email
without its first link or the unsubscribe link, pictures that aren't in Mailchimp or on this
website, and anything over 100 KB. It names each problem, and saves nothing until it is
fixed. One thing it can't check completely: a part of the HTML that only Outlook shows
(between `<!--[if mso]>` and `<![endif]-->`). Every button there, and the unsubscribe link,
need the same addresses as in the rest of the email.

Only you can check the dates and times in your HTML. If you record the session, email 01 must
say so: the manager reminds you when your own one doesn't.

## G. Rules that prevent damage

- **Change emails in the manager, never in Mailchimp.** Don't rename or delete a webinar's
  tags, segments or campaigns there.
- **One flow for each webinar.** To change email 01, replace the HTML in the flow it has. Two
  flows on one tag send it twice.
- **Don't change the start time once people have registered.** They would get none of the later
  emails. Once the emails are prepared, the time is locked.
- **Must a webinar move or be cancelled?** First open it in the manager and **Unschedule** its
  emails (section 5). Otherwise "We're live" still goes out on the old day. Then tell the
  people who registered: in Mailchimp, send a campaign to its tag (the one in the Email 01
  box). Cancelled? **Switch the page off** (section 1). Another date? Start a new webinar
  (section 6); people get its emails only if they register again.
- **After a change that shows in an email:** publish, **Unschedule** the ones already
  scheduled, **Prepare**, **Schedule**. The answer to Publish tells you which.
- **An email that goes out within 15 minutes:** leave it as it is.
- **A new time for an email that is already scheduled:** choose one at least 30 minutes
  ahead. The move takes four steps, and an email that isn't scheduled again in time goes
  to nobody.
- **Press Prepare once, in one tab,** and wait for the answer.
- **Press Save draft before you use the browser's Back or Forward button.** Those two can
  leave the manager without asking, and what isn't saved is gone.
- **Wait with the newsletter** until the webinar's last email has gone out. Mailchimp keeps one
  subscription for each person: whoever unsubscribes from the newsletter gets no more webinar
  emails either.
- **Never roll the website back** to a version from before the webinar system, or from before
  an update of it, while a webinar is live. The links in every email would stop working.
- **Secrets** live only in Vercel.

## H. When something is wrong

| You see                                                                          | What to do                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "The report is switched off." or "The webinar manager is switched off."          | One of the two Supabase values, the password (12 characters or more) or the secret (40 or more) is missing or incomplete, or the website wasn't redeployed since (D6)                                                                                        |
| "We couldn't reach the webinar database just now."                               | Refresh in a minute. If it stays: the Supabase project is paused, D1 wasn't done in this project, or one of the two Supabase values is the wrong one: another project's address, or another key than the secret key (D1, D6)                                 |
| "The site is still using its backup settings…"                                   | `BF_WEBINAR_MANAGER` isn't `on` in this deployment                                                                                                                                                                                                           |
| "Mailchimp isn't used from this copy of the site…"                               | The website isn't on Vercel and `BF_MANAGER_MAILCHIMP` isn't `on` (D6). Or you are on a preview of the website: use the live address                                                                                                                         |
| The webinar page or the joining link says "This page isn't available right now." | Most likely Supabase has paused the project: press **Resume project** there and try again in a few minutes. If it isn't that, open `/report/webinar` and look up in this table what it says                                                                  |
| The form says "Registration isn't available right now"                           | An Upstash or Mailchimp value is missing in Vercel, or Upstash archived the free database: create a new one and replace the two values (D2, D6). It also says so when the page was switched off after it was opened, or when Supabase has paused the project |
| The form says "something went wrong on our side"                                 | Mailchimp didn't accept the sign-up: the API key may have expired, or the audience ID belongs to another account. Or the page was opened at an address that isn't among the ones in part A (next row)                                                        |
| "This request isn't allowed." after you type the password                        | You opened the website at an address that isn't among the ones in part A. Use the live address, or have Claude Code add this one to `docs/webinar-site.json` and run the copy tool with `--update`                                                           |
| "We couldn't check the password just now."                                       | Upstash can't be reached. Try again in a few minutes. If it stays: the database was archived, or one of its two values is wrong (D2, D6)                                                                                                                     |
| "… is missing in Mailchimp; the Manager never creates it"                        | Create that tag by hand (D3)                                                                                                                                                                                                                                 |
| Someone registered and got no email 01                                           | Look in the spam folder first. If it isn't there: the flow was off at that moment, or it listens to another tag than the one in the Email 01 box. Flows only react to tags added while they are on. Send that person the joining link yourself               |
| "Publish this webinar first", "Publish your saved changes first"                 | The emails use the published words. Publish, then prepare                                                                                                                                                                                                    |
| "Draft with older words" or "Scheduled with older words"                         | The words changed after the email was prepared. A scheduled one: unschedule it first. Then **Prepare the emails** and **Schedule the emails**                                                                                                                |
| "… too late for its new time"                                                    | You gave a scheduled email a time that has already passed. Leave it scheduled for now, or nobody gets it. Choose a later time in section 2, save and publish. Then unschedule it, **Prepare the emails** and **Schedule the emails**                         |
| "Scheduled, but not for the right people …"                                      | Someone changed in Mailchimp who this email goes to. Unschedule it at once, also in its last minutes: this goes before anything else the page says about that email. Then **Prepare the emails** and **Schedule the emails**                                 |
| "05 … held until the replay link is saved"                                       | As planned: see step 11 of part F                                                                                                                                                                                                                            |
| A red note under an email's HTML                                                 | Nothing was saved. Fix what it says in the file and choose the file again. It misses a link that you can see? Then a hidden line before that link has no closing tag: add `</p>` or `</td>`                                                                  |
| Mailchimp shows other times                                                      | Mailchimp shows your account's time zone. The moment is the same. Never change it there                                                                                                                                                                      |
| `/report` shows no visits                                                        | `BF_REPORT_COLLECT` isn't `on`, or registration has closed: visits count only until the webinar starts                                                                                                                                                       |

For anything else, give Claude Code the exact words on the screen, and say which button you
pressed last. Never paste a secret.

## I. Keep the copies up to date

Improvements are made in one place, Bouncing Forward, tested there, and then copied to the
other websites. Not while a webinar is live: wait until its last email has gone out. Open the
website's folder in Claude Code and paste:

```text
Update this website's webinar system to the newest one of Bouncing Forward.

1. Clone https://github.com/86400websites/bouncing-forward (branch main) into a
   new folder OUTSIDE this project, and read docs/WEBINAR-SYSTEM-COPY-GUIDE.md
   there, parts B, C and I.
2. Work on a new branch from an up-to-date main. Run the copy tool with --check,
   tell me what would change, then run it with --update. My settings are in
   docs/webinar-site.json.
3. Go through part C again for anything new: packages, colours, privacy text. If a
   new file in supabase/sql came along, don't run it: tell me.
4. Never open or print an .env file or a secret. Don't touch Supabase, Mailchimp,
   Upstash, Vercel or Zoom.
5. Commit: YES. Push: YES, this branch only. Open a pull request. Don't merge it.
6. Tell me in plain words what is new, and what I have to do after merging.
```

For Claude Code: if a copied file was changed by hand here, `--check` lists it as different.
Compare it with the commit that brought it in, and ask the owner before `--update` replaces
it. If the tool refuses because it "no longer fits the code", or finds a word that belongs to
Bouncing Forward, the tool itself needs an update: make it in Bouncing Forward's repository,
in its own pull request, not here.

After merging an update, look at the manager and the preview once before the next webinar.
