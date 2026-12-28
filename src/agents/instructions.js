import { calibrationNote } from '../core/calibration.js';
import { languageRule } from '../core/language.js';
import { DATA_RULE } from '../core/untrusted.js';
import { fleetContextBlurb } from '../context/contextAgent.js';
import { scanNotes } from '../context/scanNotes.js';
import { getAgentLessons, getAgentPlaybooks } from '../db.js';
import { memoryBlurb } from '../memory/memoryDb.js';
import { READING_RULES, RESEARCH_RULES, looksOnline, mayWrite } from './roles.js';
import { SHARED_RULES } from './registry.js';

/**
 * What an agent is told before a pass of its own, piece by piece. The run sends these pieces and the page shows
 * them, from the same function: a page that wrote its own version would sooner or later describe another agent.
 */
export function ownPass(agent, instruction = null) {
  const list = (title, items) => (items.length ? `${title}\n${items.map((l) => `- ${l}`).join('\n')}` : '');
  return [
    // Somebody who adds an agent writes what it looks for. How agents work here is the same for all of them.
    { id: 'method', text: looksOnline(agent) ? RESEARCH_RULES : !mayWrite(agent) ? READING_RULES : agent.custom ? SHARED_RULES : '' },
    { id: 'own', text: agent.systemPrompt },
    { id: 'data', text: DATA_RULE },
    { id: 'worked', text: list('WHAT HAS WORKED (changes of yours that were approved — lean into these patterns):', getAgentPlaybooks(agent.id)) },
    { id: 'lessons', text: list('RECENT LESSONS (from your past rejections/failures — do not repeat these mistakes):', getAgentLessons(agent.id)) },
    { id: 'project', text: fleetContextBlurb() },
    { id: 'memory', text: memoryBlurb({ agentId: agent.id, about: `${instruction || agent.objective} ${agent.scope?.include?.slice(0, 6).join(' ') || ''}` }) },
    { id: 'sureness', text: calibrationNote(agent.id) },
    { id: 'scan', text: agent.id === 'security' ? scanNotes() : '' },
    { id: 'language', text: languageRule() },
  ].filter((p) => p.text);
}

export const asText = (pieces) => pieces.map((p) => p.text).join('\n\n');
