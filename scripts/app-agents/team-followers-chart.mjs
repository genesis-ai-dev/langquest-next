// The picture of a finding of the team followers: one number of a team, week by week, as bars, drawn as HTML and
// photographed. It says no team's letter: a picture can be looked at without the issue it belongs to.
import { writeFileSync } from 'node:fs';

/** What a chart can show, in words, by the name of the number in a team's weeks. */
export const MEASURES = {
  worked: 'People who worked', openedTheApp: 'People who opened the app', studied: 'Study steps done',
  recorded: 'Recordings kept', finished: 'Versions finished', checked: 'Reviews given'
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The chart's page. `weeks` are those of a team's facts. */
export function chartHtml({ says, measure, weeks }) {
  const most = Math.max(1, ...weeks.map((w) => w[measure] ?? 0));
  const bars = weeks.map((w) => {
    const n = w[measure] ?? 0, note = w.over ? w.holiday ?? '' : 'not over yet';
    return `<div class="week"><div class="room"><b>${n}</b><i class="${w.over ? '' : 'open'}" style="height:${n ? Math.max(3, Math.round((n / most) * 250)) : 0}px"></i></div><span>${short(w.week)}</span><small>${esc(note)}</small></div>`;
  }).join('');
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Chart</title><style>
*{box-sizing:border-box;margin:0}body{width:720px;padding:32px 28px 24px;background:#fff;color:#191919;font:20px/1.35 system-ui,"Noto Sans","DejaVu Sans",sans-serif}
h1{font-size:30px;line-height:1.25;font-weight:650;margin-bottom:8px}p{color:#666;margin-bottom:26px}
.weeks{display:flex}.week{flex:1;text-align:center;min-width:0}
.room{height:290px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;border-bottom:2px solid #d0d0d0}
.room b{font-weight:600;margin-bottom:4px}.room i{display:block;width:24px;background:#257de0;border-radius:4px 4px 0 0}.room i.open{opacity:.45}
.week span{display:block;margin-top:8px;font-size:17px}.week small{display:block;color:#666;font-size:14px;line-height:1.2;padding:0 2px}
</style><h1>${esc(says)}</h1><p>${esc(MEASURES[measure])}. Each bar is one week, from that Monday.</p><div class="weeks">${bars}</div></html>`;
}

/** Photographs each page of `charts` ([{ html, path }]) as a JPEG, twice as sharp as its size, for a phone. */
export async function photograph(charts) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 720, height: 300 }, deviceScaleFactor: 2 });
    for (const { html, path } of charts) {
      await page.setContent(html);
      writeFileSync(path, await page.locator('body').screenshot({ type: 'jpeg', quality: 88 }));
    }
  } finally { await browser.close(); }
}
