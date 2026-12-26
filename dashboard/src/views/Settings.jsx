import { useState } from 'react';
import ModelsPanel from '../components/ModelsPanel.jsx';
import { Segmented } from '../components/Menu.jsx';
import ScheduleGrid from '../components/ScheduleGrid.jsx';
import ScoreForm from '../components/metrics/ScoreForm.jsx';
import { DraftForm, Field, NumberField, numbers, useDraft } from '../components/metrics/draft.jsx';
import WritingLanguage, { LANGUAGES } from '../components/metrics/WritingLanguage.jsx';
import { num } from '../components/metrics/parts.jsx';
import { PageHeader } from '../components/ui.jsx';
import { LOCALES, t as tr, useLocale } from '../i18n.js';
import { useLook } from '../hooks.js';

/** The groups, in the order a person sets ISL up. `text` says what the group is for, in one sentence. */
const GROUPS = [
  { id: 'pace', title: 'Pace and size of the work', text: 'How often ISL starts a run, and how much each run takes on.' },
  { id: 'models', title: 'Models', text: 'Which model does which part of the work. A change applies from the next call, without a restart.' },
  { id: 'window', title: 'Quiet hours', text: 'Heavier upkeep that is better done when nobody is working. Off until you turn it on.' },
  { id: 'score', title: 'How a run is judged', text: 'How the score of a run is made, and how low is too low.' },
  { id: 'proposals', title: 'Proposals of single agents', text: 'An agent you start by hand does not commit anything: it leaves a proposal that waits for you.' },
  { id: 'words', title: 'What the agents write', text: 'The language of what they leave for you to read. It is the same for everybody in the project.' },
  { id: 'look', title: 'Appearance', text: 'How ISL looks to you. It follows your account on every computer.' },
];

/**
 * Everything that can be set, in one column. Each group saves by itself and sends only what was changed
 * in it, so saving one never undoes another, here or in a second window.
 */
export default function Settings({ orchestrator, iteration, actions, theme, setTheme, toast }) {
  const control = iteration?.controller || orchestrator;
  const [unsaved, setUnsaved] = useState({});
  const mark = (id) => (dirty) => setUnsaved((u) => (!!u[id] === dirty ? u : { ...u, [id]: dirty }));

  const body = {
    pace: <Pace control={control} onSave={actions.setControl} onDirty={mark('pace')} />,
    models: <ModelsPanel toast={toast} onDirty={mark('models')} />,
    window: <ScheduleGrid toast={toast} />,
    score: <ScoreForm kpi={iteration?.kpi} onSave={actions.setKpi} onDirty={mark('score')} />,
    proposals: <Proposals fleet={control?.fleet} onSave={actions.settings} onDirty={mark('proposals')} />,
    words: <WritingLanguage toast={toast} />,
    look: <Look theme={theme} setTheme={setTheme} />,
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-8">
      <PageHeader title={tr('Settings')} subtitle={tr('Each group is saved by itself.')} />
      <Index unsaved={unsaved} />
      {GROUPS.map((g) => (
        <section key={g.id} id={`settings-${g.id}`} aria-labelledby={`settings-${g.id}-title`} className="card scroll-mt-4 p-4 sm:p-5">
          <h3 id={`settings-${g.id}-title`} tabIndex={-1} className="text-[13px] font-semibold text-white focus:outline-none">{tr(g.title)}</h3>
          <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr(g.text)}</p>
          <div className="mt-4">{body[g.id]}</div>
        </section>
      ))}
    </div>
  );
}

/** Buttons and not links: the address after `#` is the page, and a link would leave it. */
function Index({ unsaved }) {
  const go = (id) => {
    document.getElementById(`settings-${id}`)?.scrollIntoView?.({ block: 'start' });
    document.getElementById(`settings-${id}-title`)?.focus({ preventScroll: true });
  };
  return (
    <nav aria-label={tr('Groups of settings')} className="flex flex-wrap gap-1.5">
      {GROUPS.map((g) => (
        <button key={g.id} type="button" onClick={() => go(g.id)} className="rounded-lg border border-ink-700 px-2.5 py-1 text-[12px] text-slate-300 transition-colors hover:bg-ink-800 hover:text-white">
          {tr(g.title)}
          {unsaved[g.id] && <span className="ml-1.5 text-amber-300">· {tr('not saved')}</span>}
        </button>
      ))}
    </nav>
  );
}

