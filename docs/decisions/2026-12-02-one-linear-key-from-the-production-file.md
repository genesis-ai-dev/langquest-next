# One Linear key, kept in the production file, for the app Worker and GitHub

Date: 2026-12-02 · By: Carl Sauder · Status: superseded by 2026-12-21-issues-move-from-linear-into-the-database

Reason: Linear's key had two homes. The workflows that read or change Linear
(`linear-sync.yml`, the watch, `card-questions.yml`, `phone-tests.yml`,
`tutorials.yml`, the nightly test runs) used a `LINEAR_API_KEY` repository
secret set by hand in GitHub. The app Worker was to get its own from
`.env.production`, which never had one. So Close on an issue's card on the ops
dashboard could not close anything in Linear, and nothing said where the key
should come from: GitHub never shows a secret again, and Linear shows a key
only when it is made. Now `.env.production` is the one home. `npm run secrets
-- production` gives its `LINEAR_API_KEY` to the app Worker and to GitHub
(`scripts/secrets.mjs` `destinations`), as it already does with Bible Brain's
key. Both act in Linear as the one account that owns the key. Until the file
has a key, the secret set by hand in GitHub stays. Once it has one, applying
replaces that secret, and the workflows' comments and status changes come from
the file key's account. `docs/environments.md` lists where each secret goes.

Reverse if: the workflows and the app Worker need different Linear accounts or
permissions, for example a read-only key for the Worker. Then the file keeps
two keys and GitHub gets its own one.
