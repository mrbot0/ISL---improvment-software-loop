/**
 * Loaded by Node before the application of a project: whatever address its code asks to listen on, it listens on this
 * computer only. Many programs listen for the whole network without thinking of it, and a preview lasts for hours.
 */
const net = require('node:net');

const { listen } = net.Server.prototype;
const isPort = (v) => v == null || typeof v === 'number' || (typeof v === 'string' && /^\s*\d+\s*$/.test(v));

net.Server.prototype.listen = function listenHere(...args) {
  const [first] = args;
  const then = args.find((a) => typeof a === 'function');
  let wanted = null;
  if (first && typeof first === 'object') {
    // A pipe, a file or a socket that is open already is not an address of the network.
    if (first.path == null && first.fd == null && !first._handle && typeof first.on !== 'function') wanted = first;
  } else if (typeof first === 'function' || isPort(first)) {
    wanted = { port: Number(typeof first === 'function' ? 0 : first ?? 0), backlog: args.slice(1).find((a) => typeof a === 'number') };
  }
  if (!wanted) return listen.apply(this, args);
  return listen.call(this, { ...wanted, host: '127.0.0.1' }, ...(then ? [then] : []));
};
