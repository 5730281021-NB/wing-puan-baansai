// Relay for the race. The big screen (/host?key=...) is the referee; this server only passes messages:
//   phone -> big screen: what the player pressed    big screen -> everyone: state of the race
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const KEY = process.env.HOST_KEY || crypto.randomBytes(4).toString('hex');
const MAX = 400;
const PUB = path.join(__dirname, 'public');
const FILES = { '/': 'index.html', '/host': 'index.html', '/net.js': 'net.js', '/qrcode.js': 'qrcode.js' };

const lan = () => Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address;
const okKey = k => { const a = Buffer.from(String(k || '')), b = Buffer.from(KEY); return a.length === b.length && crypto.timingSafeEqual(a, b); };

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/healthz') return res.end('ok');
  if (u.pathname === '/info') { // address for the QR code
    const h = req.headers.host || '', local = /^(localhost|127\.)/.test(h);
    const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
    const url = process.env.PUBLIC_URL || (local && lan() ? `http://${lan()}:${PORT}` : `${proto}://${h}`);
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ url: url.replace(/\/$/, '') + '/' }));
  }
  if (u.pathname === '/host' && !okKey(u.searchParams.get('key'))) {
    res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' });
    return res.end('<meta charset=utf-8><meta name=viewport content="width=device-width"><body style="font:20px sans-serif;padding:40px;background:#cf4527;color:#fff"><h1>จอกรรมการ</h1><form><input name=key placeholder="HOST_KEY" style="font:inherit;padding:10px"> <button style="font:inherit;padding:10px 20px">เปิดจอ</button></form>');
  }
  const f = FILES[u.pathname];
  if (!f) { res.writeHead(302, { location: '/' }); return res.end(); }
  res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  fs.createReadStream(path.join(PUB, f)).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
const players = new Map(), hosts = new Set();   // players: ws -> {id, pres}
let seq = 0;
const send = (ws, s) => { if (ws.readyState === 1 && ws.bufferedAmount < 262144) ws.send(s); };
const toHosts = o => { if (hosts.size) { const s = JSON.stringify(o); for (const h of hosts) send(h, s); } };

wss.on('connection', (ws, req) => {
  const host = okKey(new URL(req.url, 'http://x').searchParams.get('key'));
  if (!host && players.size >= MAX) return ws.close(1013, 'full');
  const me = { id: 'p' + (++seq), pres: null, dirty: false, n: 0 };
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  if (host) {
    hosts.add(ws);
    const l = []; for (const p of players.values()) if (p.pres) l.push([p.id, p.pres]);
    for (let i = 0; i < l.length; i += 100) send(ws, JSON.stringify({ t: 'p', l: l.slice(i, i + 100) }));
  } else players.set(ws, me);
  ws.on('message', raw => {
    if (!host && ++me.n > 30) return;              // at most 30 messages a second from one phone
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (host && m.t === 'e') {                     // only the big screen may announce the race
      const s = JSON.stringify({ t: 'e', topic: String(m.topic), data: m.data });
      for (const c of wss.clients) if (c !== ws) send(c, s);
    } else if (!host && m.t === 'p' && raw.length < 600 && m.d && typeof m.d === 'object') { me.pres = m.d; me.dirty = true; }
  });
  ws.on('close', () => { hosts.delete(ws); if (players.delete(ws) && me.pres) toHosts({ t: 'x', id: me.id }); });
});
setInterval(() => {                                // phones' presses reach the big screen in batches
  const l = []; for (const p of players.values()) if (p.dirty) { p.dirty = false; l.push([p.id, p.pres]); }
  for (let i = 0; i < l.length; i += 100) toHosts({ t: 'p', l: l.slice(i, i + 100) });
}, 60);
setInterval(() => { for (const p of players.values()) p.n = 0; }, 1000);
setInterval(() => { for (const c of wss.clients) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 15000);

server.listen(PORT, () => {
  const b = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
  console.log(`\nจอใหญ่ (กรรมการ):  ${b.replace(/\/$/, '')}/host?key=${encodeURIComponent(KEY)}\nผู้เล่น:             สแกน QR บนจอใหญ่\n`);
});
