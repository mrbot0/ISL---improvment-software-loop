import 'dotenv/config';

/**
 * The first thing the server imports, before any database is opened. With ISL_POSTGRES several machines take turns, and
 * the program that keeps the turn starts the server when it is time, without that address. A server that finds it was
 * started by hand: it would work beside the one of another machine.
 */
if ((process.env.ISL_POSTGRES || '').trim()) {
  console.error('ISL_POSTGRES is written, so this machine takes turns with others: start ISL with "npm run serve".');
  process.exit(1);
}
