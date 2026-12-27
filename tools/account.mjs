#!/usr/bin/env node
/**
 * Accounts, from the computer ISL runs on. For when nobody can sign in any more: a lost password or a lost phone
 * of the only administrator. Whoever can run this can already read the databases, so it asks nothing.
 *
 *   node tools/account.mjs list
 *   node tools/account.mjs invite <email>       forget the password: a new code to choose another one
 *   node tools/account.mjs reset-2fa <email>    turn the second factor off
 */
const [command, email] = process.argv.slice(2);
const usage = () => { console.error('Usage: node tools/account.mjs list | invite <email> | reset-2fa <email>'); process.exit(2); };
if (!['list', 'invite', 'reset-2fa'].includes(command) || (command !== 'list' && !email)) usage();

const { destroyUserSessions, getUserByEmail, listUsers, reopenAccount } = await import('../src/platform/users.js');
if (command === 'list') {
  for (const u of listUsers()) console.log(`${u.email}\t${u.role}\t${u.status}\t${u.secondFactor ? 'second factor on' : ''}`);
} else {
  const user = getUserByEmail(email);
  if (!user) { console.error(`No account has the address ${email}`); process.exit(1); }
  if (command === 'invite') {
    if (user.status === 'disabled') { console.error('This account is disabled: an administrator has to enable it first'); process.exit(1); }
    const { inviteCode } = reopenAccount(user.id, 'command line');
    console.log(`Open ISL, choose "I have an invitation code" and sign in with ${user.email} and this code:\n\n  ${inviteCode}\n\nIt works once, for 7 days. The old password no longer works.${user.secondFactor ? ' The code of the second factor is still asked: if the phone is lost too, run reset-2fa.' : ''}`);
  } else {
    const { turnOffSecondFactor } = await import('../src/platform/secondFactor.js');
    turnOffSecondFactor(user.id, 'command line');
    destroyUserSessions(user.id);
    console.log(`The second factor of ${user.email} is off. The password is still the same.`);
  }
}
