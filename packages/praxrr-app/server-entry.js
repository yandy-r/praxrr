// Praxrr server entry for the @sveltejs/adapter-node build.
//
// The build copies this file next to the adapter output (dist/build/server-entry.js) and
// `deno compile` uses it as the binary's entry point. It only sets Praxrr's defaults for
// adapter-node's documented environment variables, then starts adapter-node's own server
// (./index.js) unchanged. Any variable an operator sets explicitly still wins, except the two
// client-address overrides below.
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { format, stripVTControlCharacters } from 'node:util';

const env = process.env;

// Praxrr derives client addresses and forwarded headers itself (TRUSTED_PROXY, see
// src/lib/server/utils/auth/network.ts), so event.getClientAddress() must always be the socket
// peer. adapter-node would otherwise trust these headers from any client.
for (const name of ['ADDRESS_HEADER', 'XFF_DEPTH']) {
  if (name in env) {
    console.warn(`[praxrr] Ignoring ${name}: configure TRUSTED_PROXY instead.`);
    delete env[name];
  }
}

// adapter-node trusts these from any client; TRUSTED_PROXY is the supported way to honour a proxy.
for (const name of ['PROTOCOL_HEADER', 'HOST_HEADER', 'PORT_HEADER']) {
  if (env[name]) {
    console.warn(`[praxrr] ${name} is set: adapter-node trusts it from every client.`);
  }
}

// Same listen port as the Docker image and the app's own config default.
env.PORT ??= '6868';
// adapter-node defaults to 512K; backup restore accepts archives up to 1 GiB.
env.BODY_SIZE_LIMIT ??= '1100M';
// adapter-node waits up to 30s for open requests (live-event streams never finish), which
// outlasts `docker stop`'s 10s grace period.
env.SHUTDOWN_TIMEOUT ??= '5';

// Without ORIGIN or PROTOCOL_HEADER, adapter-node assumes every request is https. Praxrr serves
// plain http directly and resolves proxied schemes itself, so report the socket's real protocol
// through a private header that is overwritten on every request (clients cannot spoof it).
const SOCKET_PROTOCOL_HEADER = 'x-praxrr-socket-protocol';
const useSocketProtocol = !env.ORIGIN && !env.PROTOCOL_HEADER;
if (useSocketProtocol) {
  env.PROTOCOL_HEADER = SOCKET_PROTOCOL_HEADER;
}

// With LOG_FORMAT=json every stdout line must be JSON. The app logger already writes JSON; this wraps
// what dependencies print as plain text (adapter-node's "Listening on ...", the SQLite driver's
// first-run download). Same fields as src/lib/server/utils/logger/consoleFormat.ts.
if (env.LOG_FORMAT?.trim().toLowerCase() === 'json') {
  const write = console.log;
  const writeJson = (...args) => {
    if (args.length === 1 && typeof args[0] === 'string' && args[0].startsWith('{"timestamp":')) {
      return write(args[0]);
    }
    const message = stripVTControlCharacters(format(...args)).trim();
    if (!message) return;
    const timestamp = new Date().toISOString();
    write(JSON.stringify({ timestamp, level: 'INFO', message, source: 'Console', requestId: null }));
  };
  // The console methods that write to stdout; warn and error go to stderr.
  console.log = console.info = console.debug = writeJson;
}

const { server } = await import('./index.js');

// Set X-Request-Id on the socket response so replies built outside the app's hooks (redirects, 304s,
// static files) carry it too. The hook reads the same ID from the request header. Keep the pattern in
// sync with src/lib/server/utils/logger/requestContext.ts.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
server.prependListener('request', (req, res) => {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  req.headers['x-request-id'] = requestId;
  res.setHeader('X-Request-Id', requestId);
});

if (useSocketProtocol) {
  server.prependListener('request', (req) => {
    req.headers[SOCKET_PROTOCOL_HEADER] = req.socket.encrypted ? 'https' : 'http';
  });
}

// adapter-node stops accepting requests on SIGTERM/SIGINT and emits this once the server has
// closed; background jobs keep timers alive, so exit explicitly.
process.on('sveltekit:shutdown', () => process.exit(0));
