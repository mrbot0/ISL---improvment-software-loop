/**
 * What a browser can say of a page without having an opinion. It runs inside the page: it can use nothing from outside.
 * @returns {{blank: boolean, height: number, problems: {kind: string, where: string, more: any[]}[]}}
 */
export function measurePage({ phone }) {
  const MOST = 8; // of each kind: a page with a thousand of them has one cause
  const problems = [];
  const add = (kind, where, ...more) => { if (problems.filter((p) => p.kind === kind).length < MOST && !problems.some((p) => p.kind === kind && p.where === where)) problems.push({ kind, where, more }); };
  const words = (e) => (e.innerText || e.getAttribute('aria-label') || e.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const nameOf = (e) => {
    const cls = [...e.classList].slice(0, 2).map((c) => `.${c}`).join('');
    const said = words(e);
    return `<${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : cls}>${said ? ` "${said}"` : ''}`;
  };
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true }); }; // what is inside a closed <details> has a size too
  const all = [...document.body.querySelectorAll('*')].slice(0, 6000).filter(seen);

  // Colours come in many ways of writing; what is painted comes in one.
  const ink = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const known = new Map();
  const paint = (c) => {
    if (!known.has(c)) { ink.clearRect(0, 0, 1, 1); ink.fillStyle = c; ink.fillRect(0, 0, 1, 1); const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data; known.set(c, [r, g, b, a / 255]); }
    return known.get(c);
  };
  const over = ([r, g, b, a], [x, y, z]) => [r * a + x * (1 - a), g * a + y * (1 - a), b * a + z * (1 - a), 1];
  const light = ([r, g, b]) => { const f = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  /** What is behind an element, or null when it is a picture and nobody can say. */
  const behind = (e) => {
    const layers = [];
    for (let n = e; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none') return null;
      const c = paint(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, c) => over(c, under), [255, 255, 255, 1]);
  };
  const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

  const [wide, has] = [document.documentElement.scrollWidth, document.documentElement.clientWidth];
  if (wide > has + 1) {
    const inScroller = (e) => { for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(n).overflowX)) return true; return false; };
    const widest = all.filter((e) => e.getBoundingClientRect().right > has + 1 && !inScroller(e)).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0];
    add('wide', widest ? nameOf(widest) : '<body>', wide - has);
  }
  for (const i of document.images) if (i.complete && !i.naturalWidth && i.currentSrc && new URL(i.currentSrc).origin === location.origin) add('image', nameOf(i), new URL(i.currentSrc).pathname);
  // Text with something painted over it. What stays in place while the page moves under it is meant to be there, and so is what it holds: a box in front of the page.
  const covers = (top, e) => {
    let painted = false;
    for (let n = top; n && !n.contains(e); n = n.parentElement) {
      const s = getComputedStyle(n);
      if (/fixed|sticky/.test(s.position)) return false;
      painted ||= paint(s.backgroundColor)[3] > 0.3 || s.backgroundImage !== 'none';
    }
    return painted;
  };
  for (const e of all) {
    const t = [...e.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!t) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const r = range.getClientRects()[0];
    if (!r) continue;
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    let shown = true; // or scrolled away, inside something that scrolls. A line cut in half by its edge is on its way out: the browser rounds the point, and finds what is beyond
    for (let n = e; shown && n && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).overflow === 'visible') continue;
      const b = n.getBoundingClientRect();
      shown = x > b.left + 1 && x < b.right - 1 && y > b.top + 1 && y < b.bottom - 1;
    }
    const top = shown && document.elementFromPoint(x, y);
    if (top && !e.contains(top) && covers(top, e)) add('covered', nameOf(e), nameOf(top));
  }
  const CONTROL = 'button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=checkbox],[role=switch]';
  // What a finger hits: a control can be larger than it looks, and its label counts too. A small one with nothing around it is not missed.
  const targets = phone ? all.filter((e) => e.matches(CONTROL)).map((e) => { const box = e.closest('label') ?? e;
    const r = box.getBoundingClientRect();
    const [w, h] = ['::before', '::after'].map((p) => getComputedStyle(box, p)).filter((s) => s.content !== 'none' && s.position === 'absolute').reduce(([x, y], s) => [Math.max(x, parseFloat(s.width) || 0), Math.max(y, parseFloat(s.height) || 0)], [r.width, r.height]);
    return { e, r, x: r.x + r.width / 2, y: r.y + r.height / 2, small: w < 24 || h < 24 };
  }) : [];
  const crowded = (a) => targets.some((b) => {
    if (b === a || a.e.contains(b.e) || b.e.contains(a.e) || !b.r.width) return false;
    const [dx, dy] = [a.x - Math.min(Math.max(a.x, b.r.left), b.r.right), a.y - Math.min(Math.max(a.y, b.r.top), b.r.bottom)];
    return Math.hypot(dx, dy) < 12 || (b.small && Math.hypot(a.x - b.x, a.y - b.y) < 24);
  });
  for (const t of targets) if (t.small && !(t.e.tagName === 'A' && getComputedStyle(t.e).display === 'inline') && crowded(t)) add('small', nameOf(t.e), Math.round(t.r.width), Math.round(t.r.height));
  for (const e of all) {
    const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (text && !e.closest('[disabled],[aria-disabled="true"],[aria-hidden="true"],[role=img]')) {
      const s = getComputedStyle(e);
      const under = behind(e);
      if (under) {
        const colour = over(paint(s.color), under);
        const [a, b] = [light(colour), light(under)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (b + 0.05);
        const size = parseFloat(s.fontSize);
        const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
        if (ratio < need - 0.05) add('contrast', nameOf(e), ratio.toFixed(1), need, hex(colour), hex(under));
      }
    }
    if (e.matches(CONTROL)) {
      const label = words(e) || e.title || e.labels?.[0]?.innerText || e.getAttribute('aria-labelledby') || e.alt || (e.type === 'submit' && e.value) || e.querySelector('img[alt]:not([alt=""]),svg title');
      if (!label) add('name', nameOf(e));
    }
  }
  const drawn = document.body.innerText.trim() || all.some((e) => /^(IMG|SVG|CANVAS|VIDEO|INPUT|BUTTON|IFRAME)$/i.test(e.tagName));
  return { blank: !drawn, height: document.documentElement.scrollHeight, problems };
}

/** A problem in words. The same ones are read by the agents and, translated, by the people. */
export function tell({ kind, where, more = [] }) {
  if (kind === 'wide') return `the page is ${more[0]} px wider than the screen, because of ${where}`;
  if (kind === 'image') return `an image does not load: ${more[0]}`;
  if (kind === 'contrast') return `${where} is hard to read: its contrast is ${more[0]} and has to be ${more[1]} (${more[2]} on ${more[3]})`;
  if (kind === 'covered') return `${where} is covered by ${more[0]}`;
  if (kind === 'name') return `${where} is a control without a name`;
  if (kind === 'small') return `${where} is ${more[0]} by ${more[1]} px: too small for a finger, with another control next to it`;
  return `the page writes an error: ${where}`;
}
