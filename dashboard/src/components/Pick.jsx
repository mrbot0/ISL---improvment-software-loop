import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t as tr } from '../i18n.js';
import { plain } from '../words.js';
import Icon from './Icon.jsx';
import { stayBeside } from './beside.js';

const FEW = 8;
/** What says how large it is and where it goes is of the whole; how it looks is of the field. */
const OUTSIDE = /^(?:[a-z]+:)*-?(?:w|max-w|min-w|m[trblxy]?|basis|grow|shrink|self|block)(?:-|$)/;

/**
 * ONE OUT OF MANY. The menu of the browser is right for a few choices: among a hundred agents one scrolls and reads.
 * Here one writes a few letters, in any order, of the name or of what is said under it.
 *
 * `options`: `[{ value, label, hint, group, disabled }]`. `onChange` gets the value. `placeholder` is what is read while nothing is
 * chosen. With few of them it is the menu of the browser, which on a phone is better than anything a page can draw.
 */
export default function Pick({ options, value, onChange, few = FEW, className = 'input', ...rest }) {
  if (options.length <= few) return <Plain {...{ options, value, onChange, className }} {...rest} />;
  return <Search {...{ options, value, onChange, className }} {...rest} />;
}

const inGroups = (options) => {
  const groups = new Map();
  for (const o of options) groups.set(o.group ?? '', [...(groups.get(o.group ?? '') ?? []), o]);
  return [...groups];
};

function Plain({ options, value, onChange, placeholder, ...rest }) {
  const given = new Map(options.map((o) => [String(o.value ?? ''), o.value]));
  const one = (o) => <option key={String(o.value)} value={o.value ?? ''} disabled={o.disabled}>{[o.label, o.hint].filter(Boolean).join(' · ')}</option>;
  return (
    <select {...rest} value={value ?? ''} onChange={(e) => onChange(given.get(e.target.value))}>
      {placeholder && !given.has('') && <option value="" disabled>{placeholder}</option>}
      {inGroups(options).map(([name, list]) => (name ? <optgroup key={name} label={name}>{list.map(one)}</optgroup> : <Fragment key="">{list.map(one)}</Fragment>))}
    </select>
  );
}

function Search({ options, value, onChange, className, disabled, placeholder, ...rest }) {
  const id = useId();
  const [asked, setAsked] = useState(null); // what is being written; null while it is closed
  const [at, setAt] = useState(0);
  const box = useRef(null);
  const list = useRef(null);
  const chosen = options.find((o) => String(o.value ?? '') === String(value ?? ''));
  const open = asked !== null;
  const found = useMemo(() => {
    const words = plain(asked).split(/\s+/).filter(Boolean);
    const hit = words.length ? options.filter((o) => { const said = plain(`${o.label} ${o.hint ?? ''} ${o.group ?? ''}`); return words.every((w) => said.includes(w)); }) : options;
    return inGroups(hit).flatMap(([group, some]) => some.map((o, i) => ({ ...o, title: i === 0 ? group : '' })));
  }, [asked, options]);

  const start = () => { if (disabled || open) return; setAsked(''); setAt(Math.max(0, inGroups(options).flatMap(([, some]) => some).indexOf(chosen))); };
  const close = () => setAsked(null);
  const take = (o) => { if (o.disabled) return; close(); if (o !== chosen) onChange(o.value); };

  useLayoutEffect(() => (open ? stayBeside(list.current, box.current, { wide: true }) : undefined), [open]);
  useLayoutEffect(() => { if (open) document.getElementById(`${id}-${at}`)?.scrollIntoView?.({ block: 'nearest' }); }, [open, at, id, found]);

  const key = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) start(); else if (found.length) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
    } else if (!open) return;
    else if (e.key === 'Enter') { e.preventDefault(); if (found[at]) take(found[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } // the list, and not the box it is in
    else if ((e.key === 'Home' || e.key === 'End') && !asked) { e.preventDefault(); setAt(e.key === 'Home' ? 0 : found.length - 1); }
  };

  const classes = className.split(/\s+/).filter(Boolean);
  const outside = classes.filter((c) => OUTSIDE.test(c));
  return (
    <span data-field className={`relative inline-block min-w-0 align-middle ${outside.some((c) => /^w-/.test(c)) ? '' : 'w-full'} ${outside.join(' ')}`}>
      <input
        {...rest} ref={box} type="text" role="combobox" disabled={disabled} className={`${classes.filter((c) => !OUTSIDE.test(c)).join(' ')} truncate pr-8`} autoComplete="off" spellCheck={false}
        size={Math.min(36, Math.max(12, (chosen?.label ?? placeholder ?? '').length))}
        value={open ? asked : chosen?.label ?? ''} placeholder={chosen?.label ?? placeholder ?? tr('Choose…')}
        aria-expanded={open} aria-autocomplete="list" aria-controls={open ? id : undefined} aria-activedescendant={open && found[at] ? `${id}-${at}` : undefined}
        onFocus={(e) => e.target.select()} onClick={start} onKeyDown={key} onBlur={close}
        onChange={(e) => { setAsked(e.target.value); setAt(0); }}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-slate-500"><Icon name={open ? 'search' : 'chevron-down'} /></span>
      {open && (
        // The press and not the click, and it takes nothing away from the field: the list lives as long as somebody is in it.
        <ul ref={list} id={id} role="listbox" popover="manual" aria-label={rest['aria-label'] ?? tr('Choices')} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.preventDefault()}
          className="fixed inset-auto z-50 m-0 max-h-72 overflow-y-auto rounded-lg border border-ink-700 bg-ink-900 p-1 text-body text-slate-300" style={{ boxShadow: 'var(--elev-3)' }}>
          {found.map((o, i) => (
            <Fragment key={String(o.value)}>
              {o.title && <li role="presentation" className="px-2 pb-1 pt-2 text-note font-semibold text-slate-500">{o.title}</li>}
              <li id={`${id}-${i}`} role="option" aria-selected={o.value === chosen?.value} aria-disabled={o.disabled || undefined} onMouseMove={() => i !== at && setAt(i)} onMouseDown={(e) => { if (e.button === 0) take(o); }}
                className={`flex items-start gap-2 rounded px-2 py-1.5 ${o.disabled ? 'text-slate-500' : 'cursor-pointer'} ${i === at ? 'bg-ink-800' : ''} ${i === at && !o.disabled ? 'text-white' : ''}`}>
                <span className="min-w-0 flex-1"><span className="block break-words">{o.label}</span>{o.hint && <span className="block text-note text-slate-500">{o.hint}</span>}</span>
                {o.value === chosen?.value && <span className="mt-0.5"><Icon name="check" /></span>}
              </li>
            </Fragment>
          ))}
          {!found.length && <li role="presentation" className="px-2 py-1.5 text-slate-500">{tr('Nothing with “{words}”', { words: asked })}</li>}
        </ul>
      )}
    </span>
  );
}
