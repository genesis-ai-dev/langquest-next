// The eyes and the finger of a person on the app's page, put into the page before the app loads (phone-server.ts).
// `look` lists what a sighted person sees now, in the page's order: what can be tapped, typed in or read, with the
// words that are drawn on it. A button with only a drawing has no words here, though the page keeps a name for a screen
// reader: an agent that read that name would find what a person cannot. The page's own names (`label`, `id`) are only
// for the record a developer reads later.
//
// Everything is inside installEyes: Playwright sends the function's source to the page, so it can use nothing outside it.

export type Kind = 'button' | 'tab' | 'link' | 'switch' | 'checkbox' | 'choice' | 'slider' | 'field' | 'text' | 'title' | 'picture' | 'busy';

export interface Seen {
  kind: Kind;
  /** The words drawn on it, each block of text apart. One the screen shortens ends in "…". */
  words: string[];
  /** Whether it has a drawing or a picture. */
  drawing: boolean;
  /** Switched on, ticked or chosen; null for what has no such state. */
  on: boolean | null;
  /** Turned off, and drawn so that a person can see it: pale or half see-through. */
  grey: boolean;
  /** A field's text (as dots when it hides it), the grey words in an empty one, and whether the cursor is in it. */
  value: string;
  hint: string;
  typing: boolean;
  /** The part that shows, in the page's px (1 px is 1 pt on a phone). */
  x: number; y: number; w: number; h: number;
  /** Its whole size, and whether it is a link inside a line of text, which no rule about size covers. */
  fullW: number; fullH: number; inline: boolean;
  /** For the record only, never for the agent: the name a screen reader says, and the test id. */
  label: string; id: string;
}

export interface Look { items: Seen[]; width: number; height: number }

export type Way = 'up' | 'down' | 'left' | 'right';

export interface Spot { x: number; y: number }

export interface Eyes {
  look(): Look;
  /** Where a finger lands on item `i` of the last look; null when it is not on the screen any more. */
  point(i: number): Spot | null;
  /** A swipe of a finger over the list or page around item `i`, or the biggest one showing. Null when nothing there scrolls. */
  swipe(way: Way, i: number | null): { from: Spot; to: Spot } | null;
  /** How far the list of the last `swipe` is scrolled. */
  scrolled(): number;
  /** How long nothing has changed on the screen (ms), when the last change was (ms since 1970), and whether a wheel turns. */
  quiet(): { ms: number; changedAt: number; busy: boolean };
  /** Blur every block of words but the parts of it that this person reads; `sharp` takes it back. */
  blur(known: [block: string, parts: string[]][]): void;
  sharp(): void;
  /** Whether the cursor is in a field. */
  typing(): boolean;
}