function Pace({ control, onSave, onDirty }) {
  const draft = useDraft(control && {
    intervalSeconds: control.intervalSeconds,
    parallelism: control.parallel?.maxTasks,
    improvements: control.batch?.improvements,
    features: control.batch?.features,
  });
  return (
    <DraftForm draft={draft} onDirty={onDirty} onSave={(changed) => onSave(numbers(changed))}>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField draft={draft} name="intervalSeconds" min={30} label={tr('Seconds between two runs')} hint={tr('How long ISL waits before starting the next run. At least 30.')} />
        <NumberField draft={draft} name="parallelism" min={1} max={6} label={tr('Tasks at the same time')} hint={tr('How many tasks of a run go on together, when they touch different files. 2 or 3 is a good start.')} />
        <NumberField draft={draft} name="improvements" min={0} max={8} label={tr('Improvements per run')} hint={tr('How many existing functions each run tries to make better.')} />
        <NumberField draft={draft} name="features" min={0} max={6} label={tr('Backlog items per run')} hint={tr('How many items each run takes from the backlog.')} />
      </div>
      {control?.workBranch && (
        <p className="text-[12px] text-slate-500">
          {tr('Accepted changes are saved on the branch {branch}. Your own branch is not touched.', { branch: control.workBranch })}
          {control.todayCount != null && <> {control.todayCount === 1 ? tr('1 run started today.') : tr('{n} runs started today.', { n: num(control.todayCount) })}</>}
        </p>
      )}
    </DraftForm>
  );
}

function Proposals({ fleet, onSave, onDirty }) {
  const draft = useDraft({ maxPending: fleet?.maxPending, applyMode: fleet?.applyMode ?? '' });
  const save = ({ maxPending, applyMode }) => onSave({
    ...(maxPending === undefined ? {} : { maxPending: Number(maxPending) }),
    ...(applyMode ? { applyMode } : {}),
  });
  return (
    <DraftForm draft={draft} onDirty={onDirty} onSave={save}>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField draft={draft} name="maxPending" min={1} label={tr('Proposals before a warning')} hint={tr('With more than these waiting for you, ISL tells you. The runs go on anyway.')} />
        <Field label={tr('Where an approved proposal goes')} hint={tr('It applies to the proposals approved from now on.')}>
          {(ids) => (
            <select {...ids} className="input" value={draft.value('applyMode')} onChange={(e) => draft.set('applyMode', e.target.value)}>
              {!fleet?.applyMode && <option value="">{tr('Leave it as it is')}</option>}
              <option value="branch">{tr('On a branch of its own (recommended)')}</option>
              <option value="direct">{tr('In your working folder, without a commit')}</option>
            </select>
          )}
        </Field>
      </div>
      {fleet?.pending != null && <p className="text-[12px] text-slate-500">{fleet.pending === 1 ? tr('1 proposal is waiting for you now.') : tr('{n} proposals are waiting for you now.', { n: num(fleet.pending) })}</p>}
    </DraftForm>
  );
}

function Look({ theme, setTheme }) {
  const [locale, setLocale] = useLocale();
  const { contrast, setContrast, palette, setPalette } = useLook();
  return (
    <div className="-mx-2 space-y-3">
      <div>
        <Segmented label={tr('Theme')} value={theme} onChange={setTheme} options={[{ value: 'system', label: tr('As the system') }, { value: 'dark', label: tr('Dark') }, { value: 'light', label: tr('Light') }]} />
        <p className="px-2 text-[11px] text-slate-500">{tr('Dark or light background, or the one your computer uses at the moment.')}</p>
      </div>
      <div>
        <Segmented label={tr('Contrast')} value={contrast} onChange={setContrast} options={[{ value: 'normal', label: tr('Normal') }, { value: 'high', label: tr('High') }]} />
        <p className="px-2 text-[11px] text-slate-500">{tr('With high contrast the words and the borders are stronger.')}</p>
      </div>
      <div>
        <Segmented label={tr('Colours')} value={palette} onChange={setPalette} options={[{ value: 'default', label: tr('Green and red') }, { value: 'colourblind', label: tr('Blue and orange') }]} />
        <p className="px-2 text-[11px] text-slate-500">{tr('Blue for what is going well and orange for what is not: easier to tell apart for who does not see green and red.')}</p>
      </div>
      <div>
        <Segmented label={tr('Language')} value={locale} onChange={setLocale} options={LOCALES.map((l) => ({ value: l, label: LANGUAGES[l] || l }))} />
        <p className="px-2 text-[11px] text-slate-500">{tr('The language of the menus and of the messages. What the agents write stays as they wrote it.')}</p>
      </div>
    </div>
  );
}
