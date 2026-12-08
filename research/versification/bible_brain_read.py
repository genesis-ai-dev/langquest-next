"""Read chosen chapters of Bible Brain Bibles, slowly, for the versification study.

tasks.json: [[fileset, BOOK, chapter], ...]. Output: out/chapters.jsonl, one line a chapter:
{"f": fileset, "b": BOOK, "c": chapter, "s": http status, "rows": [[verse_start, verse_end, start_alt, end_alt, text], ...]}
Resumes: chapters already in out/chapters.jsonl are not read again.

The app's reference material uses the same key. Bible Brain's server allows about
1,500 calls in 5 minutes for a key. This reader makes at most RATE calls a second
(default 0.8 = 240 in 5 minutes, 16 % of the limit) and pauses when the
X-RateLimit-Remaining header says that less than 60 % of the window is left.
"""
import json, os, sys, time, urllib.request, urllib.error, urllib.parse

KEY = os.environ['BIBLE_BRAIN_ACCESS_KEY']
RATE = float(os.environ.get('RATE', '0.8'))
MINUTES = float(os.environ.get('MINUTES', '320'))
os.makedirs('out', exist_ok=True)
done = set()
if os.path.exists('out/chapters.jsonl'):
    for line in open('out/chapters.jsonl', encoding='utf-8'):
        try:
            d = json.loads(line); done.add((d['f'], d['b'], str(d['c'])))
        except Exception:
            pass
tasks = [t for t in json.load(open(sys.argv[1])) if (t[0], t[1], str(t[2])) not in done]
print(f'{len(done)} done before, {len(tasks)} to read', flush=True)
start = time.time(); nxt = 0.0; calls = 0; pauses = 0; low = None
out = open('out/chapters.jsonl', 'a', encoding='utf-8')
for f, b, c in tasks:
    if time.time() - start > MINUTES * 60:
        print('time limit reached', flush=True); break
    url = f'https://4.dbt.io/api/bibles/filesets/{urllib.parse.quote(f)}/{b}/{c}?v=4&key={KEY}'
    for attempt in range(4):
        wait = nxt - time.time()
        if wait > 0: time.sleep(wait)
        nxt = max(time.time(), nxt) + 1.0 / RATE
        try:
            req = urllib.request.Request(url, headers={'accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=60) as r:
                status = r.status; body = json.loads(r.read()); hdr = r.headers
        except urllib.error.HTTPError as e:
            status = e.code; body = None; hdr = e.headers
        except Exception as e:
            status = -1; body = None; hdr = {}
        calls += 1
        lim = hdr.get('X-RateLimit-Limit') if hdr else None
        rem = hdr.get('X-RateLimit-Remaining') if hdr else None
        if rem is not None:
            rem = int(rem); low = rem if low is None else min(low, rem)
            if lim and rem < 0.6 * int(lim):
                pauses += 1
                print(f'remaining {rem}/{lim}: pausing 2 min', flush=True); time.sleep(120)
        if status == 429:
            pauses += 1; print('429: waiting 5 min', flush=True); time.sleep(300); continue
        if status == -1 or status >= 500:
            time.sleep(10); continue
        break
    if os.environ.get('VERBOSE'):
        print(f'{f} {b} {c}: status {status}, limit {lim}, remaining {rem}, rows {len(body.get("data", [])) if body else 0}', flush=True)
    rows = []
    if body and isinstance(body.get('data'), list):
        for x in body['data']:
            rows.append([x.get('verse_start'), x.get('verse_end'), x.get('verse_start_alt'), x.get('verse_end_alt'), x.get('verse_text')])
    out.write(json.dumps({'f': f, 'b': b, 'c': c, 's': status, 'rows': rows}, ensure_ascii=False) + '\n'); out.flush()
    if calls % 200 == 0:
        print(f'{calls} calls, {time.time()-start:.0f} s, lowest remaining {low}, pauses {pauses}', flush=True)
print(f'end: {calls} calls in {time.time()-start:.0f} s, lowest remaining seen {low}, pauses {pauses}', flush=True)
