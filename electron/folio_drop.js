const dgram = require('dgram');
const http = require('http');
const os = require('os');
const crypto = require('crypto');

const DISCOVERY_PORT = 53318;
const DEFAULT_HTTP_PORT = 53319;
const MULTICAST_GROUP = '224.0.0.167';

function isVirtualAdapter(name) {
  const lower = String(name || '').toLowerCase();
  return (
    lower.includes('vethernet') ||
    lower.includes('vmware') ||
    lower.includes('virtualbox') ||
    lower.includes('wsl') ||
    lower.includes('hyper-v') ||
    lower.includes('loopback') ||
    lower.includes('docker')
  );
}

function getLocalIpv4Entries() {
  const nets = os.networkInterfaces();
  const entries = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!Array.isArray(addrs)) continue;
    const virtual = isVirtualAdapter(name);
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue;
      entries.push({
        name,
        virtual,
        address: addr.address,
        netmask: addr.netmask || '255.255.255.0',
      });
    }
  }
  entries.sort((a, b) => Number(a.virtual) - Number(b.virtual));
  return entries;
}

function computeBroadcast(ip, netmask) {
  try {
    const ipParts = ip.split('.').map(Number);
    const maskParts = netmask.split('.').map(Number);
    if (ipParts.length !== 4 || maskParts.length !== 4) return null;
    const bcast = ipParts.map((octet, idx) => (octet | (~maskParts[idx] & 255)) & 255);
    return bcast.join('.');
  } catch (_) {
    return null;
  }
}

function resolvePrimaryIpv4() {
  const entries = getLocalIpv4Entries();
  for (const e of entries) {
    if (
      !e.virtual &&
      (e.address.startsWith('192.168.') ||
        e.address.startsWith('10.') ||
        e.address.startsWith('172.'))
    ) {
      return e.address;
    }
  }
  return entries[0]?.address || '127.0.0.1';
}

