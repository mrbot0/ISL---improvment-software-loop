import { t as tr } from '../../i18n.js';
import { Donut } from '../charts.jsx';
import { Panel, compact, num } from './parts.jsx';

/** What the project is written in, from the last time its context was built. */
export default function Languages({ codeStats, onNavigate }) {
  const langs = (codeStats?.byLanguage || []).filter((l) => l.pct != null);
  const shown = langs.slice(0, 6).map((l) => ({ label: l.lang, value: l.pct, accent: l.accent }));
  const rest = langs.slice(6).reduce((a, l) => a + l.pct, 0);
  return (
    <Panel title={tr('What the project is made of')} level={2} note={langs.length ? tr('{files} files, {lines} lines', { files: num(codeStats.totalFiles), lines: compact(codeStats.totalLines) }) : null}>
      {langs.length
        ? <Donut label={tr('What the project is made of')} segments={rest >= 1 ? [...shown, { label: tr('Others'), value: Math.round(rest), accent: 'slate' }] : shown} unit="%" centerValue={langs.length} centerLabel={langs.length === 1 ? tr('language') : tr('languages')} />
        : (
          <div className="space-y-3 text-body leading-relaxed text-slate-400">
            <p>{codeStats ? tr('No source code was found in this project.') : tr('ISL has not read this project yet. When it has, you will see here which languages it is written in.')}</p>
            <button type="button" className="btn-ghost" onClick={() => onNavigate?.('context')}>{tr('Go to the context')}</button>
          </div>
        )}
    </Panel>
  );
}
