// The week's story of group 2 (docs/app-agents.md, "A full team"), as code reads it. A planner session invents the
// teams, the people and their turns (full-team-planner.mjs); this file says what the made-up world holds at the start,
// checks that a plan can be played in it, and says after each turn whether what the turn should leave is true. Pure.
//
// Rules that code holds, whatever a planner wrote (Caleb Koster, 2026-12-31: "staying within the confines of one or two
// organizations, but they can make several projects"): at most two organizations, and the work below them is languages,
// as the app has it (decision 63); people do only what their role may do; nobody hears the app's own words.
import { appWordsIn, HIDDEN, NAMES } from './people.mjs';
import { FEATURE_IDS, FEATURES } from './people-features.mjs';

/** The accounts a person of the plan can have, and what each one may do. `new` has none, and comes in by a message. */
export const ACCOUNTS = {
  ADMIN: 'organization admin of the first organization (everything there), and a translator in the second one',
  COORD: 'coordinator of the first organization: everything but roles',
  LADMIN: 'language lead of language A only: its people, its checks, its reference material',
  TRANS: 'translator of language A: records passages, and checks what others recorded',
  REV: 'reviewer of language A: only listens and says what is good or not',
  TREV: 'translator and reviewer of language A',
  VIEW: 'viewer of the first organization: only looks',
  KEPT: 'translator of language A with no email address, whose account the team looks after',
  NOORG: 'has an account, and belongs to no organization yet',
  OWNER2: 'organization admin of the second organization, and the only person there beside ADMIN'
};

/** The fixture's passages of language A (e2e/ui/fixture.ts PASSAGES), and where each stands when the story starts. */
export const PASSAGES = {
  'P-S': ['Luke 12:35-48', 'nobody has it yet'], 'P-T': ['Luke 12:49-59', 'nobody has it yet'],
  'P-NEW': ['Luke 13:1-9', 'COORD asked TRANS to record it'], 'P-Q1': ['Luke 13:10-17', 'COORD asked TRANS to record it'], 'P-Q2': ['Luke 13:18-21', 'COORD asked TRANS to record it'],
  'P-Q3': ['Luke 13:22-30', 'COORD asked TRANS to record it'], 'P-Q4': ['Luke 13:31-35', 'COORD asked TRANS to record it'],
  'P-DRAFT': ['Luke 14:1-14', 'TRANS recorded two parts and did not finish'], 'P-NEEDS': ['Luke 14:15-24', 'recorded by TRANS; REV wants a change: verse 18 is too fast (said by voice too)'],
  'P-BT': ['Luke 14:25-35', 'recorded by TRANS, good for REV; REV is asked to say it back in English'], 'P-CHECK': ['Luke 15:1-10', 'recorded by TRANS, checked by REV and by a community; waits for the consultant (a check that must pass, with one question that must be answered) and then the final approval, which ADMIN and COORD may give'],
  'P-SUBMITTED': ['Luke 15:11-32', 'recorded by TRANS, who asked REV to check it'], 'P-ASIDE': ['Luke 16:1-15', 'recorded by TRANS; nobody checked it; the community check was set aside'], 'P-DONE': ['Luke 16:19-31', 'finished with every check']
};

/** What can be true after a turn, and what code reads to know it. */
export const LEAVES = {
  told: 'the person finished a recording of `passage` (in language B or C: of any passage, and `passage` is null)',
  heard: 'the person checked `passage` and said `says`: "good" or "change"',
  asked: 'the person asked `to` (a person\'s id) for `passage`',
  joined: 'the person is a member of a team they were not in before',
  role: 'the role of `of` (a person\'s id) is another one than before',
  left: '`of` (a person\'s id) is no longer in the organization',
  finished: '`passage` passed every check',
  language: 'there is one more language than before'
};

