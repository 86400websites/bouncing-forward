// A webinar email as its owner writes one, for the W4 unit tests (not a test
// file itself). It has the parts a real one has (a hidden preview line with
// its invisible filler, Outlook's comments, Mailchimp's editing marks and
// merge tags, the logo, a footer with the unsubscribe link) and made-up words.

const SITE = "https://www.bouncing-forward.com";

/** The page each email exists to open. */
export const OWN_EMAIL_MAIN = Object.freeze({
  "01": `${SITE}/conversation/join`,
  "02": `${SITE}/conversation/join`,
  "03": `${SITE}/conversation/join`,
  "04": `${SITE}/conversation/join`,
  "05": `${SITE}/conversation/replay`,
  "06": `${SITE}/premium`,
  "07": `${SITE}/premium`,
});

/**
 * One whole email. `main` is its button's address, `words` its paragraph,
 * `extra` goes after the button and `head` into the <head>.
 */
export function ownEmailHtml(
  id,
  {
    main = OWN_EMAIL_MAIN[id],
    words = `The words of email ${id}.`,
    extra = "",
    head = "",
  } = {},
) {
  return `<!doctype html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml">
<head>
<meta charset="utf-8">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Email ${id}</title>
<!--[if mso]>
<style>td { mso-line-height-rule: exactly; }</style>
<![endif]-->
<!--[if !mso]><!-->
<link href="https://fonts.googleapis.com/css2?family=Merriweather&display=swap" rel="stylesheet">
<!--<![endif]-->
<style>
@media (max-width: 640px) {
  .btn { display: block !important; }
}
</style>${head}
</head>
<body style="margin:0;" bgcolor="#f1f5f7">
<div style="display:none;" aria-hidden="true">Preview of email ${id}.&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%">
<tr><td><a href="${SITE}"><img src="https://mcusercontent.com/0123abc/images/logo.png" width="216" alt="Bouncing Forward"></a></td></tr>
<tr><td mc:edit="hero"><h1>Heading of email ${id}</h1></td></tr>
<tr><td mc:edit="body">
<p>*|IF:FNAME|*Hello *|FNAME|*,*|ELSE:|*Hello,*|END:IF|*</p>
<p>${words}</p>
<!--[if mso]><v:roundrect href="${main}" style="height:46px;"><center>Open the page →</center></v:roundrect><![endif]-->
<!--[if !mso]><!-->
<a href="${main}" target="_blank" class="btn">Open the page →</a>
<!--<![endif]-->${extra}
</td></tr>
<tr><td>
<p>Copyright © *|CURRENT_YEAR|* *|LIST:COMPANY|*. *|HTML:LIST_ADDRESS_HTML|*</p>
<p><a href="*|UNSUB|*">Unsubscribe</a> · <a href="*|UPDATE_PROFILE|*">Update preferences</a> · <a href="*|ARCHIVE|*">View in browser</a></p>
</td></tr>
</table>
</body>
</html>`;
}
