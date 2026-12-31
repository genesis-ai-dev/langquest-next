/**
 * The nine pages of the ops dashboard's menu (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md).
 * Each page gathers the sections (pageOps.ts GROUPS) about one subject. A page with more than one view has a row of
 * tabs under its sentence; every tab is an address that opened before too, so an old link still opens its section, now
 * with its page marked in the menu. A section that no tab names (a night's tests, one system) opens under its own title,
 * with the way back to its page above it. Plain JavaScript run inside page.ts's script; everything shown is escaped.
 */
import type { GROUPS } from './pageOps';

type GroupId = (typeof GROUPS)[number]['id'];

interface Tab { title: string; href: string }
export interface Home {
  id: string; title: string; icon: string;
  /** The menu's heading above it; '' for the Overview, which has none. */
  group: '' | 'The product' | 'Care';
  href: string;
  /** Its sections. Every section but Look up (the top line has it) is in exactly one page (test/shell.test.ts). */
  ids: readonly GroupId[];
  tabs?: readonly Tab[];
  /** The tabs are three ways to draw the same list: they show as one switch, not as tabs. */
  segmented?: true;
  /** A page of its settings, at the end of its tabs. */
  more?: Tab;
}

export const HOMES: readonly Home[] = [
  { id: 'overview', title: 'Overview', icon: 'overview', group: '', href: '#', ids: [] },
  { id: 'people', title: 'People', icon: 'people', group: 'The product', href: '#g/people', ids: ['people', 'uploads'],
    tabs: [{ title: 'Who uses it', href: '#g/people' }, { title: 'Recordings', href: '#g/uploads' }] },
  // Work safety is on the same page: what phones report, then whether the work arrives (pageSummary.ts pageIds).
  { id: 'health', title: 'App health', icon: 'phones', group: 'The product', href: '#g/phones', ids: ['phones', 'safety'] },
  { id: 'releases', title: 'Releases', icon: 'releases', group: 'The product', href: '#g/releases', ids: ['releases', 'nightly'] },
  { id: 'tutorials', title: 'Tutorial videos', icon: 'tutorials', group: 'The product', href: '#g/tutorials', ids: ['tutorials'] },
  { id: 'messages', title: 'Messages', icon: 'userreports', group: 'Care', href: '#g/userreports', ids: ['userreports', 'support', 'roadmap', 'teamemails'],
    tabs: [{ title: 'App reports', href: '#g/userreports' }, { title: 'Emails', href: '#emails' }, { title: 'Content requests', href: '#g/support' }, { title: 'Roadmap', href: '#g/roadmap' }],
    more: { title: 'Who gets an email', href: '#g/teamemails' } },
  { id: 'issues', title: 'Issues', icon: 'issues', group: 'Care', href: '#g/issues', ids: ['issues', 'userissues'], segmented: true,
    tabs: [{ title: 'List', href: '#g/issues' }, { title: 'Timeline', href: '#g/userissues' }, { title: 'Map', href: '#stages' }] },
  { id: 'claude', title: 'Claude\'s work', icon: 'agentsessions', group: 'Care', href: '#claude', ids: ['research', 'agentsessions', 'helprecordings'],
    tabs: [{ title: 'Now', href: '#claude' }, { title: 'Research reports', href: '#g/research' }, { title: 'Test agents', href: '#g/agentsessions' }, { title: 'Help recordings', href: '#g/helprecordings' }, { title: 'Map of the work', href: '#claude/map' }] },
  { id: 'systems', title: 'Systems', icon: 'systems', group: 'Care', href: '#systems', ids: ['jobs', 'access', 'storage', 'traffic', 'database', 'timings'],
    tabs: [{ title: 'All systems', href: '#systems' }, { title: 'Map of where problems happen', href: '#map' }] }
];

