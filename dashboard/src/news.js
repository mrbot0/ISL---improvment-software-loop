/**
 * WHAT IS NEW, for who uses ISL and not for who writes it: the newest first. After an update each person is told once.
 *
 * `id` is the day it came out. `to` is where it is, when it is in one place: only who can open it is told. `right` is the one it takes, of who looks after ISL.
 */
export const NEWS = [
  { id: '2026-12-30', title: 'Easier to use, and yours', items: [
    { name: 'Help on every page',
      text: 'What can be done there, what its words mean and where to go next. It opens from the question mark at the top, or with H.' },
    { to: 'admin?show=look', right: 'platform.settings', name: 'A page to sign in on that is yours',
      text: 'A message for who arrives, the links to your help desk, a picture, a logo for each theme and a second colour.' },
    { to: 'fleet', name: 'Duplicate instead of starting over',
      text: 'Agents, roles and rules can start from one that already works.' },
    { name: 'Errors that say what to do',
      text: 'What is wrong in a form is written under its field. When the fault is of ISL there is a code: who looks after ISL finds it in the log.' },
    { to: 'settings?show=look', name: 'Dates and hours of where you are',
      text: 'Choose your time zone. Hold the pointer on “3 h ago” for the exact moment.' },
    { name: 'The same letters on every computer',
      text: 'The pages look the same on Windows, Mac and Linux. The letters come from ISL, so it works without a network too.' },
    { to: 'system', right: 'audit.view', name: 'What goes wrong for the others',
      text: 'Pages that broke or were slow in the browser of a colleague are now in Status, without who it was.' },
  ] },
  { id: '2026-12-29', title: 'Together, and without losing anything', items: [
    { to: 'boards', name: 'Dashboards of your own',
      text: 'Put together the figures you follow, share them, or leave them on a monitor.' },
    { to: 'portfolio', name: 'All the projects in one page',
      text: 'How each one is, which ones need somebody, and two or more beside each other.' },
    { to: 'inbox', name: 'Comments, and work given to a colleague',
      text: 'Write a name with @ and that person is told. What waits for you can be put off, or given to somebody else.' },
    { name: 'Tables you can arrange',
      text: 'Columns to move, hide and filter, groups, totals, and a file for Excel.' },
    { name: 'What you write is not lost',
      text: 'Leaving a page asks first, a session that ends comes back over the page, and saving over the work of somebody else is said before.' },
  ] },
];
