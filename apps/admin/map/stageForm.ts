/** The panel of one stage (docs/stage-map.md): its name, rules, exits and settings, how it does, and what waits there. */
import { type IssueSource } from './checks';
import { capital, esc, icon, optionsHtml } from './dom';
import type { Editor } from './editor';
import { CLAUDE_MAY, clearLine, freshId, kindOf, likeOf, listOf, MAIN_FIELD, refusal, stageOf, WHEN, type Field, type Stage } from './model';
import { applySteps } from './steps';

const FROM: Record<IssueSource, string> = {
  failure: 'App and server failures', sent: 'Reports and emails', film: 'Checks of the films', night: 'Nightly tests', research: "Claude's research", person: 'A person wrote it'
};

const field = (id: string, data: string, value: unknown, label: string, off: string, placeholder = '') =>
  `<textarea id="${id}" ${data} rows="1" aria-label="${esc(label)}" placeholder="${esc(placeholder)}"${off}>${esc(value)}</textarea>`;
const button = (data: string, label: string, drawing: Parameters<typeof icon>[0], off: string) => `<button class="ic" ${data} aria-label="${label}" title="${label}"${off}>${icon(drawing)}</button>`;

export function stageHtml(editor: Editor, stage: Stage): string {
  const map = editor.shown;
  const kind = kindOf(map, stage.kind);
  const off = editor.free ? '' : ' disabled';
  const main = kind.fields.find((f) => f.key === MAIN_FIELD[kind.like])!;
  return field('f_name', 'data-top="name"', stage.name, 'Name', off)
    + field('f_line', 'data-top="line"', stage.line, 'Line under the name', off, 'One short line')
    + `<div id="found">${foundHtml(editor, stage)}</div>`
    + `<h3>${esc(main.label)}</h3>${field(`f_${main.key}`, `data-setting="${main.key}"`, stage.settings[main.key], main.label, off, 'Write here')}`
    + (kind.like === 'check' ? rulesHtml(stage, off) : '')
    + howItDoes(editor, stage) + waitsHtml(editor, stage)
    + (kind.like === 'end' ? '' : exitsHtml(editor, stage, off))
    + `<h3>Settings</h3>${kind.fields.filter((f) => f !== main).map((f) => settingHtml(editor, stage, f, off)).join('')}<datalist id="whens">${WHEN.map((w) => `<option>${esc(w)}</option>`).join('')}</datalist>`
    + (stage.adminCanChange ? `<p class="hint">An admin can change this on the dashboard today: ${esc(stage.adminCanChange.join(', ').toLowerCase())}.</p>` : '')
    + (stage.where ? `<p class="hint">For a developer, this is now in: ${esc(stage.where)}</p>` : '')
    + `<p class="last"><button class="quiet" data-copy${off}>Copy</button><button class="quiet red" data-remove${off}>Remove</button></p>`;
}

export const foundHtml = (editor: Editor, stage: Stage) => editor.findings.filter((f) => f.stage === stage.id).map(findingHtml).join('');
export const findingHtml = (f: Editor['findings'][number]) => `<div class="find${f.bad ? ' bad' : ''}" data-finding="${esc(f.key)}"><p>${esc(f.text)}</p><button data-see="${esc(f.stage)}">Show</button><button data-ask>Ask Claude</button>${f.bad ? '' : '<button data-hide>Hide</button>'}</div>`;

function rulesHtml(stage: Stage, off: string): string {
  const exits = stage.exits.map((e) => [e.id, capital(e.label)] as const);
  const groups = (stage.rules ?? []).map((group, g) => {
    const rules = group.any.map((rule, i) => `<li data-rule="${i}"${rule.locked || off ? '' : ' draggable="true"'}>`
      + field(`r${g}_${i}`, `data-text="${g},${i}"`, rule.text, 'Rule', rule.locked ? ' disabled' : off, 'Write a rule')
      + (rule.locked ? `<span class="lk" title="This rule protects the data of the teams">${icon('lock')}</span>` : button(`data-drop-rule="${g},${i}"`, 'Remove this rule', 'close', off)) + '</li>').join('');
    return `<div class="grp" data-group="${g}"><div class="h"><select id="g${g}" data-result="${g}" aria-label="Result"${off}>${optionsHtml(exits, group.to)}</select><span>when one is true:</span>`
      + `${g ? button(`data-earlier="${g}"`, 'Look at these rules earlier', 'up', off) : ''}</div><ul>${rules}</ul><button class="add" data-add-rule="${g}"${off}>+ Rule</button></div>`;
  }).join('');
  const without = stage.exits.find((e) => e.id !== stage.otherwise && !(stage.rules ?? []).some((g) => g.to === e.id)) ?? stage.exits.find((e) => !(stage.rules ?? []).some((g) => g.to === e.id));
  return `${groups}<div class="grp"><div class="h"><span class="none">None is true:</span><select id="otherwise" data-otherwise aria-label="When no rule is true"${off}>${optionsHtml(exits, stage.otherwise ?? '')}</select></div></div>`
    + ((stage.rules ?? []).length > 1 ? '<p class="hint">The map looks at the groups from the top. The first group with a true rule decides.</p>' : '')
    + (without ? `<button class="add" data-add-group="${esc(without.id)}"${off}>+ Rules for "${esc(without.label)}"</button>` : '');
}

