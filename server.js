"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const ROOMS_DIR = path.join(DATA_DIR, "rooms");
const MAX_BODY = 32 * 1024;
const MAX_CLIENTS_PER_ROOM = 32;

fs.mkdirSync(ROOMS_DIR, { recursive: true });

const rooms = new Map();
const sessions = new Map();
const managerSessions = new Map();
const MANAGER_SESSION_TTL = 43200000;

function roomIdIsValid(value) {
  return typeof value === "string" && /^[A-Z0-9]{6}$/i.test(value);
}
function roomPath(id) {
  return path.join(ROOMS_DIR, id + ".json");
}
function readRoom(id) {
  if (rooms.has(id)) return rooms.get(id);
  let room;
  try {
    room = JSON.parse(fs.readFileSync(roomPath(id), "utf8"));
  } catch {
    return null;
  }
  rooms.set(id, room);
  return room;
}
function saveRoom(room) {
  room.updatedAt = Date.now();
  const file = roomPath(room.id);
  const temporary = file + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(room), { mode: 0o600 });
  fs.renameSync(temporary, file);
}
function passwordRecord(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return { salt: salt.toString("hex"), hash: hash.toString("hex") };
}
function passwordMatches(password, record) {
  if (!record || typeof password !== "string") return !record;
  try {
    const actual = crypto.scryptSync(password, Buffer.from(record.salt, "hex"), 64);
    const expected = Buffer.from(record.hash, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function publicRoom(room) {
  return {
    id: room.id,
    name: room.name,
    playerCount: Object.keys(room.players).length,
    maxPlayers: MAX_CLIENTS_PER_ROOM,
    passwordProtected: Boolean(room.password),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt
  };
}
function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function broadcast(room, payload, except) {
  for (const [ws, session] of sessions) {
    if (session.roomId === room.id && ws !== except) send(ws, payload);
  }
}
function json(res, status, payload) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type"
  });
  res.end(JSON.stringify(payload));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > MAX_BODY) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(raw || "{}")); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}
function publicManagedServer(room) {
  return {
    id: room.id, name: room.name, status: room.status || "running",
    playerCount: Object.keys(room.players || {}).length,
    maxPlayers: MAX_CLIENTS_PER_ROOM,
    passwordProtected: Boolean(room.password),
    managerId: room.managerId || null,
    managerName: room.managerName || null,
    createdAt: room.createdAt, updatedAt: room.updatedAt
  };
}
const MANAGERS_FILE = path.join(DATA_DIR, "managers.json");
function loadManagers() {
  try { return JSON.parse(fs.readFileSync(MANAGERS_FILE, "utf8")); }
  catch { return []; }
}
function saveManagers(managers) {
  const temp = MANAGERS_FILE + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(managers), { mode: 0o600 });
  fs.renameSync(temp, MANAGERS_FILE);
}
function listManagedServers() {
  const result = [];
  for (const file of fs.readdirSync(ROOMS_DIR)) {
    if (!/^[A-Z0-9]{6}\.json$/i.test(file)) continue;
    const room = readRoom(file.slice(0, -5).toUpperCase());
    if (room) result.push(publicManagedServer(room));
  }
  return result.sort((a, b) => b.updatedAt - a.updatedAt);
}
function listRooms() {
  const result = [];
  for (const file of fs.readdirSync(ROOMS_DIR)) {
    if (!/^[A-Z0-9]{6}\.json$/i.test(file)) continue;
    const room = readRoom(file.slice(0, -5).toUpperCase());
    if (room && room.listed !== false && (room.status || "running") === "running") result.push(publicRoom(room));
  }
  return result.sort((a, b) => b.updatedAt - a.updatedAt);
}

// Player sessions are in-memory. Clear persisted player snapshots after a process restart
// so the manager never reports disconnected players as online.
for (const file of fs.readdirSync(ROOMS_DIR)) {
  if (!/^[A-Z0-9]{6}\.json$/i.test(file)) continue;
  const room = readRoom(file.slice(0, -5).toUpperCase());
  if (room) {
    room.players = Object.create(null);
    saveRoom(room);
  }
}


