import { useEffect } from 'react';
import { api } from '../api.js';
import { useCompanyLook } from '../companyLook.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { stopLooking } from '../lookingAs.js';
import { usePref } from '../prefs.js';
import { roleName } from '../rights.js';
import Icon from './Icon.jsx';
import { SessionEnding } from './SignInAgain.jsx';

/** What everybody has to know before the page: as whom they are looking, what the company says, and that the session ends. */
export default function Banners({ user, endsAt, onLook }) {
  return (
    <>
      {user.asRole && <LookingAsRole role={user.asRole} />}
      <CompanyNotices />
      <SessionEnding endsAt={endsAt} onLook={onLook} />
    </>
  );
}

function LookingAsRole({ role }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-info bg-info-soft px-5 py-1.5 text-body text-info">
      <Icon name="eye" />
      <span className="min-w-0 flex-1 basis-60">{tr('You are looking at ISL as the role “{role}” sees it. Nothing can be changed from here.', { role: roleName(role.id, role.name) })}</span>
      <button type="button" className="underline hover:text-white" onClick={stopLooking}>{tr('Go back to being yourself')}</button>
    </div>
  );
}

const TONES = {
  info: ['info', 'border-info bg-info-soft text-info'], warn: ['alert', 'border-warn bg-warn-soft text-warn'], bad: ['alert', 'border-bad bg-bad-soft text-bad'],
};
const LONGEST_WAIT = 2 ** 31 - 1; // of a timer in the browser

/** As it looks at the top of the page. Without `onClose` it is a trial, for who is writing it. */
export function NoticeStrip({ text, tone, link, onClose }) {
  const [icon, colours] = TONES[tone] ?? TONES.info;
  return (
    <div className={`flex items-start gap-3 border-b px-5 py-1.5 text-body ${colours}`}>
      <span className="mt-0.5"><Icon name={icon} /></span>
      <p className="min-w-0 flex-1 break-words">{text}{link && <> <a className="underline" href={link} target="_blank" rel="noreferrer">{tr('Read more')}</a></>}</p>
      {onClose && <button type="button" className="grid h-6 w-6 shrink-0 place-items-center rounded hover:bg-ink-800" aria-label={tr('Close the message: {text}', { text: text.slice(0, 60) })} onClick={onClose}><Icon name="x" /></button>}
    </div>
  );
}

function CompanyNotices() {
  const { data, refetch } = useResource('company-notices', api.companyNotices);
  const [closed, setClosed] = usePref('noticesClosed', []);
  const wait = data?.changesIn;
  // One begins or ends: then it is asked again, and not every minute in between.
  useEffect(() => {
    if (wait == null) return undefined;
    const t = setTimeout(refetch, Math.min(wait + 500, LONGEST_WAIT));
    return () => clearTimeout(t);
  }, [data, wait, refetch]);
  const shown = (data?.list ?? []).filter((n) => !closed.includes(n.id));
  if (!shown.length) return null;
  return <section aria-label={tr('Messages from the company')}>{shown.map((n) => <NoticeStrip key={n.id} {...n} onClose={() => setClosed((ids) => [...ids, n.id].slice(-60))} />)}</section>;
}

const PLACE = { info: 'border-info bg-info-soft text-info', good: 'border-good bg-good-soft text-good', warn: 'border-warn bg-warn-soft text-warn', bad: 'border-bad bg-bad-soft text-bad' };
/** Which ISL this is, when a company has more than one: the same two pages, and only one of them is the real thing. */
export function PlaceLabel({ place: chosen }) {
  const own = useCompanyLook().place;
  const place = chosen === undefined ? own : chosen;
  if (!place) return null;
  return <span className={`max-w-[12rem] shrink-0 truncate rounded border px-2 py-0.5 text-note font-semibold ${PLACE[place.tone] ?? PLACE.info}`}><span className="sr-only">{tr('This ISL is:')} </span>{place.name}</span>;
}
