import { adminParts, policyParts } from './sections.js';

/**
 * EVERYTHING THAT CAN BE SET, AND WHERE.
 *
 * For the search (Ctrl K): who looks for "second factor" does not have to know that it is in Admin, Ways in. Each entry
 * is the address of a part, the panel, and the names of its fields as they are in the code. `settingsIndex.test.js`
 * reads the panels and fails when one of them has a field that is not here.
 */
const at = (to, panel, ...words) => ({ to, panel, words });

export const SETTINGS = [
  at('settings', 'Pace and size of the work', 'Seconds between two runs', 'Tasks at the same time', 'Improvements per run', 'Backlog items per run'),
  at('settings', 'Models'),
  at('settings', 'Quiet hours', 'What to do, once a day each'),
  at('settings', 'How a run is judged', 'Lowest total score', 'Lowest review score'),
  at('settings', 'Proposals of single agents', 'Proposals before a warning', 'Where an approved proposal goes'),
  at('settings', 'What the agents write', 'The agents write in'),
  at('settings', 'Appearance', 'Theme', 'Contrast', 'Colours', 'Language', 'Time zone'),

  at('governance?show=checks', 'Tests on new code', 'Minimum covered, in %'),
  at('governance?show=checks', 'Tests that notice a mistake'),
  at('governance?show=checks', 'Names that do not exist'),
  at('governance?show=checks', 'Code that somebody else wrote'),
  at('governance?show=checks', 'Quality bar', 'Minimum score', 'Highest risk applied without a person', 'Specialists that read a change', 'Specialists that read a plan', 'Corrections before the judgement', 'Ask for a test', 'Stop on a critical vulnerability'),
  at('governance?show=approvals', 'Autonomy', 'Slow down after a drop of (points)'),
  at('governance?show=approvals', 'Approval rules', 'Use these rules'),
  at('governance?show=approvals', 'Size of a change'),
  at('governance?show=protected', 'Protected paths', 'One pattern per line', 'Try a path'),
  at('governance?show=roles', 'Who sees this project'),
  at('governance?show=roles', 'People in this project'),
  at('governance?show=roles', 'Groups in this project'),
  at('governance?show=roles', 'What each role can do'),
  at('governance?show=cost', 'Costs'),
  at('governance?show=egress', 'Where your code may go', 'Approved servers, one per line', 'Let the research search the web', 'Remove secrets before sending', 'Hide people and customers from models elsewhere', 'Hide these words too, one per line', 'Keep a copy of what is sent'),
  at('governance?show=egress', 'Try what is removed', 'Text to try'),
  at('governance?show=egress', 'Calls to the models'),
  at('governance?show=record', 'What was done, and by whom'),
  at('governance?show=record', 'Evidence of each change'),
  at('governance?show=record', 'Verify a file', 'Choose the JSON file'),
  at('governance?show=record', 'The signature of ISL', 'Sign the commits too'),
  at('governance?show=record', 'Where each change comes from'),
  at('governance?show=controls', 'What an auditor asks'),
  at('governance?show=scans', 'Secrets in the code'),
  at('governance?show=scans', 'Code copied from the libraries'),
  at('governance?show=scans', 'Licences of the dependencies'),
  at('governance?show=webhooks', 'Take the work from where it is born'),
  at('governance?show=webhooks', 'Notify other tools', 'Computers of this network that ISL may call', 'Mail server', 'Send the summary'),
  at('governance?show=webhooks', 'For other programs', 'The figures, for Prometheus and what reads its format', 'The description of the API, in the OpenAPI format'),
  at('governance?show=file', 'Save the settings'),
  at('governance?show=file', 'Bring in the settings of another project', 'Settings file'),

  at('admin?show=company', 'Sign in with the account of the company', 'Address of the sign-in service', 'What to write on the button', 'Client ID', 'Client secret', 'Address people open ISL with', 'Domains of the company', 'Who gets an account by signing in', 'Where it says the groups (optional)', 'Other things to ask for (optional)', 'Its addresses can be trusted', 'The second factor is asked there', 'Only administrators can use a password'),
  at('admin?show=company', 'Accounts from the directory of the company', 'The key of the directory', 'The accounts it makes are'),
  at('admin?show=company', 'Passwords', 'At least this long', 'Not one of the last', 'Changed every (days)', 'With small letters, capital letters and numbers'),
  at('admin?show=company', 'Networks ISL answers to', 'Allowed addresses'),
  at('admin?show=rules', 'What every project has to ask', 'Minimum score', 'Highest risk applied without a person', 'Tests on new code', 'Minimum covered, in %', 'Ask for a test', 'Stop on a critical vulnerability', 'A person makes every release', 'Files no agent may touch, one pattern per line'),
  at('admin?show=rules', 'Approved models', 'Use only the models in this list', 'Models, one per line'),
  at('admin?show=rules', 'Spending limits'),
  at('admin?show=forwarding', 'Systems that receive the record'),
  at('admin?show=secrets', 'The databases on the disk'),
  at('admin?show=secrets', 'The key that closes the secrets'),
  at('admin?show=secrets', 'The vault of the company'),
  at('admin?show=secrets', 'Where each secret is'),
  at('admin?show=backups', 'Backups', 'Automatic backup', 'Automatic ones to keep'),
  at('admin?show=backups', 'How long things are kept'),
  at('admin?show=look', 'The look of the company', 'Colour', 'Second colour', 'Picture of the logo', 'Picture of the logo for the dark theme', 'What this ISL is', 'Colour of the label'),
  at('admin?show=look', 'The page to sign in on', 'A message for who arrives', 'Picture of the page to sign in on'),
  at('admin?show=dashboard', 'The dashboard opens on'),
  at('admin?show=languages', 'Languages of the dashboard'),
  at('admin?show=languages', 'Add a language', 'Translated file'),
  at('admin?show=machines', 'Machines that take turns'),
  at('admin?show=machines', 'The copy in PostgreSQL'),

  at('compliance?show=rules', 'The rules'),
  at('security', 'Trial attacks'),
];

const partOf = (to) => { const [tab, show] = to.split('?show='); return { tab, show }; };

/** The panel of a field, for when the field itself is not on the page: its panel may be switched off. */
export const panelOf = (words, to) => SETTINGS.find((s) => s.to === to && s.words.includes(words))?.panel ?? words;

const PAGE = { settings: 'Settings', governance: 'Policy', admin: 'Admin', compliance: 'Best practices', security: 'Security' };

/** What this person may see, one by one: [{ words, where, to }], everything in English. The parts of a page are in it too. */
export function settingsFor({ user, can, hasRight }) {
  const open = { admin: parts(adminParts(user, hasRight)), governance: parts(policyParts(can)) };
  const address = (to, name) => `${to}${to.includes('?') ? '&' : '?'}${new URLSearchParams({ at: name })}`;
  const line = (to, words, ...above) => ({ words, where: [...new Set(above)].filter((x) => x && x !== words), to });
  return [
    ...Object.entries(open).flatMap(([tab, mine]) => mine.map((p) => line(`${tab}?show=${p.id}`, p.label, PAGE[tab]))),
    ...SETTINGS.flatMap(({ to, panel, words }) => {
      const { tab, show } = partOf(to);
      const part = open[tab]?.find((p) => p.id === show);
      if (open[tab] && !part) return [];
      return [
        ...(panel === part?.label ? [] : [line(address(to, panel), panel, PAGE[tab], part?.label)]),
        ...words.map((name) => line(address(to, name), name, PAGE[tab], part?.label, panel)),
      ];
    }),
  ];
}
const parts = (groups) => groups.flatMap((g) => g.items);
