/**
 * Coming back from the sign-in of the company. The server says how it went with a word in the address
 * (`src/platform/sso.js`), and only the words known here are shown: a link from outside cannot make this page say things.
 */
export const WORDS = {
  code: null, // not a refusal: the second factor is what is left
  proved: null,
  tied: null,
  'start-again': 'The sign-in was not finished in time, or in another browser. Start again.',
  'refused-there': 'The sign-in of the company said no.',
  'no-answer': 'The sign-in of the company does not answer. Try again, or ask an administrator.',
  'not-believed': 'The answer of the sign-in of the company could not be checked, so it was not believed. Tell an administrator: the reason is in the record.',
  'no-email': 'The sign-in of the company did not say your address. An administrator has to allow it there.',
  'email-not-checked': 'The sign-in of the company says that your address was never checked. An administrator can decide to trust it.',
  'other-domain': 'Your address is not one of this company.',
  'no-account': 'You do not have an account here yet: ask an administrator for one.',
  suspended: 'Your account here is suspended.',
  'other-person': 'There is already an account with your address, tied to somebody else. An administrator can untie it.',
  administrator: 'You are an administrator here: sign in with your password, then connect this account from Administration, Ways in.',
  'not-you': 'You signed in as somebody else: use the account you are working with.',
  'no-fresh-proof': 'The sign-in of the company does not say that you typed your password now. Turn on the second factor in your account, and use its code instead.',
};

const read = () => { const w = new URLSearchParams(location.search).get('signin'); return Object.hasOwn(WORDS, w ?? '') ? w : null; };
let word = read();
export const signInWord = () => word;
/** Read once: loading the page again must not tell an old story. */
export function forgetTheWord() {
  word = null;
  if (new URLSearchParams(location.search).has('signin')) history.replaceState(history.state, '', location.pathname + location.hash);
}

const BACK = 'isl.back';
/** Out to the company. The page one was on is remembered, for this tab only. */
export function goToTheCompany(address = '/api/auth/sso/start') {
  try { if (location.hash) sessionStorage.setItem(BACK, location.hash); } catch { /* without it, one lands on the first page */ }
  location.assign(address);
}
/** Back in: to the page one had asked for. */
export function backWhereOneWas() {
  try {
    const hash = sessionStorage.getItem(BACK);
    sessionStorage.removeItem(BACK);
    if (/^#(\/|connect-editor\.)/.test(hash) && !location.hash) location.hash = hash;
  } catch { /* the first page */ }
}
