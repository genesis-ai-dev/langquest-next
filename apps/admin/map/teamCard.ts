/**
 * A change that the chat cannot make itself, as Claude wrote it down for the fix team (docs/stage-map.md, "Send to the
 * fix team"). Only a person sends it, with the button. Then the card follows the team's work: the same status as every
 * chat of the dashboard, and Claude's answer in the end.
 */
import type { Host, TeamAsk } from './host';

const CLOCK_MS = 1000;
/** How often the card looks whether the team's work is at a new point. */
const LOOK_MS = 5000;

const part = (tag: string, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });

/** `sent` hears the issue's number, for the talk; `grew` that the card is longer now. */
export function teamCard(host: Host, ask: TeamAsk, sent: (issue: number) => void, grew: () => void): HTMLElement {
  const card = part('div', '', 'did team');
  const foot = part('div', '', 'foot');
  const button = part('button', 'Send to the fix team', 'pill main') as HTMLButtonElement;
  button.type = 'button';
  const about = part('small', 'Claude agents then make the change. A person says yes before it goes live.');
  foot.append(button, about);
  card.append(part('b', ask.title), part('p', ask.text), foot);
  button.addEventListener('click', () => void send());

  async function send(): Promise<void> {
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      const { issue, at } = await host.team.send(ask);
      sent(issue);
      follow(issue, at);
    } catch (e) {
      button.disabled = false;
      button.textContent = 'Send to the fix team';
      about.textContent = `Not sent: ${e instanceof Error ? e.message : 'no answer'}`;
      about.setAttribute('role', 'alert');
    }
    grew();
  }

  function follow(issue: number, at: string): void {
    const link = Object.assign(part('a', `LAN-${issue}`), { href: host.issueLink(issue) });
    const filed = part('p', 'Sent to the fix team as ');
    filed.append(link, '.');
    const status = part('div');
    foot.replaceWith(filed, status);
    let shown = '';
    let ended = false;
    const look = () => {
      const now = host.team.status(issue, at);
      ended = now.ended;
      if (now.key === shown) return;
      shown = now.key;
      status.innerHTML = now.html;
    };
    look();
    let ticks = 0;
    const timer = setInterval(() => {
      if (!card.isConnected || ended) { clearInterval(timer); return; }
      host.work.tick(status);
      if (++ticks % (LOOK_MS / CLOCK_MS) === 0) look();
    }, CLOCK_MS);
  }
  return card;
}
