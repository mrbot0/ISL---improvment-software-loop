/**
 * WHAT SOMEBODY MAY DO WITH ISL ITSELF, apart from any project.
 *
 * An administrator holds all of these and always will. They exist so that who looks after the accounts, or who takes the
 * backups, does not have to be one. What is not here is for administrators only: making another one, the roles a company
 * defines, who must have a second factor, reading the databases, putting a backup back.
 */
export const RIGHTS = Object.freeze(['users.manage', 'projects.manage', 'data.manage', 'platform.settings', 'audit.view', 'company.rules']);

/** The rights of a person, from the most a row says: an administrator needs none written down. */
export const rightsOf = (user) => (!user || user.limits ? [] : user.role === 'admin' ? [...RIGHTS] : RIGHTS.filter((r) => user.rights?.includes(r)));
/** Never for a key: what touches accounts, data or ISL itself is done by somebody who is there. */
export const hasRight = (user, right) => rightsOf(user).includes(right);

export function checkRights(rights) {
  if (!Array.isArray(rights)) throw Object.assign(new Error('rights must be a list'), { status: 400 });
  const unknown = rights.find((r) => !RIGHTS.includes(r));
  if (unknown) throw Object.assign(new Error(`Unknown right: ${unknown}`), { status: 400 });
  return RIGHTS.filter((r) => rights.includes(r));
}
