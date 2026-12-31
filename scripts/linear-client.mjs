// The team's key, LAN, which every issue's name starts with (LAN-12). The issues lived in Linear until
// 2026-12-22 and now live in the database (docs/issues-plan.md), so this file no longer calls Linear: the
// scripts reach the issues through scripts/issues-door.mjs, the server through server/issues.ts. It keeps
// its name because the workflows copy it beside the scripts before Claude runs (.github/workflows/user-issues.yml).
// Plain Node with no import. Types: linear-client.d.mts.

/** The LangQuest Next team's key: the start of every issue's name. */
export const TEAM_KEY = 'LAN';
