import { linkHash, publicUrl, tryKey, type SourceDeps } from './contentSources';
import { fill, languageChoices, pageLanguage, pageWords } from './i18n/pages';
import { textUpTo } from './requestBody';

/**
 * `/content-key/<secret>`: where the person who has the key of an organization's website or API enters it
 * (docs/own-content.md), by the link its admin sent. No account and no script: a form that goes to this page. The link
 * works once, for 7 days; opening it uses nothing up, so an email program that looks at links does no harm. The key is
 * tried first, so a wrong one is said here, to the person who can put it right.
 */
const PATH = /^\/content-key\/([0-9a-f]{32})$/;
export const isKeyPage = (path: string) => path === '/content-key' || path.startsWith('/content-key/');

const h = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function handleKeyPage(request: Request, deps: Pick<SourceDeps, 'byLink' | 'putKey' | 'fetch' | 'allowed' | 'local'>): Promise<Response> {
  const language = pageLanguage(request);
  const w = pageWords(language, 'contentKey');
  const url = new URL(request.url);
  const page = (status: number, body: string) => html(status, language, url.pathname, w.pageTitle, w.language, body);
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return new Response(null, { status: 405 });
  if (!(await deps.allowed(request.headers.get('cf-connecting-ip') ?? 'none', 'key'))) return page(429, `<h1>${h(w.busy)}</h1>`);
  const secret = PATH.exec(url.pathname)?.[1];
  const hash = secret ? await linkHash(secret) : null;
  const of = hash ? await deps.byLink(hash) : null;
  if (!hash || !of) return page(404, `<h1>${h(w.gone)}</h1><p>${h(w.goneMore)}</p>`);
  const form = (address: string, problem = '') => `<h1>${h(w.pageTitle)}</h1>
<p>${h(fill(w.lead, { org: of.orgName }))}</p>
${problem ? `<p class="problem" role="alert">${h(problem)}</p>` : ''}
<form method="post" action="${h(url.pathname)}?lang=${language}" autocomplete="off">
<label for="address">${h(w.address)}</label><input id="address" name="address" type="url" required maxlength="500" dir="ltr" value="${h(address)}">
<label for="key">${h(w.key)}</label><input id="key" name="key" type="password" required maxlength="4000" dir="ltr" autocomplete="off" autofocus aria-describedby="hint"><p id="hint" class="muted">${h(w.keyHint)}</p>
<button type="submit">${h(w.save)}</button>
</form>
<p class="muted">${h(w.private)}</p>`;
  if (request.method !== 'POST') return page(200, form(of.address));
  const sent = new URLSearchParams(await textUpTo(request, 20_000) ?? '');
  const address = (sent.get('address') ?? '').trim() || of.address;
  if (!publicUrl(address, deps.local) || address.length > 500) return page(400, form(address.slice(0, 500), w.unreachable));
  const tried = await tryKey(deps, address, sent.get('key') ?? '');
  if (typeof tried === 'string') return page(400, form(address, tried === 'unreachable' ? w.unreachable : w.refused));
  if (!(await deps.putKey({ hash, address, ...tried }))) return page(404, `<h1>${h(w.gone)}</h1><p>${h(w.goneMore)}</p>`);
  return page(200, `<h1>${h(w.saved)}</h1><p>${h(fill(w.savedMore, { org: of.orgName }))}</p>`);
}

function html(status: number, language: ReturnType<typeof pageLanguage>, path: string, title: string, pick: string, body: string): Response {
  const all = languageChoices();
  const info = all.find((l) => l.code === language)!;
  return new Response(`<!doctype html>
<html lang="${info.locale}" dir="${info.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${h(title)} · LangQuest</title>
<style>
:root{--primary:#6B48C8;--bg:#F4F2FA;--card:#fff;--ink:#1E1636;--muted:#6E629E;--line:#8D82B5;--red:#B42318;--on:#fff;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--primary:#A48BF0;--bg:#14101F;--card:#1E1830;--ink:#F1EEFA;--muted:#B4A9D8;--line:#7A6BA8;--red:#FF8A80;--on:#14101F;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:18px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:560px;margin:0 auto;padding:32px 16px}.card{background:var(--card);border-radius:20px;padding:24px}
h1{font-size:26px;line-height:1.2;margin:0 0 8px}label{display:block;font-weight:600;margin:18px 0 6px}
input{width:100%;font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px;min-height:52px}
button{width:100%;min-height:56px;margin-top:22px;border:0;border-radius:16px;background:var(--primary);color:var(--on);font:inherit;font-weight:600;cursor:pointer}
.muted{color:var(--muted);font-size:16px}#hint{margin:6px 0 0}.problem{color:var(--red);font-weight:600}
details{margin-top:20px;color:var(--muted)}summary{min-height:48px;display:flex;align-items:center;cursor:pointer}details a{display:inline-flex;align-items:center;min-height:48px;padding:0 12px;color:var(--primary)}
</style></head><body><main><div class="card">${body}</div>
<details><summary>${h(pick)}: ${h(info.name)}</summary>${all.map((l) => `<a href="${h(path)}?lang=${l.code}" lang="${l.locale}">${h(l.name)}</a>`).join('')}</details>
</main></body></html>`, {
    status, headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}
