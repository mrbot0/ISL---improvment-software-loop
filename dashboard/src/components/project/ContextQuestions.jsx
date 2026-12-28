import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { CardHead, Spinner } from '../ui.jsx';

/**
 * A build replaces every question with a new row, so its id says nothing about which question it is. The
 * text does, compared the way the server compares it (`questionKey` in contextDb.js).
 */
const textKey = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

function keyed(questions) {
  const seen = {};
  return questions.map((q) => {
    const text = textKey(q.question);
    seen[text] = (seen[text] || 0) + 1;
    return { ...q, key: seen[text] > 1 ? `${text}#${seen[text]}` : text };
  });
}

/**
 * Answers being written. They live in the page and not in each row, because a refresh can replace, move or
 * drop the row while somebody is typing in it.
 */
export function useDrafts(questions) {
  const [drafts, setDrafts] = useState({});

  useEffect(() => {
    if (!questions) return;
    const stored = Object.fromEntries(keyed(questions).map((q) => [q.key, q.answer || '']));
    setDrafts((all) => {
      const left = Object.entries(all).filter(([key, d]) => !d.sent || stored[key] !== d.text);
      return left.length === Object.keys(all).length ? all : Object.fromEntries(left);
    });
  }, [questions]);

  const write = (key, draft) => setDrafts((all) => ({ ...all, [key]: draft }));
  const drop = (key) => setDrafts(({ [key]: _, ...rest }) => rest);
  return { drafts, write, drop };
}

export default function ContextQuestions({ questions, answers, onSaved, toast }) {
  const list = keyed(questions);
  const { drafts, write, drop } = answers;
  const open = list.filter((q) => !q.answer?.trim()).length;
  const orphans = Object.entries(drafts).filter(([key, d]) => d.text.trim() && !list.some((q) => q.key === key));
  if (!list.length && !orphans.length) return null;

  return (
    <section className="card">
      <CardHead title={tr('What ISL needs to ask')} level={3}>
        <span className={`text-[11px] ${open ? 'text-amber-300' : 'text-slate-500'}`}>
          {open === 0 ? tr('All answered') : open === 1 ? tr('1 question to answer') : tr('{n} questions to answer', { n: open })}
        </span>
      </CardHead>
      <ul className="divide-y divide-ink-800">
        {list.map((q) => <Question key={q.key} q={q} draft={drafts[q.key]} write={write} drop={drop} onSaved={onSaved} toast={toast} />)}
        {orphans.map(([key, d]) => (
          <li key={key} className="px-4 py-3">
            <h4 className="text-[13px] font-medium text-slate-300">{d.question}</h4>
            <p className="mt-0.5 text-[12px] text-amber-300">{tr('ISL no longer asks this. What you were writing is still here, in case you want to copy it.')}</p>
            <textarea readOnly rows={2} className="input mt-2 resize-y" aria-label={`${tr('Your answer')}: ${d.question}`} value={d.text} />
            <button type="button" className="btn-ghost mt-2" onClick={() => drop(key)}>{tr('Throw it away')}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Question({ q, draft, write, drop, onSaved, toast }) {
  const [busy, setBusy] = useState(false);
  const answer = q.answer || '';
  const answered = !!answer.trim();
  const text = draft?.text ?? answer;
  const editing = !answered || !!draft;
  const set = (value) => write(q.key, { question: q.question, text: value });

  const save = async (e) => {
    e.preventDefault();
    const sending = text;
    setBusy(true);
    try {
      await api.answerQuestion(q.id, sending);
      // Kept until the list comes back with it, so the old answer never flashes in between.
      write(q.key, { question: q.question, text: sending, sent: true });
      toast?.(tr('Answer saved: the fleet reads it from the next run'), { type: 'success' });
    } catch (err) {
      toast?.(tr(err.message), { type: 'error' });
    } finally {
      setBusy(false);
      onSaved();
    }
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="min-w-0 flex-1 basis-60 break-words text-[13px] font-medium text-slate-200">{say(q.question)}</h4>
        <span className={`pill ${!answered ? 'bg-amber-500/15 text-amber-300' : q.source === 'auto' ? 'bg-sky-500/15 text-sky-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
          {!answered ? tr('to answer') : q.source === 'auto' ? tr('found in the documents') : tr('answered by you')}
        </span>
      </div>
      {q.rationale && <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{say(q.rationale)}</p>}
      {editing ? (
        <form onSubmit={save} className="mt-2 flex flex-wrap items-start gap-2">
          <textarea
            rows={text.length > 60 ? 3 : 1}
            className="input min-h-[36px] flex-1 basis-60 resize-y"
            aria-label={`${tr('Your answer')}: ${say(q.question)}`}
            placeholder={tr('Your answer')}
            value={text}
            readOnly={busy}
            onChange={(e) => set(e.target.value)}
          />
          <button type="submit" disabled={busy || text === answer || draft?.sent || (!answered && !text.trim())} className="btn-primary shrink-0">{busy && <Spinner />} {tr('Save')}</button>
          {answered && <button type="button" disabled={busy} onClick={() => drop(q.key)} className="btn-ghost shrink-0">{tr('Cancel')}</button>}
        </form>
      ) : (
        <div className="mt-1 flex flex-wrap items-start gap-2">
          <p className="min-w-0 flex-1 basis-60 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-slate-400">{answer}</p>
          <button type="button" className="btn-ghost shrink-0" aria-label={`${tr('Change the answer')}: ${say(q.question)}`} onClick={() => set(answer)}><Icon name="edit" /> {tr('Change the answer')}</button>
        </div>
      )}
    </li>
  );
}
