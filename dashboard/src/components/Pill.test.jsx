import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Pill } from './ui.jsx';

it('says a state with an icon and a word, so the colour is never the only sign', () => {
  const { container } = render(<><Pill tone="good">approved</Pill><Pill tone="bad">rejected</Pill><Pill tone="warn">waiting</Pill><Pill tone="info">running</Pill></>);
  expect(container.querySelectorAll('.pill > svg')).toHaveLength(4);
  expect(new Set([...container.querySelectorAll('.pill > svg path')].map((p) => p.getAttribute('d'))).size).toBe(4);
});

it('starts our words with a capital, and leaves alone the names that are not ours', () => {
  render(<><Pill>closed</Pill><Pill asIs>gpt-oss</Pill></>);
  expect(screen.getByText('closed').className).toContain('first-letter:uppercase');
  expect(screen.getByText('gpt-oss').className).not.toContain('first-letter');
});

it('takes another icon, or none', () => {
  const { container } = render(<><Pill tone="warn" icon={false}>62</Pill><Pill icon="lock">closed</Pill><Pill tone="never heard of">x</Pill></>);
  expect([...container.querySelectorAll('.pill')].map((p) => p.querySelectorAll('svg').length)).toEqual([0, 1, 0]);
});
