/**
 * WHAT ONE CAN ASK OF A PAGE: the questions people have in front of it, the words it uses, and where to go next.
 *
 * One entry for each tab of `pages.js`: a test says when one is missing, when a name in “quotes” is no longer on the pages,
 * and when `see` leads nowhere. English is the key of the translations, which are in `i18n/it/help.js`.
 */
export const WORDS = {
  run: ['Run', 'One round of work: the agents choose what to do, write the changes, test them, and keep them or undo them.'],
  landed: ['Landed change', 'It passed every check and was committed on the work branch.'],
  branch: ['Work branch', 'The branch where ISL commits. Yours is not touched until somebody releases.'],
  score: ['Score', 'Out of 100, from the checks of a run. Below the lowest one allowed, its changes are undone.'],
  proposal: ['Proposal', 'A change that a single agent wrote and did not commit: it waits for a person.'],
  review: ['Review', 'The yes or no of a person on a change that ISL does not let through by itself.'],
  backlog: ['Backlog', 'The list of what is still to do. Each run takes a few entries from the top.'],
  loop: ['Loop', 'One run after the other, without anybody starting them.'],
  manager: ['Manager', 'An agent that watches a group of others, guides them and may choose their model. It writes no code.'],
  skill: ['Skill', 'Something written once that an agent opens only when its work is about that.'],
  health: ['Health', 'Out of 100, measured on the files: tests, size, repetitions, known weaknesses. No model gives it.'],
  tokens: ['Tokens', 'The pieces of words a model reads and writes. Time and cost depend on them.'],
  context: ['Context', 'What ISL has understood of the project, and what every agent reads before it works.'],
  trust: ['Trust', 'An agent earns it with changes that last. Without it, what it writes waits for a person.'],
  promote: ['To promote', 'Bring what is on the work branch to the branch you ship.'],
  copy: ['Throwaway copy', 'The project copied somewhere else for a trial, and deleted afterwards. Your files stay as they are.'],
};

