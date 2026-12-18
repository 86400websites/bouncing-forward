# Home page — webinar banner (20 January 2027)

**STATUS: APPROVED — the owner's poster, 18 Dec 2026. The photo's alt text is
PROPOSED (not on the poster) until the owner confirms it.**

Source: the owner's poster "webinar bouncing forward.png", supplied on 18 Dec 2026
with the request to add it to the home page after the three offers
("Choose your next step."). The words below are the poster's, verbatim; the page
sets them in capitals with CSS.

Shown until the conversation starts: **20 January 2027, 12:00 GMT** (14:00 SAST,
15:00 in Amman). From then on the home page no longer shows it.

| Part         | Words                                         |
| ------------ | --------------------------------------------- |
| Eyebrow      | Free live conversation                        |
| Heading, 1   | When your life splits                         |
| Heading, 2   | into before and after                         |
| Presenter, 1 | With                                          |
| Presenter, 2 | Maher Kaddoura                                |
| Presenter, 3 | Author of Bouncing Forward                    |
| Date         | 20 January 2027                               |
| Time         | 12:00 GMT                                     |
| Button       | Register free                                 |
| Photo alt    | Maher Kaddoura, smiling, with one fist raised |

The button goes to
`/conversation?utm_campaign=webinar-2027-01-20&utm_content=home-banner`. The two
labels are for analytics that read them; the webinar report ignores them and keeps
the visitor's real source (the social site they came from, or the tracked link they
first opened). The report has no row for the website, so a home-page visitor with
no other source is counted under "Other", as before.

If the webinar's time changes, change the banner's date, time and end with it
(`src/lib/home-webinar-banner.ts`): nothing ties them to the webinar record.

The poster's "Bouncing Forward" wordmark is left out: the site header already
carries it.
