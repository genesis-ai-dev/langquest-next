# An organization gives the address of its content, and our code reads it

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: many organizations have their content on a website, in an app or behind
their own API, not in files. Caleb: "Will the admin know what to do if their org
has their content behind their own api?" An admin often knows neither the word
API nor who has the key. Chosen (`docs/own-content.md`, From a website, app or
API):

- **One question: the address.** Our code finds what is there: lists of
  records, an API's own description, WordPress, a site's pages, files. The
  admin chooses from names and counts, and the rest is the same preview,
  count and publish as for files.
- **The key goes past the admin when it is not theirs.** The app writes the
  message to the programmer, with a link to a page that takes the key once,
  within 7 days. So no key travels in an email or a chat.
- **A key is written once and read by nobody.** It is in Vault, and our Worker
  adds it only to requests to the site that it was given for. The app and the
  staff never get it back.
- **The browser does the work; the Worker only passes answers on.** A browser
  may not read another site and must not hold a key, so the Worker gets one
  address at a time. What an answer means is decided in the same tested package
  that reads files, and nothing is stored until the admin publishes.
- **A look each day only tells.** With "Look for new content each day" the
  Worker compares the lists with what it saw before, and puts a row under the
  bell. It never publishes: the admin sees new content before any team does.

Rejected: a key in the request to our team or in the page's own storage (people
could read it); an import that runs and publishes by itself each night (teams
would get content that nobody looked at); a feed format that organizations must
write (the API for that exists, `docs/agent-api.md`, and needs a programmer).

Reverse if: organizations' sites mostly need more than an address and a key, for
example a sign-in page.
