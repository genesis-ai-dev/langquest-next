import fs from 'node:fs';
import path from 'node:path';

// After a first install and sign-in, the phone has no organization chosen and
// none of its events: the shell asks the server for this account's
// organizations, then waits for the organization's first sync. Each wait drew
// an empty view, so the screen stayed blank for 5-10 seconds before the
// first-screen spinner came. Every wait before the first screen is the spinner.

const app = fs.readFileSync(path.resolve(__dirname, '..', 'App.tsx'), 'utf8');
/** App, Shell and Workspace: everything drawn before OrgWork and its navigator exist. */
const beforeFirstScreen = app.slice(app.indexOf('export default function App('), app.indexOf('function OrgWork('));

describe('before the first screen', () => {
  it('the slice holds the shell and the organization waits', () => {
    expect(beforeFirstScreen).toContain('function Shell(');
    expect(beforeFirstScreen).toContain('function Workspace(');
  });

  it('every wait is the spinner, never an empty view', () => {
    expect(beforeFirstScreen.match(/<View\b[^<>]*\/>/g) ?? []).toEqual([]);
    expect(beforeFirstScreen.match(/<Waiting\b/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
