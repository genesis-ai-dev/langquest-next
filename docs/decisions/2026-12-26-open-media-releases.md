# Open Bible Media publishes immutable objects behind a versioned index

Date: 2026-12-26 · By: Ryder Wishart · Status: accepted

Reason: Ryder wants open access to remain affordable as the library grows.
A phone can spend weeks away from a network and receive its books from
another phone. A live query on each passage would couple translation to
publisher uptime. A single archive would make every correction expensive.

Publish a cacheable index over immutable groups and files, plus a portable
archive for the first copy. Keep the v1 shape and earlier objects when
hosting or encoding changes. A separate trusted digest identifies the
release for import. LangQuest owns its adopted copies under decision 36.
The API never receives team data. See docs/open-bible-media.md.

Reverse if: accumulated static objects exceed hosting limits or retaining
past editions becomes impractical. Move object serving behind the same
contract and keep the clients' existing paths and hashes.
