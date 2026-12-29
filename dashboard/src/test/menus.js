import { fireEvent, screen, within } from '@testing-library/react';

/** What is in the «…» of one thing, opened if it is closed. */
export async function others(of) {
  const button = await screen.findByRole('button', { name: of instanceof RegExp ? new RegExp(`^Other actions: .*${of.source}`) : `Other actions: ${of}` });
  if (button.getAttribute('aria-expanded') !== 'true') fireEvent.click(button);
  return within(document.getElementById(button.getAttribute('aria-controls')));
}

/** Presses one of them. */
export const choose = async (of, what) => fireEvent.click((await others(of)).getByRole('button', { name: what }));
