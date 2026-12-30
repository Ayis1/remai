// The only way out for pages RemAI opens itself. Every connection of the hidden
// browser comes through here. A name is looked up once, and only a public
// address is connected to, so no page can reach this PC or the home network,
// whatever name it uses for it.
const dns = require('dns/promises');
const http = require('http');
const net = require('net');

const block = new net.BlockList();
for (const [a, n] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3]
])
  block.addSubnet(a, n, 'ipv4');
const global = new net.BlockList();
global.addSubnet('2000::', 3, 'ipv6');
for (const [a, n] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20]
])
  block.addSubnet(a, n, 'ipv6');
const open = ip => (net.isIPv4(ip) ? !block.check(ip, 'ipv4') : net.isIPv6(ip) && global.check(ip, 'ipv6') && !block.check(ip, 'ipv6'));

// `also`: "host:port" that is let through as well, for the tests.
async function place(host, port, also) {
  host = host.replace(/^\[|\]$/g, '');
  if (also && also === `${host}:${port}`) return host;
  if (![80, 443].includes(port)) throw new Error('Only the usual ports of web pages are opened.');
  const all = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!all.length || !all.every(a => open(a.address))) throw new Error('Addresses on this PC or the home network are not opened.');
  return (all.find(a => net.isIPv4(a.address)) || all[0]).address;
}

// Starts the filter. Resolves to { port, close }.
function filter(also = '') {
  const server = http.createServer(async (req, res) => {
    const no = code => {
      if (!res.headersSent) res.writeHead(code);
      res.end();
    };
    try {
      const u = new URL(req.url),
        port = +u.port || 80;
      if (u.protocol !== 'http:') return no(400);
      const host = await place(u.hostname, port, also),
        { 'proxy-connection': _, 'proxy-authorization': __, ...headers } = req.headers;
      const out = http.request(
        { host, port, method: req.method, path: u.pathname + u.search, headers: { ...headers, host: u.host }, timeout: 20000 },
        r => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        }
      );
      out.on('error', () => no(502));
      out.on('timeout', () => out.destroy());
      res.on('close', () => out.destroy());
      req.pipe(out);
    } catch {
      no(403);
    }
  });
  server.on('connect', async (req, socket, head) => {
    socket.on('error', () => {});
    try {
      const u = new URL('http://' + req.url),
        port = +(/:(\d+)$/.exec(req.url)?.[1] || 443),
        out = net.connect(port, await place(u.hostname, port, also));
      out.setTimeout(30000, () => out.destroy());
      out.on('error', () => socket.destroy());
      socket.on('close', () => out.destroy());
      out.on('close', () => socket.destroy());
      out.on('connect', () => {
        socket.write('HTTP/1.1 200 OK\r\n\r\n');
        if (head.length) out.write(head);
        out.pipe(socket);
        socket.pipe(out);
      });
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });
  return new Promise((ok, no) => {
    server.once('error', no);
    server.listen(0, '127.0.0.1', () =>
      ok({
        port: server.address().port,
        close: () => {
          server.close();
          server.closeAllConnections();
        }
      })
    );
  });
}
module.exports = { filter, place, open };
