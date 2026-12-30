import { useRef, useState } from 'react';
import { api } from '../../api.js';
import { SURFACES, coloursFor, wear } from '../../companyLook.js';
import { useResource, useWhenChanged } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { PlaceLabel } from '../Banners.jsx';
import Edits from '../Edits.jsx';
import { useToast } from '../Toast.jsx';
import { Field } from '../rules/parts.jsx';
import { CardHead, Spinner } from '../ui.jsx';
import { useAction } from './useAction.js';

const OF_ISL = '#c8102e';
const LABELS = { bad: 'Red', warn: 'Amber', info: 'Blue', good: 'Green' };
const NO_PLACE = { name: '', tone: 'warn', fixed: false };
const asAddress = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(file); });

/** The name, the logo and the colour everybody sees, from the page to sign in on. */
export default function AdminLook() {
  const res = useResource('look', api.look);
  return <Resource {...res} rows={4} isEmpty={() => false}>{(saved) => <Editor saved={saved} onSaved={(now) => { wear(now); res.refetch(); }} />}</Resource>;
}

function Editor({ saved, onSaved }) {
  const [name, setName] = useState(saved.name ?? '');
  const [color, setColor] = useState(saved.color);
  const [logo, setLogo] = useState(saved.logo); // the address of the one there is, or a new picture
  const [plate, setPlate] = useState(saved.plate);
  const [place, setPlace] = useState(saved.place ?? NO_PLACE); // production, test
  const [busy, run] = useAction();
  const toast = useToast();
  const file = useRef(null);
  const undo = () => { setName(saved.name ?? ''); setColor(saved.color); setLogo(saved.logo); setPlate(saved.plate); setPlace(saved.place ?? NO_PLACE); };
  useWhenChanged(JSON.stringify(saved), undo);
  const dirty = JSON.stringify([name.trim(), color, logo, plate, place.name.trim(), place.name.trim() && place.tone]) !== JSON.stringify([saved.name ?? '', saved.color, saved.logo, saved.plate, saved.place?.name ?? '', saved.place?.tone ?? '']);
  const good = !color || /^#[0-9a-f]{6}$/i.test(color);

  const save = async (body, said) => { const now = await run('save', () => api.saveLook(body)); if (now) { toast(said, { type: 'success' }); onSaved(now); } };
  const pick = async (picked) => { if (picked) { const now = await run('logo', () => asAddress(picked)); if (now) setLogo(now); } };
  const plain = !saved.name && !saved.color && !saved.logo;

  return (
    <section className="card">
      <CardHead title={tr('The look of the company')} level={3} />
      <form className="space-y-4 p-4" onSubmit={(e) => { e.preventDefault(); save({ name, color, plate, ...(logo === saved.logo ? {} : { logo }), ...(place.fixed ? {} : { place: place.name.trim() ? { name: place.name.trim(), tone: place.tone } : null }) }, tr('This is how everybody sees it now')); }}>
        <p className="text-body leading-relaxed text-slate-400">{tr('It takes the place of the name, the logo and the red of ISL, for everybody, from the page to sign in on. Emails and the app of the codes use the name too.')}</p>
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="stat-label">{tr('Name')}</span>
            <input className="input mt-1" value={name} maxLength={40} placeholder="ISL" onChange={(e) => setName(e.target.value)} />
          </label>
          <div>
            <label className="stat-label" htmlFor="look-colour">{tr('Colour')}</label>
            <div className="mt-1 flex items-center gap-2">
              <input type="color" data-not-lost aria-label={tr('Choose the colour')} className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-ink-700 bg-ink-900 p-1" value={good && color ? color : OF_ISL} onChange={(e) => setColor(e.target.value)} />
              <input id="look-colour" className="input w-32 font-mono" value={color ?? ''} maxLength={7} placeholder={OF_ISL} spellCheck={false} aria-invalid={!good} onChange={(e) => setColor(e.target.value.trim() || null)} />
            </div>
            {!good && <p className="mt-1 text-body text-bad">{tr('Write it like #1a73e8')}</p>}
          </div>
          <div className="space-y-2">
            <span className="stat-label">{tr('Logo')}</span>
            <div className="flex flex-wrap items-center gap-2">
              {logo && <img src={logo} alt={tr('The logo that is chosen')} className={`h-10 max-w-[10rem] rounded object-contain ${plate ? 'p-1' : ''}`} style={plate ? { backgroundColor: '#fff' } : undefined} />}
              <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => file.current.click()}><Icon name="up" /> {logo ? tr('Choose another') : tr('Choose a picture')}</button>
              {logo && <button type="button" className="btn-ghost" onClick={() => setLogo(null)}>{tr('Without a logo')}</button>}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" aria-label={tr('Picture of the logo')} onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
            </div>
            <p className="text-body text-slate-500">{tr('PNG, JPEG, WebP or SVG, 300 KB at most.')}</p>
            {logo && <label className="flex min-h-[1.5rem] items-center gap-2 text-body text-slate-300"><input type="checkbox" checked={plate} onChange={(e) => setPlate(e.target.checked)} /> {tr('On a white background: for a logo that is dark')}</label>}
          </div>
        </div>
        {color && good && <Trial hex={color} />}
        <div className="grid gap-4 border-t border-ink-800 pt-4 md:grid-cols-2">
          <Field label={tr('What this ISL is')} hint={place.fixed ? tr('It is decided by ISL_ENVIRONMENT, on the computer where ISL runs: a copy of the database cannot change it.') : tr('For who has more than one, for example Test and Production. It is written at the top of every page and before signing in. Empty: nothing.')}>
            <input className="input" maxLength={20} disabled={place.fixed} value={place.name} onChange={(e) => setPlace({ ...place, name: e.target.value })} />
          </Field>
          <Field label={tr('Colour of the label')}>
            <span className="flex items-center gap-3">
              <select className="input w-40" disabled={place.fixed} value={place.tone} onChange={(e) => setPlace({ ...place, tone: e.target.value })}>{Object.entries(LABELS).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}</select>
              {place.name.trim() && <PlaceLabel place={{ name: place.name.trim(), tone: place.tone }} />}
            </span>
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={!!busy || !good || !dirty}>{busy && <Spinner />} {tr('Save')}</button>
          {!plain && <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => save({ name: null, color: null, logo: null, plate: false }, tr('ISL looks like ISL again'))}>{tr('Go back to the look of ISL')}</button>}
          <Edits dirty={dirty} onUndo={undo} />
        </div>
      </form>
    </section>
  );
}

const css = (c) => `rgb(${c.join(' ')})`;
/** The same colour on the two themes. Where it could not be seen it has been moved, and this is where one finds out. */
function Trial({ hex }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {[['dark', tr('On the dark theme')], ['light', tr('On the light theme')]].map(([theme, title]) => {
        const c = coloursFor(hex, theme);
        const moved = `#${c.brand.map((v) => v.toString(16).padStart(2, '0')).join('')}` !== hex.toLowerCase();
        return (
          <figure key={theme}>
            <div className="flex items-center gap-4 rounded-lg border border-ink-700 p-4" style={{ backgroundColor: css(SURFACES[theme][900]) }}>
              <span className="rounded-lg px-3 py-1.5 text-body font-medium" style={{ backgroundColor: css(c.brand), color: css(c.onbrand) }}>{tr('A button')}</span>
              <span className="text-body underline underline-offset-2" style={{ color: css(c['brand-text']) }}>{tr('Words to click on')}</span>
            </div>
            <figcaption className="mt-1 text-body text-slate-500">{title}{moved && ` · ${theme === 'dark' ? tr('made lighter, or it could not be seen') : tr('made darker, or it could not be seen')}`}</figcaption>
          </figure>
        );
      })}
    </div>
  );
}
