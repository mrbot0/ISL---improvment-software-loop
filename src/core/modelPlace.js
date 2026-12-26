import { llm } from '../config.js';

/**
 * WHERE A MODEL ANSWERS FROM.
 *
 * ISL can know two model servers at the same time: Ollama, and one that speaks the OpenAI protocol. One of them is
 * the usual one (`ISL_LLM_PROVIDER`), and a plain name means a model of that one. A model of the other one carries a
 * prefix, `remote:` or `local:`, so each task can be given to whichever suits it: plan here, write elsewhere.
 */
const REMOTE = 'remote:';
const LOCAL = 'local:';

const hasServer = () => !!llm.baseUrl;
export const remoteByDefault = () => llm.provider !== 'ollama' && hasServer();

/** @returns {{ remote: boolean, name: string }} who answers for this model, and the name it has there */
export function placeOf(id) {
  const model = String(id ?? '');
  if (model.startsWith(REMOTE) && hasServer()) return { remote: true, name: model.slice(REMOTE.length) };
  if (model.startsWith(LOCAL)) return { remote: false, name: model.slice(LOCAL.length) };
  return { remote: remoteByDefault(), name: model };
}

/** The name ISL gives to a model of one of the two servers. */
export const idFor = (name, remote) => (remote === remoteByDefault() ? name : `${remote ? REMOTE : LOCAL}${name}`);
