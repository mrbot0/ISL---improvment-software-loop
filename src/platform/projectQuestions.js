/**
 * What whoever adds a project is asked: about a software that does not exist yet, and about one to improve. The pages show
 * these sentences in the language of who reads (dashboard/src/i18n/it/server.js), the agents read them as they are.
 */
const Q = (id, question, hint, more = {}) => Object.freeze({ id, question, hint, ...more });

export const KINDS = Object.freeze({
  new: Object.freeze([
    Q('what', 'What does this software have to do?', 'In your own words: who does what with it, and what they get.', { needed: true }),
    Q('who', 'Who will use it?', 'Customers, colleagues, other programs. How many, more or less.'),
    Q('first', 'What has to work in the first version?', 'One thing for each line: each becomes a piece of work.', { lines: true }),
    Q('form', 'What is it?', null, { choices: Object.freeze(['A web application', 'A service other programs call', 'A mobile application', 'A desktop program', 'A command-line tool', 'A library', 'Something else']) }),
    Q('stack', 'Which languages, frameworks and databases?', 'Leave it empty to let the agents choose: they write why in the README.', { short: true }),
    Q('talks', 'What does it have to talk with?', 'Systems, services, devices or data that exist already.'),
    Q('data', 'Does it keep data about people, money or health?', 'Which data, and for how long.'),
    Q('never', 'What must never happen?', 'The mistakes that would cost most.'),
    Q('runs', 'Where will it run?', 'A server of yours, a cloud, the phone of whoever uses it.', { short: true }),
    Q('like', 'Is there something similar to look at?', 'Names or addresses: who looks online starts from there.'),
  ]),
  existing: Object.freeze([
    Q('better', 'What do you want to improve?', 'It becomes the objective of the agents.', { needed: true }),
    Q('what', 'What is this software, and who uses it?', 'What its documents do not say.'),
    Q('wrong', 'What goes wrong today?', 'One thing for each line: each becomes a piece of work.', { lines: true }),
    Q('missing', 'What is missing?', 'One thing for each line: each becomes a piece of work.', { lines: true }),
    Q('delicate', 'Which parts are the most delicate?', 'Where a mistake costs most.'),
    Q('never', 'What must not change?', 'Addresses others use, data, screens people are used to.'),
    Q('start', 'How is it started and tested?', 'Only what is not written in its documents.'),
    Q('rules', 'Which rules do the changes have to follow?', 'The habits of the team, the style, what the law asks.'),
  ]),
});