const app = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return json(res, 204, {});
  const url = new URL(req.url, "http://localhost");

  if (req.method === "POST" && url.pathname === "/manager/login") {
    try {
      const body = await readJson(req);
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const manager = loadManagers().find(m => m.username === username);
      if (!manager || !manager.password || !passwordMatches(password, manager.password)) return json(res, 401, { ok: false, error: "Invalid username or password" });
      const token = crypto.randomBytes(32).toString("hex");
      managerSessions.set(token, { managerId: manager.id, expiresAt: Date.now() + MANAGER_SESSION_TTL });
      return json(res, 200, { ok: true, token, expiresIn: MANAGER_SESSION_TTL, manager: { id: manager.id, name: manager.name, username: manager.username } });
    } catch (error) { return json(res, 400, { ok: false, error: error.message }); }
  }

  if (url.pathname.startsWith("/manager/")) {
    const authorization = req.headers.authorization || "";
    const token = /^Bearer\s+/i.test(authorization) ? authorization.replace(/^Bearer\s+/i, "") : "";
    const session = managerSessions.get(token);
    if (!session || session.expiresAt < Date.now()) return json(res, 401, { ok: false, error: "Manager login required" });
    const manager = loadManagers().find(m => m.id === session.managerId);
    if (!manager) return json(res, 401, { ok: false, error: "Manager account no longer exists" });
    if (req.method === "GET" && url.pathname === "/manager/servers") {
      return json(res, 200, { ok: true, servers: listManagedServers().filter(room => room.managerId === manager.id) });
    }
    const parts = url.pathname.split("/");
    if (req.method === "POST" && parts.length === 5 && parts[1] === "manager" && parts[2] === "servers" && parts[4] === "action") {
      const room = readRoom(String(parts[3]).toUpperCase());
      if (!room || room.managerId !== manager.id) return json(res, 404, { ok: false, error: "Assigned server not found" });
      const body = await readJson(req);
      if (body.action !== "start" && body.action !== "stop") return json(res, 400, { ok: false, error: "Action must be start or stop" });
      room.status = body.action === "start" ? "running" : "stopped";
      saveRoom(room);
      if (room.status === "stopped") {
        for (const [client, clientSession] of sessions) if (clientSession.roomId === room.id) {
          send(client, { type: "server_stopped", serverId: room.id });
          leaveRoom(client);
          client.close(1000, "Server stopped by manager");
        }
      }
      return json(res, 200, { ok: true, server: publicManagedServer(room) });
    }
    return json(res, 404, { ok: false, error: "Not found" });
  }

  if (url.pathname.startsWith("/admin/")) {
    const configuredToken = process.env.ADMIN_TOKEN || "";
    const suppliedToken = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!configuredToken) return json(res, 503, { ok: false, error: "ADMIN_TOKEN is not configured" });
    if (suppliedToken.length !== configuredToken.length ||
        !crypto.timingSafeEqual(Buffer.from(suppliedToken), Buffer.from(configuredToken))) {
      return json(res, 401, { ok: false, error: "Admin authentication required" });
    }
  }

  if (req.method === "GET" && url.pathname === "/admin/servers") {
    return json(res, 200, { ok: true, servers: listManagedServers() });
  }
  if (req.method === "GET" && url.pathname === "/admin/managers") {
    return json(res, 200, { ok: true, managers: loadManagers().map(m => ({ id: m.id, name: m.name, username: m.username || null })) });
  }
  if (req.method === "POST" && url.pathname === "/admin/managers") {
    try {
      const body = await readJson(req);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 32) : "";
      const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (!name) return json(res, 400, { ok: false, error: "Manager name is required" });
      if (!/^[a-z0-9_.-]{3,24}$/.test(username)) return json(res, 400, { ok: false, error: "Username must be 3-24 characters" });
      if (password.length < 8 || password.length > 64) return json(res, 400, { ok: false, error: "Manager password must be 8-64 characters" });
      const managers = loadManagers();
      if (managers.some(item => item.username === username)) return json(res, 409, { ok: false, error: "Username already exists" });
      const manager = { id: crypto.randomUUID(), name, username, password: passwordRecord(password) };
      managers.push(manager);
      saveManagers(managers);
      return json(res, 201, { ok: true, manager: { id: manager.id, name, username } });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }
  if (req.method === "POST" && url.pathname === "/admin/servers") {
    try {
      const body = await readJson(req);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 32) : "";
      if (!name) return json(res, 400, { ok: false, error: "Server name is required" });
      const password = typeof body.password === "string" ? body.password : "";
      if (password && (password.length < 4 || password.length > 64))
        return json(res, 400, { ok: false, error: "Password must be 4-64 characters" });
      const managers = loadManagers();
      const managerId = typeof body.managerId === "string" ? body.managerId : "";
      if (managerId && !managers.some(item => item.id === managerId))
        return json(res, 400, { ok: false, error: "Selected manager does not exist" });
      let id;
      do { id = crypto.randomBytes(3).toString("hex").toUpperCase(); }
      while (fs.existsSync(roomPath(id)));
      const hostToken = crypto.randomBytes(32).toString("hex");
      const room = {
        id, name, hostToken, password: password ? passwordRecord(password) : null,
        managerId, managerName: managers.find(item => item.id === managerId)?.name || null,
        status: "running", listed: true, createdAt: Date.now(), updatedAt: Date.now(),
        players: Object.create(null)
      };
      saveRoom(room);
      return json(res, 201, { ok: true, server: publicManagedServer(room), hostToken });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }
  const serverAction = url.pathname.match(/^\/admin\/servers\/([A-Z0-9]{6})\/action$/i);
  if (req.method === "POST" && serverAction) {
    const room = readRoom(serverAction[1].toUpperCase());
    if (!room) return json(res, 404, { ok: false, error: "Server not found" });
    try {
      const body = await readJson(req);
      if (body.action !== "start" && body.action !== "stop")
        return json(res, 400, { ok: false, error: "Action must be start or stop" });
      room.status = body.action === "start" ? "running" : "stopped";
      saveRoom(room);
      if (room.status === "stopped") {
        for (const [client, session] of sessions) {
          if (session.roomId === room.id) {
            send(client, { type: "server_stopped", serverId: room.id });
            leaveRoom(client);
            client.close(1000, "Server stopped by administrator");
          }
        }
      }
      return json(res, 200, { ok: true, server: publicManagedServer(room) });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }

  if (req.method === "GET" && url.pathname === "/health") {
    return json(res, 200, { ok: true, service: "NEXO-SERVER", version: "0.1.0" });
  }
  if (req.method === "GET" && url.pathname === "/rooms") {
    return json(res, 200, { ok: true, rooms: listRooms() });
  }
  if (req.method === "POST" && url.pathname === "/rooms") {
    try {
      const body = await readJson(req);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 32) : "";
      if (!name) return json(res, 400, { ok: false, error: "Room name is required" });
      const password = typeof body.password === "string" ? body.password : "";
      if (password && (password.length < 4 || password.length > 64)) {
        return json(res, 400, { ok: false, error: "Password must be 4-64 characters" });
      }
      let id;
      do { id = crypto.randomBytes(3).toString("hex").toUpperCase(); }
      while (fs.existsSync(roomPath(id)));
      const hostToken = crypto.randomBytes(32).toString("hex");
      const room = {
        id, name, hostToken, password: password ? passwordRecord(password) : null,
        listed: true, createdAt: Date.now(), updatedAt: Date.now(),
        players: Object.create(null)
      };
      saveRoom(room);
      return json(res, 201, { ok: true, room: publicRoom(room), hostToken });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }

  const roomMatch = url.pathname.match(/^\/rooms\/([A-Z0-9]{6})$/i);
  if (req.method === "GET" && roomMatch) {
    const room = readRoom(roomMatch[1].toUpperCase());
    if (!room) return json(res, 404, { ok: false, error: "Room not found" });
    return json(res, 200, { ok: true, room: publicRoom(room) });
  }

  const settingsMatch = url.pathname.match(/^\/rooms\/([A-Z0-9]{6})\/settings$/i);
  if (req.method === "POST" && settingsMatch) {
    const room = readRoom(settingsMatch[1].toUpperCase());
    if (!room) return json(res, 404, { ok: false, error: "Room not found" });
    try {
      const body = await readJson(req);
      if (typeof body.hostToken !== "string" ||
          body.hostToken.length !== room.hostToken.length ||
          !crypto.timingSafeEqual(Buffer.from(body.hostToken), Buffer.from(room.hostToken))) {
        return json(res, 403, { ok: false, error: "Host permission required" });
      }
      if (typeof body.name === "string") {
        const name = body.name.trim().slice(0, 32);
        if (!name) return json(res, 400, { ok: false, error: "Room name cannot be empty" });
        room.name = name;
      }
      if (typeof body.listed === "boolean") room.listed = body.listed;
      saveRoom(room);
      broadcast(room, { type: "room_updated", room: publicRoom(room) });
      return json(res, 200, { ok: true, room: publicRoom(room) });
    } catch (error) {
      return json(res, 400, { ok: false, error: error.message });
    }
  }

  return json(res, 404, { ok: false, error: "Not found" });
});

