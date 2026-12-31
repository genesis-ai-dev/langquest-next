/**
 * The pictures on the cards: a display fix's two screens on a user issue, and the screenshots and pictures a person
 * sent. Each is fetched once as the signed-in admin and kept while the page is open, so a refresh shows it at once.
 * Browser code, in the page's one script (page.ts), which calls wirePictures after it draws the cards.
 */
export const PICTURES_SCRIPT = `/** The two pictures of a display fix on a user issue's card: each is fetched once, as the signed-in admin, and kept while the page is open, so a refresh shows it at once. */
const fixPics = {};
function wireFixPictures() {
  for (const img of document.querySelectorAll('img[data-fixpic]')) {
    if (img.dataset.wired) continue;
    img.dataset.wired = '1';
    const path = encodeURIComponent(img.dataset.fixpic) + '/' + (img.dataset.what === 'after' ? 'after' : 'before');
    if (typeof fixPics[path] === 'string') { img.src = fixPics[path]; continue; }
    if (!fixPics[path]) {
      fixPics[path] = token().then((t) => fetch('/ops/api/user-issue-fix/' + path, { headers: { authorization: 'Bearer ' + t } }))
        .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.blob(); })
        .then((blob) => { fixPics[path] = URL.createObjectURL(blob); return fixPics[path]; })
        .catch((err) => { delete fixPics[path]; throw err; });
    }
    fixPics[path].then((url) => { img.src = url; }, (err) => { img.alt = 'Could not load the picture (' + err.message + ')'; });
  }
}
/** Every picture a card shows by itself: a display fix's screens, and what a person sent (pageIssues.ts fixPictures). */
function wirePictures() { wireScreenshots(); wireFixPictures(); wireFeedPictures(); wireIssueFiles(); }
/** A screenshot or picture a person sent, in a card's picture box: fetched once as the signed-in admin and kept while the page is open. */
const feedPics = {};
function wireFeedPictures() {
  for (const img of document.querySelectorAll('img[data-feedpic]')) {
    if (img.dataset.wired) continue;
    img.dataset.wired = '1';
    const path = encodeURIComponent(img.dataset.feedpic) + '/' + (img.dataset.what === 'picture' ? 'picture' : 'screenshot');
    if (typeof feedPics[path] === 'string') { img.src = feedPics[path]; continue; }
    if (!feedPics[path]) {
      feedPics[path] = token().then((t) => fetch('/ops/api/feedback/' + path, { headers: { authorization: 'Bearer ' + t } }))
        .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.blob(); })
        .then((blob) => { feedPics[path] = URL.createObjectURL(blob); return feedPics[path]; })
        .catch((err) => { delete feedPics[path]; throw err; });
    }
    feedPics[path].then((url) => { img.src = url; }, (err) => { img.alt = 'Could not load the picture (' + err.message + ')'; });
  }
}
// The screenshots fetched, and the ones shown: a refresh draws the cards again and shows them as they were.
const shotUrls = {};
const shotsShown = new Set();
function wireScreenshots() {
  // Show and hide, under the button; the screenshot (or the picture the person chose) is fetched once and kept while the page is open.
  for (const b of document.querySelectorAll('[data-shot]')) {
    // Two cards call this (Feedback, User issues): a button is wired once.
    if (b.dataset.wired) continue;
    b.dataset.wired = '1';
    let img = null;
    const what = b.dataset.what === 'picture' ? 'picture' : 'screenshot';
    const path = encodeURIComponent(b.dataset.shot) + '/' + what;
    const put = (url) => {
      img = document.createElement('img');
      img.alt = what === 'picture' ? 'Picture chosen by the person who sent this feedback' : 'Screenshot sent with this feedback';
      img.title = 'Click to hide';
      img.src = url;
      img.addEventListener('click', () => b.click());
      b.closest('p').after(img);
      b.textContent = 'Hide ' + what;
      b.setAttribute('aria-expanded', 'true');
      shotsShown.add(path);
    };
    b.setAttribute('aria-expanded', 'false');
    if (shotsShown.has(path) && shotUrls[path]) put(shotUrls[path]);
    b.addEventListener('click', async () => {
      if (img) {
        img.hidden = !img.hidden;
        b.textContent = (img.hidden ? 'Show ' : 'Hide ') + what;
        b.setAttribute('aria-expanded', String(!img.hidden));
        if (img.hidden) shotsShown.delete(path); else shotsShown.add(path);
        return;
      }
      b.disabled = true;
      try {
        if (!shotUrls[path]) {
          const t = await token();
          const res = await fetch('/ops/api/feedback/' + path, { headers: { authorization: 'Bearer ' + t } });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          shotUrls[path] = URL.createObjectURL(await res.blob());
        }
        put(shotUrls[path]);
      } catch (err) { b.textContent = 'Could not load the ' + what + ' (' + err.message + ')'; }
      b.disabled = false;
    });
  }
  for (const b of document.querySelectorAll('[data-voice]')) {
    if (b.dataset.wired) continue;
    b.dataset.wired = '1';
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const t = await token();
        const res = await fetch('/ops/api/feedback/' + encodeURIComponent(b.dataset.voice) + '/voice', { headers: { authorization: 'Bearer ' + t } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = URL.createObjectURL(await res.blob());
        b.replaceWith(audio);
        audio.play().catch(() => {});
      } catch (err) { b.textContent = 'Could not load the voice note (' + err.message + ')'; }
    }, { once: true });
  }
}`;
