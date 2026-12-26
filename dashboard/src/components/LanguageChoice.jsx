import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { LOCALES, t as tr } from '../i18n.js';
import { Segmented } from './Menu.jsx';
import { LANGUAGES } from './metrics/WritingLanguage.jsx';

/** The languages ISL comes with, then the ones an administrator added. */
export function useLanguages() {
  const { data } = useResource('languages', api.languages);
  return [...LOCALES.map((l) => ({ value: l, label: LANGUAGES[l] || l })), ...(data?.languages ?? []).map((l) => ({ value: l.code, label: l.name }))];
}

export default function LanguageChoice({ value, onChange }) {
  const options = useLanguages();
  if (options.length <= 3) return <Segmented label={tr('Language')} value={value} onChange={onChange} options={options} />;
  return (
    <label className="flex items-center gap-2 px-2 py-1">
      <span className="flex-1 text-slate-400">{tr('Language')}</span>
      <select className="input w-40 py-1 text-[12px]" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </label>
  );
}
