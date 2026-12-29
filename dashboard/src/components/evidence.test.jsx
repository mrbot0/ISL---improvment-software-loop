import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '../api.js';
import { setLocale } from '../i18n.js';
import { invalidateResource } from '../hooks.js';
import { API_SHAPES } from '../test/shapes.js';
import { ToastProvider } from './Toast.jsx';
import AdminForwarding from './ship/AdminForwarding.jsx';
import Controls from './rules/Controls.jsx';
import Signing from './rules/Signing.jsx';
import Record from './rules/Record.jsx';
import Scans from './rules/Scans.jsx';
import { CopiedCode } from './rules/Checks.jsx';
import { GatePills, GateRecord } from './GateRecord.jsx';
import Admin from '../views/Admin.jsx';

/** What proves the work to somebody else: the report, the signature, the code of others, and where the record goes. */
const answers = (name, value) => vi.spyOn(api, name).mockResolvedValue(value);
const show = (page) => render(<ToastProvider>{page}</ToastProvider>);
const button = (name) => screen.findByRole('button', { name });
const piece = { file: 'src/rank.js', line: 4, lastLine: 30, words: 90, from: { name: 'tally', version: '1.0.0', licence: 'GPL-3.0-only', ecosystem: 'npm', file: 'index.js', line: 1, kind: 'copyleft' } };

beforeEach(() => { setLocale('en'); invalidateResource('*'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); setLocale('en'); });

