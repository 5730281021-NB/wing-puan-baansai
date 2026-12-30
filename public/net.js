// Gives the game the same small interface it uses inside Claude, over a plain WebSocket.
(() => {
  const key = location.pathname === '/host' ? new URLSearchParams(location.search).get('key') || '' : '';
  const L = {}, P = new Map(), C = [];
  let ws, pres = null, snap = [], open = false, wait = 500;
  const tell = () => C.forEach(f => f(open));
  const sendPres = () => { if (open && pres && !key) ws.send(JSON.stringify({ t: 'p', d: pres })); };
  function dial() {
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws' + (key ? '?key=' + encodeURIComponent(key) : ''));
    ws.onopen = () => { open = true; wait = 500; P.clear(); snap = []; sendPres(); tell(); };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'e') (L[m.topic] || []).forEach(f => f({ topic: m.topic, data: m.data, sameTab: false }));
      else { if (m.t === 'p') for (const [id, d] of m.l) P.set(id, { peer: id, presence: d, updatedAt: Date.now() }); else if (m.t === 'x') P.delete(m.id); snap = [...P.values()]; }
    };
    ws.onclose = () => { open = false; tell(); setTimeout(dial, wait + Math.random() * 500); wait = Math.min(wait * 1.6, 5000); };
  }
  dial();
  const room = {
    emit: async (topic, data) => { if (open) ws.send(JSON.stringify({ t: 'e', topic, data })); },
    on: (t, f) => { (L[t] ??= []).push(f); return () => {}; },
    presence: async p => { pres = { ...pres, ...p }; sendPres(); },
    peers: () => snap, onPeers: () => () => {}, connected: () => open,
    onConnection: f => { C.push(f); setTimeout(() => f(open)); return () => {}; },
    join: async () => { throw new Error('one room'); }
  };
  window.claude = { use: async n => n === 'room' ? room : n === 'user' ? { canEdit: async () => !!key } : null };
  // The big screen may be a phone or tablet: keep its display on, since the race stops if it sleeps
  if (key && navigator.wakeLock) {
    let lock = null;
    const hold = () => { if (document.visibilityState === 'visible' && (!lock || lock.released)) navigator.wakeLock.request('screen').then(l => { lock = l; }, () => {}); };
    addEventListener('pointerdown', hold); document.addEventListener('visibilitychange', hold); hold();
  }
  // QR for this address
  if (key) addEventListener('DOMContentLoaded', async () => {
    const { url } = await (await fetch('/info')).json();
    const q = qrcode(0, 'M'); q.addData(url); q.make();
    document.getElementById('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
    document.getElementById('addr').textContent = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  });
})();
