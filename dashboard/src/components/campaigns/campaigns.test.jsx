import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_SHAPES } from '../../test/shapes.js';
import { clearResources } from '../../hooks.js';

const api = vi.hoisted(() => ({}));
vi.mock('../../api.js', () => ({ api }));
const { default: Campaigns } = await import('../../views/Campaigns.jsx');

const toast = vi.fn();
const [one] = API_SHAPES.campaigns.campaigns;
const [part] = one.parts;
let list;
beforeEach(() => {
  clearResources?.();
  toast.mockClear();
  list = { projects: [{ id: 'a', name: 'Shop' }, { id: 'b', name: 'Site' }], campaigns: [one] };
  Object.assign(api, {
    campaigns: vi.fn(async () => list), startCampaign: vi.fn(async () => one), steerCampaign: vi.fn(async () => one),
    campaignPart: vi.fn(async () => ({ diff: 'diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-old\n+new\n', review: { status: 'pending', risk: 'medium', reasons: ['large diff (3 files, +40)'], note: null, decidedBy: null } })),
    decideCampaignPart: vi.fn(async () => ({ status: 'approved', missing: 0 })),
  });
});

describe('campaigns', () => {
  it('a change made together asks for two projects, and says what each one has to do', async () => {
    render(<Campaigns toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'New campaign' }));
    const form = screen.getByRole('form', { name: 'New campaign' });
    fireEvent.change(within(form).getByLabelText('What has to be done, in a few words'), { target: { value: 'Rename the address' } });
    fireEvent.click(within(form).getByLabelText(/One change made together/));
    fireEvent.click(within(form).getByLabelText('Shop'));
    expect(within(form).getByRole('button', { name: 'Start' }).disabled).toBe(true);
    fireEvent.click(within(form).getByLabelText('Site'));
    fireEvent.change(within(form).getByLabelText('What is to be done in Site in particular'), { target: { value: 'use the new address' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Start in 2 projects' }));
    await waitFor(() => expect(api.startCampaign).toHaveBeenCalledWith({ title: 'Rename the address', description: '', together: true, inTurn: true, parts: [{ projectId: 'a', text: '' }, { projectId: 'b', text: 'use the new address' }] }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  });

  it('a part is read and decided without opening its project', async () => {
    render(<Campaigns toast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read and decide: Shop' }));
    const box = await screen.findByRole('dialog');
    expect(await within(box).findByText(/It is a big change/)).toBeTruthy();
    fireEvent.change(within(box).getByLabelText(/If you reject it, why/), { target: { value: 'Too much at once' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.decideCampaignPart).toHaveBeenCalledWith(1, 1, 'reject', 'Too much at once'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says why each project is where it is, and releases only after asking', async () => {
    list.campaigns = [{
      ...one, together: true, reason: 'Site: Another run is going on in this project.', may: { ...one.may, release: true }, hidden: 2,
      parts: [{ ...part, status: 'landed' }, { ...part, id: 2, name: 'Site', status: 'landed', runs: [] }],
    }];
    render(<Campaigns toast={toast} />);
    expect(await screen.findByText(/and 2 you cannot see/)).toBeTruthy();
    expect(screen.getByText(/Another run is going on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Release it' }));
    const box = await screen.findByRole('dialog');
    expect(within(box).getByText(/If one of them cannot, the others come back/)).toBeTruthy();
    expect(api.steerCampaign).not.toHaveBeenCalled();
    fireEvent.click(within(box).getByRole('button', { name: 'Release it' }));
    await waitFor(() => expect(api.steerCampaign).toHaveBeenCalledWith(1, 'release'));
  });

  it('who may start none is not offered to', async () => {
    list = { projects: [], campaigns: [] };
    render(<Campaigns toast={toast} />);
    expect(await screen.findByText('No campaign yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New campaign' })).toBeNull();
  });
});
