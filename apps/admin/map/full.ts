/**
 * The map on the whole screen (docs/stage-map.md): over the rest of the dashboard, and where the browser can, over the
 * browser too. The whole document goes full screen, not only the map, so that the dashboard's own windows still show.
 * A browser that cannot (an iPhone) gives the map the whole window.
 */
import { icon } from './dom';
import type { Editor } from './editor';

export class Full {
  constructor(private readonly editor: Editor, private readonly el: HTMLElement, private readonly changed: () => void) {
    editor.el('full').addEventListener('click', () => this.toggle());
    // Escape and the browser's own buttons end it without the page's button.
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) this.show(false); });
    // A link in the map opens another page of the dashboard, which must not stay under the map.
    addEventListener('hashchange', () => { if (this.on && !location.hash.startsWith('#stages')) this.leave(); });
    this.draw();
  }

  get on(): boolean { return this.el.hasAttribute('data-full'); }

  toggle(): void { if (this.on) this.leave(); else this.enter(); }

  leave(): void {
    this.show(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }

  private enter(): void {
    this.show(true);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  private show(on: boolean): void {
    if (on === this.on) return;
    this.el.toggleAttribute('data-full', on);
    this.draw();
    this.changed();
  }

  private draw(): void {
    const button = this.editor.el('full');
    const words = this.on ? 'Leave full screen' : 'Full screen';
    button.innerHTML = icon(this.on ? 'shrink' : 'grow');
    button.title = `${words} (F)`;
    button.setAttribute('aria-label', words);
    button.setAttribute('aria-pressed', String(this.on));
  }
}