const wss = new WebSocketServer({ server: app, maxPayload: 8192 });
wss.on("connection", ws => {
  sessions.set(ws, { roomId: null, playerId: null, lastMoveAt: 0 });
  ws.on("message", raw => {
    let message;
    try { message = JSON.parse(raw.toString()); }
    catch { return send(ws, { type: "error", error: "Invalid JSON" }); }

    const session = sessions.get(ws);
    if (!session) return;
    if (message.type === "join") {
      const id = typeof message.roomId === "string" ? message.roomId.toUpperCase() : "";
      if (!roomIdIsValid(id)) return send(ws, { type: "error", error: "Invalid room code" });
      const room = readRoom(id);
      if (!room) return send(ws, { type: "error", error: "Room not found" });
      if ((room.status || "running") !== "running") return send(ws, { type: "error", error: "Server is offline" });
      if (!passwordMatches(String(message.password || ""), room.password)) {
        return send(ws, { type: "error", error: "Incorrect room password" });
      }
      if (Object.keys(room.players).length >= MAX_CLIENTS_PER_ROOM) {
        return send(ws, { type: "error", error: "Room is full" });
      }
      if (session.roomId) leaveRoom(ws);
      const playerId = crypto.randomUUID();
      const rawName = typeof message.name === "string" ? message.name.trim() : "";
      const player = {
        id: playerId,
        name: (rawName || "Player").slice(0, 20),
        position: { x: 0, y: 0, z: 0 }
      };
      room.players[playerId] = player;
      session.roomId = id;
      session.playerId = playerId;
      session.isHost = typeof message.hostToken === "string" &&
        message.hostToken.length === room.hostToken.length &&
        crypto.timingSafeEqual(Buffer.from(message.hostToken), Buffer.from(room.hostToken));
      saveRoom(room);
      send(ws, {
        type: "joined",
        playerId,
        isHost: session.isHost,
        room: publicRoom(room),
        players: Object.values(room.players)
      });
      broadcast(room, { type: "player_joined", player }, ws);
      return;
    }

    if (!session.roomId || !session.playerId) {
      return send(ws, { type: "error", error: "Join a room first" });
    }
    const room = readRoom(session.roomId);
    if (!room || !room.players[session.playerId]) return leaveRoom(ws);

    if (message.type === "position") {
      const now = Date.now();
      if (now - session.lastMoveAt < 50) return;
      const p = message.position || {};
      if (![p.x, p.y, p.z].every(v => Number.isFinite(v) && Math.abs(v) <= 10000)) return;
      session.lastMoveAt = now;
      room.players[session.playerId].position = { x: p.x, y: p.y, z: p.z };
      broadcast(room, {
        type: "player_position",
        playerId: session.playerId,
        position: room.players[session.playerId].position
      }, ws);
    } else if (message.type === "state_request") {
      send(ws, { type: "room_state", room: publicRoom(room), players: Object.values(room.players) });
    }
  });

  ws.on("close", () => leaveRoom(ws));
  ws.on("error", () => leaveRoom(ws));
});

function leaveRoom(ws) {
  const session = sessions.get(ws);
  if (!session) return;
  if (session.roomId && session.playerId) {
    const room = readRoom(session.roomId);
    if (room && room.players[session.playerId]) {
      delete room.players[session.playerId];
      saveRoom(room);
      broadcast(room, { type: "player_left", playerId: session.playerId }, ws);
    }
  }
  session.roomId = null;
  session.playerId = null;
  session.isHost = false;
}

app.listen(PORT, "0.0.0.0", () => {
  console.log("NEXO-SERVER listening on port " + PORT);
});
