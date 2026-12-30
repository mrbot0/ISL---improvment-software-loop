import { useRef, useState } from 'react';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { useAction } from './useAction.js';

const asAddress = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(file); });

/**
 * One of the pictures of the look: the one there is, another in its place, or none. `on` are the grounds it will be seen on.
 * How heavy it may be is said by the server too (`look.js`): here it is said before sending it.
 */
export default function LookPicture({ label, name, hint, value, on = [], large = false, heaviest, onChange }) {
  const file = useRef(null);
  const [busy, run] = useAction();
  const [heavy, setHeavy] = useState(false);
  const pick = async (picked) => {
    if (!picked) return;
    setHeavy(picked.size > heaviest * 1024);
    if (picked.size > heaviest * 1024) return;
    const now = await run('read', () => asAddress(picked));
    if (now) onChange(now);
  };
  return (
    <div className="min-w-0 space-y-2">
      <span className="stat-label">{label}</span>
      {value && (
        <div className="flex flex-wrap gap-2">
          {on.length === 0 && <img src={value} alt={tr('The picture that is chosen')} className="h-24 w-44 rounded-lg border border-ink-700 object-cover" />}
          {on.map((ground) => <span key={ground} className="grid h-14 place-items-center rounded-lg border border-ink-700 px-3" style={{ backgroundColor: ground }}><img src={value} alt={tr('The logo that is chosen')} className="h-9 max-w-[10rem] object-contain" /></span>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" disabled={!!busy} aria-label={`${label}: ${value ? tr('Change') : tr('Choose a picture')}`} onClick={() => file.current.click()}><Icon name="up" /> {value ? tr('Change') : tr('Choose a picture')}</button>
        {value && <button type="button" className="btn-ghost" aria-label={`${label}: ${tr('Remove')}`} onClick={() => { setHeavy(false); onChange(null); }}>{tr('Remove')}</button>}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" aria-label={name} onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
      </div>
      {heavy && <p role="alert" className="text-body text-bad">{tr('This picture is too heavy: {n} KB at most.', { n: heaviest })}</p>}
      <p className="text-note leading-relaxed text-slate-500">{hint} {large ? tr('PNG, JPEG, WebP or SVG, 1000 KB at most.') : tr('PNG, JPEG, WebP or SVG, 300 KB at most.')}</p>
    </div>
  );
}
