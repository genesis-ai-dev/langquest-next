# Each language keeps its tutorial films in a release of its own

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: GitHub keeps at most 1,000 files in one release. Until 2026-12-18 one
release, `tutorials`, kept every language's films, held films, stills,
manifests, states and voices. When all 16 languages were filmed again
(`2026-12-17-slightly-wrong-video-beats-no-video.md`), it reached 1,000 files
on 2026-12-17. Seven languages (Bengali, Hindi, Nepali, Thai, Burmese,
Chinese and Tagalog) filmed their videos, but GitHub refused their files
("file_count limited to 1000 assets per release"), so their new films never
went to the intake or to YouTube.

The choices:

1. **Each language has its own release, `tutorials-<language>`**
   (`server/tutorialIntakeModel.ts` `tutorialsTag`). `put-in-release.ts`
   makes it on the language's first night and puts the night's films,
   manifest, state, held files and voice there. A language has about 51
   films, 51 held films and their stills, so it stays far below 1,000.
2. **Readers look in the language's own release first, then in the shared
   one** (the intake job, the dashboard's film state, the nightly review and
   the filming workflow). A film that did not change since an earlier night
   stays in the shared release until it is filmed again, so nothing is
   copied.
3. **The shared release gives up a language's files** each night that its
   own release holds, and the films no manifest names. The voice moves over
   once, so no line is said twice. Grace's pieces (`pieces-grace.tgz`) stay
   in the shared release: they are the same in every language.
4. Not chosen: deleting old files to stay under 1,000 in one release. With
   16 languages and more to come, the shared release is full again soon.

Reverse if: GitHub raises the limit far above what all languages need, or
the films move to storage of their own.