/** `closed`: the words of the settings that are closed to agents. What carries one is taken off the screen. */
export function installEyes(closed: string[]): void {
  const g = globalThis as { __eyes?: Eyes };
  if (g.__eyes) return;
  const shut = new Set(closed);
  const PRESS = '[role=button],[role=tab],[role=link],[role=switch],[role=checkbox],[role=radio],[role=slider],[role=menuitem],a[href],button';
  const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]),textarea,select,[contenteditable=true],[role=textbox],[role=searchbox]';
  const KINDS: Record<string, Kind> = { tab: 'tab', link: 'link', switch: 'switch', checkbox: 'checkbox', radio: 'choice', slider: 'slider' };
  // React Native's turning wheel, and the app's own bar that runs with no end. Its other bars say how far something is.
  const WHEEL = '[role=progressbar][aria-valuemax="1"],[role=progressbar][aria-busy=true]';
  const BLUR = 'data-eyes-blur';
  const tidy = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

  // ---- what changed, and when ----
  let changed = performance.now();
  // A clock or a level meter that runs is not a screen that still loads: only its digits, or parts of a drawing, change.
  const noDigits = (s: string | null) => (s ?? '').replace(/[\d:.,\s]/g, '');
  const matters = (m: MutationRecord): boolean => {
    const el = m.target.nodeType === 1 ? m.target as Element : m.target.parentElement;
    if (!el) return m.type === 'childList';
    if (el.closest('svg,script,style,head')) return false;
    if (m.type === 'characterData') return noDigits(m.oldValue) !== noDigits(m.target.nodeValue);
    if (m.type === 'attributes') return m.oldValue !== el.getAttribute(m.attributeName!);
    return [...m.addedNodes, ...m.removedNodes].some((n) => n.nodeType === 1 || noDigits(n.nodeValue) !== '');
  };
  new MutationObserver((all) => { if (all.some(matters)) changed = performance.now(); }).observe(document, {
    subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeOldValue: true,
    attributeFilter: ['aria-checked', 'aria-selected', 'aria-disabled', 'aria-expanded', 'aria-pressed', 'disabled']
  });

  // ---- what shows ----
  type Box = { left: number; top: number; right: number; bottom: number };
  let styles = new Map<Element, CSSStyleDeclaration>();
  const css = (el: Element): CSSStyleDeclaration => {
    let s = styles.get(el);
    if (!s) styles.set(el, (s = getComputedStyle(el)));
    return s;
  };
  const drawn = (el: Element): boolean => { const s = css(el); return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05; };
  const allDrawn = (el: Element): boolean => { for (let e: Element | null = el; e; e = e.parentElement) if (!drawn(e)) return false; return true; };
  /** The part of an element inside the window and every area that cuts it; null when none is left. */
  const showing = (el: Element): Box | null => {
    const box = el.getBoundingClientRect();
    const b = { left: Math.max(0, box.left), top: Math.max(0, box.top), right: Math.min(innerWidth, box.right), bottom: Math.min(innerHeight, box.bottom) };
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const s = css(e);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = e.getBoundingClientRect();
      if (s.overflowX !== 'visible') { b.left = Math.max(b.left, c.left); b.right = Math.min(b.right, c.right); }
      if (s.overflowY !== 'visible') { b.top = Math.max(b.top, c.top); b.bottom = Math.min(b.bottom, c.bottom); }
    }
    return b.right - b.left >= 2 && b.bottom - b.top >= 2 ? b : null;
  };
  /** Whether an element paints over what is under it. A sheet's half-dark cover counts: what is under it is out of reach. */
  const paints = (el: Element): boolean => {
    if (/^(img|video|canvas|iframe|input|textarea)$/i.test(el.tagName) || (el instanceof SVGElement && el.tagName !== 'svg')) return true;
    const s = css(el);
    if (s.backgroundImage !== 'none') return true;
    const c = /^rgba?\(([^)]+)\)$/.exec(s.backgroundColor)?.[1]?.split(/[,/]\s*/) ?? [];
    return s.backgroundColor !== 'transparent' && (c.length < 4 || Number(c[3]) >= 0.2);
  };
  const SPOTS = [[0.5, 0.5], [0.12, 0.5], [0.88, 0.5], [0.5, 0.12], [0.5, 0.88]] as const;
  /** Whether some of it shows and nothing painted lies over that. */
  const onTop = (el: Element, b: Box): boolean => SPOTS.some(([fx, fy]) => {
    for (const hit of document.elementsFromPoint(b.left + (b.right - b.left) * fx, b.top + (b.bottom - b.top) * fy)) {
      if (el.contains(hit) || hit.contains(el)) return true;
      if (paints(hit)) return false;
    }
    return false;
  });
  // elementsFromPoint passes over what takes no touches, a toast for example, so everything takes them while we look.
  const looking = <T>(run: () => T): T => {
    const all = document.createElement('style');
    all.textContent = '*{pointer-events:auto!important}';
    document.head.append(all);
    styles = new Map();
    try { return run(); } finally { all.remove(); styles = new Map(); }
  };

  const rgb = (c: string): number[] => (/^rgba?\(([^)]+)\)$/.exec(c)?.[1]?.split(/[,/]\s*/) ?? []).map(Number);
  /** The contrast of two colours, as the rules for accessibility count it: 1 to 21. */
  const contrast = (one: number[], two: number[]): number => {
    const light = (c: number[]) => [0.2126, 0.7152, 0.0722].reduce((n, k, i) => { const v = (c[i] ?? 0) / 255; return n + k * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
    const [a, b] = [light(one), light(two)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  /** The colour behind an element: its own, or that of the nearest thing it lies in. */
  const paperOf = (el: Element | null): number[] => {
    for (let e = el; e; e = e.parentElement) { const c = rgb(css(e).backgroundColor); if (c.length === 3 || (c[3] ?? 0) > 0.9) return c; }
    return [255, 255, 255];
  };
  /** A drawing in a solid round spot, on a row that is itself the button: it looks like a button of its own, so a person may press it. */
  const spotOf = (svg: Element): Element | null => {
    const el = svg.parentElement!;
    const { width, height } = el.getBoundingClientRect();
    return width >= 32 && width <= 72 && Math.abs(width - height) < 2 && parseFloat(css(el).borderTopLeftRadius) >= width / 2
      && rgb(css(el).backgroundColor).length === 3 && contrast(rgb(css(el).backgroundColor), paperOf(el.parentElement)) >= 3 ? el : null;
  };
  /** Whether what is turned off also looks it. A person taps what looks ready, so the phone may not say otherwise. */
  const pale = (el: Element): boolean => {
    let through = 1;
    for (let e: Element | null = el; e; e = e.parentElement) through *= Number(css(e).opacity);
    if (through < 0.75) return true;
    const mark = [...el.querySelectorAll('*'), el].find((e) => ownText(e) || (e.tagName === 'svg' && !el.innerHTML.includes('dir="auto"')));
    if (!mark) return false;
    const ink = rgb(mark.tagName === 'svg' ? css(mark).stroke : css(mark).color);
    return ink.length >= 3 && contrast(ink, paperOf(mark)) < 3;
  };

  // ---- words ----
  const ownText = (el: Element): boolean => [...el.childNodes].some((n) => n.nodeType === 3 && tidy(n.nodeValue) !== '');
  /** The words of a block as drawn: one shortened with "…" ends where the screen ends it. */
  const wordsOf = (el: Element): string => {
    const all = tidy((el as HTMLElement).innerText ?? el.textContent);
    let clamp: Element | null = null;
    for (let e: Element | null = el; e && !clamp; e = e.parentElement) {
      const s = css(e);
      if (s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none')) clamp = e;
      else if (s.display !== 'inline') break;
    }
    if (!clamp || (clamp.scrollWidth <= clamp.clientWidth + 1 && clamp.scrollHeight <= clamp.clientHeight + 1)) return all;
    const box = clamp.getBoundingClientRect();
    const room = css(clamp).direction === 'rtl' ? Infinity : box.right - parseFloat(css(clamp).fontSize) * 0.8;
    let kept = '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.nodeValue ?? '';
      const range = document.createRange();
      let fits = 0;
      for (let at = 1; at <= text.length; at++) {
        range.setStart(n, at - 1); range.setEnd(n, at);
        const r = range.getBoundingClientRect();
        if (r.width && (r.bottom > box.bottom + 2 || (r.right > room && r.bottom > box.bottom - r.height * 0.9))) break;
        fits = at;
      }
      kept += text.slice(0, fits);
      if (fits < text.length) break;
    }
    return `${tidy(kept)}…`;
  };
  const fieldWords = (el: Element): { value: string; hint: string } => {
    const f = el as HTMLInputElement;
    if (el.tagName === 'SELECT') return { value: tidy((el as unknown as HTMLSelectElement).selectedOptions[0]?.textContent), hint: '' };
    if (typeof f.value !== 'string') return { value: tidy(f.textContent), hint: '' };
    return { value: f.type === 'password' ? '•'.repeat(f.value.length) : f.value, hint: f.value ? '' : tidy(f.placeholder) };
  };

  // ---- the look ----
  let els: Element[] = [];
  const kindOf = (el: Element): Kind | null => {
    if (el.matches(FIELD)) return 'field';
    const role = el.getAttribute('role') ?? '';
    if (el.matches('input[type=checkbox]')) return role === 'switch' ? 'switch' : 'checkbox';
    if (el.matches('input[type=radio]')) return 'choice';
    if (el.matches('input[type=range]')) return 'slider';
    if (el.matches(PRESS)) return KINDS[role] ?? (el.tagName === 'A' ? 'link' : 'button');
    // Something with no role that still answers a tap, as the app's own rows can be.
    return el.getAttribute('tabindex') === '0' && css(el).cursor === 'pointer' ? 'button' : null;
  };
  const look = (): Look => looking(() => {
    const items: Seen[] = [];
    els = [];
    const add = (el: Element, kind: Kind, b: Box): Seen => {
      const full = el.getBoundingClientRect();
      const says = (name: string) => el.getAttribute(name);
      const state = says('aria-checked') ?? says('aria-selected') ?? says('aria-pressed');
      const item: Seen = {
        kind, words: [], drawing: false,
        on: el instanceof HTMLInputElement && /^(checkbox|radio)$/.test(el.type) ? el.checked : state === null ? null : state === 'true',
        grey: (says('aria-disabled') === 'true' || el.hasAttribute('disabled')) && pale(el),
        ...(kind === 'field' ? fieldWords(el) : { value: '', hint: '' }), typing: kind === 'field' && document.activeElement === el,
        x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.right - b.left), h: Math.round(b.bottom - b.top),
        fullW: Math.round(full.width * 10) / 10, fullH: Math.round(full.height * 10) / 10, inline: css(el).display === 'inline',
        label: tidy(says('aria-label')).slice(0, 120), id: says('data-testid') ?? ''
      };
      items.push(item);
      els.push(el);
      return item;
    };
    const walk = (el: Element, into: Seen | null, inText: boolean, heading: boolean): void => {
      if (/^(script|style|noscript|head)$/i.test(el.tagName) || !drawn(el)) return;
      const box = () => { const b = showing(el); return b && onTop(el, b) ? b : null; };
      const kind = kindOf(el);
      // The switch drawn on a row that is itself the switch is one thing to a person.
      if (kind && into && into.kind === kind && /^(switch|checkbox|choice)$/.test(kind)) { into.drawing = true; return; }
      if (kind) {
        const b = box();
        if (b) {
          const at = items.length;
          const item = add(el, kind, b);
          if (kind === 'field') return;
          if (ownText(el)) item.words.push(wordsOf(el));
          for (const c of el.children) walk(c, item, ownText(el), false);
          // Its edge alone shows, with nothing on it yet.
          if (!item.words.length && !item.drawing && item.h < item.fullH * 0.5) { items.splice(at, 1); els.splice(at, 1); return; }
          if (item.words.some((w) => shut.has(w))) { items.splice(at); els.splice(at); (el as HTMLElement).style.setProperty('visibility', 'hidden', 'important'); }
          return;
        }
      }
      if (el.matches(WHEEL)) { const b = box(); if (b) add(el, 'busy', b); return; }
      if (/^(svg|img|canvas|video|iframe)$/i.test(el.tagName) || (css(el).backgroundImage.startsWith('url') && !ownText(el))) {
        const b = box();
        if (!b) return;
        const drawnWords = el.tagName === 'svg' ? [...el.querySelectorAll('text')].map((t) => tidy(t.textContent)).filter(Boolean) : [];
        const spot = into?.words.length ? spotOf(el) : null;
        if (spot && !els.includes(spot)) { const p = add(spot, 'picture', b); p.drawing = true; }
        if (into) { into.drawing = true; into.words.push(...drawnWords); return; }
        // A small drawing beside words is part of them; a big one is something to look at.
        if (b.right - b.left >= 40 && b.bottom - b.top >= 40) { const p = add(el, 'picture', b); p.drawing = true; p.words = drawnWords; }
        return;
      }
      const isHeading = heading || el.getAttribute('role') === 'heading' || /^H[1-6]$/.test(el.tagName);
      let text = inText;
      if (!inText && ownText(el)) {
        text = true;
        const b = box();
        // Less than half of a line under the edge of a list is not something a person reads.
        const full = el.getBoundingClientRect();
        const words = b && (b.bottom - b.top >= full.height * 0.5 || b.bottom - b.top > 40) ? wordsOf(el) : '';
        if (words && into) into.words.push(words);
        else if (words) add(el, isHeading ? 'title' : 'text', b!).words = [words];
      }
      for (const c of el.children) walk(c, into, text, isHeading);
    };
    walk(document.body, null, false, false);
    return { items, width: innerWidth, height: innerHeight };
  });

  // ---- the finger ----
  const point = (i: number): Spot | null => {
    const el = els[i];
    if (!el?.isConnected) return null;
    styles = new Map();
    const b = allDrawn(el) ? showing(el) : null;
    if (!b || !looking(() => onTop(el, b))) return null;
    const at = (fx: number, fy: number) => ({ x: b.left + (b.right - b.left) * fx, y: b.top + (b.bottom - b.top) * fy });
    // The middle, as a finger aims, or the nearest part of it that is not a button inside it.
    const mine = (p: Spot) => {
      const hit = document.elementFromPoint(p.x, p.y);
      if (!hit || !el.contains(hit)) return false;
      const own = hit.closest(`${PRESS},${FIELD}`);
      return !own || own === el || own.contains(el);
    };
    const tries = [at(0.5, 0.5)];
    for (const fy of [0.5, 0.25, 0.75]) for (const fx of [0.3, 0.7, 0.12, 0.88]) tries.push(at(fx, fy));
    return tries.find(mine) ?? tries[0]!;
  };
  let list: Element | null = null;
  let across = false;
  const swipe = (way: Way, i: number | null): { from: Spot; to: Spot } | null => {
    across = way === 'left' || way === 'right';
    styles = new Map();
    const scrolls = (e: Element) => {
      const o = across ? css(e).overflowX : css(e).overflowY;
      return (e === document.scrollingElement || o === 'auto' || o === 'scroll')
        && (across ? e.scrollWidth > e.clientWidth + 2 : e.scrollHeight > e.clientHeight + 2);
    };
    const up = (e: Element | null) => { for (; e; e = e.parentElement) if (scrolls(e)) return e; return null; };
    const area = (e: Element) => { const b = allDrawn(e) ? showing(e) : null; return b && looking(() => onTop(e, b)) ? (b.right - b.left) * (b.bottom - b.top) : 0; };
    list = i === null ? null : up(els[i] ?? null);
    if (!list && i === null) {
      const all = [...document.querySelectorAll('*')].filter(scrolls).map((e) => ({ e, size: area(e) })).filter((a) => a.size > 0);
      list = all.sort((a, b) => b.size - a.size)[0]?.e ?? null;
    }
    const b = list && showing(list);
    if (!b) return null;
    // The finger starts beside a slider or a grip, which would move in place of the list.
    const back = way === 'up' || way === 'left';
    const [start, end] = back ? [0.15, 0.85] : [0.85, 0.15];
    const at = (along: number, side: number): Spot => across
      ? { x: b.left + (b.right - b.left) * along, y: b.top + (b.bottom - b.top) * side }
      : { x: b.left + (b.right - b.left) * side, y: b.top + (b.bottom - b.top) * along };
    const side = [0.5, 0.35, 0.65, 0.2, 0.05, 0.95].find((x) => { const p = at(start, x); return !document.elementFromPoint(p.x, p.y)?.closest('[role=slider],input'); }) ?? 0.5;
    return { from: at(start, side), to: at(end, side) };
  };

  // ---- words a person cannot read ----
  const sharp = (): void => { document.querySelectorAll(`[${BLUR}]`).forEach((e) => e.removeAttribute(BLUR)); CSS.highlights.delete('eyes-known'); };
  /** Where the parts stand in a block that may have its words in several pieces, with other spaces and capitals than it shows. */
  const places = (el: Element, parts: string[]): Range[] => {
    let all = '';
    const at: [Node, number][] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      [...(n.nodeValue ?? '').matchAll(/\s+|\S/g)].forEach((m) => { all += /\s/.test(m[0]) ? ' ' : m[0].toLowerCase()[0]; at.push([n!, m.index]); });
    }
    let from = 0;
    return parts.flatMap((part) => {
      const start = all.indexOf(part.toLowerCase(), from);
      if (start < 0) return [];
      from = start + part.length;
      const range = document.createRange();
      range.setStart(...at[start]!);
      range.setEnd(at[from - 1]![0], at[from - 1]![1] + 1);
      return [range];
    });
  };
  const blur = (known: [string, string[]][]): void => {
    styles = new Map();
    if (!document.getElementById('eyes-blur')) {
      const s = document.createElement('style');
      s.id = 'eyes-blur';
      s.textContent = `[${BLUR}],[${BLUR}]::placeholder{-webkit-text-fill-color:transparent!important;text-shadow:0 0 1.15em currentColor,0 0 1.2em currentColor!important;text-decoration-color:transparent!important}`
        + `svg text[${BLUR}],iframe[${BLUR}]{filter:blur(6px)!important}`
        + '::highlight(eyes-known){-webkit-text-fill-color:currentColor;text-shadow:none}';
      document.head.append(s);
    }
    const reads = new Map(known);
    const whole = (words: string) => reads.get(words)?.[0] === words;
    const sharpParts: Range[] = [];
    const near = (el: Element) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.width > 0; };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const blocks = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      let el = n.parentElement;
      if (!el || !tidy(n.nodeValue) || el.closest('script,style,svg') || !near(el)) continue;
      // The outermost element of the same line of text, the block `look` read.
      while (el.parentElement && ownText(el.parentElement)) el = el.parentElement;
      blocks.add(el);
    }
    for (const el of blocks) {
      const words = wordsOf(el);
      if (whole(words)) continue;
      el.setAttribute(BLUR, '');
      sharpParts.push(...places(el, reads.get(words) ?? []));
    }
    CSS.highlights.set('eyes-known', new Highlight(...sharpParts));
    for (const f of document.querySelectorAll(FIELD)) { const w = fieldWords(f); if (!whole(tidy(w.value || w.hint))) f.setAttribute(BLUR, ''); }
    document.querySelectorAll('svg text,iframe').forEach((e) => { if (!whole(tidy(e.textContent))) e.setAttribute(BLUR, ''); });
  };

  const quiet = () => {
    styles = new Map();
    const busy = [...document.querySelectorAll(WHEEL)].some((e) => {
      const b = allDrawn(e) ? showing(e) : null;
      return !!b && looking(() => onTop(e, b));
    });
    return { ms: performance.now() - changed, changedAt: performance.timeOrigin + changed, busy };
  };
  g.__eyes = {
    look, point, swipe, quiet, blur, sharp,
    scrolled: () => (list ? (across ? list.scrollLeft : list.scrollTop) : 0),
    typing: () => !!document.activeElement?.matches(FIELD)
  };
}
