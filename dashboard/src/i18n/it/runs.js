/** Italian for: inbox, runs, proposals, reviews. English text → Italian. */
export default {
  /* counted things */
  '1 file': '1 file', '{n} files': '{n} file', '1 run': '1 esecuzione', '{n} runs': '{n} esecuzioni', '1 change': '1 modifica', '{n} changes': '{n} modifiche',
  '1 improvement': '1 miglioria', '{n} improvements': '{n} migliorie', '1 feature': '1 funzione', '{n} features': '{n} funzioni', '1 proposal': '1 proposta', '{n} proposals': '{n} proposte',
  '1 step': '1 passo', '{n} steps': '{n} passi', '{n} of {m}': '{n} su {m}',

  /* how a run stands, and who started it (the other states are with the shell) */
  'in progress': 'in corso', graded: 'valutata', 'started by the loop': 'avviata dal ciclo', 'started by hand': 'avviata a mano', 'a restart': 'una ripartenza', 'started from the chat': 'avviata dalla chat',

  /* the steps of a run */
  Index: 'Indice', 'indexing the code': 'crea l’indice del codice',
  Survey: 'Esplorazione', 'reading the code to decide what is worth changing': 'legge il codice per decidere cosa vale la pena cambiare',
  'turning the findings into tasks': 'trasforma quello che ha trovato in attività',
  'the specialists are editing files in a separate copy': 'gli specialisti modificano i file in una copia separata',
  'grading the change and checking that it compiles': 'valuta la modifica e controlla che compili',
  'looking for secrets and weakened protections': 'cerca segreti e protezioni indebolite',
  'checking that nothing others use was removed': 'controlla che non sia sparito nulla che altri usano',
  'running the tests of the project': 'esegue i test del progetto', 'checking that the project still starts': 'controlla che il progetto parta ancora',
  Finish: 'Chiusura', 'keeping the change, or undoing it': 'tiene la modifica, oppure la annulla',
  'Cut short during this step': 'Interrotta durante questo passo',
  'This run, step by step': 'Questa esecuzione, passo per passo', 'The last run, step by step': 'L’ultima esecuzione, passo per passo', '{time} in all': '{time} in tutto',
  'The steps of run #{id} are no longer in the recent events.': 'I passi dell’esecuzione #{id} non sono più tra gli eventi recenti.',
  'The steps of a run show up here, with how long each one takes.': 'Qui compaiono i passi di un’esecuzione, con quanto dura ognuno.',

  /* live */
  'Deciding what to do…': 'Sta decidendo cosa fare…', Starting: 'In partenza', 'step {n} of {m}': 'passo {n} di {m}', 'time in this step': 'tempo in questo passo', 'Total time': 'Tempo totale',
  'It reads the code and writes proposals. It changes nothing by itself.': 'Legge il codice e scrive proposte. Da solo non cambia niente.',
  'Nothing is running. The last run:': 'Non c’è niente in corso. L’ultima esecuzione:', 'No runs yet': 'Ancora nessuna esecuzione', 'Run without a plan': 'Esecuzione senza un piano',
  'The loop is on: another run will start on its own.': 'Il ciclo è attivo: la prossima esecuzione parte da sola.', 'The loop is stopped: nothing starts until you say so.': 'Il ciclo è fermo: non parte niente finché non lo dici tu.',
  'What is happening': 'Cosa sta succedendo', 'Nothing has happened yet': 'Non è ancora successo niente', 'Start the loop, or run it once.': 'Avvia il ciclo, oppure eseguilo una volta.',
  'Agents waiting to start': 'Agenti in attesa di partire', 'No agent is waiting': 'Nessun agente in attesa', '{n} of these in a row': '{n} di seguito',

  /* the lines of the timeline */
  'Run #{id} started': 'L’esecuzione #{id} è partita', 'Run #{id}: {status}': 'Esecuzione #{id}: {status}', 'score {n}': 'punteggio {n}',
  '{step}: failed': '{step}: non riuscito', '{step}: done': '{step}: fatto', '{step}: done, score {n}': '{step}: fatto, punteggio {n}',
  'Task {n} of {m}': 'Attività {n} di {m}', 'Task {n} landed': 'Attività {n} applicata', 'Task {n} did not land': 'Attività {n} non applicata', 'A task was refused': 'Un’attività è stata rifiutata',
  'Reading the code to find what to improve': 'Legge il codice per trovare cosa migliorare', 'Survey finished: {n} added to the backlog': 'Esplorazione finita: {n} aggiunte al backlog', '{n} discarded': '{n} scartate', 'Research finished': 'Ricerca finita',
  'Boot check: {name}': 'Prova di avvio: {name}', 'it answers': 'risponde', 'it does not answer': 'non risponde', 'Repairing the test environment': 'Ripara l’ambiente di prova', 'Test environment repaired': 'Ambiente di prova riparato',
  'Next to work: {agent}': 'Prossimo al lavoro: {agent}', '{agent} started': '{agent} ha iniziato', '{agent} made a plan': '{agent} ha fatto un piano', '{agent} is writing a proposal': '{agent} sta scrivendo una proposta',
  '{agent} is looking for mistakes in its own draft': '{agent} cerca errori nella propria bozza', '{agent} stopped with an error': '{agent} si è fermato per un errore', '{agent} finished': '{agent} ha finito',
  '{agent} is checking its own work': '{agent} controlla il proprio lavoro', '{agent} checked its work: it passes': '{agent} ha controllato il proprio lavoro: va bene', '{agent} checked its work: it does not pass': '{agent} ha controllato il proprio lavoro: non va bene',
  'New proposal #{id}': 'Nuova proposta #{id}', 'Proposal #{id} landed': 'Proposta #{id} applicata', 'Proposal #{id} rejected': 'Proposta #{id} respinta', 'A reliability fix was applied': 'Applicata una correzione di affidabilità',
  'Standing by': 'In attesa', 'Another process is running the loop ({who})': 'Il ciclo è gestito da un altro processo ({who})', 'The daily limit is reached': 'Raggiunto il limite di oggi',
  'Picking up run #{id} again': 'Riprende l’esecuzione #{id}', 'attempt {n}': 'tentativo {n}', 'The loop started': 'Il ciclo è partito', 'The loop stopped': 'Il ciclo si è fermato',

  /* history */
  History: 'Cronologia', 'Title, #number or reason': 'Titolo, #numero o motivo', 'Search the runs': 'Cerca tra le esecuzioni',
  Landed: 'Applicate', 'their changes were kept': 'le loro modifiche sono state tenute', 'Rolled back': 'Annullate', 'their score was too low, or something broke': 'punteggio troppo basso, oppure qualcosa si è rotto',
  'No changes': 'Senza modifiche', 'they ended without editing a file': 'sono finite senza toccare un file', Interrupted: 'Interrotte', 'the server stopped, or somebody cancelled them': 'il server si è fermato, o qualcuno le ha annullate',
  'Can restart': 'Da far ripartire', 'their work can be picked up from where it stopped': 'il loro lavoro può ripartire da dove si era fermato',
  'Start the pipeline, or run it once: the run shows up here with its plan, its scores and its changes.': 'Avvia la pipeline, o eseguila una volta: l’esecuzione compare qui con piano, punteggi e modifiche.',
  'No run matches': 'Nessuna esecuzione corrisponde', 'Change the filter or the search to see the others.': 'Cambia il filtro o la ricerca per vedere le altre.', 'Change the filter to see the others.': 'Cambia il filtro per vedere le altre.',
  'Choose a run': 'Scegli un’esecuzione', 'You will see its plan, its scores, its changes and, if it went wrong, why.': 'Vedrai il piano, i punteggi, le modifiche e, se è andata male, il perché.',
  'A run is going': 'Un’esecuzione è in corso', 'Open run #{id}': 'Apri l’esecuzione #{id}', 'The others are under Problems.': 'Le altre sono in Problemi.',

  /* one run */
  'Run #{id} was not found': 'L’esecuzione #{id} non c’è', 'restart of #{id}': 'ripartenza della #{id}', 'Committed on {branch}': 'Commit sul ramo {branch}', 'The run is still going': 'L’esecuzione è ancora in corso', 'No files were changed': 'Nessun file modificato', Total: 'Totale',
  'did not land': 'non applicata', 'to do': 'da fare', improvement: 'miglioria', feature: 'funzione', 'task {n}': 'attività {n}', 'Done at the same time': 'Fatte nello stesso momento', 'about {n} seconds saved': 'risparmiati circa {n} secondi',
  'Similar past changes': 'Modifiche simili già fatte', 'Nothing like this was done before.': 'Non è mai stato fatto niente di simile.',
  'What changes for whoever uses this code': 'Cosa cambia per chi usa questo codice',
  'Compares the code as it was before this run with the files on disk now. Later changes are included; a change not yet released to the branch you have open is not.': 'Confronta il codice com’era prima di questa esecuzione con i file che ci sono ora sul disco. Le modifiche successive sono comprese; una modifica non ancora rilasciata sul ramo che hai aperto no.',
  'Compare now (it can take a while)': 'Confronta adesso (può volerci un po’)', 'The server gave no comparison': 'Il server non ha dato un confronto', 'No difference for whoever uses this code from outside.': 'Nessuna differenza per chi usa questo codice da fuori.',
  'It breaks who uses this': 'Rompe chi lo usa', 'It may behave differently': 'Potrebbe comportarsi in modo diverso', 'It is new, and breaks nothing': 'È nuovo, e non rompe niente',
  'What this code offers to others today': 'Cosa offre oggi questo codice agli altri', 'Addresses (HTTP)': 'Indirizzi (HTTP)', 'Names other code can import': 'Nomi che altro codice può importare', 'Database tables': 'Tabelle del database', 'GraphQL types': 'Tipi GraphQL',

  /* differences in what the code offers */
  'Address removed': 'Indirizzo tolto', 'Address served by another file': 'Indirizzo servito da un altro file', 'New address': 'Nuovo indirizzo', 'Group of addresses removed': 'Gruppo di indirizzi tolto', 'New group of addresses': 'Nuovo gruppo di indirizzi',
  'File removed': 'File tolto', 'New file': 'Nuovo file', 'Names no longer available': 'Nomi non più disponibili', 'New names available': 'Nuovi nomi disponibili', 'Table removed': 'Tabella tolta', 'New table': 'Nuova tabella',
  'Column removed': 'Colonna tolta', 'New column': 'Nuova colonna', 'Column of another type': 'Colonna di un altro tipo', 'Column now required': 'Colonna ora obbligatoria', 'Column now optional': 'Colonna ora facoltativa',
  'List of values removed': 'Elenco di valori tolto', 'Values removed': 'Valori tolti', 'New values': 'Nuovi valori', 'GraphQL type removed': 'Tipo GraphQL tolto', 'GraphQL fields removed': 'Campi GraphQL tolti', 'New GraphQL type': 'Nuovo tipo GraphQL',

  /* failures and restarts */
  'The run was stopped. Nothing says its work is wrong.': 'L’esecuzione è stata fermata. Niente dice che il suo lavoro sia sbagliato.', 'the change is wrong': 'la modifica è sbagliata', 'The change itself does not work.': 'È la modifica a non funzionare.',
  'a problem on the machine': 'un problema della macchina', 'The machine got in the way. This says nothing about the change.': 'È stata la macchina a mettersi di mezzo. Della modifica non dice niente.',
  'A restart begins from: {step}': 'Una ripartenza comincia da: {step}', 'Restarted once': 'Già ripartita una volta', 'Restarted {n} times': 'Già ripartita {n} volte', 'Work already done, kept for the restart: {files}': 'Lavoro già fatto, tenuto per la ripartenza: {files}',
  'Restart this run': 'Fai ripartire', 'Restart them': 'Falle ripartire', 'Restart from this work': 'Riparti da questo lavoro', 'Restarting #{id}': 'Riparte la #{id}', 'A run is already going. Try again when it ends.': 'C’è già un’esecuzione in corso. Riprova quando finisce.',
  'Runs that ended badly': 'Esecuzioni finite male', 'In error': 'In errore', 'Restart these {n}': 'Fai ripartire queste {n}', 'Restart 1 run?': 'Far ripartire 1 esecuzione?', 'Restart {n} runs?': 'Far ripartire {n} esecuzioni?',
  'They run one after the other, and each one uses the model again. It can take hours.': 'Partono una dopo l’altra, e ognuna usa di nuovo il modello. Possono volerci ore.',
  '1 run is queued to restart': '1 esecuzione in coda per ripartire', '{n} runs are queued to restart': '{n} esecuzioni in coda per ripartire',
  'Clear the list': 'Svuota l’elenco', 'Clear 1 run?': 'Togliere 1 esecuzione?', 'Clear {n} runs?': 'Togliere {n} esecuzioni?', 'This empties the whole list, also what the filter hides. The runs stay in the history.': 'Svuota tutto l’elenco, anche quello che il filtro nasconde. Le esecuzioni restano nella cronologia.', 'The list is empty': 'L’elenco è vuoto',
  'Run #{id} is off the list': 'L’esecuzione #{id} non è più nell’elenco', 'Take run #{id} off this list': 'Togli l’esecuzione #{id} dall’elenco', 'Take it off this list. It stays in the history.': 'Toglila dall’elenco. Resta nella cronologia.',
  'No run ended badly': 'Nessuna esecuzione è finita male', 'A run that breaks, is interrupted or changes nothing shows up here, with the reason and a way to restart it.': 'Qui compaiono le esecuzioni che si rompono, vengono interrotte o non cambiano niente, con il motivo e il modo di farle ripartire.',
  '{done} tasks landed, {failed} did not': 'attività applicate: {done}, non applicate: {failed}', '{n} never started': 'mai iniziate: {n}', 'Why it failed, and what a restart does': 'Perché è fallita e cosa fa una ripartenza', 'What a restart does': 'Cosa fa una ripartenza',

  /* the checks without a score */
  'What the checks found': 'Cosa hanno trovato i controlli', 'Are the new lines tested?': 'Le righe nuove sono testate?', 'Does it still behave as before?': 'Si comporta ancora come prima?',
  'Below the limit, the change is undone': 'Sotto il limite la modifica viene annullata', 'It only warns': 'Avvisa soltanto', 'Below the limit. It only warns: the change was not blocked.': 'Sotto il limite. Avvisa soltanto: la modifica non è stata bloccata.',
  '{pct} of new lines tested': 'testato il {pct} delle righe nuove', 'new lines not measured': 'righe nuove non misurate', 'behaves differently': 'si comporta diversamente', 'behaves as before': 'si comporta come prima', 'behaviour not compared': 'comportamento non confrontato',
  'Not checked': 'Non controllato', 'This check did not run': 'Questo controllo non è stato fatto', Result: 'Risultato', 'What changed': 'Cosa è cambiato', Notes: 'Note', 'Not measured': 'Non misurate', 'no reason was recorded': 'nessun motivo registrato', 'Looked in': 'Dove ha cercato',
  '{tool} in {folder}': '{tool} in {folder}', 'Exit code {code}: {why}': 'Codice di uscita {code}: {why}', 'To measure it': 'Per misurarle', Tested: 'Testate', '{pct} of {n} new lines': '{pct} di {n} righe nuove', 'the limit is {n}%': 'il limite è {n}%',
  Careful: 'Attenzione', 'Some tests were failing, so the real figure may be higher.': 'Alcuni test fallivano, quindi il valore vero può essere più alto.', 'No test loads': 'Nessun test carica', 'Lines no test runs: {lines}': 'Righe che nessun test esegue: {lines}',
  '1 line without a test': '1 riga senza test', '{n} lines without a test': '{n} righe senza test',

  /* a diff */
  'No diff to show': 'Nessuna differenza da mostrare', 'The change': 'La modifica', Colours: 'Colori', 'Colours only help reading: turn them off to see the plain text': 'I colori aiutano solo a leggere: spegnili per vedere il testo semplice', Copied: 'Copiato', Copy: 'Copia',
  '1 file uses this one': '1 file usa questo', '{n} files use this one': '{n} file usano questo', 'no test covers it': 'nessun test lo copre', '1 test covers it': '1 test lo copre', '{n} tests cover it': '{n} test lo coprono', 'sensitive code': 'codice delicato',
  'It must keep working:': 'Deve continuare a funzionare:', 'and {n} more': 'e altri {n}', 'Show the other {n} lines': 'Mostra le altre {n} righe',

  /* what landed */
  'Nothing has landed yet': 'Ancora niente di applicato', 'The changes the loop keeps show up here, one for each run.': 'Qui compaiono le modifiche che il ciclo tiene, una per esecuzione.', 'Average score': 'Punteggio medio',
  'Select every change': 'Seleziona tutte le modifiche', 'Select: {title}': 'Seleziona: {title}', 'Explain what changed': 'Spiega cosa è cambiato', 'What this change improved': 'Cosa ha migliorato questa modifica', 'What these {n} changes improved': 'Cosa hanno migliorato queste {n} modifiche',
  'How it was done': 'Come è stata fatta', 'Release notes': 'Note di rilascio', 'Copy as Markdown': 'Copia in Markdown', 'Release notes copied': 'Note di rilascio copiate', 'The browser did not allow copying': 'Il browser non ha permesso di copiare',

  /* reviews */
  'Small changes from agents you can trust go ahead on their own. The others wait here, and the loop keeps working meanwhile.': 'Le modifiche piccole degli agenti affidabili vanno avanti da sole. Le altre aspettano qui, e intanto il ciclo continua a lavorare.',
  'The health of the code fell from {peak} to {health}. Until it recovers, every change waits for a person.': 'La salute del codice è scesa da {peak} a {health}. Finché non risale, ogni modifica aspetta una persona.',
  Section: 'Sezione', Waiting: 'In attesa', Decided: 'Decise', 'Trust and limits': 'Fiducia e limiti', '{n} changes are waiting: here are the {m} most recent.': '{n} modifiche in attesa: qui ci sono le {m} più recenti.',
  'No change is waiting for you': 'Nessuna modifica ti aspetta', 'Risky changes, and those of agents still on trial, wait here. The others go ahead on their own.': 'Qui aspettano le modifiche rischiose e quelle degli agenti ancora in prova. Le altre vanno avanti da sole.',
  'Changes to review': 'Modifiche da rivedere', yours: 'tua', 'And 1 more reason.': 'E un altro motivo.', 'And {n} more reasons.': 'E altri {n} motivi.', 'Why it is waiting': 'Perché aspetta',
  'Somebody else decided the change you were reading.': 'Qualcun altro ha deciso la modifica che stavi leggendo.', 'Go to the next one': 'Vai alla prossima',
  'You started this change, so somebody else has to decide it.': 'Questa modifica è partita da te, quindi deve deciderla qualcun altro.', 'Your role cannot decide reviews in this project. Ask whoever manages it.': 'Il tuo ruolo in questo progetto non può decidere le revisioni. Chiedi a chi lo gestisce.',
  'Somebody already decided this change.': 'Qualcuno ha già deciso questa modifica.', 'Not decided: {why}': 'Non decisa: {why}', 'Change approved': 'Modifica approvata', 'Change rejected': 'Modifica respinta',
  'A rule keeps this change from ever being released on its own.': 'Una regola impedisce che questa modifica venga rilasciata da sola.', 'Your rules ask for {n} approvals.': 'Le tue regole chiedono {n} approvazioni.', 'Version {n} of your rules': 'Versione {n} delle tue regole',
  Approve: 'Approva', Reject: 'Respingi', 'The change is already on the work branch. If you reject it, it is not released on its own and the agent learns to avoid it, but the code stays there until you undo it.': 'La modifica è già sul ramo di lavoro. Se la respingi non viene rilasciata da sola e l’agente impara a evitarla, ma il codice resta lì finché non lo annulli.',
  'No run is linked to this change, so there is no diff to show.': 'Questa modifica non è legata a un’esecuzione, quindi non c’è una differenza da mostrare.',
  Approved: 'Approvate', Rejected: 'Respinte', 'Approved automatically': 'Approvate in automatico', 'No decision here': 'Nessuna decisione qui', 'Only the 100 most recent changes are listed.': 'Sono elencate solo le 100 modifiche più recenti.', '{who}, {when}': '{who}, {when}',

  /* why a change waits */
  'It touches a delicate part of the code: access, payments or database migrations.': 'Tocca una parte delicata del codice: accessi, pagamenti o migrazioni del database.', 'A lot of other code depends on what it changes.': 'Molto altro codice dipende da quello che cambia.',
  '1 other file depends on what it changes.': 'Un altro file dipende da quello che cambia.', '{n} other files depend on what it changes.': 'Altri {n} file dipendono da quello che cambia.', 'Some other files depend on what it changes.': 'Alcuni altri file dipendono da quello che cambia.',
  'It is a big change: {files} files and {lines} new lines.': 'È una modifica grande: {files} file e {lines} righe nuove.', 'The agent is new: it has no history to trust yet.': 'L’agente è nuovo: non ha ancora una storia di cui fidarsi.', 'The agent is still on trial: {rate}% of its {tries} attempts landed.': 'L’agente è ancora in prova: è stato applicato il {rate}% dei suoi {tries} tentativi.',
  'The health of the code is dropping, so every change waits for a person.': 'La salute del codice sta calando, quindi ogni modifica aspetta una persona.', 'It breaks something other software uses, and the plan did not say so.': 'Rompe qualcosa che altri programmi usano, e il piano non lo diceva.',
  'It breaks something other software uses. The plan said so.': 'Rompe qualcosa che altri programmi usano. Il piano lo diceva.', 'Something other software uses may behave differently.': 'Qualcosa che altri programmi usano potrebbe comportarsi in modo diverso.',
  'Your rule "{id}" asks for a review.': 'La tua regola "{id}" chiede una revisione.', 'Small risk, from an agent that earned trust.': 'Rischio basso, da un agente che si è guadagnato fiducia.', 'No reason was recorded.': 'Nessun motivo registrato.',

  /* trust and limits */
  'How much each agent is trusted': 'Quanto ci si fida di ogni agente', 'It is worked out from how many of its changes landed, and from the ones people rejected.': 'Dipende da quante sue modifiche sono state applicate e da quelle che le persone hanno respinto.', 'No history yet': 'Ancora nessuna storia', 'Trust grows as agents land their work.': 'La fiducia cresce quando il lavoro degli agenti viene applicato.',
  'Its changes wait only when they touch delicate code, or code a lot depends on': 'Le sue modifiche aspettano solo se toccano codice delicato o da cui dipende molto altro', 'Its changes wait also when they are big, or other files depend on them': 'Le sue modifiche aspettano anche quando sono grandi o altri file ne dipendono', 'All its changes wait for you': 'Tutte le sue modifiche ti aspettano',
  '1 rejected by a person': '1 respinta da una persona', '{n} rejected by people': '{n} respinte da persone', '1 problem after release': '1 problema dopo il rilascio', '{n} problems after release': '{n} problemi dopo il rilascio',
  'How big a change can be': 'Quanto può essere grande una modifica', 'Above this, it waits for you': 'Oltre, aspetta te', 'Above this, it is undone': 'Oltre, viene annullata', 'A refactoring may be this much bigger': 'Un riordino del codice può essere più grande',
  Files: 'File', 'New lines': 'Righe nuove', 'Times bigger': 'Quante volte', 'Limits saved': 'Limiti salvati', 'Every limit must be a number above zero.': 'Ogni limite deve essere un numero sopra lo zero.',

  /* pills */
  'being checked': 'in verifica', 'checks passed': 'verifiche superate', 'checks failed': 'verifiche fallite', approved: 'approvata', landed: 'applicata', 'could not be applied': 'impossibile da applicare', 'no longer applies': 'superata', idea: 'idea', waiting: 'in attesa', 'approved automatically': 'approvata in automatico',
  'critical severity': 'gravità critica', 'high severity': 'gravità alta', 'medium severity': 'gravità media', 'low severity': 'gravità bassa', 'high risk': 'rischio alto', 'medium risk': 'rischio medio', 'low risk': 'rischio basso',
  'proven agent': 'agente collaudato', 'trusted agent': 'agente affidabile', 'agent on trial': 'agente in prova',

  /* proposals */
  'To review': 'Da rivedere', Ideas: 'Idee', Closed: 'Chiuse', 'No proposal is waiting for you': 'Nessuna proposta ti aspetta', 'Agents that work on their own leave their proposals here. Start one from the Agents page.': 'Gli agenti che lavorano da soli lasciano qui le loro proposte. Avviane uno dalla pagina Agenti.',
  'No ideas yet': 'Ancora nessuna idea', 'What the research agent finds online shows up here.': 'Qui compare quello che l’agente di ricerca trova in rete.', 'No proposal has landed yet': 'Ancora nessuna proposta applicata', 'No proposal was closed yet': 'Ancora nessuna proposta chiusa',
  'This proposal was not found': 'Questa proposta non c’è', 'How sure the agent is of its own work': 'Quanto l’agente è sicuro del proprio lavoro', '{n}% sure': 'sicuro al {n}%', 'Written straight into your working copy': 'Scritta direttamente nella tua copia di lavoro', 'Landed on': 'Applicata su',
  'This is an idea found online, not code yet. It is in the backlog, and the fleet will work on it when the loop runs.': 'È un’idea trovata in rete, non ancora codice. È nel backlog, e la flotta ci lavorerà quando il ciclo gira.', 'If it is of no use, take it off the list.': 'Se non serve, toglila dall’elenco.', 'Discard the idea': 'Scarta l’idea',
  'The checks passed': 'Le verifiche sono superate', 'The checks failed': 'Le verifiche sono fallite', 'The checks failed. If you approve it, the code lands anyway.': 'Le verifiche sono fallite. Se la approvi, il codice viene applicato lo stesso.', 'No automatic check covers these files': 'Nessuna verifica automatica copre questi file',
  'Note (optional)': 'Nota (facoltativa)', 'Approve anyway': 'Approva lo stesso', 'Check again': 'Verifica di nuovo', skipped: 'saltato', passed: 'superato', 'did not pass': 'non superato', 'exit code {code}': 'codice di uscita {code}', 'show the output': 'mostra l’output', 'no output': 'nessun output',

  /* notifications */
  Severity: 'Gravità', Critical: 'Critica', Errors: 'Errori', Warnings: 'Avvisi', Information: 'Informazioni', About: 'Argomento', 'About anything': 'Su tutto', Regressions: 'Regressioni', 'Undone changes': 'Modifiche annullate', 'Only unread': 'Solo non lette', unread: 'non letta', 'Go to: {page}': 'Vai a: {page}',
  'Nothing matches these filters': 'Niente corrisponde a questi filtri', 'Change the filters to see the others.': 'Cambia i filtri per vedere le altre.', 'Nothing yet': 'Ancora niente', 'Landed changes, blocked changes and security warnings will show up here.': 'Qui compariranno modifiche applicate, modifiche bloccate e avvisi di sicurezza.',

  'Could not refresh, so what you see may be old: {why}': 'Aggiornamento non riuscito, quello che vedi può essere vecchio: {why}',
};
