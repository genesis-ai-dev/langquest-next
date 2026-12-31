# An alert comes in the language the app shows on that phone, kept beside its push token

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: every alert was in English, whatever language the person used
LangQuest in, because the choice of language never left the phone. The
phone's app now tells the server its language, kept beside the phone's push
token (`push_tokens.ui_language`, `set_push_language`), and
`server/pushDelivery.ts` sends the alert in it (`server/pushWords.ts`). A
phone that said none gets English.

- With the token, not on the person's account: a person with two phones gets
  each one's own language, and nothing is kept about anyone without
  notifications on. The language is deleted with the token when notifications
  go off or the person signs out, and a shared phone handed to someone else
  starts with none, as its number does
  ([2026-12-16-the-app-icon-shows-the-bells-number](./2026-12-16-the-app-icon-shows-the-bells-number.md)).
- The phone could write the alert's words itself, and nothing would be kept.
  That takes native code on both kinds of phone and a store build, and people
  on older builds would keep getting English.
- The alert still says only that something is new in the Inbox (decision 68):
  no language's name, passage or person.

Reverse if: alerts are to say what is new. Their words then need the Inbox
row, and may be better written on the phone.
