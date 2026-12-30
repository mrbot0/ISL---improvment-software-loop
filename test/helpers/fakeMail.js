import net from 'node:net';
import tls from 'node:tls';

/** A mail server on this machine. It keeps what it is told, and offers what the test says. */
export async function startFakeMail({ offers = [], cert = null, refuse = null } = {}) {
  const got = { lines: [], messages: [], encrypted: false };
  const serve = (socket, secure) => {
    let pending = '';
    let body = null;
    const say = (s) => socket.write(`${s}\r\n`);
    socket.on('error', () => {});
    socket.on('data', (d) => {
      pending += d.toString('utf8');
      for (let i = pending.indexOf('\r\n'); i >= 0; i = pending.indexOf('\r\n')) {
        const line = pending.slice(0, i);
        pending = pending.slice(i + 2);
        if (body) { if (line === '.') { got.messages.push(body.join('\n')); body = null; say('250 taken'); } else body.push(line.replace(/^\./, '')); continue; }
        got.lines.push(line);
        if (refuse?.test(line)) say('550 not here');
        else if (/^EHLO/.test(line)) { const list = ['fake', ...offers, ...(cert && !secure ? ['STARTTLS'] : [])]; list.forEach((o, n) => say(`250${n === list.length - 1 ? ' ' : '-'}${o}`)); }
        else if (line === 'STARTTLS') { say('220 go on'); socket.removeAllListeners('data'); const s = new tls.TLSSocket(socket, { isServer: true, ...cert }); got.encrypted = true; serve(s, true); return; }
        else if (/^AUTH/.test(line)) say('235 welcome');
        else if (line === 'DATA') { body = []; say('354 tell me'); }
        else if (line === 'QUIT') { say('221 bye'); socket.end(); }
        else say('250 ok');
      }
    });
  };
  const server = net.createServer((s) => { serve(s, false); s.write('220 fake\r\n'); });
  await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
  return { ...got, got, port: server.address().port, close: () => server.close() };
}
/** The text of a message, as a person reads it. */
export const textOf = (message) => Buffer.from(message.split('\n\n').slice(1).join('\n\n'), 'base64').toString('utf8').replace(/\r\n/g, '\n');