/** The look of the tabs, inside page.ts's style element. */
export const HOMES_CSS = String.raw`
#home-tabs { flex: 1 1 100%; display: flex; flex-wrap: wrap; gap: 0 26px; margin: 6px 0 0; border-bottom: 1px solid var(--line); }
#home-tabs[hidden] { display: none; }
#home-tabs a { display: inline-flex; align-items: center; min-height: 44px; color: var(--muted); font-weight: 600; font-size: 15px; text-decoration: none; border-bottom: 3px solid transparent; margin-bottom: -1px; }
#home-tabs a:hover, #home-tabs a:focus-visible { color: var(--ink); }
#home-tabs a[aria-current="page"] { color: var(--ink); border-bottom-color: var(--primary); }
#home-tabs a.more { margin-inline-start: auto; color: var(--primary); } #home-tabs a.more[aria-current="page"] { color: var(--ink); }
#home-tabs.seg { flex: none; margin-inline-end: auto; gap: 0; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--card); margin-top: 8px; }
#home-tabs.seg a { min-height: 42px; padding: 0 16px; margin: 0; border: 0; border-inline-start: 1px solid var(--line); color: var(--ink); font-size: 14.5px; } #home-tabs.seg a:first-child { border: 0; }
#home-tabs.seg a:hover, #home-tabs.seg a:focus-visible { background: var(--soft); } #home-tabs.seg a[aria-current="page"] { background: var(--ink); color: var(--card); }
#home-back { flex: 1 1 100%; margin: -4px 0 -6px; font-size: 13.5px; font-weight: 600; } #home-back[hidden] { display: none; }
#home-back a { display: inline-flex; align-items: center; min-height: 32px; color: var(--primary); text-decoration: none; }
@media (max-width: 900px) {
  #home-tabs:not(.seg) { flex-wrap: nowrap; gap: 0 20px; overflow-x: auto; scrollbar-width: none; } #home-tabs a { min-height: 48px; white-space: nowrap; } #home-tabs a.more { margin-inline-start: 0; }
}
`;

/** Pure: apps/admin/test/shell.test.ts runs these with new Function. */
export const HOMES_LOGIC = String.raw`
/** The address of a view, without the card it opens at: what a tab's link says. */
function hrefOfView(v) {
  if (v.name === 'group') return v.part === 'contactemails' ? '#emails' : '#g/' + v.id;
  if (v.name === 'stages') return v.home === 'claude' ? '#claude/map' : '#stages';
  return { start: '#', claude: '#claude', map: '#map', fold: '#systems', all: '#all' }[v.name] || '#';
}
/**
 * Where a view is: its page of the menu (null for Look up and All sections), the tab it is, its title, the title of the
 * browser's tab, and back, its page, when the view is a section that no tab names. titleOf: a section's title.
 */
function homeOf(v, homes, titleOf) {
  const at = hrefOfView(v), named = (h) => (h.tabs || []).concat(h.more || []);
  const home = homes.find((h) => h.href === at || named(h).some((t) => t.href === at)) || (v.name === 'group' ? homes.find((h) => h.ids.includes(v.id)) : null) || null;
  if (!home) return { home: null, tab: null, title: v.name === 'all' ? 'All sections' : titleOf(v.id), said: '', back: null };
  const tab = named(home).find((t) => t.href === at) || null;
  // App health is one page for its two sections; a section with no tab of its own keeps its title.
  const own = !tab && at !== home.href && home.id !== 'health';
  return { home, tab, title: own ? titleOf(v.id) : home.title, said: tab && tab.href !== home.href ? tab.title + ' · ' : '', back: own ? home : null };
}
/** Whether something on a page is broken now: a line at Act now or Fix soon in one of its sections. st: navState. */
const homeBroken = (h, st) => h.ids.some((id) => st[id] && (st[id].dot === 'urgent' || st[id].dot === 'problem'));
/** The name of the page a section is on, for a line that says where it is from. */
const homeTitle = (id) => (HOMES.find((h) => h.ids.includes(id)) || {}).title || titleOf(id);
`;

/** Drawing the tabs and the way back; uses the page's esc and $. */
export const HOMES_SCRIPT = String.raw`
function drawHomeTabs(at) {
  const el = $('home-tabs'), back = $('home-back'), h = at.home, tabs = h && !at.back ? h.tabs || [] : [];
  back.hidden = !at.back;
  back.innerHTML = at.back ? '<a href="' + esc(at.back.href) + '">‹ ' + esc(at.back.title) + '</a>' : '';
  el.hidden = !tabs.length;
  el.classList.toggle('seg', Boolean(h && h.segmented));
  const link = (t, cls) => '<a href="' + esc(t.href) + '"' + (cls ? ' class="' + cls + '"' : '') + (at.tab === t ? ' aria-current="page"' : '') + '>' + esc(t.title) + '</a>';
  const html = tabs.map((t) => link(t, '')).join('') + (tabs.length && h.more ? link(h.more, 'more') : '');
  if (el.dataset.drawn === html) return;
  el.innerHTML = html;
  el.dataset.drawn = html;
  // On a phone the row is longer than the screen: the tab in view is in it.
  const now = el.querySelector('[aria-current]');
  if (now) el.scrollLeft = Math.max(0, now.offsetLeft - el.offsetLeft - 40);
}
`;
