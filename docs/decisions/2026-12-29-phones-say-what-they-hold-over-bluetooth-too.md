# Phones say which library files they hold on any link, not only over Wi-Fi

Date: 2026-12-29 · By: Carl Sauder · Status: accepted

Reason: Carl's offline test of two Androids and an iPhone. The iPhone had downloaded Galatians while
online. An Android asked for it with "Get when possible", and it never came, nor was the iPhone's
copy ever offered. A phone said what it holds of the library (`lib-held`,
docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md) only over the
Wi-Fi link that moves files, and that link comes up only when a phone wants a file it knows of
(docs/decisions/2026-12-29-a-few-short-recordings-go-over-bluetooth.md made it rarer still). So
phones up to date over Bluetooth learned nothing of each other's books, and the Map said the iPhone
did not have it. Chosen:

- **The list goes over any link, before either phone says what it wants** (`lib-list`,
  `NearbyFilesStep.listStep`). A fingerprint goes first, and the list only where the other's copy of
  it is out of date. It takes the first 16 characters of each file's key and its size: about 1 KB for
  Galatians, 12 KB for the fuller phone, a second or two of Bluetooth, once per change.
- **All of it is kept, not only what this phone's documents name.** Otherwise a guide that came later
  would need the whole list again. It costs room for files this phone may never want, at most 10,000
  for each of 16 teammates.
- **Wi-Fi is asked for only for files on the other's list**, so an iPhone's owner is not asked to join
  a network for files the other phone does not have.
- **Files kept by address are news, as those kept by hash were**, so phones that finished meet once
  more after one of them downloads a book.

Considered: bringing Wi-Fi up at every meeting so `lib-held` could go as before. It asks an iPhone's
owner to join a network each time, for nothing most times. Naming only the books a phone holds: it is
shorter, but a book is often held in part, and what a passage needs differs by phone.

Reverse if: the lists make meetings over Bluetooth noticeably longer (teams whose phones hold many
thousands of files that change daily), or the kept lists take room people notice.
