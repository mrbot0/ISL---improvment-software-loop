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
  const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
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
  for (const e of all) {
    const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (text && !e.closest('[disabled],[aria-disabled="true"],[aria-hidden="true"]')) {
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
    if (e.matches('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=checkbox],[role=switch]')) {
      const label = words(e) || e.title || e.labels?.[0]?.innerText || e.getAttribute('aria-labelledby') || e.alt || (e.type === 'submit' && e.value) || e.querySelector('img[alt]:not([alt=""]),svg title');
      if (!label) add('name', nameOf(e));
      const r = e.getBoundingClientRect();
      if (phone && (r.height < 24 || r.width < 24) && !(e.tagName === 'A' && getComputedStyle(e).display === 'inline') && !e.closest('label')) add('small', nameOf(e), Math.round(r.width), Math.round(r.height));
    }
  }
  const drawn = document.body.innerText.trim() || all.some((e) => /^(IMG|SVG|CANVAS|VIDEO|INPUT|IFRAME)$/i.test(e.tagName));
  return { blank: !drawn, height: document.documentElement.scrollHeight, problems };
}

/** A problem in words. The same ones are read by the agents and, translated, by the people. */
export function tell({ kind, where, more = [] }) {
  if (kind === 'wide') return `the page is ${more[0]} px wider than the screen, because of ${where}`;
  if (kind === 'image') return `an image does not load: ${more[0]}`;
  if (kind === 'contrast') return `${where} is hard to read: its contrast is ${more[0]} and has to be ${more[1]} (${more[2]} on ${more[3]})`;
  if (kind === 'name') return `${where} is a control without a name`;
  if (kind === 'small') return `${where} is ${more[0]} by ${more[1]} px: too small for a finger`;
  return `the page writes an error: ${where}`;
}