function howItDoes(editor: Editor, stage: Stage): string {
  const { live } = editor;
  const cost = live.cost[stage.id];
  const facts = [...(live.facts[stage.id] ?? []), ...(cost ? [`Claude used $${cost < 1 ? cost.toFixed(2) : Math.round(cost)} of tokens here in the last ${live.days} days, at API prices.`] : [])];
  const { now, old, none } = live.youtube;
  if (stage.id === 'youtube' && now + old + none) facts.push(`${now} videos have the newest film. ${old} have an older film. ${none} are not on YouTube yet.`);
  return (facts.length ? `<h3>How it does</h3>${facts.map((f) => `<p>${esc(f)}</p>`).join('')}` : '')
    + (stage.note ? `<h3>${esc(stage.note[0])}</h3><p>${esc(stage.note[1])}</p>` : '');
}
function waitsHtml(editor: Editor, stage: Stage): string {
  const issues = Object.entries(editor.live.issues[stage.id] ?? {}) as [IssueSource, number[]][];
  if (!issues.length) return '';
  return '<h3>What waits here</h3>' + issues.map(([from, list]) => `<p class="hint">${FROM[from]}: ${list.length}</p><div class="ids">${list.map((n) => `<a href="${esc(editor.host.issueLink(n))}">LAN-${n}</a>`).join('')}</div>`).join('');
}

function exitsHtml(editor: Editor, stage: Stage, off: string): string {
  const map = editor.shown;
  const like = likeOf(map, stage);
  const goals: [string, string][] = [['', 'Nowhere yet'], ...map.stages.filter((s) => likeOf(map, s) !== 'source' && s !== stage).map((s): [string, string] => [s.id, `→ ${s.name}`])];
  const rows = stage.exits.map((e, i) => `<div class="ex"><input id="e${i}" data-exit-name="${i}" aria-label="Name of the exit" value="${esc(e.label)}"${off}>`
    + `<select id="t${i}" data-exit-to="${i}" aria-label="Goes to"${off}>${optionsHtml(goals, e.to ?? '')}</select>${stage.exits.length > 1 ? button(`data-drop-exit="${i}"`, 'Remove this exit', 'close', off) : ''}</div>`).join('');
  return `<h3>${like === 'person' ? 'Buttons' : 'Where work goes'}</h3>${rows}${like === 'source' ? '' : `<button class="add" data-add-exit${off}>+ ${like === 'person' ? 'Button' : 'Exit'}</button>`}`;
}

function settingHtml(editor: Editor, stage: Stage, f: Field, off: string): string {
  const value = stage.settings[f.key];
  const id = `f_${f.key}`;
  if (f.type === 'yesno') return `<label class="chk"><input type="checkbox" id="${id}" data-setting="${f.key}"${value ? ' checked' : ''}${off}>${esc(f.label)}</label>`;
  let input: string;
  if (f.type === 'many') input = `<div>${CLAUDE_MAY.map((o, i) => `<label class="chk"><input type="checkbox" id="${id}${i}" data-many="${f.key}" value="${esc(o)}"${listOf(value as string[]).includes(o) ? ' checked' : ''}${off}>${esc(o)}</label>`).join('')}</div>`;
  else if (f.type === 'stage') input = `<select id="${id}" data-setting="${f.key}"${off}>${optionsHtml([['', 'No stage'], ...editor.shown.stages.filter((s) => s !== stage).map((s): [string, string] => [s.id, s.name])], String(value ?? ''))}</select>`;
  else if (f.type === 'one') input = `<select id="${id}" data-setting="${f.key}"${off}>${optionsHtml(f.options ?? [], String(value ?? ''))}</select>`;
  else if (f.type === 'long') input = field(id, `data-setting="${f.key}"`, value, f.label, off, 'Not set');
  else input = `<input id="${id}" data-setting="${f.key}" value="${esc(value)}" placeholder="Not set"${f.type === 'number' ? ' inputmode="numeric"' : ''}${f.type === 'pick' ? ' list="whens"' : ''}${off}>`;
  return `<div class="row"><label for="${id}">${esc(f.label)}</label>${input}</div>`;
}

