/** As the server compares them (`core/modelCatalogue.js`): `*` stands for anything, and capitals, `:latest` and where it runs do not count. */
export const tidy = (name) => String(name ?? '').trim().toLowerCase().replace(/^(?:remote|local):/, '').replace(/:latest$/, '');
const asRule = (name) => new RegExp(`^${tidy(name).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

export function approvedBy(list) {
  const rules = list.map(asRule);
  return (name) => { const n = tidy(name); return rules.some((r) => r.test(n)); };
}
