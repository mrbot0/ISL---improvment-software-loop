import { useEffect } from 'react';
import { t as tr } from '../i18n.js';
import { WORDS } from '../signInWord.js';
import Icon from './Icon.jsx';
import { Logo } from './Logo.jsx';

/**
 * Back from the company while signed in here: it says how it went. Either the small window where somebody showed again that it
 * is them, which is of no more use, or this one, after tying the two accounts.
 */
export default function ComingBack({ word, onGoOn }) {
  const tied = word === 'tied';
  const good = tied || word === 'proved';
  const small = !!window.opener;
  useEffect(() => { if (word === 'proved') window.close(); }, [word]); // some browsers do not let it: then the sentence is there
  return (
    <main className="grid min-h-screen place-items-center bg-ink-950 px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><Logo size={34} subtitle={tr('Improvement Software Loop')} /></div>
        <div className="card p-6 text-center">
          <h1 className="flex items-center justify-center gap-2 text-title font-semibold text-white"><Icon name={good ? 'check' : 'alert'} /> {tied ? tr('Connected') : good ? tr('It is you') : tr('Not this time')}</h1>
          <p className="mt-2 text-body leading-relaxed text-slate-400" role={good ? 'status' : 'alert'}>{tied ? tr('From now on you can sign in with the company too.') : good ? tr('Go back to the other window: this one can be closed.') : tr(WORDS[word])}</p>
          <div className="mt-4 flex justify-center gap-2">
            <button type="button" className={small ? 'btn-ghost' : 'btn-primary'} onClick={onGoOn}>{small ? tr('Open ISL here') : tr('Go on')}</button>
            {!good && small && <button type="button" className="btn-primary" onClick={() => window.close()}>{tr('Close this window')}</button>}
          </div>
        </div>
      </div>
    </main>
  );
}
