import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as dates from './dates.js';
import { setLocale } from './i18n.js';

const SRC = import.meta.dirname;
const files = fs.readdirSync(SRC, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => /\.jsx?$/.test(f) && !/\.test\.|^test\//.test(f) && f !== 'dates.js');

afterEach(() => { dates.setZone(null); setLocale('en'); });

describe('days and hours', () => {
  it('are written and counted in one place only', () => {
    // The numbers have a `toLocaleString` too, and theirs is not of a `Date`.
    const ALONE = /\.toLocale(?:Date|Time)String\(|Intl\.DateTimeFormat|\.(?:get|set)(?:FullYear|Month|Date|Day|Hours|Minutes)\(|new Date\([^()]*\)\.toLocaleString|new Date\(\w+, /;
    expect(files.filter((f) => fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').some((line) => ALONE.test(line)))).toEqual([]);
  });

  it('are the ones of the zone that was chosen, and of the computer when none was', () => {
    const t = Date.UTC(2026, 11, 30, 23, 30);
    dates.setZone('Europe/Rome');
    expect([dates.dayText(t), dates.hour(t, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), dates.exact(t)]).toEqual(['2026-12-31', '00:30', expect.stringMatching(/December 31, 2026.*GMT\+1/)]);
    dates.setZone('America/New_York');
    expect([dates.dayText(t), dates.toField(t)]).toEqual(['2026-12-30', '2026-12-30T18:30']);
    expect(dates.toField(t, 'Asia/Tokyo')).toBe('2026-12-31T08:30');
    dates.setZone('Mars/Olympus');
    expect([dates.chosenZone(), dates.zone()]).toEqual([null, dates.zoneOfComputer()]);
    expect(localStorage.getItem('isl.zone')).toBeNull();
  });

  it('go over the days when the time changes', () => {
    for (const [zone, day, hours] of [['Europe/Rome', '2026-03-29', 23], ['Europe/Rome', '2026-10-25', 25], ['America/Sao_Paulo', '2018-11-04', 23], ['Australia/Lord_Howe', '2026-04-05', 24.5], ['Asia/Kolkata', '2026-03-29', 24]]) {
      dates.setZone(zone);
      const from = dates.dayStart(day);
      expect([zone, dates.dayText(from), dates.dayText(from - 1) < day, (dates.addDays(from, 1) - from) / 3600e3]).toEqual([zone, day, true, hours]);
    }
    dates.setZone('Europe/Rome');
    expect(dates.toField(dates.fromField('2026-03-29T02:30'))).toBe('2026-03-29T03:30'); // that hour is skipped
    expect(dates.toField(dates.fromField('2026-10-25T02:30'))).toBe('2026-10-25T02:30');
    expect(dates.dayText(dates.addMonths(dates.dayStart('2026-01-31'), -1))).toBe('2025-12-01');
  });

  it('are nothing at all when there is no moment', () => {
    for (const none of [null, undefined, '', 'yesterday', NaN]) expect([dates.when(none), dates.exact(none), dates.clock(none)]).toEqual(['', '', '']);
    expect([dates.toField(null), dates.fromField(''), dates.clock(0)]).toEqual(['', null, '']);
  });

  it('of the week and of the calendar are the same for everybody', () => {
    dates.setZone('Pacific/Honolulu');
    expect([dates.weekday(0), dates.weekday(6, 'long'), dates.dayNamed('2026-3-9')]).toEqual(['Sun', 'Saturday', expect.stringMatching(/9 Mar 2026|Mar 9, 2026/)]);
    expect(dates.zones().find((z) => z.id === 'Europe/Rome').from).toMatch(/^GMT\+[12]$/);
    expect(dates.zoneName('America/New_York')).toBe('New York');
  });
});
