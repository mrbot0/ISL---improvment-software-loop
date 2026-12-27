import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

/** How the pages were before a run and how it left them: what no test can say. */
export default function Looks({ looks = [] }) {
  if (!looks.length) return null;
  return (
    <details className="border-b border-ink-800 px-4 py-2.5" open={looks.some((l) => l.blank || l.problems.some((p) => p.isNew))}>
      <summary className="cursor-pointer text-[12px] text-slate-300">{tr('How the pages look')} <span className="text-slate-500">{tr('before and after, without the server behind them')}</span></summary>
      <ul className="mt-3 space-y-5">{looks.map((l) => <Look key={l.id} l={l} />)}</ul>
    </details>
  );
}

function Look({ l }) {
  const name = `${l.app === '.' ? '' : `${l.app} `}${l.page}`;
  const share = l.changed == null ? null : l.changed * 100;
  return (
    <li className="space-y-2">
      <p className="text-[12px] text-slate-400">
        <span className="break-all font-mono text-slate-200">{name}</span> · {l.width < 700 ? tr('on a phone') : tr('on a computer')}
        {share != null && <> · {share === 0 ? tr('it looks the same') : tr('{n}% of it changed', { n: share < 0.1 ? '< 0.1' : share.toFixed(1) })}</>}
        {l.blank && <span className="text-rose-300"> · {tr('the page is empty')}</span>}
      </p>
      <div className="flex flex-wrap items-start gap-3">
        {l.before != null && <Shot id={l.before} label={tr('Before')} alt={tr('{page} before the run', { page: name })} width={l.width} />}
        <Shot id={l.id} label={tr('After')} alt={tr('{page} after the run', { page: name })} width={l.width} />
      </div>
      {l.problems.length > 0 && (
        <ul className="space-y-0.5 text-[11px] text-slate-400">
          {[...l.problems].sort((a, b) => b.isNew - a.isNew).map((p) => <li key={p.text} className="break-words">{p.isNew && <span className="pill mr-1.5 bg-amber-500/15 text-amber-300">{tr('new')}</span>}{say(p.text)}</li>)}
        </ul>
      )}
    </li>
  );
}

const Shot = ({ id, label, alt, width }) => (
  <figure className="min-w-0" style={{ flex: width < 700 ? '0 1 10rem' : '1 1 16rem', maxWidth: width < 700 ? '10rem' : '28rem' }}>
    <figcaption className="mb-1 text-[11px] text-slate-500">{label}</figcaption>
    <a href={api.lookPicture(id)} target="_blank" rel="noreferrer" className="block max-h-80 overflow-hidden rounded-lg border border-ink-700">
      <img src={api.lookPicture(id)} alt={alt} loading="lazy" className="block w-full" />
    </a>
  </figure>
);
