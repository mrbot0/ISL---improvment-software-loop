import { hasPages } from '../connect/outsidePages.js';
import { asData } from '../core/untrusted.js';
import { queryIndex } from './knowledgeIndex.js';

/**
 * What the company wrote about a piece of work, for who is about to do it: at most three passages, and only when they
 * speak of the same things. A search always finds something, and something that has nothing to do with it is worse than
 * nothing: a passage has to hold at least three of the words of the task, and a third of them.
 */
const MOST = 3;
const words = (s) => new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
const COMMON = words('this that with from have will should must when where which there their them then than into only also each every after before because about some more most other same does done make made need needs using used file files code test tests change changes');

export async function whatTheCompanyWrote(about) {
  if (!hasPages()) return null;
  try {
    const asked = [...words(about)].filter((w) => !COMMON.has(w));
    const { results } = await queryIndex(about, { k: MOST * 3, kinds: ['page'] });
    const good = results.filter((r) => { const has = words(`${r.title} ${r.snippet}`); const n = asked.filter((w) => has.has(w)).length; return n >= 3 && n * 3 >= asked.length; }).slice(0, MOST);
    if (!good.length) return null;
    return 'WHAT THE COMPANY WROTE ABOUT THIS, on its own pages. If the task says otherwise, the task counts. Read a page whole with read_company_page.\n'
      + asData(good.map((r) => `[page ${r.page}] ${r.title}\n${r.snippet}`).join('\n\n'), `page "${good[0].title}"`);
  } catch { return null; } // a help, never a reason to stop
}