/** The world as the planner reads it. */
export const worldText = () => `The accounts (a person of your story has one of these, or "new"):
${Object.entries(ACCOUNTS).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
- new: a person with no account and an empty app, who comes in by a message with a code that a teammate made

The languages:
- A, in the first organization: ready, with work in it. It translates the New Testament by passages. Its checks, in order: a peer check, a back translation into English, a community check, a consultant check that must pass, a final approval. It has an English Bible (text and sound) and English study guides.
- B, in the first organization: only its name is there. It must be made ready before anybody can record.
- C, in the second organization: ready as A is, with no recordings and nobody in it but OWNER2 and ADMIN.
More languages can be made in the story.

The passages of A that hold something at the start:
${Object.entries(PASSAGES).map(([k, [ref, state]]) => `- ${k} = ${ref}: ${state}`).join('\n')}
Every other passage of the New Testament is empty, in A and in C.`;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** The languages the app speaks (apps/mobile/src/i18n), which a person's phone can have. */
export const SPEAKS = ['am', 'ar', 'bn', 'en', 'es', 'fr', 'ha', 'hi', 'id', 'my', 'ne', 'pt', 'sw', 'th', 'tl', 'zh-Hans'];

/** The plan with only the fields and lengths that code knows. Null when it is no plan at all. */
export function readPlan(raw) {
  if (!isObj(raw) || !Array.isArray(raw.people) || !Array.isArray(raw.turns)) return null;
  const id = (v) => text(v, 30).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return {
    situation: text(raw.situation, 1500), possible: text(raw.possible, 800),
    orgs: { one: text(raw.orgs?.one, 60), two: text(raw.orgs?.two, 60) || null, more: isObj(raw.orgs) ? Object.keys(raw.orgs).filter((k) => !['one', 'two'].includes(k) && raw.orgs[k]).length : 0 },
    languages: { A: text(raw.languages?.A, 40), B: text(raw.languages?.B, 40), C: text(raw.languages?.C, 40) || null },
    people: raw.people.filter(isObj).map((p) => ({
      id: id(p.id), name: text(p.name, 30), account: text(p.account, 10) === 'new' ? 'new' : text(p.account, 10).toUpperCase(), language: ['A', 'B', 'C'].includes(p.language) ? p.language : 'A',
      phone: ['phone', 'small', 'wide'].includes(p.phone) ? p.phone : 'phone', speaks: SPEAKS.includes(p.speaks) ? p.speaks : 'en', reads: ['all', 'little', 'none'].includes(p.reads) ? p.reads : 'all',
      life: text(p.life, 600), shares: p.shares ? id(p.shares) : null
    })),
    turns: raw.turns.filter(isObj).map((t) => ({
      id: id(t.id), week: Number.isInteger(t.week) ? t.week : 0, who: id(t.who), after: (Array.isArray(t.after) ? t.after : []).map(id).filter(Boolean),
      news: text(t.news, 500), wish: text(t.wish, 700), features: (Array.isArray(t.features) ? t.features : []).filter((f) => typeof f === 'string').slice(0, 4), offline: t.offline === true,
      message: isObj(t.message) ? { from: id(t.message.from), turn: t.message.turn ? id(t.message.turn) : null } : null,
      leaves: isObj(t.leaves) && t.leaves.kind in LEAVES ? { kind: t.leaves.kind, passage: t.leaves.passage || null, says: t.leaves.kind !== 'heard' ? null : t.leaves.says === 'good' ? 'good' : 'change', to: t.leaves.to ? id(t.leaves.to) : null, of: t.leaves.of ? id(t.leaves.of) : null } : null,
      reaches: isObj(t.reaches) ? { who: id(t.reaches.who), words: text(t.reaches.words, 60) } : null
    }))
  };
}

/** How big a story is: a full run, or the small one that only proves the chain. */
export const SIZES = {
  full: { people: [5, 9], turns: [10, 14], weeks: 4, features: 9, orgs: 2 },
  small: { people: [2, 3], turns: [2, 3], weeks: 1, features: 2, orgs: 1 }
};

/**
 * What stands between a plan and the world, as { hard, soft }. A plan with a hard one cannot be played; a soft one (the
 * app's own words in a wish) goes back to the planner once and is then let through. `count` is how often the earlier
 * runs used each feature.
 */
