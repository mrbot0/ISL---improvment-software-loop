import { useState } from 'react';
import { codeOf, failureOf, remedyOf } from '../failures.js';
import { copyText } from '../links.js';
import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';

/** A piece of text somebody has to give to somebody else, copied with a press. */
export function CopyCode({ text, label, children }) {
  const [copied, setCopied] = useState(null); // did it work: null before anybody tried
  return (
    <button type="button" className="btn-ghost px-1.5 py-0.5 text-note text-current" aria-label={label} title={copied === false ? tr('The browser does not let this page copy: select it and copy it by hand.') : label} onClick={async () => setCopied(await copyText(text))}>
      <Icon name={copied ? 'check' : 'clipboard'} /> {copied ? tr('Copied') : children ?? <span className="select-all font-mono">{text}</span>}
    </button>
  );
}

/**
 * Under the reason of a failure: what can be done about it, and the number that is in the log beside it. `error` is the error, or
 * only its words. Nothing at all when there is nothing to add.
 */
export function Remedy({ error }) {
  const e = failureOf(error);
  if (!e) return null;
  const [remedy, code] = [remedyOf(e), codeOf(e)];
  if (!remedy && !code) return null;
  return (
    <span className="mt-1 block text-note leading-relaxed">
      {remedy}
      {code && <span className="mt-0.5 flex flex-wrap items-center gap-1">{tr('Code')} <CopyCode text={code} label={tr('Copy the code {code}', { code })} /></span>}
    </span>
  );
}
