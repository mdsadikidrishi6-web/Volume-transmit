// PureCast Audio - signaling + static file server (only dependency: ws)
// Audio itself flows peer-to-peer over WebRTC; this server only relays SDP/ICE.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(n.address);
  return out;
}

function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ips: lanIPs(), port: PORT }));
  }
  const rel = u.pathname === '/' ? '/index.html' : u.pathname;
  const file = path.join(PUB, path.normalize(rel));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const useTLS = fs.existsSync(path.join(__dirname, 'cert.pem')) && fs.existsSync(path.join(__dirname, 'key.pem'));
const server = useTLS
  ? https.createServer({ cert: fs.readFileSync(path.join(__dirname, 'cert.pem')), key: fs.readFileSync(path.join(__dirname, 'key.pem')) }, handler)
  : http.createServer(handler);

// ---- signaling ----
const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map(); // code -> { sender: ws|null, peers: Map(id -> ws) }
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const newCode = () => { let c; do { c = Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join(''); } while (rooms.has(c)); return c; };
const newId = () => Math.random().toString(36).slice(2, 10);
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }

    if (m.t === 'create') {                       // sender opens (or reclaims) a room
      let code = (m.code || '').toUpperCase();
      let room = rooms.get(code);
      if (!room || room.sender) { code = room && room.sender ? newCode() : (code || newCode()); room = null; }
      if (!room) { room = { sender: null, peers: new Map() }; rooms.set(code, room); }
      room.sender = ws; ws.role = 'sender'; ws.code = code;
      send(ws, { t: 'created', code });
      for (const id of room.peers.keys()) send(ws, { t: 'peer', id });  // receivers already waiting
      for (const p of room.peers.values()) send(p, { t: 'sender-back' });
    }

    else if (m.t === 'join') {                    // receiver joins by code
      const code = (m.code || '').toUpperCase();
      const room = rooms.get(code);
      if (!room) return send(ws, { t: 'error', msg: 'Room not found. Check the code.' });
      if (ws.id && ws.code === code) { room.peers.delete(ws.id); }          // re-join on same socket
      ws.role = 'receiver'; ws.code = code; ws.id = ws.id || newId();
      room.peers.set(ws.id, ws);
      send(ws, { t: 'joined', id: ws.id, senderOnline: !!room.sender });
      if (room.sender) send(room.sender, { t: 'peer', id: ws.id });
    }

    else if (m.t === 'signal') {                  // relay SDP / ICE
      const room = rooms.get(ws.code); if (!room) return;
      if (ws.role === 'sender') send(room.peers.get(m.to), { t: 'signal', data: m.data });
      else if (ws.role === 'receiver') send(room.sender, { t: 'signal', from: ws.id, data: m.data });
    }
  });

  ws.on('close', () => {
    const room = rooms.get(ws.code); if (!room) return;
    if (ws.role === 'sender' && room.sender === ws) {
      room.sender = null;
      for (const p of room.peers.values()) send(p, { t: 'sender-left' });
      setTimeout(() => { const r = rooms.get(ws.code); if (r && !r.sender && r.peers.size === 0) rooms.delete(ws.code); }, 60000);
    } else if (ws.role === 'receiver') {
      if (room.peers.get(ws.id) === ws) room.peers.delete(ws.id);
      send(room.sender, { t: 'peer-left', id: ws.id });
      if (!room.sender && room.peers.size === 0) rooms.delete(ws.code);
    }
  });
});

setInterval(() => wss.clients.forEach((ws) => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 20000);

server.listen(PORT, '0.0.0.0', () => {
  const proto = useTLS ? 'https' : 'http';
  console.log('\n  PureCast Audio is running\n');
  console.log(`  Sender (Chromebook):  ${proto}://localhost:${PORT}`);
  lanIPs().forEach((ip) => console.log(`  Phone can reach:      ${proto}://${ip}:${PORT}`));
  console.log('');
});
