import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { Resource } from '../Resource.jsx';
import { Field } from './draft.jsx';
import { t as tr } from '../../i18n.js';

export const LANGUAGES = { it: 'Italiano', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', nl: 'Nederlands', pl: 'Polski' }; // each in its own language
const nameOf = (l) => LANGUAGES[l] || l;

/** The language the agents write in. It is of the project, not of the person: what they write is kept as it is. */
export default function WritingLanguage({ toast }) {
  const res = useResource('writing-language', api.writingLanguage, { interval: SAFETY_NET_MS });
  const choose = async (language) => {
    try {
      await api.setWritingLanguage(language || null);
      toast?.(tr('Saved'), { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      res.refetch();
    }
  };
  return (
    <Resource {...res} rows={1}>
      {(d) => (
        <Field label={tr('The agents write in')} hint={tr('Titles, summaries and reasons. Code, comments and documents keep the language they already have.')}>
          {(ids) => (
            <select {...ids} className="input max-w-xs" value={d.chosen ?? ''} onChange={(e) => choose(e.target.value)}>
              <option value="">{tr('The language of the people who use ISL ({language})', { language: nameOf(d.readers) })}</option>
              {d.languages.map((l) => <option key={l} value={l}>{nameOf(l)}</option>)}
            </select>
          )}
        </Field>
      )}
    </Resource>
  );
}
