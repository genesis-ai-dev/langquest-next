# A slightly wrong video is better than no video, and every language is filmed again

Date: 2026-12-17 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-17 Caleb read that only English, French and Spanish were
filmed, and that the night's uploads were few. He said: "We need to get
content out there in all our languages", "Unpause all other languages", and
"Slightly wrong content is better than no content. Implement this general
rule into the automated filming and uploading pipeline". The 12 other
languages had on YouTube only their films of 2026-11-01, with 4 or 5 of the
51 videos missing in each, and Tagalog had none. A film the frame check held
never went up, also when the video had no film at all in that language.

The choices:

1. **Every language is filmed each night** (migration
   `*_film_all_languages.sql`, the workflow's fallback list has all 16). The
   dashboard's switches still turn a language off
   (`2026-11-21-filming-languages-switch-on-the-dashboard.md`, amended).
2. **A held film of a video with no film yet in that language goes up**
   (`e2e/tutorials/nightly.ts` `heldUp`). It stays held on the dashboard's
   Film held card, so a person or an agent still fixes it, and the next
   right film replaces it as any new version does. A video with an older
   film keeps that one until a night's film is right: it has content.
3. Not chosen: putting up every held film over an older one. An older film
   is content already, and a held film can have a blank or error screen.

The upload order stays as decision 180 says (amended 2026-12-16): videos
with nothing up, or whose last upload is 7 days old or more, go first. So the
languages filmed again go up before English and French again, a few each
night, as Google's day of units allows (about 60 uploads a day).

Reverse if: viewers report wrong videos more than they report missing ones.
