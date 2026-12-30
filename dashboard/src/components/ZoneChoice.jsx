import { useMemo } from 'react';
import { api } from '../api.js';
import { useZone, zoneName, zoneOfComputer, zones } from '../dates.js';
import { t as tr } from '../i18n.js';
import { takePrefs } from '../prefs.js';
import Pick from './Pick.jsx';

/** In whose hours the days and the times are read. Kept with the person: the same on every computer they use. */
export default function ZoneChoice() {
  const [chosen, setZone] = useZone();
  const here = zoneOfComputer();
  const options = useMemo(() => [
    { value: '', label: tr('The one of this computer ({zone})', { zone: zoneName(here) }) },
    ...zones().map(({ id, from }) => ({ value: id, label: zoneName(id), hint: [...id.split('/').slice(0, -1).map((part) => part.replaceAll('_', ' ')), from].join(' · ') })),
  ], [here]);
  const choose = (zone) => {
    setZone(zone);
    takePrefs({ zone });
    api.savePreferences({ zone }).catch(() => { /* it holds here, as the other choices of this page */ });
  };
  return (
    <label className="flex flex-wrap items-center gap-2 px-2 py-1">
      <span className="flex-1 text-slate-400">{tr('Time zone')}</span>
      <span className="w-72 max-w-full"><Pick options={options} value={chosen ?? ''} onChange={choose} /></span>
    </label>
  );
}
