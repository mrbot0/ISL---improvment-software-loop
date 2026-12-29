import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ActivityFeed from './ActivityFeed.jsx';

const at = (n, e) => ({ id: n, ts: Date.now() - (100 - n) * 1000, ...e });
const lines = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('ActivityFeed', () => {
  it('tells how a run went, newest first', () => {
    render(<ActivityFeed events={[
      at(1, { type: 'iteration.started', iterationId: 7 }),
      at(2, { type: 'impl.task_finished', iterationId: 7, title: 'Trim the parser', ok: true }),
      at(3, { type: 'iteration.finished', iterationId: 7, status: 'committed', total: 82 }),
    ]} />);
    const [first, second, third] = lines();
    expect(first).toContain('Run #7 kept its changes, with a score of 82');
    expect(second).toContain('Task done: Trim the parser');
    expect(third).toContain('Run #7 started');
  });

  it('leaves out the single steps of an agent, and events that say nothing', () => {
    render(<ActivityFeed events={[
      at(1, { type: 'agent.tool_call', tool: 'read_file' }),
      at(2, { type: 'control.tick', running: false }),
      at(3, { type: 'survey.finished', added: 0 }),
      at(4, { type: 'something.new' }),
    ]} />);
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.getByText(/Nothing yet/)).toBeInTheDocument();
  });

  it('never says that an agent works with nothing', () => {
    render(<ActivityFeed events={[at(1, { type: 'models.assigned', agent: 'tests', model: null }), at(2, { type: 'models.assigned', agent: 'docs', model: 'small:4b' })]} />);
    expect(lines()[0]).toContain('docs now works with small:4b');
    expect(lines()[1]).toContain('tests is back on the model set in Settings');
    expect(document.body.textContent).not.toContain('null');
  });

  it('shows the last few, and the rest on request', () => {
    render(<ActivityFeed events={Array.from({ length: 12 }, (_, i) => at(i, { type: 'iteration.started', iterationId: i }))} />);
    expect(lines()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show all (12)' }));
    expect(lines()).toHaveLength(12);
  });
});