describe('the report on the controls', () => {
  it('says what is so, what is not, and what only the company can show', async () => {
    const ask = answers('controls', API_SHAPES.controls);
    show(<Controls />);
    const control = (await screen.findByText('Passwords and other ways to prove who you are')).closest('li');
    expect(within(control).getByText('Partly met')).toBeTruthy();
    expect(within(control).getByRole('img', { name: 'yes' })).toBeTruthy();
    expect(within(control).getByRole('img', { name: 'no' })).toBeTruthy();
    expect(screen.getByText('ISL cannot know this: the company has to show it.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '365' } });
    await waitFor(() => expect(Date.now() - ask.mock.lastCall[0].from).toBeGreaterThan(360 * 86_400_000));
  });

  it('is saved for the same period that is on the page, in the language of the page', async () => {
    setLocale('it');
    answers('controls', API_SHAPES.controls);
    show(<Controls />);
    const q = new URL((await screen.findByRole('link', { name: 'Da leggere o stampare' })).href, 'http://localhost').searchParams;
    expect([Number(q.get('from')), Number(q.get('to')), q.get('format'), q.get('language')]).toEqual([Date.parse(API_SHAPES.controls.period.from), Date.parse(API_SHAPES.controls.period.to), 'html', 'it']);
    expect(screen.getByText('Password più corta ammessa: 8 caratteri')).toBeTruthy();
  });
});

describe('the signature', () => {
  it('a new key is made only after a yes, and the commits are signed only when asked', async () => {
    answers('signing', API_SHAPES.signing); answers('attestations', API_SHAPES.attestations);
    const make = answers('newSigningKey', {}); const commits = answers('signCommits', {});
    show(<Signing toast={vi.fn()} />);
    fireEvent.click(await button('Make a new key'));
    expect(make).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Make a new key' }));
    await waitFor(() => expect(make).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByLabelText(/Sign the commits too/));
    await waitFor(() => expect(commits).toHaveBeenCalledWith(true));
  });

  it('who may not change it sees the public key, and no button', async () => {
    answers('signing', { ...API_SHAPES.signing, mayChange: false }); answers('attestations', { attestations: [] });
    show(<Signing toast={vi.fn()} />);
    expect(await button('Public key 0123456789abcdef (PEM)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Make a new key' })).toBeNull();
    expect(screen.getByLabelText(/Sign the commits too/).disabled).toBe(true);
  });

  const check = async (file) => {
    show(<Record toast={vi.fn()} canWrite can={() => true} />);
    fireEvent.change(await screen.findByLabelText(/paste/i), { target: { value: JSON.stringify(file) } });
    fireEvent.click(await button('Verify'));
  };
  it('a signed statement is recognised by what is in the file', async () => {
    for (const name of ['auditTrail', 'egressLedger', 'evidenceList', 'signing', 'attestations']) answers(name, API_SHAPES[name]);
    const pack = answers('verifyEvidence', {}); const statement = answers('verifyAttestation', { ok: true, keyId: 'k1', project: 'Shop', title: 'Faster cart', commitSha: 'abcdef1234567890' });
    await check({ payload: 'x', payloadType: 'y', signatures: [] });
    expect(await screen.findByText('Valid: this ISL signed it, with the key k1.')).toBeTruthy();
    expect(statement).toHaveBeenCalledTimes(1); expect(pack).not.toHaveBeenCalled();
  });
  it('a pack whose fingerprint is right but that nobody signed is not called safe', async () => {
    for (const name of ['auditTrail', 'egressLedger', 'evidenceList', 'signing', 'attestations']) answers(name, API_SHAPES[name]);
    answers('verifyEvidence', { ok: true, digest: 'abc', signed: false, why: 'no key of this ISL signed it' });
    await check({ digest: 'abc' });
    expect(await screen.findByText(/It carries no signature of this ISL/)).toBeTruthy();
  });
});

describe('code of others', () => {
  it('the check is chosen like the others', async () => {
    answers('copiedCode', API_SHAPES.copiedCode); const save = answers('setCopiedCode', { mode: 'enforce' });
    show(<CopiedCode toast={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: /A change is undone when it copies/ }));
    fireEvent.click(await button('Save'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('enforce'));
  });

  it('the search in the whole project says where each piece comes from', async () => {
    for (const name of ['repoSecrets', 'licences', 'billOfMaterials', 'dependencies', 'compliance']) if (API_SHAPES[name]) answers(name, API_SHAPES[name]);
    answers('copiedInProject', { total: 1, found: [piece], searched: 12, packages: 40, files: 300, cut: false, scannedAt: Date.now() });
    show(<Scans toast={vi.fn()} canWrite />);
    expect(await screen.findByText('src/rank.js:4–30')).toBeTruthy();
    expect(screen.getByText(/tally 1\.0\.0 · index\.js:1 — it asks for something in return/)).toBeTruthy();
  });

  it('a run shows what it copied, and says when nobody could look', () => {
    const found = { checked: true, found: [piece], marks: [{ file: 'src/a.js', line: 2, what: 'licence', text: 'MIT', kind: 'permissive' }], packages: 40, files: 300, cut: false, serious: 'code of somebody else: src/rank.js (tally, GPL-3.0-only)', mode: 'advisory' };
    const { rerender } = render(<GateRecord detail={{ copied: found }} />);
    expect(screen.getByText('GPL-3.0-only')).toBeTruthy(); expect(screen.getByText('src/a.js:2')).toBeTruthy();
    rerender(<GateRecord detail={{ copied: { ...found, checked: false, reason: 'the search stopped', found: [], marks: [] } }} />);
    expect(screen.getByText('The libraries could not be read: the search stopped')).toBeTruthy();
    expect(screen.queryByText(/Nothing the same was found/)).toBeNull();
    cleanup();
    render(<GatePills gates={{ copied: { checked: true, count: 2, serious: true, mode: 'enforce' } }} />);
    expect(screen.getByText('code of others: 2')).toBeTruthy();
  });
});

describe('where the record goes', () => {
  it('a new system is written with what it can receive, and its key only if there is one', async () => {
    answers('forwarding', { ...API_SHAPES.forwarding, destinations: [] }); const add = answers('addForwarding', {});
    show(<AdminForwarding />);
    fireEvent.click(await button(/Add a system/));
    expect(screen.queryByLabelText(/The measures/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/What it is/), { target: { value: 'otlp' } });
    fireEvent.click(screen.getByLabelText(/The measures/));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Collector' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://collector.example.com:4318' } });
    fireEvent.click(await button('Save'));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(add.mock.lastCall[0]).toEqual({ kind: 'otlp', name: 'Collector', address: 'https://collector.example.com:4318', header: '', sends: ['audit', 'egress', 'metrics'], fromTheStart: false });
  });

  it('says that nothing arrives, how much waits, and that the network can read it', async () => {
    answers('forwarding', { ...API_SHAPES.forwarding, destinations: [{ ...API_SHAPES.forwarding.destinations[0], error: 'it refused the key (403)', waiting: 12, lost: 3, inTheClear: true }] });
    show(<AdminForwarding />);
    expect(await screen.findByText(/it refused the key \(403\)/)).toBeTruthy();
    for (const words of [/Entries that wait: 12/, /before they could be sent: 3/, /is not encrypted/]) expect(screen.getByText(words)).toBeTruthy();
  });

  it('is removed only after a yes, and a test that fails says why', async () => {
    answers('forwarding', API_SHAPES.forwarding); const gone = answers('removeForwarding', {}); answers('tryForwarding', { ok: false, error: 'it answered 500' });
    show(<AdminForwarding />);
    fireEvent.click(await button('Try SIEM'));
    expect(await screen.findByText('it answered 500')).toBeTruthy();
    fireEvent.click(await button('Remove SIEM'));
    expect(gone).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(gone).toHaveBeenCalledWith('f1'));
  });

  it('the page is only for who has both rights', async () => {
    answers('adminOverview', API_SHAPES.adminOverview ?? {}); answers('forwarding', API_SHAPES.forwarding); answers('auditPage', API_SHAPES.auditPage); answers('adminSessions', API_SHAPES.adminSessions ?? {});
    const { rerender } = show(<Admin user={{ role: 'user', rights: ['audit.view'] }} />);
    expect(screen.queryByRole('button', { name: 'Send the record' })).toBeNull();
    rerender(<ToastProvider><Admin user={{ role: 'user', rights: ['audit.view', 'platform.settings'] }} /></ToastProvider>);
    expect(await button('Send the record')).toBeTruthy();
  });
});
