/** A page of the handbook as text to read: paragraphs, lists, `words of code` and blocks of code. Never as HTML. */
export default function PageText({ text }) {
  return <div className="space-y-2.5">{blocksOf(text).map((b, i) => <Block key={i} b={b} />)}</div>;
}

const inline = (s) => s.split(/(`[^`]+`)/).map((p, i) => (/^`[^`]+`$/.test(p) ? <code key={i} className="break-words rounded bg-ink-800 px-1 py-px font-mono text-[11px] text-sky-200">{p.slice(1, -1)}</code> : p.replace(/\*\*(.+?)\*\*/g, '$1')));

function Block({ b }) {
  if (b.kind === 'code') return <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-ink-800 bg-ink-950/60 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-300">{b.text}</pre>;
  if (b.kind === 'title') return <h4 className="pt-1 text-[12px] font-medium text-slate-300">{b.text}</h4>;
  if (b.kind === 'list') {
    return <ul className="list-disc space-y-1.5 pl-4 marker:text-slate-600">{b.items.map((it, i) => <li key={i}>{inline(it)}</li>)}</ul>;
  }
  return <p>{inline(b.text)}</p>;
}

/** The few shapes the pages are written in. A line that goes on under a point of a list belongs to that point. */
export function blocksOf(text) {
  const out = [];
  let code = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      if (code) { out.push({ kind: 'code', text: code.join('\n') }); code = null; } else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }
    const last = out.at(-1);
    const point = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    const title = /^#{1,4}\s+(.*)$/.exec(line);
    if (title) out.push({ kind: 'title', text: title[1] });
    else if (point) { if (last?.kind === 'list') last.items.push(point[1]); else out.push({ kind: 'list', items: [point[1]] }); }
    else if (!line.trim()) { if (last?.kind === 'text') last.closed = true; }
    else if (last?.kind === 'list' && /^\s/.test(line)) last.items[last.items.length - 1] += ` ${line.trim()}`;
    else if (last?.kind === 'text' && !last.closed) last.text += ` ${line.trim()}`;
    else out.push({ kind: 'text', text: line.trim() });
  }
  if (code) out.push({ kind: 'code', text: code.join('\n') });
  return out;
}