/** What a changed field of the panel does. Answers false when the change is refused and the field goes back. */
export function changeField(editor: Editor, stage: Stage, at: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
  const { map } = editor;
  const d = at.dataset;
  const ticked = at instanceof HTMLInputElement && at.type === 'checkbox';
  const value = at.value;
  const pair = (s: string) => s.split(',').map(Number) as [number, number];
  let what = `Changed "${stage.name}"`;
  let change: () => void;
  if (d.exitTo !== undefined) {
    const exit = stage.exits[Number(d.exitTo)]!;
    const to = stageOf(map, value);
    const why = to ? refusal(map, stage, exit, to) : '';
    if (why) { editor.say(why); at.value = exit.to ?? ''; return false; }
    what = to ? `Connected "${stage.name}" to "${to.name}"` : `Removed the line "${exit.label}"`;
    change = () => { exit.to = to?.id ?? null; clearLine(exit); };
  } else if (d.top === 'name' || d.top === 'line') change = () => { stage[d.top as 'name' | 'line'] = value.trim(); };
  else if (d.many) {
    const list = new Set(listOf(stage.settings[d.many] as string[]));
    if ((at as HTMLInputElement).checked) list.add(value); else list.delete(value);
    change = () => { stage.settings[d.many!] = CLAUDE_MAY.filter((c) => list.has(c)); };
  } else if (d.setting) change = () => { stage.settings[d.setting!] = ticked ? (at as HTMLInputElement).checked : value; };
  else if (d.text) {
    const [g, i] = pair(d.text);
    what = `Changed a rule of "${stage.name}"`;
    change = () => { stage.rules![g]!.any[i]!.text = value.trim(); };
  } else if (d.result) {
    // Two groups never have the same result: they change places.
    change = () => {
      const group = stage.rules![Number(d.result)]!;
      const other = stage.rules!.find((r) => r !== group && r.to === value);
      if (other) other.to = group.to;
      group.to = value;
    };
  } else if (d.otherwise !== undefined) change = () => { stage.otherwise = value; };
  else if (d.exitName) change = () => { stage.exits[Number(d.exitName)]!.label = value; };
  else return false;
  // A text field keeps its place: the next press must reach the button that it was meant for.
  const redraw = at instanceof HTMLSelectElement || ticked;
  editor.commit(what, change, { panel: redraw });
  if (redraw) editor.el(at.id)?.focus({ preventScroll: true });
  else { const found = editor.el('found'); if (found) found.innerHTML = foundHtml(editor, stage); }
  return true;
}

/** What a button of the panel does. */
export function pressButton(editor: Editor, stage: Stage, d: DOMStringMap): void {
  const rules = stage.rules ?? [];
  const focus = (id: string) => { const el = editor.el<HTMLInputElement>(id); el?.focus(); el?.select?.(); el?.scrollIntoView({ block: 'nearest' }); };
  if (d.addRule) {
    const group = rules[Number(d.addRule)]!;
    editor.commit(`Added a rule to "${stage.name}"`, () => { group.any.push({ text: '' }); });
    focus(`r${d.addRule}_${group.any.length - 1}`);
  } else if (d.dropRule) {
    const [g, i] = d.dropRule.split(',').map(Number) as [number, number];
    editor.commit(`Removed a rule of "${stage.name}"`, () => { rules[g]!.any.splice(i, 1); if (!rules[g]!.any.length) rules.splice(g, 1); });
  } else if (d.earlier) {
    const g = Number(d.earlier);
    editor.commit(`Changed the order of the rules of "${stage.name}"`, () => { rules.splice(g - 1, 0, ...rules.splice(g, 1)); });
  } else if (d.addGroup) {
    editor.commit(`Added rules to "${stage.name}"`, () => { (stage.rules ??= []).push({ to: d.addGroup!, any: [{ text: '' }] }); });
    focus(`r${(stage.rules ?? []).length - 1}_0`);
  } else if (d.addExit !== undefined) {
    editor.commit(`Added an exit to "${stage.name}"`, (map) => { stage.exits.push({ id: freshId(map, 'e'), label: 'new exit', to: null }); });
    focus(`e${stage.exits.length - 1}`);
  } else if (d.dropExit) {
    const exit = stage.exits[Number(d.dropExit)]!;
    const applied = applySteps(editor.map, [{ op: 'remove_exit', stage: stage.id, exit: exit.id }]);
    if (applied.refused !== undefined) editor.say('This exit holds a locked rule.');
    else editor.commit(`Removed the exit "${exit.label}"`, () => { editor.map = applied.map; });
  } else if (d.copy !== undefined) editor.hand.copyStage(stage.id);
  else if (d.remove !== undefined) editor.hand.removeStage(stage.id);
}

/** A rule can move to another group, or to another place in its group. */
export function moveRule(editor: Editor, stage: Stage, from: [group: number, rule: number], to: [group: number, rule: number]): void {
  editor.commit(`Moved a rule of "${stage.name}"`, () => {
    const rules = stage.rules!;
    const goal = rules[to[0]]!;
    const [rule] = rules[from[0]]!.any.splice(from[1], 1);
    if (rule) goal.any.splice(Math.min(to[1], goal.any.length), 0, rule);
    stage.rules = rules.filter((g) => g.any.length);
  });
}
