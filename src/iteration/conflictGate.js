import { readDiff } from '../core/readDiff.js';

/**
 * MARCATORI DI CONFLITTO IN UNA MODIFICA.
 *
 * `<<<<<<<`, `=======`, `>>>>>>>` a inizio riga non sono codice: sono ciò che git lascia quando due
 * versioni non si fondono e nessuno ha finito il lavoro. Un file così non è "quasi giusto", è
 * sintatticamente invalido — due versioni dello stesso modulo incollate una sull'altra.
 *
 * Non è ipotetico. Su un repository governato da ISL un file di test è rimasto in HEAD con i
 * marcatori dentro dalla iterazione #230 in poi: 575 righe che erano due suite complete concatenate,
 * `node --check` in errore alla prima riga, e nessuno se n'è accorto perché il file non veniva
 * eseguito. Il gate di parsing non lo vedeva perché guarda i file toccati dal diff; i test non lo
 * vedevano perché il file rotto era lui stesso un test.
 *
 * Il controllo costa una scansione delle righe aggiunte e non ha falsi positivi degni di nota: le
 * uniche righe che iniziano con sette `<` di fila e un nome sono quelle. Per sicurezza si applica
 * solo alle righe AGGIUNTE dal diff — un file che li conteneva già non è colpa di questa modifica,
 * e bloccarla non lo riparerebbe.
 */

const MARKER = /^(<{7}|={7}|>{7})(\s|$)/;
/** A name that stood for a person or a customer in front of a model outside (`core/mask.js`), and never became the value again. */
const STAND_IN = /\bMASKED_[A-Z]{2,8}_[0-9A-F]{6}\b/;

/**
 * @param {string} diff  diff unificato
 * @returns {{veto: boolean, findings: Array<{file: string, line: string}>, summary: string}}
 */
export function checkConflictMarkers(diff) {
  const findings = [];
  for (const { path, added } of readDiff(diff)) {
    for (const { text } of added) if (MARKER.test(text) || STAND_IN.test(text)) findings.push({ file: path || '(unknown file)', line: text.slice(0, 39), standIn: !MARKER.test(text) });
  }
  if (!findings.length) return { veto: false, findings, summary: 'no conflict markers' };
  const files = [...new Set(findings.map((f) => f.file))];
  return {
    veto: true,
    findings,
    summary: `${findings.every((f) => f.standIn) ? 'a name that stands for something hidden was left in the code' : 'unresolved conflict markers'} in ${files.length} file(s): ${files.slice(0, 3).join(', ')}`,
  };
}