export function planProblems(plan, { small = false, count = {} } = {}) {
  if (!plan) return { hard: ['It is not a plan in the shape that was asked for.'], soft: [] };
  const size = small ? SIZES.small : SIZES.full, hard = [], soft = [];
  const within = (n, [least, most], what) => { if (n < least || n > most) hard.push(`It has ${n} ${what}; it must have ${least} to ${most}.`); };
  within(plan.people.length, size.people, 'people');
  within(plan.turns.length, size.turns, 'turns');
  if (!plan.situation || !plan.possible) hard.push('It must say the situation, and why a real team could be in it.');
  if (plan.orgs.more || (plan.orgs.two && size.orgs < 2)) hard.push(`It has more than ${size.orgs} organization${size.orgs > 1 ? 's' : ''}.`);
  if (!plan.orgs.one || !plan.languages.A || !plan.languages.B) hard.push('The first organization and the languages A and B need a name.');
  if (HIDDEN.test(JSON.stringify(plan))) hard.push('It touches a part of the app that agents leave alone. Leave that out.');
  const people = Object.fromEntries(plan.people.map((p) => [p.id, p])), order = plan.turns.map((t) => t.id);
  if (Object.keys(people).length !== plan.people.length || new Set(order).size !== order.length) hard.push('Two people, or two turns, have the same id.');
  const accounts = plan.people.filter((p) => p.account !== 'new').map((p) => p.account);
  if (new Set(accounts).size !== accounts.length) hard.push('Two people have the same account.');
  if (new Set(plan.people.map((p) => p.name)).size !== plan.people.length) hard.push('Two people have the same name.');
  const second = (p) => p.account === 'OWNER2' || p.language === 'C';
  if (!plan.orgs.two && plan.people.some(second)) hard.push('Somebody works in the second organization, which has no name (orgs.two), or is not allowed here.');
  for (const p of plan.people) {
    if (p.account !== 'new' && !(p.account in ACCOUNTS)) hard.push(`${p.id}: there is no account ${p.account || '(none)'}.`);
    if (!p.name || !p.life) hard.push(`${p.id}: needs a name and a life.`);
    if (p.shares && (!people[p.shares] || p.account !== 'new' || people[p.shares].shares)) hard.push(`${p.id}: who shares a phone is "new", and names the person whose phone it is.`);
    if (p.language === 'C' && !['OWNER2', 'ADMIN', 'new'].includes(p.account)) hard.push(`${p.id}: ${p.account} is not in the second organization.`);
    if (p.account === 'OWNER2' && p.language !== 'C') hard.push(`${p.id}: OWNER2 works in language C.`);
    if (!plan.turns.some((t) => t.who === p.id)) hard.push(`${p.id}: has no turn.`);
  }
  for (const [i, t] of plan.turns.entries()) {
    const who = people[t.who];
    if (!who) { hard.push(`Turn ${t.id}: nobody is ${t.who}.`); continue; }
    if (!t.wish) hard.push(`Turn ${t.id}: has no wish.`);
    if (t.week < 1 || t.week > size.weeks) hard.push(`Turn ${t.id}: week ${t.week} is not 1 to ${size.weeks}.`);
    for (const a of t.after) if (order.indexOf(a) < 0 || order.indexOf(a) >= i) hard.push(`Turn ${t.id}: comes after ${a}, which is no earlier turn of the list.`);
    if (!t.features.length) hard.push(`Turn ${t.id}: names no feature.`);
    const first = who.account === 'new' && plan.turns.find((x) => x.who === t.who) === t;
    for (const f of t.features) {
      const known = FEATURES.find((x) => x.id === f);
      if (!known) { hard.push(`Turn ${t.id}: there is no feature ${f}.`); continue; }
      // Who came in by a message is a translator (that is what code makes when no person made one).
      const as = who.account === 'new' ? (first ? ['new'] : ['TRANS']) : [who.account];
      if (!known.can.some((a) => as.includes(a))) hard.push(`Turn ${t.id}: ${who.account}${first ? ', who is not in yet,' : ''} cannot do ${f} (${known.can.join(', ')}).`);
    }
    if (first && (!t.message || !t.features.includes('come-in-by-message'))) hard.push(`Turn ${t.id}: the first turn of ${t.who}, who has no account, is to come in by a message ("message").`);
    if (t.message && !people[t.message.from]) hard.push(`Turn ${t.id}: the message is from nobody of the story.`);
    if (t.message?.turn && !t.after.includes(t.message.turn)) hard.push(`Turn ${t.id}: takes the message of ${t.message.turn}, so it must come after it ("after").`);
    const l = t.leaves;
    if (l?.passage && !(l.passage in PASSAGES)) hard.push(`Turn ${t.id}: there is no passage ${l.passage}.`);
    if (l && ['heard', 'asked', 'finished'].includes(l.kind) && !l.passage) hard.push(`Turn ${t.id}: "${l.kind}" needs a passage of the list.`);
    if (l && who.language === 'A' && l.kind === 'told' && !l.passage) hard.push(`Turn ${t.id}: "told" in language A needs a passage of the list.`);
    if (l && ((l.kind === 'asked' && !people[l.to]) || (['role', 'left'].includes(l.kind) && !people[l.of]))) hard.push(`Turn ${t.id}: "${l.kind}" names nobody of the story.`);
    if (t.reaches && (!people[t.reaches.who] || people[t.reaches.who].account === 'new' || !t.reaches.words)) hard.push(`Turn ${t.id}: "reaches" needs a person with an account and words.`);
    const said = appWordsIn(`${t.news} ${t.wish}`);
    if (said.length) soft.push(`Turn ${t.id}: says the app's own words (${said.join(', ')}). Say what the person wants as people say it at home.`);
  }
  const chosen = [...new Set(plan.turns.flatMap((t) => t.features))].filter((f) => FEATURE_IDS.has(f));
  if (chosen.length < size.features) hard.push(`It uses ${chosen.length} features; use at least ${size.features} different ones.`);
  // Half of what a story uses comes from the half that the earlier runs used least.
  const usual = Object.values(count).sort((a, b) => a - b)[Math.floor(Object.keys(count).length / 2)] ?? 0;
  if (chosen.filter((f) => (count[f] ?? 0) <= usual).length < chosen.length / 2) hard.push('Too many of its features were used often before. Take more from the top of the list.');
  return { hard, soft };
}

