import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { wear } from '../../companyLook.js';
import { t as tr } from '../../i18n.js';
import { useFocusTrap } from '../../useFocusTrap.js';
import Icon from '../Icon.jsx';
import { SignInForm } from '../Login.jsx';
import SignInFrame from '../SignInFrame.jsx';
import { Field } from '../rules/parts.jsx';
import { CardHead } from '../ui.jsx';
import LookPicture from './LookPicture.jsx';

const MOST_LINKS = 4;

/** What the page to sign in on says, besides asking who one is: a few words, where to ask, a picture. */
export default function SignInWords({ text, links, picture, onChange, onTry }) {
  const link = (i, patch) => onChange({ links: links.map((l, at) => (at === i ? { ...l, ...patch } : l)) });
  return (
    <section className="card">
      <CardHead title={tr('The page to sign in on')} level={3}><button type="button" className="btn-ghost" onClick={onTry}><Icon name="eye" /> {tr('See how it comes out')}</button></CardHead>
      <div className="grid gap-4 p-4 md:grid-cols-2">
        <div className="space-y-4">
          <Field label={tr('A message for who arrives')} hint={tr('Whoever opens the address of ISL reads it, also without an account: nothing private here. {n} characters left.', { n: 600 - text.length })}>
            <textarea className="input min-h-[7rem]" name="text" maxLength={600} value={text} placeholder={tr('For example: use your company account. For help, write to the IT desk.')} onChange={(e) => onChange({ text: e.target.value })} />
          </Field>
          <LookPicture large label={tr('A picture beside the form')} name={tr('Picture of the page to sign in on')} hint={tr('It fills half of the screen, and on a phone it is not there.')} value={picture} heaviest={1000} onChange={(v) => onChange({ picture: v })} />
        </div>
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-1 text-note font-medium text-slate-400">{tr('Links under the form')}</legend>
          <p className="text-note leading-relaxed text-slate-500">{tr('The help desk, the rules for who uses ISL, the privacy page. A web address or one of email.')}</p>
          {links.map((l, i) => (
            // They have no name of their own: the row is its place.
            // eslint-disable-next-line react/no-array-index-key
            <div key={i} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
              <div className="min-w-0 basis-40 sm:shrink-0"><input className="input" name={`links.${i}.label`} aria-label={tr('Name of link {n}', { n: i + 1 })} placeholder={tr('Help desk')} maxLength={40} required={!!l.url.trim()} value={l.label} onChange={(e) => link(i, { label: e.target.value })} /></div>
              <div className="min-w-0 flex-1"><input className="input" name={`links.${i}.url`} aria-label={tr('Address of link {n}', { n: i + 1 })} placeholder="https://" maxLength={500} required={!!l.label.trim()} value={l.url} onChange={(e) => link(i, { url: e.target.value })} /></div>
              <button type="button" className="btn-ghost shrink-0" aria-label={tr('Remove link {n}', { n: i + 1 })} onClick={() => onChange({ links: links.filter((_, at) => at !== i) })}><Icon name="x" /></button>
            </div>
          ))}
          {links.length < MOST_LINKS && <button type="button" className="btn-ghost" onClick={() => onChange({ links: [...links, { label: '', url: '' }] })}><Icon name="plus" /> {tr('Add a link')}</button>}
        </fieldset>
      </div>
    </section>
  );
}

/** The page as it would be, with what is written now. The whole page wears it while it is open, and then goes back to what is saved. */
export function SignInTrial({ look, saved, onClose }) {
  const box = useFocusTrap(true, onClose);
  const now = useRef({ look, saved });
  useEffect(() => { const { look: next, saved: was } = now.current; wear({ ...next, signIn: { ...next.signIn, links: next.signIn.links.filter((l) => l.label.trim() && l.url.trim()) } }); return () => wear(was); }, []);
  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={tr('How the page to sign in on comes out')} className="fixed inset-0 z-[80] overflow-y-auto bg-ink-950">
      <button type="button" className="btn-ghost fixed right-4 top-4 z-10 bg-ink-900" onClick={onClose}><Icon name="x" /> {tr('Close the trial')}</button>
      {/* It is looked at and not used: nothing in it can be pressed or written in. */}
      <div inert=""><SignInFrame trial><SignInForm /></SignInFrame></div>
    </div>,
    document.body,
  );
}
