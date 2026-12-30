import { compareIn } from '../src/core/browser.js';

/** Pictures that come out the same when nothing changed, what differs between two sets of them, and the page that shows it. */

/**
 * Wait, in the page, until nothing moves: a window opens a moment after what asks for it is drawn, and takes the focus
 * a moment after that. Only then the focus is let go, because a caret blinks.
 */
export async function still() {
  const frame = () => new Promise((r) => { requestAnimationFrame(() => r()); });
  const begun = performance.now();
  let [since, frames] = [begun, 0];
  const moved = () => { since = performance.now(); frames = 0; };
  const watch = new MutationObserver(moved);
  watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  document.addEventListener('focusin', moved);
  // Frames too: a computer that is busy lets time go by without doing anything.
  while ((frames < 5 || performance.now() - since < 80) && performance.now() - begun < 3000) { await frame(); frames++; }
  watch.disconnect();
  document.removeEventListener('focusin', moved);
  document.activeElement?.blur();
  await document.fonts.ready;
  // Laid out from nothing: a line that has moved while the page was filling may be rounded to the pixel above or below.
  const page = document.documentElement;
  page.style.display = 'none';
  void page.offsetHeight;
  page.style.display = '';
  await frame();
  await frame();
}

/** The picture of a page that has finished drawing: the one that comes out the same twice. */
export async function settled(page, full = true) {
  let png = await page.shot({ full });
  for (let n = 0; n < 6; n++) {
    const again = await page.shot({ full });
    if (again.equals(png)) break;
    png = again;
  }
  return png;
}

/** What differs between two sets of pictures. @returns {Promise<{name, was, is, diff, share}[]>} */
export async function changes(browser, before, after) {
  const page = await browser.page({ width: 200, height: 200 });
  const out = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const [was, is] = [before.get(name)?.png, after.get(name)?.png];
    if (was && is && was.equals(is)) continue;
    const { share = 1, diff = null } = was && is ? await compareIn(page, was, is) : {};
    if (share > 0) out.push({ name, was, is, diff, share });
  }
  await page.close();
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const img = (b, alt) => (b ? `<figure><figcaption>${alt}</figcaption><img alt="${alt}" src="data:image/png;base64,${typeof b === 'string' ? b : b.toString('base64')}"></figure>` : `<figure><figcaption>${alt}</figcaption>not there</figure>`);
export const report = (found, about) => `<!doctype html><meta charset="utf-8"><title>What changed in the look</title>
<style>body{font:14px system-ui;margin:24px;background:#777;color:#111}section{background:#fff;border-radius:8px;padding:12px;margin:12px 0}div{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}img{max-width:100%;border:1px solid #999}figure{margin:0}</style>
<h1>${found.length ? `${found.length} states look different` : 'Nothing looks different'}</h1><p>${esc(about)}</p>
${found.map((f) => `<section><h2>${esc(f.name)} · ${f.was ? (f.is ? `${(f.share * 100).toFixed(2)}%` : 'taken away') : 'new'}</h2><div>${img(f.was, 'before')}${img(f.is, 'after')}${img(f.diff, 'difference')}</div></section>`).join('\n')}`;
