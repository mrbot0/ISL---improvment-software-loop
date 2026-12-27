import { egressPolicy } from '../core/egress.js';
import { get } from '../core/outbound.js';
import { askEngines, decode } from './searchEngines.js';

/**
 * Searching the web and reading a page of it. Which engine answers is in searchEngines.js.
 *
 * Neither function throws: when the network is down the research goes on with the catalogue of the code.
 *
 * DUE COSE CHE MANCAVANO, ed erano il motivo per cui le proposte da ricerca restavano generiche.
 *
 * 1. L'URL VENIVA BUTTATO VIA. L'href e' nell'HTML — verificato — ma l'espressione regolare
 *    catturava solo il testo del link. Senza URL il ricercatore non puo' seguire un risultato, non
 *    puo' leggere la pagina e non puo' citare una fonte. Intanto il suo schema di output gli chiede
 *    `competitorEvidence`: "quale prodotto fa questa cosa e cosa fa esattamente". Gli si chiedeva
 *    una precisione che questo livello non poteva fornirgli, e a un modello a cui si chiede un
 *    dettaglio che non ha resta solo inventarlo.
 *
 * 2. SI LEGGEVANO SOLO I FRAMMENTI. Misurati su una ricerca reale: 145-290 caratteri. Sono
 *    didascalie, non contenuto. `readPage` scarica la pagina vera per i risultati che meritano,
 *    cosi' il secondo giro di ricerca mantiene la promessa che gia' fa nel suo commento — leggere
 *    la cosa di cui l'elenco parla, invece dell'elenco.
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36';

/** @returns {Promise<Array<{title:string, snippet:string, url:string|null}>>} */
export const webSearch = (query, options) => askEngines(query, options);

/** Markup che non e' testo leggibile: va tolto PRIMA di spogliare i tag, o il suo contenuto resta. */
const NON_TESTO = /<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi;

/**
 * Scarica una pagina e ne estrae il testo.
 *
 * Deliberatamente grezzo e limitato: serve a dare al modello il contenuto reale invece di un
 * frammento di centosessanta caratteri, non a costruire un lettore di articoli. Il tetto sui
 * caratteri non e' un dettaglio di prestazioni — e' cio' che impedisce a una pagina lunga di
 * occupare da sola tutto lo spazio del prompt e scacciare gli altri risultati.
 *
 * Non solleva mai: una fonte irraggiungibile e' un risultato in meno, non un'iterazione fallita.
 */
export async function readPage(url, { maxChars = 4000, timeoutMs = 10000 } = {}) {
  if (!url || !/^https?:\/\//i.test(url) || !egressPolicy().webSearch) return '';
  try {
    // The address comes from the web: it is not allowed to lead to a service of this network.
    const res = await get(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' }, timeoutMs });
    if (res.status !== 200) return '';
    // Solo HTML: un PDF o un'immagine letti come testo producono rumore che sembra contenuto.
    if (!/text\/html|application\/xhtml/i.test(res.type)) return '';

    return pageText(res.text).slice(0, maxChars);
  } catch {
    return '';
  }
}

/** What a page says, without its code. */
export function pageText(html, { lines = false } = {}) {
  const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? html;
  if (lines) {
    // A manual is read by its headings and its paragraphs, so they are kept; the menus around the text are not.
    const main = /<(main|article)\b[^>]*>([\s\S]*)<\/\1>/i.exec(body)?.[2] ?? body;
    const marked = main.replace(NON_TESTO, ' ').replace(/<(nav|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `).replace(/<(?:br|\/?(?:p|div|li|tr|pre|ul|ol|table|section|dt|dd|h[1-6]))\b[^>]*>/gi, '\n');
    return decode(marked.replace(/<[^>]+>/g, '')).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return decode(body.replace(NON_TESTO, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
