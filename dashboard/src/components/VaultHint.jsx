import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';

/** What to say next to a secret that is already here, or that is only named here. */
export const keptHint = (has, inVault) => {
  if (inVault) return tr('It is in the vault, at {where}. Write here only to change it.', { where: inVault });
  return has ? tr('There is one, and it is not shown. Write here only to replace it.') : tr('Kept encrypted, and never shown again.');
};

/** Under a form that asks for a password: it can stay where the company keeps it. Only for who may choose it, when there is a vault. */
export default function VaultHint() {
  const { data } = useResource('vault', api.vault);
  if (!data?.usable) return null;
  return <p className="text-[12px] text-slate-500">{tr('It can stay in the vault of the company: write where it is there, like {example}, instead of the secret.', { example: 'vault:team/github#token' })}</p>;
}