function createFolioDropController(getMainWindow) {
  let identity = null;
  let httpServer = null;
  let udpSocket = null;
  let announceTimer = null;
  let pruneTimer = null;
  let mailboxPollTimer = null;
  let subnetScanTimer = null;
  let localIp = resolvePrimaryIpv4();
  let running = false;
  let scanningSubnet = false;
  let pollingMailbox = false;

  const peers = new Map();
  const peerMissCount = new Map();
  const pendingOffers = new Map();
  const approvedUploads = new Map();
  const outgoingMailbox = new Map();
  const mailboxOfferSources = new Map();
  const seenMailboxOffers = new Set();

  function sendToRenderer(channel, ...args) {
    const win = getMainWindow();
    if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
      win.webContents.send(channel, ...args);
    }
  }

  function emitPeers() {
    const list = Array.from(peers.values()).sort((a, b) =>
      String(a.deviceName || '').localeCompare(String(b.deviceName || '')),
    );
    sendToRenderer('folioDrop:peers', JSON.stringify(list));
  }

  function getMyPort() {
    const addr = httpServer && httpServer.address();
    return addr && typeof addr === 'object' ? addr.port : DEFAULT_HTTP_PORT;
  }

  function sendAnnouncement(probe = false) {
    if (!udpSocket || !identity || !httpServer) return;
    const port = getMyPort();
    const payload = Buffer.from(
      JSON.stringify({
        app: 'folio_drop',
        v: 1,
        type: probe ? 'probe' : 'announce',
        id: identity.deviceId,
        userName: identity.userName,
        deviceName: identity.deviceName,
        deviceType: identity.deviceType || 'laptop',
        port,
      }),
    );

    const entries = getLocalIpv4Entries();
    const broadcastTargets = new Set(['255.255.255.255']);
    for (const e of entries) {
      const bcast = computeBroadcast(e.address, e.netmask);
      if (bcast) broadcastTargets.add(bcast);
      if (!e.virtual) {
        try {
          udpSocket.setMulticastInterface(e.address);
          udpSocket.send(payload, 0, payload.length, DISCOVERY_PORT, MULTICAST_GROUP);
        } catch (_) {}
      }
    }

    for (const target of broadcastTargets) {
      try {
        udpSocket.send(payload, 0, payload.length, DISCOVERY_PORT, target);
      } catch (_) {}
    }
  }

  function handleDatagram(msg, rinfo) {
    if (!identity) return;
    try {
      const decoded = JSON.parse(msg.toString('utf8'));
      if (!decoded || decoded.app !== 'folio_drop') return;
      const peerId = String(decoded.id || '').trim();
      if (!peerId || peerId === identity.deviceId) return;
      if (decoded.type === 'bye') {
        if (peers.delete(peerId)) {
          peerMissCount.delete(peerId);
          emitPeers();
        }
        return;
      }
      const host = String(rinfo.address || '').replace(/^::ffff:/, '');
      const port = Number(decoded.port) || DEFAULT_HTTP_PORT;
      if (!host || port <= 0) return;

      peerMissCount.set(peerId, 0);
      peers.set(peerId, {
        id: peerId,
        userName: String(decoded.userName || 'Folio User'),
        deviceName: String(decoded.deviceName || 'Device'),
        deviceType: String(decoded.deviceType || 'laptop'),
        host,
        port,
        lastSeen: Date.now(),
      });
      emitPeers();

      if (decoded.type === 'probe' && udpSocket) {
        const reply = Buffer.from(
          JSON.stringify({
            app: 'folio_drop',
            v: 1,
            type: 'announce',
            id: identity.deviceId,
            userName: identity.userName,
            deviceName: identity.deviceName,
            deviceType: identity.deviceType || 'laptop',
            port: getMyPort(),
          }),
        );
        try {
          udpSocket.send(reply, 0, reply.length, DISCOVERY_PORT, host);
        } catch (_) {}
      }
    } catch (_) {}
  }

  function quickProbeInfo(host, port, timeoutMs = 450) {
    if (!identity) return Promise.resolve(null);
    const myPort = getMyPort();
    const qs = new URLSearchParams({
      fromId: identity.deviceId,
      fromUser: identity.userName,
      fromDevice: identity.deviceName,
      fromType: identity.deviceType || 'laptop',
      fromPort: String(myPort),
    }).toString();

    return new Promise((resolve) => {
      const req = http.request(
        {
          hostname: host,
          port,
          path: `/api/drop/info?${qs}`,
          method: 'GET',
          timeout: timeoutMs,
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            resolve(null);
            return;
          }
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            try {
              const decoded = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              if (!decoded || decoded.app !== 'folio_drop') {
                resolve(null);
                return;
              }
              const peerId = String(decoded.id || '').trim();
              if (!peerId || peerId === identity.deviceId) {
                resolve(null);
                return;
              }
              const peer = {
                id: peerId,
                userName: String(decoded.userName || 'Folio User'),
                deviceName: String(decoded.deviceName || 'Device'),
                deviceType: String(decoded.deviceType || 'laptop'),
                host,
                port,
                lastSeen: Date.now(),
              };
              peerMissCount.set(peer.id, 0);
              peers.set(peer.id, peer);
              emitPeers();
              resolve(peer);
            } catch (_) {
              resolve(null);
            }
          });
        },
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
      req.end();
    });
  }

  async function scanLocalSubnet() {
    if (scanningSubnet || !running || !identity) return;
    scanningSubnet = true;
    try {
      const entries = getLocalIpv4Entries().filter((e) => !e.virtual);
      const localIps = new Set(entries.map((e) => e.address));
      const prefixes = new Set();
      for (const e of entries) {
        const parts = e.address.split('.');
        if (parts.length === 4) {
          prefixes.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
        }
      }

      const candidates = [];
      for (const prefix of Array.from(prefixes).slice(0, 3)) {
        for (let i = 1; i <= 254; i++) {
          const ip = `${prefix}.${i}`;
          if (!localIps.has(ip)) candidates.push(ip);
        }
      }

      const batchSize = 48;
      for (let i = 0; i < candidates.length; i += batchSize) {
        if (!running) break;
        const batch = candidates.slice(i, i + batchSize);
        await Promise.all(batch.map((ip) => quickProbeInfo(ip, DEFAULT_HTTP_PORT, 700)));
      }
    } finally {
      scanningSubnet = false;
    }
  }

  async function verifyAndPrunePeers() {
    if (!running || peers.size === 0) return;
    const cutoff = Date.now() - 12000;
    let changed = false;
    for (const [id, peer] of Array.from(peers.entries())) {
      if (!running) break;
      if ((peer.lastSeen || 0) >= cutoff) {
        peerMissCount.set(id, 0);
        continue;
      }
      const alive = await quickProbeInfo(peer.host, peer.port, 900);
      if (alive) {
        peerMissCount.set(id, 0);
      } else {
        const misses = (peerMissCount.get(id) || 0) + 1;
        peerMissCount.set(id, misses);
        if (misses >= 3) {
          peers.delete(id);
          peerMissCount.delete(id);
          changed = true;
        }
      }
    }
    if (changed) emitPeers();
  }

  function setCors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(JSON.parse(text || '{}'));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }

  function httpGetJson(host, port, path, timeoutMs = 1200) {
    return new Promise((resolve, reject) => {
      const req = http.request(
        { hostname: host, port, path, method: 'GET', timeout: timeoutMs },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            resolve(null);
            return;
          }
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch (_) {
              resolve(null);
            }
          });
        },
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(null);
      });
      req.on('error', () => resolve(null));
      req.end();
    });
  }

  function httpJsonPost(host, port, path, bodyObj, timeoutMs) {
    return new Promise((resolve, reject) => {
      const payload = Buffer.from(JSON.stringify(bodyObj));
      let connectTimer = null;
      const req = http.request(
        {
          hostname: host,
          port,
          path,
          method: 'POST',
          timeout: timeoutMs,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': payload.length,
          },
        },
        (res) => {
          if (connectTimer) {
            clearTimeout(connectTimer);
            connectTimer = null;
          }
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            try {
              resolve({
                status: res.statusCode,
                body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'),
              });
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on('socket', (sock) => {
        if (sock.connecting) {
          connectTimer = setTimeout(() => {
            req.destroy(new Error('connect_timeout'));
          }, 3000);
          sock.once('connect', () => {
            if (connectTimer) {
              clearTimeout(connectTimer);
              connectTimer = null;
            }
          });
        }
      });
      req.on('timeout', () => {
        req.destroy(new Error('timeout'));
      });
      req.on('error', (err) => {
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
        reject(err);
      });
      req.write(payload);
      req.end();
    });
  }

  async function pollPeerMailboxes() {
    if (pollingMailbox || !running || !identity || peers.size === 0) return;
    pollingMailbox = true;
    try {
      const myId = identity.deviceId;
      for (const peer of Array.from(peers.values())) {
        if (!running) break;
        const data = await httpGetJson(
          peer.host,
          peer.port,
          `/api/drop/mailbox?targetId=${encodeURIComponent(myId)}`,
          1100,
        );
        if (!data || !Array.isArray(data.offers)) continue;
        for (const rawOffer of data.offers) {
          const offerId = String(rawOffer.offerId || '').trim();
          if (!offerId || seenMailboxOffers.has(offerId)) continue;
          seenMailboxOffers.add(offerId);
          const offer = {
            ...rawOffer,
            offerId,
            senderHost: rawOffer.senderHost || peer.host,
          };
          mailboxOfferSources.set(offerId, { peer, offer });

          const win = getMainWindow();
          if (win && !win.isDestroyed() && !win.isFocused()) {
            win.flashFrame(true);
          }
          sendToRenderer('folioDrop:offer', JSON.stringify(offer));
        }
      }
    } finally {
      pollingMailbox = false;
    }
  }

  async function respondAndPullMailboxOffer(sourcePeer, offer, accept) {
    const offerId = offer.offerId;
    try {
      const res = await httpJsonPost(
        sourcePeer.host,
        sourcePeer.port,
        '/api/drop/mailbox-respond',
        { offerId, accepted: Boolean(accept) },
        10000,
      );
      if (!accept || res.status !== 200) return;

      const peerLabel =
        offer.senderName && offer.senderDeviceName && offer.senderName !== offer.senderDeviceName
          ? `${offer.senderName} (${offer.senderDeviceName})`
          : offer.senderDeviceName || offer.senderName;

      await new Promise((resolve) => {
        const req = http.request(
          {
            hostname: sourcePeer.host,
            port: sourcePeer.port,
            path: `/api/drop/mailbox-file?offerId=${encodeURIComponent(offerId)}`,
            method: 'GET',
            timeout: 120000,
          },
          (fileRes) => {
            if (fileRes.statusCode !== 200) {
              fileRes.resume();
              resolve();
              return;
            }
            const chunks = [];
            let receivedBytes = 0;
            const total = Number(offer.fileSizeBytes) || Number(fileRes.headers['content-length']) || 0;

            sendToRenderer(
              'folioDrop:progress',
              JSON.stringify({
                id: offerId,
                fileName: offer.fileName,
                peerLabel,
                bytesTransferred: 0,
                totalBytes: total,
                isOutgoing: false,
                status: 'transferring',
              }),
            );

            fileRes.on('data', (chunk) => {
              chunks.push(chunk);
              receivedBytes += chunk.length;
              sendToRenderer(
                'folioDrop:progress',
                JSON.stringify({
                  id: offerId,
                  fileName: offer.fileName,
                  peerLabel,
                  bytesTransferred: receivedBytes,
                  totalBytes: total,
                  isOutgoing: false,
                  status: 'transferring',
                }),
              );
            });

            fileRes.on('end', () => {
              const buffer = Buffer.concat(chunks);
              sendToRenderer(
                'folioDrop:progress',
                JSON.stringify({
                  id: offerId,
                  fileName: offer.fileName,
                  peerLabel,
                  bytesTransferred: buffer.length,
                  totalBytes: buffer.length,
                  isOutgoing: false,
                  status: 'completed',
                }),
              );
              sendToRenderer(
                'folioDrop:received',
                JSON.stringify({
                  id: offerId,
                  senderId: offer.senderId || sourcePeer.id,
                  senderName: offer.senderName,
                  senderDeviceName: offer.senderDeviceName,
                  senderDeviceType: offer.senderDeviceType,
                  fileName: offer.fileName,
                  mimeType: offer.mimeType || 'application/octet-stream',
                  pageCount: offer.pageCount || 0,
                }),
                new Uint8Array(buffer),
              );
              resolve();
            });
          },
        );
        req.on('timeout', () => {
          req.destroy();
          resolve();
        });
        req.on('error', () => resolve());
        req.end();
      });
    } catch (_) {}
  }

  async function handleHttpRequest(req, res) {
    setCors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;

    if (req.method === 'GET' && pathname === '/api/drop/info') {
      if (!identity || !httpServer) {
        res.writeHead(503);
        res.end();
        return;
      }

      const fromId = String(parsedUrl.searchParams.get('fromId') || '').trim();
      if (fromId && fromId !== identity.deviceId) {
        const remoteIp = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        const fromPort = Number(parsedUrl.searchParams.get('fromPort')) || DEFAULT_HTTP_PORT;
        if (remoteIp && fromPort > 0) {
          peers.set(fromId, {
            id: fromId,
            userName: String(parsedUrl.searchParams.get('fromUser') || 'Folio User').trim(),
            deviceName: String(parsedUrl.searchParams.get('fromDevice') || 'Device').trim(),
            deviceType: String(parsedUrl.searchParams.get('fromType') || 'phone').trim(),
            host: remoteIp,
            port: fromPort,
            lastSeen: Date.now(),
          });
          emitPeers();
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          app: 'folio_drop',
          v: 1,
          id: identity.deviceId,
          userName: identity.userName,
          deviceName: identity.deviceName,
          deviceType: identity.deviceType || 'laptop',
          port: getMyPort(),
        }),
      );
      return;
    }

    if (req.method === 'POST' && pathname === '/api/drop/offer') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (_) {
        res.writeHead(400);
        res.end();
        return;
      }

      const offerId = String(body.offerId || '').trim();
      if (!offerId) {
        res.writeHead(400);
        res.end();
        return;
      }

      const senderHost = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
      const offer = {
        offerId,
        senderId: String(body.senderId || ''),
        senderName: String(body.senderName || 'Folio User'),
        senderDeviceName: String(body.senderDeviceName || 'Nearby Device'),
        senderDeviceType: String(body.senderDeviceType || 'phone'),
        senderHost,
        fileName: String(body.fileName || 'file'),
        fileSizeBytes: Number(body.fileSizeBytes) || 0,
        pageCount: Number(body.pageCount) || 0,
        mimeType: String(body.mimeType || 'application/octet-stream'),
      };

      const win = getMainWindow();
      if (win && !win.isDestroyed() && !win.isFocused()) {
        win.flashFrame(true);
      }

      sendToRenderer('folioDrop:offer', JSON.stringify(offer));

      const accepted = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingOffers.delete(offerId);
          resolve(false);
        }, 45000);

        pendingOffers.set(offerId, {
          resolve: (val) => {
            clearTimeout(timer);
            resolve(Boolean(val));
          },
        });
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (!accepted) {
        res.end(JSON.stringify({ accepted: false, reason: 'rejected' }));
        return;
      }

      const token = crypto.randomBytes(16).toString('hex');
      approvedUploads.set(offerId, {
        offer,
        token,
        expiresAt: Date.now() + 120000,
      });
      res.end(JSON.stringify({ accepted: true, token }));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/drop/upload') {
      const offerId = parsedUrl.searchParams.get('offerId') || '';
      const token = parsedUrl.searchParams.get('token') || '';
      const approved = approvedUploads.get(offerId);

      if (!approved || approved.token !== token || Date.now() > approved.expiresAt) {
        approvedUploads.delete(offerId);
        res.writeHead(403);
        res.end('Invalid or expired transfer token');
        return;
      }
      approvedUploads.delete(offerId);

      const { offer } = approved;
      const peerLabel =
        offer.senderName && offer.senderDeviceName && offer.senderName !== offer.senderDeviceName
          ? `${offer.senderName} (${offer.senderDeviceName})`
          : offer.senderDeviceName || offer.senderName;

      const chunks = [];
      let receivedBytes = 0;

      sendToRenderer(
        'folioDrop:progress',
        JSON.stringify({
          id: offer.offerId,
          fileName: offer.fileName,
          peerLabel,
          bytesTransferred: 0,
          totalBytes: offer.fileSizeBytes,
          isOutgoing: false,
          status: 'transferring',
        }),
      );

      req.on('data', (chunk) => {
        chunks.push(chunk);
        receivedBytes += chunk.length;
        sendToRenderer(
          'folioDrop:progress',
          JSON.stringify({
            id: offer.offerId,
            fileName: offer.fileName,
            peerLabel,
            bytesTransferred: receivedBytes,
            totalBytes: offer.fileSizeBytes,
            isOutgoing: false,
            status: 'transferring',
          }),
        );
      });

      req.on('end', () => {
        const buffer = Buffer.concat(chunks);
        if (offer.fileSizeBytes > 0 && buffer.length !== offer.fileSizeBytes) {
          sendToRenderer(
            'folioDrop:progress',
            JSON.stringify({
              id: offer.offerId,
              fileName: offer.fileName,
              peerLabel,
              bytesTransferred: buffer.length,
              totalBytes: offer.fileSizeBytes,
              isOutgoing: false,
              status: 'failed',
              message: 'Incomplete transfer',
            }),
          );
          res.writeHead(400);
          res.end('Incomplete transfer');
          return;
        }

        sendToRenderer(
          'folioDrop:progress',
          JSON.stringify({
            id: offer.offerId,
            fileName: offer.fileName,
            peerLabel,
            bytesTransferred: buffer.length,
            totalBytes: buffer.length,
            isOutgoing: false,
            status: 'completed',
          }),
        );

        sendToRenderer(
          'folioDrop:received',
          JSON.stringify({
            id: offer.offerId,
            senderId: offer.senderId,
            senderName: offer.senderName,
            senderDeviceName: offer.senderDeviceName,
            senderDeviceType: offer.senderDeviceType,
            fileName: offer.fileName,
            mimeType: offer.mimeType,
            pageCount: offer.pageCount,
          }),
          new Uint8Array(buffer),
        );

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });

      req.on('error', () => {
        res.writeHead(500);
        res.end();
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/drop/mailbox') {
      const targetId = String(parsedUrl.searchParams.get('targetId') || '').trim();
      const now = Date.now();
      for (const [id, item] of outgoingMailbox.entries()) {
        if (now > item.expiresAt) outgoingMailbox.delete(id);
      }
      const matching = [];
      for (const item of outgoingMailbox.values()) {
        if (item.targetPeerId === targetId && !item.dispatched) {
          item.dispatched = true;
          matching.push(item.offer);
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ offers: matching }));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/drop/mailbox-respond') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (_) {
        res.writeHead(400);
        res.end();
        return;
      }
      const offerId = String(body.offerId || '');
      const accepted = body.accepted === true;
      const item = outgoingMailbox.get(offerId);
      if (!item) {
        res.writeHead(404);
        res.end();
        return;
      }
      if (!accepted) {
        outgoingMailbox.delete(offerId);
        item.resolveDecision(false);
      } else {
        item.accepted = true;
        item.resolveDecision(true);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/drop/mailbox-file') {
      const offerId = String(parsedUrl.searchParams.get('offerId') || '');
      const item = outgoingMailbox.get(offerId);
      if (!item || !item.accepted) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': item.buffer.length,
      });
      res.end(item.buffer, () => {
        outgoingMailbox.delete(offerId);
        item.resolveTransfer(true);
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  }

  function startServer() {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        handleHttpRequest(req, res).catch(() => {
          try {
            res.writeHead(500);
            res.end();
          } catch (_) {}
        });
      });

      server.once('error', () => {
        const fallbackServer = http.createServer((req, res) => {
          handleHttpRequest(req, res).catch(() => {
            try {
              res.writeHead(500);
              res.end();
            } catch (_) {}
          });
        });
        fallbackServer.listen(0, '0.0.0.0', () => {
          httpServer = fallbackServer;
          resolve();
        });
      });

      server.listen(DEFAULT_HTTP_PORT, '0.0.0.0', () => {
        httpServer = server;
        resolve();
      });
    });
  }

  function startUdp() {
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      udpSocket = sock;
      sock.on('error', () => {});
      sock.on('message', handleDatagram);
      sock.bind(DISCOVERY_PORT, () => {
        try {
          sock.setBroadcast(true);
          sock.setMulticastTTL(4);
          for (const entry of getLocalIpv4Entries()) {
            try {
              sock.addMembership(MULTICAST_GROUP, entry.address);
            } catch (_) {}
          }
          try {
            sock.addMembership(MULTICAST_GROUP);
          } catch (_) {}
        } catch (_) {}
        sendAnnouncement(true);
      });
      if (announceTimer) clearInterval(announceTimer);
      announceTimer = setInterval(() => sendAnnouncement(false), 2000);
    } catch (_) {}
  }

  async function start(identityJson) {
    identity = JSON.parse(identityJson);
    localIp = resolvePrimaryIpv4();
    if (!running) {
      running = true;
      await startServer();
      startUdp();
      scanLocalSubnet();
      if (pruneTimer) clearInterval(pruneTimer);
      pruneTimer = setInterval(verifyAndPrunePeers, 5000);
      if (mailboxPollTimer) clearInterval(mailboxPollTimer);
      mailboxPollTimer = setInterval(pollPeerMailboxes, 1000);
      if (subnetScanTimer) clearInterval(subnetScanTimer);
      subnetScanTimer = setInterval(scanLocalSubnet, 6000);
    } else {
      sendAnnouncement(true);
      scanLocalSubnet();
    }
    const port = getMyPort();
    return JSON.stringify({
      localAddress: `${localIp}:${port}`,
      port,
    });
  }

  async function stop() {
    running = false;
    if (announceTimer) {
      clearInterval(announceTimer);
      announceTimer = null;
    }
    if (pruneTimer) {
      clearInterval(pruneTimer);
      pruneTimer = null;
    }
    if (mailboxPollTimer) {
      clearInterval(mailboxPollTimer);
      mailboxPollTimer = null;
    }
    if (subnetScanTimer) {
      clearInterval(subnetScanTimer);
      subnetScanTimer = null;
    }
    for (const entry of pendingOffers.values()) {
      entry.resolve(false);
    }
    pendingOffers.clear();
    approvedUploads.clear();
    for (const item of outgoingMailbox.values()) {
      item.resolveDecision(false);
    }
    outgoingMailbox.clear();
    mailboxOfferSources.clear();
    seenMailboxOffers.clear();
    peers.clear();
    peerMissCount.clear();
    if (udpSocket) {
      try {
        if (identity) {
          const byePayload = Buffer.from(
            JSON.stringify({
              app: 'folio_drop',
              v: 1,
              type: 'bye',
              id: identity.deviceId,
            }),
          );
          udpSocket.send(byePayload, 0, byePayload.length, DISCOVERY_PORT, MULTICAST_GROUP);
          udpSocket.send(byePayload, 0, byePayload.length, DISCOVERY_PORT, '255.255.255.255');
        }
      } catch (_) {}
      try {
        udpSocket.close();
      } catch (_) {}
      udpSocket = null;
    }
    if (httpServer) {
      try {
        httpServer.close();
      } catch (_) {}
      httpServer = null;
    }
    emitPeers();
  }

  async function probePeer(host, port) {
    const peer = await quickProbeInfo(host, port, 3000);
    return peer ? JSON.stringify(peer) : null;
  }

  async function sendFile(requestJson, uint8Bytes) {
    const reqObj = JSON.parse(requestJson);
    const peer = reqObj.peer;
    const sender = reqObj.identity;
    const fileName = String(reqObj.fileName || 'file');
    const pageCount = Number(reqObj.pageCount) || 0;
    const mimeType = String(reqObj.mimeType || 'application/octet-stream');
    const buffer = ArrayBuffer.isView(uint8Bytes)
      ? Buffer.from(uint8Bytes.buffer, uint8Bytes.byteOffset, uint8Bytes.byteLength)
      : Buffer.from(uint8Bytes);
    const offerId = crypto.randomBytes(16).toString('hex');
    const peerLabel =
      peer.userName && peer.deviceName && peer.userName !== peer.deviceName
        ? `${peer.userName} · ${peer.deviceName}`
        : peer.deviceName || peer.userName || peer.host;

    const emitProgress = (status, transferred = 0, msg = null) => {
      sendToRenderer(
        'folioDrop:progress',
        JSON.stringify({
          id: offerId,
          fileName,
          peerLabel,
          bytesTransferred: transferred,
          totalBytes: buffer.length,
          isOutgoing: true,
          status,
          message: msg,
        }),
      );
    };

    try {
      emitProgress('waitingApproval', 0);
      const offerRes = await httpJsonPost(
        peer.host,
        peer.port,
        '/api/drop/offer',
        {
          offerId,
          senderId: sender.deviceId,
          senderName: sender.userName,
          senderDeviceName: sender.deviceName,
          senderDeviceType: sender.deviceType || 'laptop',
          fileName,
          fileSizeBytes: buffer.length,
          pageCount,
          mimeType,
        },
        50000,
      );

      if (offerRes.status !== 200) {
        emitProgress('failed', 0, `Target returned ${offerRes.status}`);
        return JSON.stringify({
          success: false,
          rejected: false,
          message: `Transfer request failed (${offerRes.status}).`,
        });
      }

      if (!offerRes.body.accepted || !offerRes.body.token) {
        emitProgress('rejected', 0, 'Declined by receiver');
        return JSON.stringify({
          success: false,
          rejected: true,
          message: `${peerLabel} declined ${fileName}.`,
        });
      }

      emitProgress('transferring', 0);
      const uploadPath = `/api/drop/upload?offerId=${encodeURIComponent(offerId)}&token=${encodeURIComponent(offerRes.body.token)}`;

      const uploadStatus = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            hostname: peer.host,
            port: peer.port,
            path: uploadPath,
            method: 'POST',
            timeout: 120000,
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Length': buffer.length,
            },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          },
        );
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', reject);

        const chunkSize = 64 * 1024;
        let offset = 0;
        function writeNext() {
          while (offset < buffer.length) {
            const end = Math.min(offset + chunkSize, buffer.length);
            const slice = buffer.subarray(offset, end);
            offset = end;
            emitProgress('transferring', offset);
            if (!req.write(slice)) {
              req.once('drain', writeNext);
              return;
            }
          }
          req.end();
        }
        writeNext();
      });

      if (uploadStatus !== 200) {
        emitProgress('failed', buffer.length, `Upload failed (${uploadStatus})`);
        return JSON.stringify({
          success: false,
          rejected: false,
          message: `Upload failed (${uploadStatus}).`,
        });
      }

      emitProgress('completed', buffer.length);
      return JSON.stringify({
        success: true,
        rejected: false,
        message: `Sent ${fileName} to ${peerLabel}.`,
      });
    } catch (err) {
      // If direct connection fails (e.g. target firewall), queue in mailbox for reverse pull
      let resolveDecision;
      let resolveTransfer;
      const decisionPromise = new Promise((r) => {
        resolveDecision = r;
      });
      const transferPromise = new Promise((r) => {
        resolveTransfer = r;
      });

      const timer = setTimeout(() => {
        outgoingMailbox.delete(offerId);
        resolveDecision(false);
      }, 45000);

      outgoingMailbox.set(offerId, {
        targetPeerId: peer.id,
        offer: {
          offerId,
          senderId: sender.deviceId,
          senderName: sender.userName,
          senderDeviceName: sender.deviceName,
          senderDeviceType: sender.deviceType || 'laptop',
          senderHost: localIp,
          fileName,
          fileSizeBytes: buffer.length,
          pageCount,
          mimeType,
        },
        buffer,
        expiresAt: Date.now() + 120000,
        dispatched: false,
        accepted: false,
        resolveDecision: (val) => {
          clearTimeout(timer);
          resolveDecision(Boolean(val));
        },
        resolveTransfer,
      });

      emitProgress('waitingApproval', 0);
      const accepted = await decisionPromise;
      if (!accepted) {
        outgoingMailbox.delete(offerId);
        emitProgress('rejected', 0, 'Declined by receiver');
        return JSON.stringify({
          success: false,
          rejected: true,
          message: `${peerLabel} declined ${fileName}.`,
        });
      }

      emitProgress('transferring', 0);
      const transferOk = await Promise.race([
        transferPromise,
        new Promise((r) => setTimeout(() => r(false), 120000)),
      ]);
      outgoingMailbox.delete(offerId);
      if (!transferOk) {
        emitProgress('failed', 0, 'Transfer timed out');
        return JSON.stringify({
          success: false,
          rejected: false,
          message: `Transfer to ${peerLabel} timed out.`,
        });
      }

      emitProgress('completed', buffer.length);
      return JSON.stringify({
        success: true,
        rejected: false,
        message: `Sent ${fileName} to ${peerLabel}.`,
      });
    }
  }

  function registerIpc(ipcMain) {
    ipcMain.handle('folioDrop:detectInfo', () => {
      const host = os.hostname() || 'Laptop';
      let user = host;
      try {
        user = os.userInfo().username || host;
      } catch (_) {}
      return JSON.stringify({
        userName: user,
        deviceName: host,
        deviceType: 'laptop',
      });
    });

    ipcMain.handle('folioDrop:start', (_e, identityJson) => start(identityJson));

    ipcMain.handle('folioDrop:updateIdentity', (_e, identityJson) => {
      identity = JSON.parse(identityJson);
      sendAnnouncement(true);
    });

    ipcMain.handle('folioDrop:stop', () => stop());

    ipcMain.handle('folioDrop:refreshDiscovery', async () => {
      localIp = resolvePrimaryIpv4();
      sendAnnouncement(true);
      await scanLocalSubnet();
      pollPeerMailboxes();
      return JSON.stringify({
        localAddress: `${localIp}:${getMyPort()}`,
        port: getMyPort(),
      });
    });

    ipcMain.handle('folioDrop:probePeer', (_e, host, port) =>
      probePeer(host, port),
    );

    ipcMain.handle('folioDrop:sendFile', (_e, requestJson, bytes) =>
      sendFile(requestJson, bytes),
    );

    ipcMain.handle('folioDrop:respondOffer', (_e, offerId, accept) => {
      const pending = pendingOffers.get(offerId);
      if (pending) {
        pendingOffers.delete(offerId);
        pending.resolve(Boolean(accept));
        return;
      }
      const mailboxEntry = mailboxOfferSources.get(offerId);
      if (mailboxEntry) {
        mailboxOfferSources.delete(offerId);
        respondAndPullMailboxOffer(mailboxEntry.peer, mailboxEntry.offer, accept);
      }
    });
  }

  return { registerIpc, stop };
}

module.exports = { createFolioDropController };
