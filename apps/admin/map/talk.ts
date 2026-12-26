/**
 * One conversation with Claude in the panel beside the map (docs/stage-map.md, "More than one conversation"): its own
 * messages, its own words for Claude to read again, and its own question that Claude answers now. All conversations stay
 * in the page and only one shows, so an answer goes on in its place while a person is in another one.
 */
export class Talk {
  /** What the person said, and what Claude said and did. */
  readonly words: string[] = [];
  /** Stops the answer that Claude writes now; null when there is none. */
  stopper: AbortController | null = null;
  /** The person's first message: the name in the list. Empty: nobody has said anything here yet. */
  name = '';
  /** When the person last said something here, in ms. */
  at = 0;
  readonly box = document.createElement('div');

  constructor(private readonly log: HTMLElement) { log.append(this.box); }

  get shows(): boolean { return !this.box.hidden; }
  /** The end of this conversation in view. One that does not show leaves the panel where it is. */
  toEnd(): void { if (this.shows) this.log.scrollTop = this.log.scrollHeight; }
  put(part: HTMLElement): void {
    this.box.append(part);
    this.toEnd();
  }
  add(cls: string, text = ''): HTMLElement {
    const part = document.createElement('div');
    part.className = cls;
    part.textContent = text;
    this.put(part);
    return part;
  }
}

/** The conversations to go back to: each one with a message, but not the one that shows. The last used is first. */
export const others = <T extends Pick<Talk, 'name' | 'at'>>(talks: readonly T[], now: T): T[] =>
  talks.filter((t) => t !== now && t.name).sort((a, b) => b.at - a.at);