/** The names of a plan for the fixture's world: its people's, and invented ones for the accounts that nobody has. */
export function namesOf(plan) {
  const taken = new Set(plan.people.map((p) => p.name));
  const people = Object.fromEntries(Object.entries(NAMES.people).map(([k, n]) => [k, taken.has(n) ? `${n} K.` : n]));
  for (const p of plan.people) if (p.account !== 'new') people[p.account] = p.name;
  return { org: plan.orgs.one, org2: plan.orgs.two ?? NAMES.org2, languages: { A: plan.languages.A, B: plan.languages.B, C: plan.languages.C ?? NAMES.languages.C }, people };
}

/**
 * Whether what a turn should leave came true: null when the server cannot know. `facts` and `before` are
 * people-facts.mjs' answers after and before the turn.
 */
export function cameTrue(turn, plan, facts, before) {
  const l = turn.leaves;
  if (!l) return null;
  const nameOf = (id) => plan.people.find((p) => p.id === id)?.name;
  const me = plan.people.find((p) => p.id === turn.who), org = plan.orgs[me.language === 'C' ? 'two' : 'one'];
  // Who came in as new gave a name of their own, which may not be the plan's: anybody but the world's own people.
  const known = new Set(Object.values(namesOf(plan).people)), isMe = (x) => (me.account === 'new' ? !known.has(x.by) : x.by === me.name);
  const mine = (f, list) => (l.passage ? [f.passages[l.passage]] : Object.values(f.passages)).flatMap((p) => p?.[list] ?? []).filter(isMe);
  const roles = (f) => f.members.filter((m) => m.name === nameOf(l.of)).map((m) => `${m.org}:${m.level}:${m.role}`).sort().join('|');
  switch (l.kind) {
    case 'told': return mine(facts, 'versions').length > mine(before, 'versions').length;
    case 'heard': return mine(facts, 'reviews').filter((r) => (l.says === 'good' ? r.says === 'looks_good' : r.says === 'needs_changes')).length > mine(before, 'reviews').filter((r) => (l.says === 'good' ? r.says === 'looks_good' : r.says === 'needs_changes')).length;
    case 'asked': {
      const asks = (f) => (f.passages[l.passage]?.asks ?? []).filter((a) => isMe(a) && (a.to === nameOf(l.to) || a.what === 'review')).length;
      return asks(facts) > asks(before);
    }
    // A person who joins as new gives their own name, which may not be the plan's.
    case 'joined': return facts.members.length > before.members.length;
    case 'role': return roles(facts) !== roles(before) && roles(facts) !== '';
    case 'left': return !facts.members.some((m) => m.name === nameOf(l.of) && m.org === org);
    case 'finished': return facts.passages[l.passage]?.done === true;
    case 'language': return facts.languages.length > before.languages.length;
    default: return null;
  }
}

