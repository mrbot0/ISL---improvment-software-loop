import { useState } from 'react';
import Icon from './Icon.jsx';
import { t as tr } from '../i18n.js';

/** Something ISL shows this time only: large enough to read aloud, and ready to be copied. */
export default function OnceOnly({ label, lines }) {
  const [copied, setCopied] = useState(false);
  const text = lines.join('\n');
  // Without https the browser keeps the clipboard closed: then the text is there to be selected.
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <div className="mt-3 rounded-lg border border-ink-700 bg-ink-950/60 p-3">
      <ul aria-label={label} className={`select-all font-mono text-[13px] text-slate-200 ${lines.length > 1 ? 'grid grid-cols-2 gap-x-4 gap-y-1' : 'break-all text-center text-[15px]'}`}>
        {lines.map((l) => <li key={l}>{l}</li>)}
      </ul>
      {!!navigator.clipboard && (
        <div className="mt-2 flex justify-end">
          <button type="button" className="btn-ghost" onClick={copy}><Icon name={copied ? 'check' : 'copy'} /> <span role="status">{copied ? tr('Copied') : tr('Copy')}</span></button>
        </div>
      )}
    </div>
  );
}