export const HELP = {
  overview: {
    ask: [
      ['How do I start and stop the work?',
        'With the button at the top right. The small arrow beside it starts one run only, or says what else can be done.'],
      ['Can I choose what is shown here?',
        'Yes: “Arrange this page”, at the bottom, moves the panels and hides the ones you do not need. It changes only for you.'],
    ],
    words: ['run', 'loop', 'landed'], see: ['today', 'inbox', 'flow'],
  },
  today: {
    ask: [
      ['What is in “What is stuck”?',
        'What waits for a person, and the runs that failed and can be restarted. From each line you go where it is solved.'],
      ['Can I say no to a manager?',
        'Yes. Next to its advice you can have an agent look into it, put it off, or refuse it: the manager remembers why.'],
    ],
    words: ['manager', 'backlog', 'run'], see: ['inbox', 'runs', 'backlog'],
  },
  insight: {
    ask: [
      ['How do I know whether ISL is helping?',
        'Look at the first sentence: it compares the health of the code at the beginning and at the end of the period. Two measurements are needed.'],
      ['Why do the tests seem few?',
        'If nobody has measured which lines the tests run, only the files a test mentions are counted. The Metrics page measures them.'],
    ],
    words: ['health', 'landed'], see: ['health', 'returns', 'digest'],
  },
  digest: {
    ask: [
      ['Who is this page for?',
        'For who wants to know what changed without reading code. Choose the period at the top.'],
      ['Can I give it to somebody who does not open ISL?',
        'Yes: “Report to print”, under Management, makes a page for paper or a PDF.'],
    ],
    words: ['landed', 'score'], see: ['summary', 'report', 'insight'],
  },
  inbox: {
    ask: [
      ['What happens if I do nothing?',
        'The loop goes on with the rest. What is here stays still until somebody decides it.'],
      ['Can I leave one for later, or to a colleague?',
        'Yes, from the button at the end of each line: put it off until a day, or give it to somebody.'],
    ],
    words: ['review', 'proposal'], see: ['review', 'proposals', 'notifications'],
  },
  review: {
    ask: [
      ['Why is this change waiting?',
        'Open it: at the top there are the reasons. It touches something delicate, a rule of the project asks for a person, or the agent has not earned trust yet.'],
      ['Why can I not approve it?',
        'Because you started it, because you have approved it already and another person is needed, or because your role does not decide in this project.'],
      ['Is it useful to say why I refuse?',
        'Yes: the agents read it before their next work.'],
    ],
    words: ['review', 'trust', 'landed'], see: ['inbox', 'governance', 'summary'],
  },
  proposals: {
    ask: [
      ['What happens when I approve one?',
        'The change is applied where Settings say: on a branch of its own, or in your folder without a commit.'],
      ['Where do they come from?',
        'From an agent started by itself, and from the research online. The runs of the loop do not leave proposals: they commit.'],
    ],
    words: ['proposal', 'review'], see: ['review', 'fleet', 'settings'],
  },
  notifications: {
    ask: [
      ['There are too many. What can I do?',
        '“What to tell you, and when” leaves out the kinds you do not need and sets the hours of silence. They stay in the list, without lighting up the bell.'],
      ['Can they reach me with the page closed?',
        'Yes, on this computer and on your phone: turn them on under “With the page closed”.'],
    ],
    words: ['review'], see: ['inbox'],
  },
  portfolio: {
    ask: [
      ['Which projects do I see?',
        'The ones where you have a role. The figures of the others are not counted.'],
      ['How do I compare two projects?',
        'Tick them, up to four, and press “Put them beside each other”.'],
    ],
    words: ['health', 'landed'], see: ['returns', 'boards', 'projects'],
  },
  boards: {
    ask: [
      ['What do the people I share one with see?',
        'The same panels, each with the figures that person may see. Only you can change it: they can make a copy.'],
      ['How do I leave one on a monitor?',
        'Open it at full screen: the figures refresh by themselves, and it says when they are old because the connection is gone.'],
    ],
    words: ['health', 'tokens'], see: ['portfolio', 'report'],
  },
  returns: {
    ask: [
      ['Where do the hours saved come from?',
        'They are an estimate: each change that was kept counts for a number of minutes, plus its lines. “How it is worked out” has the figures, and an administrator can put those of your company.'],
      ['Why is a cost missing?',
        'Because those calls went to a model without a price. Prices are given in Policy, under Costs.'],
    ],
    words: ['tokens', 'landed'], see: ['telemetry', 'portfolio', 'report'],
  },
  report: {
    ask: [
      ['How do I make a PDF?',
        'Choose the period and the panels, press “Print or save as PDF”, and in the window of the browser choose PDF as the printer.'],
      ['Is what I write at the top kept?',
        'No: it is only on this report, until you leave the page.'],
    ],
    words: ['health', 'landed'], see: ['boards', 'digest'],
  },
  runs: {
    ask: [
      ['Is it worth restarting a run?',
        'Open the line: it says why it failed and what a restart would do. What was already done is kept, and the rest is tried again.'],
      ['Does taking one off the list delete it?',
        'No: it stays among all the runs.'],
    ],
    words: ['run', 'landed'], see: ['iterations', 'reliability', 'flow'],
  },
  iterations: {
    ask: [
      ['Why were the changes of this run undone?',
        'Its scores say it: either the total is below the lowest one allowed, or a check that admits no exceptions refused it.'],
      ['How do I find an old one?',
        'Search by title, reason or number, or press a day on the chart.'],
    ],
    words: ['run', 'score', 'landed'], see: ['runs', 'compare', 'kpi'],
  },
  flow: {
    ask: [
      ['How do I see what an agent is doing now?',
        'Open its line: there is what it is thinking, the files it has changed and how long each step has taken.'],
      ['Nothing moves. Is it broken?',
        'A large model can think for minutes. The clock of the step says how long it has been at it. If the model does not answer, cancel the run: what it has already changed is kept.'],
    ],
    words: ['run', 'loop'], see: ['overview', 'runs', 'logs'],
  },
  compare: {
    ask: [
      ['What is this for?',
        'To see what changed between two runs, for example after another model or another rule: scores, tasks and times side by side.'],
      ['Which runs can I choose?',
        'The finished ones of the open project. For two projects beside each other, go to Management.'],
    ],
    words: ['run', 'score'], see: ['iterations', 'portfolio'],
  },
  summary: {
    ask: [
      ['How do I write the release notes?',
        'Select the changes, press “Explain what changed”, and copy the text as Markdown.'],
      ['Are these changes already in my branch?',
        'Not until somebody releases them, from the Release page.'],
    ],
    words: ['landed', 'branch'], see: ['deploy', 'digest'],
  },
  backlog: {
    ask: [
      ['How do I make something be done first?',
        'Give it a higher priority. Each run takes a few entries from the top: how many is in Settings.'],
      ['Does ISL fill it by itself?',
        'Yes, by reading the code and looking online. What you add by hand is never deleted by that.'],
    ],
    words: ['backlog', 'run'], see: ['scope', 'plans', 'research'],
  },
  plans: {
    ask: [
      ['Do I have to approve a plan?',
        'No. It is here to be read: what the agent wants to do, the reasons for and the reasons against. You decide on the change.'],
      ['What comes after a plan?',
        'The agent writes the change. When it is ready it becomes a proposal, and its number is beside the plan.'],
    ],
    words: ['proposal'], see: ['proposals', 'backlog'],
  },
  scope: {
    ask: [
      ['Is the mix an order or a wish?',
        'You choose with “The mix is a rule”. As a rule, the plan of a run has to respect the limits; otherwise it is only a suggestion.'],
      ['How do I write good directions?',
        'Name the part you mean and the result you want: “the import must also work with very large files” says more than “improve the import”.'],
    ],
    words: ['run', 'backlog'], see: ['backlog', 'research'],
  },
  fleet: {
    ask: [
      ['Can I switch one off?',
        'Yes, from its line or its panel. It stops taking part in the work, and what it did stays.'],
      ['How do I make one of my own?',
        '“New agent” starts from nothing. To start from one that works, open it and press “Duplicate”.'],
      ['Why has one of them never worked?',
        'Many are called only when the change is about their trade: its panel says when.'],
    ],
    words: ['trust', 'proposal', 'skill'], see: ['managers', 'models', 'skills'],
  },
  managers: {
    ask: [
      ['What can a manager do by itself?',
        'What its panel lists, such as choosing a model or slowing the work down. What you set by hand comes before it for some hours.'],
      ['Two of them want different things. Who wins?',
        'The one higher up in “Who comes first, and what each one may do”.'],
    ],
    words: ['manager'], see: ['fleet', 'models', 'today'],
  },
  skills: {
    ask: [
      ['When does an agent open a skill?',
        'When the line that says when it is needed matches its work. Write that line well: it is all the agent sees before opening it.'],
      ['Can I bring in the ones I already have?',
        'Yes, from a folder: each one is a folder with a file “SKILL.md”. The folder is only read.'],
    ],
    words: ['skill'], see: ['handbook', 'fleet'],
  },
  handbook: {
    ask: [
      ['What is the difference with a skill?',
        'The handbook comes with ISL: languages, security, trades. A skill is yours, and says how a thing is done here.'],
      ['Why let the agents read less of it?',
        'A model that reads little at once needs that room for the code.'],
    ],
    words: ['skill', 'context'], see: ['skills', 'compliance'],
  },
  research: {
    ask: [
      ['What must I not write in a question?',
        'Names of customers, passwords, or anything that has to stay inside: the question goes to the search engines.'],
      ['Can I trust the answer?',
        'Each statement has the page it comes from, and those that no page says are left out. Open the pages for what matters.'],
    ],
    words: ['backlog'], see: ['backlog', 'fleet'],
  },
  models: {
    ask: [
      ['Who chooses the model of an agent?',
        'Its manager, among the ones installed, from how its changes went. You can allow only some models, or fix one.'],
      ['What if the model I fixed is removed?',
        'Another installed one takes its place, and the page says so. It goes back as soon as yours returns.'],
    ],
    words: ['manager', 'tokens'], see: ['model-shelf', 'managers', 'settings'],
  },
  'model-shelf': {
    ask: [
      ['Which model is best for me?',
        'Give them the exercises: small programs to correct, the same for all. Then look at how they do on your project, further down.'],
      ['A model is there but I cannot choose it.',
        'The company has a list of approved models, and it is not on it. An administrator can add it.'],
    ],
    words: ['tokens'], see: ['models', 'settings'],
  },
  memory: {
    ask: [
      ['Can I teach something?',
        'Yes, with “Teach something”. Write it as you would to a new colleague: the agents read it from the next run.'],
      ['A lesson is wrong. What do I do?',
        'Correct it, or make ISL forget it. Once corrected your words stay, even if the same thing happens again.'],
    ],
    words: ['context', 'run'], see: ['decisions', 'context'],
  },
  decisions: {
    ask: [
      ['What does a square say?',
        'How many changes of that agent in that part of the project were kept. A faint colour means few attempts: do not draw conclusions from it.'],
      ['Does it decide anything?',
        'Yes: a new task goes to the agent most likely to finish it. Where one struggles, the work goes to somebody else when it can.'],
    ],
    words: ['landed'], see: ['fleet', 'models'],
  },
  projects: {
    ask: [
      ['What happens to the work when I open another project?',
        'The main team moves there, and what it was doing stops where it is. A project with a team of its own goes on.'],
      ['Does archiving delete anything?',
        'No: the code and everything ISL recorded stay, and the project can come back.'],
    ],
    words: ['context', 'branch'], see: ['context', 'campaigns', 'portfolio'],
  },
  campaigns: {
    ask: [
      ['When do I need a campaign?',
        'When the same work has to be done in many projects, or when several must change together, such as a service and who calls it.'],
      ['What does “in all or in none” mean?',
        'That it is released only when every part is ready. If one cannot be released, the others come back.'],
    ],
    words: ['promote'], see: ['projects', 'deploy'],
  },
  context: {
    ask: [
      ['Why does it ask me questions?',
        'Because neither the documents nor the code say it. The answers are read by every agent from the next run.'],
      ['When do I rebuild it?',
        'After large changes, or when what is written here is no longer true. Your answers are kept.'],
    ],
    words: ['context'], see: ['memory', 'explorer', 'scope'],
  },
  explorer: {
    ask: [
      ['Whose files are these?',
        '“On this machine” are yours, and you can change them. “From the agents” is their branch, only to read.'],
      ['Is what I write saved by itself?',
        'No: press Save. If the file changed on the disk in the meantime, ISL says so before you write over it.'],
    ],
    words: ['branch', 'proposal'], see: ['summary', 'proposals'],
  },
  services: {
    ask: [
      ['What are the weak points?',
        'Calls that can wait for ever, actions that can happen twice, errors that are hidden. They are found by reading the code: nothing is run.'],
      ['My project has only one service.',
        'Then the map shows its folders, and which ones use which.'],
    ],
    words: [], see: ['context', 'runtime'],
  },
  security: {
    ask: [
      ['Can a good score make up for a security problem?',
        'No. A dangerous change is refused, whatever its score.'],
      ['Does the search for vulnerabilities send my code out?',
        'No. Only the names and versions of the packages go to osv.dev, and only after somebody has allowed it.'],
    ],
    words: ['score'], see: ['governance', 'compliance'],
  },
  compliance: {
    ask: [
      ['Does the check read the whole project?',
        'No: a few files for each language. It is a sample, and it says which files it read.'],
      ['Can I add the rules of my team?',
        'Yes, under “The rules”: from nothing, or by duplicating one that is there.'],
    ],
    words: ['backlog'], see: ['security', 'handbook', 'governance'],
  },
  governance: {
    ask: [
      ['Can a rule make ISL less careful?',
        'No. A rule can only add a stop: it never lets through what ISL would hold back.'],
      ['Why are some fields closed?',
        'Because the company asks for at least that in every project, or because your role reads the rules and does not change them.'],
      ['How do I know who changed something?',
        '“What was changed”, at the top, has who, when, and what it was before.'],
    ],
    words: ['review', 'trust'], see: ['review', 'security', 'telemetry'],
  },
  health: {
    ask: [
      ['Who gives this score?',
        'Nobody: it is worked out from the files, the same way each time. So it can be compared with last month.'],
      ['Where do I begin?',
        'From “Where work counts most”: files that are much used and little tested. One press puts them in the backlog.'],
    ],
    words: ['health', 'backlog'], see: ['debt', 'insight'],
  },
  debt: {
    ask: [
      ['Are these hours a promise?',
        'No, a convention: each thing found has a time, always the same. It serves to compare two parts, or two months.'],
    ],
    words: ['health', 'backlog'], see: ['health', 'compliance', 'returns'],
  },
  analytics: {
    ask: [
      ['Few runs keep their changes. What do I look at?',
        'The weakest check, and how the runs ended. If they were interrupted, the cause is the machine; if the checks refused them, it may be the model or the directions.'],
    ],
    words: ['run', 'score'], see: ['iterations', 'kpi', 'reliability'],
  },
  telemetry: {
    ask: [
      ['Why is there no cost?',
        'A model on your computer has no price. For the ones you pay, write their prices in Policy, under Costs.'],
      ['What happens at the limit?',
        'No new run starts until the period ends or somebody raises it. The assistant still answers.'],
    ],
    words: ['tokens'], see: ['governance', 'returns', 'models'],
  },
  kpi: {
    ask: [
      ['What happens if I raise the lowest score?',
        'Fewer changes are kept, and they are better. If almost none is, the bar is too high for the model in use.'],
      ['From when does it apply?',
        'From the next run.'],
    ],
    words: ['score', 'run'], see: ['analytics', 'settings', 'governance'],
  },
  runtime: {
    ask: [
      ['What do I need to start the app from here?',
        'A compose file in the project, and a container engine running on this computer.'],
      ['What does “Repair by itself when it breaks” do?',
        'When a service stops, an agent reads its log and tries to put it right, three times at most.'],
    ],
    words: [], see: ['workbench', 'repair', 'logs'],
  },
  workbench: {
    ask: [
      ['When is the app tried?',
        'At every run, before its changes are committed, in a copy of its own. If it does not start, the agent has two attempts to repair it.'],
      ['What are the pages to look at?',
        'ISL opens them before and after a change to the interface, on a wide screen and on a phone, and puts the pictures beside the run.'],
    ],
    words: ['copy', 'run'], see: ['repair', 'runtime'],
  },
  repair: {
    ask: [
      ['Does it touch my files?',
        'No. It works on a copy with your changes in it, and gives you a change to read. You decide whether to apply it.'],
    ],
    words: ['copy'], see: ['workbench', 'runtime'],
  },
  deploy: {
    ask: [
      ['What happens to the files I am editing?',
        'If they are in the way ISL says so, and offers to set them aside and put them back afterwards.'],
      ['Can I release only some commits?',
        'Choose the last one you want: what comes before goes with it. “Skip the broken ones” leaves out those that do not pass.'],
      ['And if something breaks afterwards?',
        'ISL can watch the release and look for the change that broke it. Undoing it is a new commit: nothing disappears from the history.'],
    ],
    words: ['promote', 'branch', 'copy'], see: ['summary', 'review', 'cloud'],
  },
  cloud: {
    ask: [
      ['Does ISL change my infrastructure?',
        'No. It reads what the project describes, says where it disagrees with the code, and writes a plan for you to follow.'],
    ],
    words: [], see: ['deploy', 'runtime'],
  },
  system: {
    ask: [
      ['Something is red. What does it stop?',
        'It is written beside it. Without a model server no agent works; without a container engine the tests run on this machine.'],
      ['Should I allow only isolated runs?',
        'Yes, if you do not trust the code being improved: its tests run with your permissions otherwise.'],
      ['A colleague says that ISL is slow. Where do I look?',
        'Under “In the browsers of who uses ISL”: which page, how long and how many people. If the same address is also in “Speed of the server”, it is the server.'],
    ],
    words: [], see: ['reliability', 'logs', 'settings'],
  },
  reliability: {
    ask: [
      ['What do I do with a suggestion?',
        'Read it and apply it, or not. Afterwards the page says whether it helped, and you can put it back as it was.'],
      ['What is an unstable test?',
        'One that passes and fails without any change to the code. Set aside, it no longer stops good changes.'],
    ],
    words: ['run'], see: ['logs', 'runs', 'system'],
  },
  logs: {
    ask: [
      ['Somebody gave me a code. Where do I look for it?',
        'In the search here: the line with that code says what happened, to the second.'],
      ['How do I see only one run?',
        'Open the run and follow “Its lines in the log”, or choose it from a line.'],
    ],
    words: ['run'], see: ['reliability', 'system'],
  },
  settings: {
    ask: [
      ['Do these apply to everybody?',
        'The work and the models, yes, for this project. Appearance, language and time zone are only yours, and follow you on every computer.'],
      ['How do I find a setting?',
        'Write its name in the search at the top of any page: it opens in the right place.'],
    ],
    words: ['run', 'score'], see: ['models', 'kpi', 'governance'],
  },
  admin: {
    ask: [
      ['How do I bring in a colleague?',
        'People, “Invite someone”: ISL gives you a code to pass on, and with it they choose the password. Then give them a role in the projects.'],
      ['Somebody has left. What do I do?',
        'Suspend the account: it is signed out at once, and what it did stays under its name.'],
      ['Where are the backups?',
        'Under Projects and data. Make one before updating ISL.'],
    ],
    words: ['review'], see: ['governance', 'settings', 'system'],
  },
};