/** What code does (people-facts.mjs `do`) when a turn did not leave it, so that the next person has work; or null. */
export function repairOf(turn, plan) {
  const l = turn.leaves, me = plan.people.find((p) => p.id === turn.who);
  if (!l?.passage || !me || me.language !== 'A') return null;
  // For who came in as new the fixture's translator does it: code has no way in as them.
  const as = me.account === 'new' ? 'TRANS' : me.account;
  if (l.kind === 'told') return { act: 'record', as, passage: l.passage };
  if (l.kind === 'heard') return { act: 'review', as, passage: l.passage, says: l.says === 'good' ? 'looks_good' : 'needs_changes', words: l.says === 'good' ? '' : 'Please say this again' };
  const to = plan.people.find((p) => p.id === l.to)?.account;
  return l.kind === 'asked' && to && to !== 'new' ? { act: 'ask', as, passage: l.passage, to, kind: 'record' } : null;
}

/**
 * Which turns can start now: their earlier turns ended, and the phone is free. One phone does its turns in the plan's
 * order, also when two people share it. `ended` and `busy` are sets of turn ids.
 */
export function readyTurns(plan, ended, busy) {
  const phone = (t) => { const p = plan.people.find((x) => x.id === t.who); return p.shares ?? p.id; };
  const inUse = new Set(plan.turns.filter((t) => busy.has(t.id)).map(phone)), out = [];
  for (const t of plan.turns) {
    if (ended.has(t.id) || busy.has(t.id) || inUse.has(phone(t))) continue;
    inUse.add(phone(t));
    if (t.after.every((a) => ended.has(a))) out.push(t);
  }
  return out;
}

