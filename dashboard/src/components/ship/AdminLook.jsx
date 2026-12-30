import { useState } from 'react';
import { api } from '../../api.js';
import { SURFACES, coloursFor, seen, wear } from '../../companyLook.js';
import { useResource, useWhenChanged } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { Resource } from '../Resource.jsx';
import { PlaceLabel } from '../Banners.jsx';
import Edits from '../Edits.jsx';
import { useToast } from '../Toast.jsx';
import { Field } from '../rules/parts.jsx';
import { CardHead, Spinner } from '../ui.jsx';
import LookPicture from './LookPicture.jsx';
import SignInWords, { SignInTrial } from './SignInWords.jsx';
import { useAction } from './useAction.js';

const OF_ISL = '#c8102e';
const LABELS = { bad: 'Red', warn: 'Amber', info: 'Blue', good: 'Green' };
const NO_PLACE = { name: '', tone: 'warn', fixed: false };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The name, the logo and the colours everybody sees, from the page to sign in on, and what that page says. */
export default function AdminLook() {
  const res = useResource('look', api.look);
  return <Resource {...res} rows={4} isEmpty={() => false}>{(saved) => <Editor saved={saved} onSaved={(now) => { wear(now); res.refetch(); }} />}</Resource>;
}

/** What the form holds. An address of email is written there as people write it. */
const formOf = (s) => ({
  name: s.name ?? '', color: s.color, accent: s.accent, logo: s.logo, logoDark: s.logoDark, plate: s.plate, place: s.place ?? NO_PLACE,
  text: s.signIn?.text ?? '', links: (s.signIn?.links ?? []).map((l) => ({ label: l.label, url: l.url.replace(/^mailto:/, '') })), picture: s.signIn?.picture ?? null,
});
/** What of it is sent: only what changed, so that who changed something else meanwhile does not lose it. */
function changesOf(now, saved) {
  const tidy = (f) => ({ ...f, name: f.name.trim(), text: f.text.trim(), place: f.place.name.trim() ? { name: f.place.name.trim(), tone: f.place.tone } : null });
  const [a, b] = [tidy(now), tidy(formOf(saved))];
  return Object.fromEntries(Object.entries(a).filter(([k, v]) => !same(v, b[k]) && !(k === 'place' && now.place.fixed)));
}

