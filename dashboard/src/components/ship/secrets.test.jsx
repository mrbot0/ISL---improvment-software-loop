import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { API_SHAPES } from '../../test/shapes.js';
import { ToastProvider } from '../Toast.jsx';
import VaultHint, { keptHint } from '../VaultHint.jsx';
import AdminSecrets from './AdminSecrets.jsx';

/** Where the passwords and the keys are, for who runs ISL. */
const show = (node) => render(<ToastProvider>{node}</ToastProvider>);
const answers = (name, value) => vi.spyOn(api, name).mockResolvedValue(value);
const secrets = (more = {}) => answers('secrets', { ...API_SHAPES.secrets, ...more });
beforeEach(() => invalidateResource('*'));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the page of the secrets', () => {
  it('says that the key sits next to the databases, and where each secret is', async () => {
    secrets();
    show(<AdminSecrets />);
    expect(await screen.findByText(/In a file next to the databases/)).toBeTruthy();
    expect(screen.getByText('vault:team/github#token')).toBeTruthy();
    expect(screen.getByText(/Shop · github · acme\/shop/)).toBeTruthy();
    expect(screen.getByText('ISL_LLM_API_KEY')).toBeTruthy();
  });

  it('without a vault says how one is chosen, and offers nothing to read', async () => {
    secrets({ vault: null, environment: [], secrets: [] });
    show(<AdminSecrets />);
    expect(await screen.findByText(/None is connected/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Read them again' })).toBeNull();
    expect(screen.getByText(/Nobody gave ISL a password/)).toBeTruthy();
  });

  it('a silent vault, a lost key and a wrong place are three different things', async () => {
    secrets({
      vault: { ...API_SHAPES.secrets.vault, error: 'vault.example.com cannot answer now (503)' },
      secrets: [
        { kind: 'mail', name: 'smtp.example.com', project: null, where: 'here', lost: true },
        { kind: 'signature', name: 'Chat', project: 'Shop', where: 'here', lost: false },
        { kind: 'connection', name: 'jira · SHOP', project: 'Shop', where: 'vault', reference: 'vault:team/jira#token', error: 'There is nothing called team/jira in the vault' },
      ],
    });
    show(<AdminSecrets />);
    expect(await screen.findByText(/What was read before still works/)).toBeTruthy();
    expect(screen.getByText(/closed with a key that is lost/)).toBeTruthy();
    expect(screen.getByText('here, encrypted')).toBeTruthy();
    expect(screen.getByText('There is nothing called team/jira in the vault')).toBeTruthy();
  });

  it('says whether who takes the disk away can read it, and what to do', async () => {
    secrets();
    show(<AdminSecrets />);
    expect(await screen.findByText(/Write a key in ISL_DATABASE_KEY/)).toBeTruthy();
    cleanup(); invalidateResource('*');
    secrets({ databases: { key: 'vault', before: true, missed: ['projects/shop/agents.db'] } });
    show(<AdminSecrets />);
    expect(await screen.findByText(/with a key in the vault of the company/)).toBeTruthy();
    expect(screen.getByText(/could not be written again.*projects\/shop\/agents\.db/)).toBeTruthy();
    expect(screen.queryByText(/can be taken away/)).toBeNull();
    cleanup(); invalidateResource('*');
    secrets({ databases: { key: 'environment', before: true, missed: [] } });
    show(<AdminSecrets />);
    expect(await screen.findByText(/ISL_DATABASE_KEY_BEFORE can be taken away/)).toBeTruthy();
  });

  it('reads them again, and says when something could not be read', async () => {
    const asked = secrets();
    answers('readSecrets', { ...API_SHAPES.secrets, secrets: [{ ...API_SHAPES.secrets.secrets[0], error: 'no' }] });
    show(<AdminSecrets />);
    fireEvent.click(await screen.findByRole('button', { name: /Read them again/ }));
    expect(await screen.findByText(/Something could not be read/)).toBeTruthy();
    await waitFor(() => expect(asked.mock.calls.length).toBeGreaterThan(1));
  });
});

describe('next to a password', () => {
  it('only who may name a secret of the vault is told how', async () => {
    answers('vault', { usable: true });
    show(<VaultHint />);
    expect(await screen.findByText(/vault:team\/github#token/)).toBeTruthy();
    cleanup(); invalidateResource('*');
    const asked = answers('vault', { usable: false });
    show(<VaultHint />);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.queryByText(/vault:/)).toBeNull();
  });

  it('says where the one in use is', () => {
    expect(keptHint(true, 'vault:team/siem#key')).toMatch(/It is in the vault, at vault:team\/siem#key/);
    expect(keptHint(true, null)).toMatch(/There is one/);
    expect(keptHint(false, null)).toMatch(/Kept encrypted/);
  });
});