/** The story that runs when no planner's plan could be used, so that a week is never empty. In a small run, its first two turns. */
export function spareRaw(small = false) {
  const who = (id, name, account, speaks, life, more = {}) => ({ id, name, account, language: 'A', phone: 'phone', speaks, reads: 'all', life, ...more });
  const amina = who('amina', 'Amina', 'TRANS', 'sw', 'You are Amina, 30. You tell the stories of Luke in your language, Kisiri. You read Swahili. In the afternoon you work at home, where there is no internet.');
  const samuel = who('samuel', 'Samuel', 'REV', 'en', 'You are Samuel, 61, a respected elder. You listen to the stories in Kisiri and say what to do better. You read simple English.');
  const first = [
    { id: '1', week: 1, who: 'amina', after: [], news: '', offline: true, features: ['record-passage'], leaves: { kind: 'told', passage: 'P-NEW' }, reaches: { who: 'samuel', words: 'Luke 13:1-9' },
      wish: 'It is afternoon, and there is no internet at home. Your team waits for the story of the fig tree that has no fruit, Luke chapter 13, verses 1 to 9. You know it by heart. Say it in your language and give it to the team.' },
    { id: '2', week: 1, who: 'samuel', after: ['1'], news: 'Amina called you: "I told a new story, the fig tree, Luke 13 from verse 1. Please hear it and say what I can do better."', features: ['check-says-change'], leaves: { kind: 'heard', passage: 'P-NEW', says: 'change' }, reaches: { who: 'amina', words: 'Luke 13:1-9' },
      wish: 'Listen to it. It is good, but the end is too quiet. Let Amina know, so that it can be said again.' }
  ];
  const base = { situation: 'A small team tells the stories of Luke in Kisiri, a language of the hills. One storyteller works without internet in the afternoon, an elder listens, and a driver from the next town wants to help.',
    possible: 'Small teams with one or two storytellers, an elder who listens and patchy internet are the usual case.', orgs: { one: NAMES.org, two: null }, languages: { A: 'Kisiri', B: 'Velani', C: null } };
  if (small) return { ...base, people: [amina, samuel], turns: first };
  return { ...base,
    people: [amina, samuel,
      who('grace', 'Grace', 'ADMIN', 'en', 'You are Grace, 52. You run a small organization that puts Bible stories into the languages of the hills. You work on a laptop and open this app once a week.', { phone: 'wide' }),
      who('daniel', 'Daniel', 'COORD', 'fr', 'You are Daniel, 45. You lead the team. You read French. You share out the work and see that nothing stands still.'),
      who('ruth', 'Ruth', 'TREV', 'es', 'You are Ruth, 39. You tell stories in Kisiri, and you listen to what others told. You read Spanish.'),
      who('yusuf', 'Yusuf', 'new', 'ar', 'You are Yusuf, 27, a driver who tells stories well. You read Arabic, from right to left. You never opened this app before today.')],
    turns: [...first,
      { id: '3', week: 1, who: 'daniel', after: [], news: '', features: ['ask-one-person'], leaves: { kind: 'asked', passage: 'P-S', to: 'ruth' }, reaches: { who: 'ruth', words: 'Luke 12:35-48' }, wish: 'Nobody tells the story of Luke chapter 12, verses 35 to 48, yet (the servants who wait for their master). Ruth has time. Let Ruth know, here in this app, that you hope for this story.' },
      { id: '4', week: 1, who: 'daniel', after: ['3'], news: '', features: ['bring-one-person'], leaves: null, wish: 'Yusuf, a driver from the next town, wants to tell stories with your team. He has this app on his phone since today. Do what is needed so that he can come in, and send him what he needs.' },
      { id: '5', week: 2, who: 'yusuf', after: ['4'], news: '', message: { from: 'daniel', turn: '4' }, features: ['come-in-by-message'], leaves: { kind: 'joined' }, wish: 'Come in to the team, until you see the work of the team in front of you.' },
      { id: '6', week: 2, who: 'ruth', after: ['3'], news: 'Daniel called you: "I hope for a story from you. You find it in the app."', features: ['record-passage', 'verses-on-parts'], leaves: { kind: 'told', passage: 'P-S' }, wish: 'Find out which story, say it in your language, and give it to the team. Let the team see which verse each bit of it holds.' },
      { id: '7', week: 3, who: 'amina', after: ['2'], news: 'Samuel called you: "I heard your story of the fig tree. I left you a word about it."', features: ['answer-feedback', 'say-about-version'], leaves: { kind: 'told', passage: 'P-NEW' }, wish: 'Find out what Samuel says about it, do it, and give the better one to the team.' },
      { id: '8', week: 3, who: 'yusuf', after: ['5'], news: 'Daniel called you: "Welcome! Please take the story in Luke 12, from verse 49 to verse 59."', features: ['record-passage', 'study-first'], leaves: { kind: 'told', passage: 'P-T' }, wish: 'Learn what this story is about, say it in your language, and give it to the team.' },
      { id: '9', week: 3, who: 'grace', after: [], news: '', features: ['checks-questions'], leaves: null, wish: 'You want that everybody who listens to a story in Kisiri answers the same thing: "Would your grandmother understand it?" Set this up for the first listening, the one that a teammate does.' },
      { id: '10', week: 4, who: 'samuel', after: ['7', '9'], news: 'Amina called you: "I told the fig tree again, as you said."', features: ['check-says-good', 'who-listens'], leaves: { kind: 'heard', passage: 'P-NEW', says: 'good' }, wish: 'Hear the new one together with your two sons. It is good now. Let the team know, and who heard it with you.' },
      { id: '11', week: 4, who: 'daniel', after: ['4'], news: '', features: ['history', 'check-says-good'], leaves: { kind: 'finished', passage: 'P-CHECK' }, wish: 'The story of Luke chapter 15, verses 1 to 10 (the lost sheep) was heard by your team and by the village. You heard it too, and you are happy with it. Do what is left, until this story is finished.' },
      { id: '12', week: 4, who: 'grace', after: ['9', '10', '11'], news: '', features: ['reports', 'report-file'], leaves: null, wish: 'The church that pays for this work wants a page with numbers: how far Kisiri is. Find them, and take them out as a file that you can send.' }] };
}
