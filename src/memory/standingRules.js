/**
 * STANDING RULES — what ISL learned by breaking real software.
 *
 * The lessons in `lessons.js` are REACTIVE: they are taught after a failure, indexed by the code of the
 * classifier. These are PREVENTIVE. They go into every planning and implementation prompt, always, because
 * the failure they describe does not show up as an error to classify: it shows up as a green run.
 *
 * Every rule here was paid for. They are breakages ISL caused in an application people were using, all with
 * the pipeline green and the reviewer satisfied, one of them with 95 out of 100. None was a syntax error,
 * none a red test, none a failed start.
 *
 * NOTHING HERE NAMES THAT PROJECT. A rule about one file teaches nothing, and ISL looks after many
 * repositories. What comes back is not the file, it is the SHAPE of the mistake: a symbol read where it is
 * not bound, a limit written twice, a safety check that lets everything through when it breaks.
 *
 * To add one: a defect that REACHED PEOPLE through every gate. If a deterministic gate would have caught it,
 * the gate is the right place, not a prompt: a model asked to remember twenty rules keeps few of them.
 */

export const STANDING_RULES = [
  {
    id: 'scope-binding',
    title: 'A symbol is bound in the unit that uses it',
    /** What goes into the prompt: second person, imperative, with the reason. */
    rule: [
      'EVERY NAME YOU USE MUST BE BOUND IN THE SCOPE WHERE YOU WRITE IT. An import, a parameter, a',
      'variable, the result of a call: if you read it in a function, it must be bound THERE, not in a',
      'sibling and not in the caller. Copying a line from a function that had the name into one that',
      'does not gives code that builds, passes the tests that do not reach that branch, starts without',
      'a complaint, and fails the moment someone uses that part. It has happened: a change graded 95',
      'out of 100 made the search of a running product unusable.',
    ].join('\n'),
    audience: ['planner', 'implementer'],
  },
  {
    id: 'single-source-limit',
    title: 'A limit is written once',
    rule: [
      'WHEN TWO PLACES IN THE CODE HAVE TO AGREE ON A NUMBER, DERIVE ONE FROM THE OTHER. The largest',
      'request accepted and the largest item in it; how many items the validator takes and how many the',
      'client sends; the timeout of the caller and that of the called. Two constants typed in two files',
      'do not stay in agreement: the first change that touches only one creates a limit the client',
      'exceeds and the server refuses, and the failure does not look like a limit, it looks like a',
      'connection cut half way. It has happened: a cap on the request, lower than the sum of the',
      'attachments the same endpoint said it accepted, stopped every upload, and it stayed broken for',
      'days because the error said "request cancelled" and not "too large". Compute the dependent value',
      'from the authoritative one, in the same module, with a comment that says so.',
    ].join('\n'),
    audience: ['planner', 'implementer'],
  },
  {
    id: 'fail-closed',
    title: 'A safety check that breaks must block',
    rule: [
      'MODERATION, AUTHORISATION AND VALIDATION FAIL CLOSED. If the check could not answer (the network',
      'is down, the service returned an error, the request timed out) the outcome is a REFUSAL, not a',
      'pass. A handler that swallows the error and goes on turns every outage into no check at all, and',
      'no test sees it because in the tests the network works. It has happened: an image filter that',
      'let everything through when it failed published a picture that was never allowed. If refusing',
      'during an outage is not acceptable for the product, that is a product decision: state it in the',
      'task and show it to the user, do not leave it implied in an error handler.',
    ].join('\n'),
    audience: ['planner', 'implementer', 'security'],
  },
  {
    id: 'user-strings-localised',
    title: 'What people read goes through the translation system',
    rule: [
      'IN A PROJECT THAT HAS TRANSLATIONS, NO TEXT A PERSON READS IS WRITTEN IN THE CODE, and the key you',
      'add must exist in ALL the languages the project already has, in the form its own lookup can read.',
      'Adding it to one language only does not raise an error: it gives an interface that falls back to',
      'the language of the developers for everyone else, which looks fine to whoever writes the code and',
      'is not for whoever uses it. The same holds for generated text: if there is an active language,',
      'pass it to the model and ask for the output in that language, otherwise it answers in the',
      'language of the prompt.',
    ].join('\n'),
    audience: ['planner', 'implementer', 'frontend', 'ux'],
  },
  {
    id: 'layout-contract',
    title: 'Changing the layout model reopens the contract of every child',
    rule: [
      'IF YOU CHANGE THE CONTAINER, STATE THE SIZE OF EVERY CHILD AGAIN. Going from a grid to a row,',
      'turning the direction round, changing how it is displayed: the rules that gave the children their',
      'size no longer hold, and the defaults that take over almost always mean "as large as the',
      'content". The result is not a broken page anyone notices: it is a column that shrinks, a panel',
      'that leaves half the screen empty, an input pushed out of sight. It builds, the tests pass, the',
      'application starts. It has happened: a task that was to let people edit messages rewrote the',
      'container of the page and did not say that the column of the conversation had to grow; it shrank',
      'to a third of the width and the place to write ended off the screen. If the task is not about the',
      'layout, do NOT rewrite the container: make the change inside the structure you find.',
    ].join('\n'),
    audience: ['planner', 'frontend', 'ux'],
  },
];

/**
 * The rules for an audience, ready to be joined to a prompt.
 *
 * `audience` is a filter, not a hierarchy: a security agent does not need the rules on translations, and
 * every line that is of no use to it weakens the ones that are.
 */
export function rulesFor(audience = 'implementer') {
  // Several audiences in one call, not two calls joined: a frontend task is both "implementer" and
  // "frontend", and adding two results repeats the rule that is in both.
  const wanted = new Set([audience].flat().filter(Boolean));
  const picked = STANDING_RULES.filter((r) => r.audience.some((a) => wanted.has(a)));
  if (!picked.length) return '';
  return [
    'STANDING RULES — each one comes from a defect that reached people through a completely green',
    'pipeline. They are not preferences of style.',
    '',
    ...picked.map((r) => `• ${r.title.toUpperCase()}\n${r.rule}`),
  ].join('\n');
}