function Editor({ saved, onSaved }) {
  const [form, setForm] = useState(() => formOf(saved));
  const [trying, setTrying] = useState(false);
  const [busy, run] = useAction();
  const toast = useToast();
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const undo = () => setForm(formOf(saved));
  useWhenChanged(JSON.stringify(saved), undo);

  const changes = changesOf(form, saved);
  const dirty = Object.keys(changes).length > 0;
  const written = (c) => !c || /^#[0-9a-f]{6}$/i.test(c);
  const good = written(form.color) && written(form.accent);
  const save = async (body, said) => { const now = await run('save', () => api.saveLook(body)); if (now) { toast(said, { type: 'success' }); onSaved(now); } };
  const plain = !saved.name && !saved.color && !saved.accent && !saved.logo && !saved.logoDark;
  const { color, accent, logo, logoDark, plate, place } = form;
  const [night, day] = ['dark', 'light'].map((t) => css(SURFACES[t][900]));

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(changes, tr('This is how everybody sees it now')); }}>
      <section className="card">
        <CardHead title={tr('The look of the company')} level={3} />
        <div className="space-y-4 p-4">
          <p className="max-w-3xl text-body leading-relaxed text-slate-400">{tr('It takes the place of the name, the logo and the red of ISL, for everybody, from the page to sign in on. Emails and the app of the codes use the name too.')}</p>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="block">
              <span className="stat-label">{tr('Name')}</span>
              <input className="input mt-1" name="name" value={form.name} maxLength={40} placeholder="ISL" onChange={(e) => set({ name: e.target.value })} />
            </label>
            <Colour id="look-colour" name="color" label={tr('Colour')} choose={tr('Choose the colour')} hint={tr('The logo without a picture, and the main button of each page.')} value={color} good={written(color)} without={OF_ISL} onChange={(c) => set({ color: c })} />
            <Colour id="look-accent" name="accent" label={tr('Second colour')} choose={tr('Choose the second colour')} hint={tr('What is chosen, and the page one is on. Empty: black or white, as the theme.')} value={accent} good={written(accent)} without="#8a98af" onChange={(c) => set({ accent: c })} />
          </div>
          {good && (color || accent) && <Trial color={color ?? OF_ISL} accent={accent} />}
          <div className="grid gap-4 border-t border-ink-800 pt-4 md:grid-cols-2">
            <div className="space-y-2">
              <LookPicture label={tr('Logo')} name={tr('Picture of the logo')} hint={logoDark ? tr('For the light theme.') : tr('For both themes, unless there is one for the dark theme too.')} value={logo} on={logoDark ? [day] : [plate ? '#fff' : night, day]} heaviest={300} onChange={(v) => set({ logo: v })} />
              {logo && !logoDark && <label className="flex min-h-[1.5rem] items-center gap-2 text-body text-slate-300"><input type="checkbox" checked={plate} onChange={(e) => set({ plate: e.target.checked })} /> {tr('On a white background: for a logo that is dark')}</label>}
            </div>
            <LookPicture label={tr('Logo for the dark theme')} name={tr('Picture of the logo for the dark theme')} hint={tr('Usually the same one, in white.')} value={logoDark} on={[night]} heaviest={300} onChange={(v) => set({ logoDark: v })} />
          </div>
          <div className="grid gap-4 border-t border-ink-800 pt-4 md:grid-cols-2">
            <Field label={tr('What this ISL is')} hint={place.fixed ? tr('It is decided by ISL_ENVIRONMENT, on the computer where ISL runs: a copy of the database cannot change it.') : tr('For who has more than one, for example Test and Production. It is written at the top of every page and before signing in. Empty: nothing.')}>
              <input className="input" maxLength={20} disabled={place.fixed} value={place.name} onChange={(e) => set({ place: { ...place, name: e.target.value } })} />
            </Field>
            <Field label={tr('Colour of the label')}>
              <span className="flex items-center gap-3">
                <select className="input w-40" disabled={place.fixed} value={place.tone} onChange={(e) => set({ place: { ...place, tone: e.target.value } })}>{Object.entries(LABELS).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}</select>
                {place.name.trim() && <PlaceLabel place={{ name: place.name.trim(), tone: place.tone }} />}
              </span>
            </Field>
          </div>
        </div>
      </section>
      <SignInWords text={form.text} links={form.links} picture={form.picture} onChange={set} onTry={() => setTrying(true)} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!!busy || !good || !dirty}>{busy && <Spinner />} {tr('Save')}</button>
        {!plain && <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => save({ name: null, color: null, accent: null, logo: null, logoDark: null, plate: false }, tr('ISL looks like ISL again'))}>{tr('Go back to the look of ISL')}</button>}
        <Edits dirty={dirty} onUndo={undo} />
      </div>
      {trying && <SignInTrial look={{ ...form, color: written(color) ? color : null, accent: written(accent) ? accent : null, place: place.name.trim() ? place : null, signIn: form }} saved={saved} onClose={() => setTrying(false)} />}
    </form>
  );
}

function Colour({ id, name, label, choose, hint, value, good, without, onChange }) {
  return (
    <div>
      <label className="stat-label" htmlFor={id}>{label}</label>
      <div className="mt-1 flex items-center gap-2">
        <input type="color" data-not-lost aria-label={choose} className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-ink-700 bg-ink-900 p-1" value={good && value ? value : without} onChange={(e) => onChange(e.target.value)} />
        <input id={id} name={name} className="input w-32 font-mono" value={value ?? ''} maxLength={7} placeholder={without} spellCheck={false} aria-invalid={!good} onChange={(e) => onChange(e.target.value.trim() || null)} />
      </div>
      {!good && <p className="mt-1 text-body text-bad">{tr('Write it like #1a73e8')}</p>}
      <p className="mt-1 text-note leading-relaxed text-slate-500">{hint}</p>
    </div>
  );
}

const css = (c) => `rgb(${c.join(' ')})`;
const hexOf = (c) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
/** The same colours on the two themes. Where one could not be seen it has been moved, and this is where one finds out. */
function Trial({ color, accent }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[['dark', tr('On the dark theme')], ['light', tr('On the light theme')]].map(([theme, title]) => {
        const c = coloursFor(color, theme), second = accent && seen(accent, theme);
        const moved = hexOf(c.brand) !== color.toLowerCase() || (second && hexOf(second) !== accent.toLowerCase());
        return (
          <figure key={theme}>
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-ink-700 p-4" style={{ backgroundColor: css(SURFACES[theme][900]) }}>
              <span className="rounded-lg px-3 py-1.5 text-body font-medium" style={{ backgroundColor: css(c.brand), color: css(c.onbrand) }}>{tr('A button')}</span>
              <span className="text-body underline underline-offset-2" style={{ color: css(c['brand-text']) }}>{tr('Words to click on')}</span>
              {second && <span className="border-b-2 pb-1 text-body" style={{ borderColor: css(second), color: theme === 'dark' ? '#fff' : '#1a1f2e' }}>{tr('What is chosen')}</span>}
            </div>
            <figcaption className="mt-1 text-body text-slate-500">{title}{moved && ` · ${theme === 'dark' ? tr('made lighter, or it could not be seen') : tr('made darker, or it could not be seen')}`}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
