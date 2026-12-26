import { useCallback, useRef, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import ContextDocuments, { DocumentPanel } from '../components/project/ContextDocuments.jsx';
import ContextFindings from '../components/project/ContextFindings.jsx';
import ContextProfile from '../components/project/ContextProfile.jsx';
import ContextQuestions, { useDrafts } from '../components/project/ContextQuestions.jsx';
import Glossary from '../components/project/Glossary.jsx';
import FleetNow from '../components/project/FleetNow.jsx';
import KnowledgeSearch from '../components/project/KnowledgeSearch.jsx';
import { cutShort, startJob, useJobEnd } from '../components/project/contextJob.js';
import { Empty, PageHeader, Spinner } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/** The last answer while a new one is on its way: a refresh must not blank what somebody is reading. */
function useLast(value) {
  const last = useRef(null);
  if (value != null) last.current = value;
  return last.current;
}

const JOB_TEXT = {
  build: 'ISL is reading the project. It can take a few minutes: this page fills in by itself.',
  ingest: 'ISL is reading the documents again.',
  verify: 'ISL is comparing the documents with the code. It can take a few minutes.',
};

/**
 * What ISL has understood of the project, and what it could not work out alone. The questions come first:
 * they are the only part that waits for a person.
 */
export default function Context({ toast, events }) {
  const [job, setJob] = useState(null);
  // Nothing announces the steps of a job, so the page looks often only while one is running.
  const interval = job ? 5000 : SAFETY_NET_MS;
  const res = useResource('context:status', api.context, { interval });
  const documentsRes = useResource('context:documents', api.contextDocuments, { interval });
  const findingsRes = useResource('context:findings', api.contextFindings, { interval });
  const { data: situation } = useResource('context:situation', api.contextSituation, { interval: SAFETY_NET_MS });
  const context = useLast(res.data);
  const documents = useLast(documentsRes.data);
  const found = useLast(findingsRes.data);
  const findings = Array.isArray(found) ? found.filter((f) => !f.resolved) : [];
  useJobEnd(job, context, events, () => setJob(null));

  const cut = job ? null : cutShort(events, 'docs.verified');

  const answers = useDrafts(context?.questions);
  const [reading, setReading] = useState(null);
  const closeDocument = useCallback(() => setReading(null), []);
  const [asking, setAsking] = useState(null);

  const run = async (kind) => {
    setAsking(kind);
    try {
      const r = await startJob(kind, context, events);
      setJob(r.job);
      if (r.busy) toast?.(tr('It is already running.'), { type: 'info' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setAsking(null);
    }
  };
  const action = (kind, icon, label, className = 'btn-ghost') => (
    <button type="button" className={className} disabled={!!asking || job?.kind === kind} onClick={() => run(kind)}>
      {asking === kind || job?.kind === kind ? <Spinner /> : <Icon name={icon} />} {label}
    </button>
  );

  return (
    <>
      <div className="mx-auto max-w-5xl space-y-4">
        <PageHeader title={tr('Context')} subtitle={tr('What ISL has understood of the project, and what it needs to ask you.')}>
          {action('ingest', 'refresh', tr('Read the documents again'))}
          {action('verify', 'check', tr('Check the documents'))}
          {action('build', 'compass', context?.profile ? tr('Rebuild the context') : tr('Build the context'), 'btn-primary')}
        </PageHeader>

        <div role="status" className="empty:hidden">
          {job && <p className="rounded-lg border border-ink-700 bg-ink-900 px-3 py-2 text-[12px] text-slate-300"><Spinner className="mr-1 inline" /> {tr(JOB_TEXT[job.kind])}</p>}
          {cut && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">{tr('The check did not finish: {why}. What was found before is still listed.', { why: say(cut) })}</p>}
        </div>

        <Resource {...res} data={context} rows={6}>
          {(c) => (
            <>
              <ContextQuestions questions={c.questions || []} answers={answers} onSaved={res.refetch} toast={toast} />
              {c.profile
                ? <ContextProfile profile={c.profile} />
                : !job && (
                  <div className="card">
                    <Empty icon="book" title={tr('ISL does not know this project yet')} hint={tr('Build the context: ISL reads the documents and the code, writes down what the project is, and asks you only what it cannot find there.')} />
                  </div>
                )}
            </>
          )}
        </Resource>

        <Resource {...findingsRes} data={found} rows={2} isEmpty={() => false}>
          {() => <ContextFindings findings={findings} documents={documents || []} onOpenDocument={setReading} onChanged={findingsRes.refetch} toast={toast} />}
        </Resource>
        <Resource {...documentsRes} data={documents} isEmpty={() => false}>
          {(list) => <ContextDocuments documents={list} failed={context?.documents?.failed} onOpen={setReading} />}
        </Resource>
        <Glossary />
        <KnowledgeSearch toast={toast} />
        <FleetNow snapshot={situation?.snapshot} />
      </div>
      {reading != null && <DocumentPanel key={reading} id={reading} highlights={context?.profile?.docHighlights} findings={findings} onClose={closeDocument} />}
    </>
  );
}
