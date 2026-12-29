import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import os from 'node:os';
import { SHUTDOWN_EXIT_CODE } from '../src/core/shutdownCode.js';

/**
 * L'arresto completo dipende da una cosa sola: che il supervisore sappia distinguere "il server è
 * morto" da "gli è stato chiesto di morire". Se sbaglia, il pulsante non spegne niente — il server
 * torna su dopo due secondi e l'operatore non capisce perché.
 *
 * Questi test guidano il VERO supervisore con un finto server, invece di riscrivere la sua logica
 * nel test: una copia della regola nel test dimostra solo che la copia funziona, ed è la copia che
 * poi resta indietro.
 */

const ROOT = path.resolve(import.meta.dirname, '..');

/** Avvia il supervisore con un server finto che esce col codice richiesto, e riferisce cosa accade. */
async function runSupervisorWith(exitCode, until) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-shutdown-'));
  const fake = path.join(dir, 'fakeServer.mjs');
  // Ogni avvio lascia una riga: contarle dice quante volte il supervisore ha rilanciato.
  fs.writeFileSync(fake, [
    'import fs from "node:fs";',
    `fs.appendFileSync(${JSON.stringify(path.join(dir, 'starts.log'))}, "x");`,
    `process.exit(${exitCode});`,
  ].join('\n'));

  // Il supervisore VERO, puntato al server finto. Nessuna copia: una copia riscritta proverebbe
  // la copia, e la regola che ci interessa vive nell'originale.
  const child = spawn(process.execPath, [path.join(ROOT, 'supervisor.mjs')], {
    cwd: ROOT,
    stdio: 'ignore',
    env: { ...process.env, ISL_SERVER_ENTRY: fake, ISL_POSTGRES: '' },
  });
  let exited = null;
  child.on('exit', (code) => { exited = code; });
  const now = () => ({ starts: fs.existsSync(path.join(dir, 'starts.log')) ? fs.readFileSync(path.join(dir, 'starts.log'), 'utf8').length : 0, supervisorExit: exited });

  // Si aspetta il fatto, non un tempo fisso: su una macchina carica un riavvio puo' richiedere parecchi secondi.
  for (let i = 0; i < 300 && !until(now()); i++) await sleep(100);
  if (exited !== null) await sleep(2500); // piu' della pausa prima di un riavvio: se doveva esserci, c'e' stato
  const seen = now();
  if (exited === null) { child.kill(); await new Promise((r) => { child.once('exit', r); }); }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  return seen;
}

test('il codice di arresto ferma anche il supervisore', async () => {
  const r = await runSupervisorWith(SHUTDOWN_EXIT_CODE, (r) => r.supervisorExit !== null);
  assert.equal(r.starts, 1, 'il server non doveva essere rilanciato');
  assert.equal(r.supervisorExit, 0, 'il supervisore doveva uscire, e uscire pulito');
});

test('un crash normale viene ancora rilanciato', async () => {
  // La rete di sicurezza deve restare: se questo test passa insieme al precedente, il supervisore
  // sta davvero distinguendo i due casi invece di aver smesso di riavviare.
  const r = await runSupervisorWith(1, (r) => r.starts > 1);
  assert.ok(r.starts > 1, `atteso almeno un riavvio, avviato ${r.starts} volta/e`);
  assert.equal(r.supervisorExit, null, 'il supervisore doveva restare vivo per riprovare');
});

test('chi ferma il supervisore ferma anche il server, che ha il tempo di finire', { skip: process.platform === 'win32' && 'su Windows nessuno manda SIGTERM' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-shutdown-'));
  const said = path.join(dir, 'said.log');
  const fake = path.join(dir, 'fakeServer.mjs');
  fs.writeFileSync(fake, `import fs from 'node:fs';
    process.on('SIGTERM', () => setTimeout(() => { fs.appendFileSync(${JSON.stringify(said)}, 'finished'); process.exit(0); }, 700));
    fs.writeFileSync(${JSON.stringify(said)}, 'up '); setInterval(() => {}, 1000);`);
  const child = spawn(process.execPath, [path.join(ROOT, 'supervisor.mjs')], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, ISL_SERVER_ENTRY: fake, ISL_POSTGRES: '' } });
  const ended = new Promise((r) => { child.once('exit', r); });
  for (let i = 0; i < 300 && !fs.existsSync(said); i++) await sleep(100);
  await sleep(100);
  child.kill('SIGTERM');
  assert.equal(await ended, 0);
  assert.equal(fs.readFileSync(said, 'utf8'), 'up finished', 'fermato mentre stava finendo, o riavviato');
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * Preme Ctrl+C nella finestra di un altro programma. Node non lo sa fare, Windows si': ci si attacca alla sua console e
 * si manda il segnale a chi la usa. All'inizio si toglie l'ordine di ignorarlo, che si eredita da chi lancia le prove.
 */
const CTRL_C = `
$k = Add-Type -PassThru -Name K -Namespace Isl -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern bool FreeConsole();
[DllImport("kernel32.dll")] public static extern bool AttachConsole(uint id);
[DllImport("kernel32.dll")] public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool ignore);
[DllImport("kernel32.dll")] public static extern bool GenerateConsoleCtrlEvent(uint what, uint group);
'@
[void]$k::SetConsoleCtrlHandler([IntPtr]::Zero, $false)
$p = Start-Process -FilePath $env:NODE_IS -ArgumentList 'supervisor.mjs' -WorkingDirectory $env:ROOT_IS -WindowStyle Hidden -PassThru
[void]$p.Handle
for ($i = 0; $i -lt 300 -and -not (Test-Path $env:SAID); $i++) { Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds 300
[void]$k::FreeConsole(); [void]$k::AttachConsole($p.Id); [void]$k::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
Start-Sleep -Milliseconds 200
[void]$k::GenerateConsoleCtrlEvent(0, 0)
if (-not $p.WaitForExit(20000)) { $p.Kill(); exit 70 }
exit $p.ExitCode`;

test('su Windows Ctrl+C ferma tutti e due, e il server ha il tempo di finire', { skip: process.platform !== 'win32' && 'solo Windows' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-shutdown-'));
  const said = path.join(dir, 'said.log');
  const fake = path.join(dir, 'fakeServer.mjs');
  fs.writeFileSync(fake, `import fs from 'node:fs';
    process.on('SIGINT', () => setTimeout(() => { fs.appendFileSync(${JSON.stringify(said)}, 'finished'); process.exit(0); }, 700));
    fs.writeFileSync(${JSON.stringify(said)}, 'up '); setInterval(() => {}, 1000);`);
  const press = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(CTRL_C, 'utf16le').toString('base64')], {
    stdio: 'ignore', windowsHide: true, env: { ...process.env, ISL_SERVER_ENTRY: fake, ISL_POSTGRES: '', NODE_IS: process.execPath, ROOT_IS: ROOT, SAID: said },
  });
  const code = await new Promise((r) => { press.once('exit', r); });
  assert.equal(fs.readFileSync(said, 'utf8'), 'up finished', 'chiuso mentre stava finendo, o riavviato');
  assert.equal(code, 0);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('il codice concordato non collide con quelli che Node produce da solo', () => {
  // 0 successo, 1 eccezione, 7/8/9/12/13 errori interni, 128+N i segnali.
  assert.ok(![0, 1, 7, 8, 9, 12, 13].includes(SHUTDOWN_EXIT_CODE));
  assert.ok(SHUTDOWN_EXIT_CODE < 128);
});
