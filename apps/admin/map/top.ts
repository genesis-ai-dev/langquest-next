/**
 * The line of buttons above the map (docs/stage-map.md). The map has the width that the dashboard's menu leaves, so
 * no width of the window says how many words fit: the least used buttons lose their words first, until all
 * fit. When that is not enough, the line becomes two.
 */
import { isPhone } from './dom';
import type { Editor } from './editor';

/** The buttons that have a drawing beside their words, the first to lose the words first. */
const GIVE_WAY = ['history', 'past', 'follow', 'throughput', 'open-side', 'ideas'];
/** The space at the two ends of the line (style.ts). */
const EDGE = 14;

export class Top {
  private readonly bar: HTMLElement;

  constructor(private readonly editor: Editor) {
    this.bar = editor.root.querySelector('header')!;
    new ResizeObserver(() => this.fit()).observe(this.bar);
  }

  fit(): void {
    const buttons = GIVE_WAY.map((id) => this.editor.el(id));
    for (const b of buttons) b.classList.remove('small');
    this.bar.classList.remove('two');
    // A phone moves the line with a finger, and shows no words.
    if (isPhone(innerWidth) || !this.bar.clientWidth) return;
    for (const b of buttons) {
      if (this.fits) return;
      b.classList.add('small');
    }
    if (!this.fits) this.bar.classList.add('two');
  }
  /** Whether the last button, and the space after it, are in the line. */
  private get fits(): boolean {
    return this.bar.lastElementChild!.getBoundingClientRect().right + EDGE <= this.bar.getBoundingClientRect().right + 1;
  }
}
