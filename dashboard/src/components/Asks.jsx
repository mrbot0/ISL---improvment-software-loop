import { useEffect, useRef, useState } from 'react';
import { t as tr } from '../i18n.js';
import { onMeanwhile } from '../meanwhile.js';
import { onLeaving } from '../unsaved.js';
import Dialog from './Dialog.jsx';
import { TheirChanges } from './Edits.jsx';

/** A box that can be asked for from anywhere (`question.js`): what it is about while it is open, and how to answer. */
export function useAsked(on) {
  const answer = useRef(null);
  const [about, setAbout] = useState(null);
  useEffect(() => {
    const stop = on((what) => new Promise((resolve) => { answer.current = resolve; setAbout({ what }); }));
    return () => { stop(); answer.current?.(false); };
  }, [on]);
  return [about, (said) => { setAbout(null); answer.current?.(said); answer.current = null; }];
}

/** What the application asks before it goes on, once for all its pages. */
export default function Asks() {
  return <><BeforeLeaving /><OverSomebodyElse /></>;
}

function BeforeLeaving() {
  const [asked, close] = useAsked(onLeaving);
  if (!asked) return null;
  const names = asked.what;
  return (
    <Dialog
      asks title={tr('Leave without saving?')}
      message={names.length ? tr('What you wrote here is not saved yet: {what}.', { what: names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '') }) : tr('What you changed here is not saved yet.')}
      onClose={() => close(false)}
    >
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => close(true)}>{tr('Leave and lose it')}</button>
        <button type="button" className="btn-primary" data-autofocus onClick={() => close(false)}>{tr('Stay here')}</button>
      </div>
    </Dialog>
  );
}

function OverSomebodyElse() {
  const [asked, close] = useAsked(onMeanwhile);
  if (!asked) return null;
  return (
    <Dialog asks wide title={tr('Somebody else has just changed this')} message={tr('It was changed while you were writing. If you save yours now, theirs is lost where the two touch the same thing.')} onClose={() => close(false)}>
      <div className="mt-3 max-h-[50vh] overflow-y-auto rounded-lg border border-ink-800 p-3"><TheirChanges list={asked.what} /></div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => close(true)}>{tr('Save mine all the same')}</button>
        <button type="button" className="btn-primary" data-autofocus onClick={() => close(false)}>{tr('Look at it again first')}</button>
      </div>
    </Dialog>
  );
}
