// roomService.js
// Core platform service: room creation, joining, and player tracking.
// This is game-agnostic — any game module plugs into a room's `game` slot.

const wheelLogic = require("./games/wheelLogic");

const rooms = new Map(); // roomCode -> room object

function generateRoomCode() {
  // 4-letter code, avoids ambiguous chars (0/O, 1/I)
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function createRoom(hostId) {
  const code = generateRoomCode();
  const room = {
    code,
    hostId,                 // the host's session token, stable across reconnects
    hostConnected: true,
    hostDisconnectedAt: null,
    state: "lobby", // lobby -> in-progress -> results
    players: new Map(), // playerToken -> { id, nickname, ready, connected, disconnectedAt }
    gameId: null,       // which game is selected, e.g. "find-the-imposter"
    gameState: null,    // opaque state owned by the game module
    punishmentWheel: { items: wheelLogic.makeDefaultItems() },
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function getRoom(code) {
  return rooms.get((code || "").toUpperCase());
}

function joinRoom(code, playerToken, nickname) {
  const room = getRoom(code);
  if (!room) return { error: "Room not found" };

  // A known token is a returning player: reclaim the seat whatever the room
  // state, because refusing here is what used to lose someone their game.
  const existing = room.players.get(playerToken);
  if (existing) {
    existing.connected = true;
    existing.disconnectedAt = null;
    return { room, rejoined: true };
  }

  if (room.state !== "lobby") return { error: "Game already in progress" };

  const trimmed = (nickname || "").trim().slice(0, 20);
  if (!trimmed) return { error: "Nickname required" };

  const sameName = Array.from(room.players.values()).find(
    (p) => p.nickname.toLowerCase() === trimmed.toLowerCase()
  );
  if (sameName && sameName.connected) return { error: "Nickname already taken in this room" };
  // An offline lobby seat with this name is most likely the same person on
  // another browser or a cleared phone: hand them the seat.
  if (sameName) room.players.delete(sameName.id);

  room.players.set(playerToken, {
    id: playerToken,
    nickname: trimmed,
    ready: false,
    connected: true,
    disconnectedAt: null,
  });
  return { room, rejoined: false };
}

// A dropped socket is usually a phone that locked or switched apps, in the
// lobby as much as mid-game, so the player is kept and only flagged offline,
// ready to be reclaimed by the same token. In the lobby the host can remove
// someone who has really left (removePlayer).
function markPlayerDisconnected(playerToken) {
  for (const room of rooms.values()) {
    const player = room.players.get(playerToken);
    if (!player) continue;

    player.connected = false;
    player.disconnectedAt = Date.now();
    return { room, removed: false };
  }
  return null;
}

// Nobody is removed on disconnect any more, so rooms have to be reclaimed on a
// timer instead of when the last player leaves.
function sweepAbandonedRooms(now = Date.now(), graceMs = 10 * 60 * 1000, onBeforeDelete) {
  const deleted = [];
  for (const room of rooms.values()) {
    const players = Array.from(room.players.values());
    const anyoneConnected = room.hostConnected || players.some((p) => p.connected);
    if (anyoneConnected) continue;

    const timestamps = [room.createdAt, room.hostDisconnectedAt || 0];
    players.forEach((p) => timestamps.push(p.disconnectedAt || 0));
    const lastSeen = Math.max(...timestamps);

    if (now - lastSeen >= graceMs) {
      if (onBeforeDelete) onBeforeDelete(room);
      rooms.delete(room.code);
      deleted.push(room.code);
    }
  }
  return deleted;
}

// Host removes a player from the lobby (someone who left for good). Only in
// the lobby: mid-game the seat belongs to the running game.
function removePlayer(code, playerToken) {
  const room = getRoom(code);
  if (!room) return { error: "Room not found" };
  if (room.state !== "lobby") return { error: "Players can only be removed in the lobby." };
  if (!room.players.delete(playerToken)) return { error: "Player not found." };
  return { room };
}

function findRoomByHost(hostId) {
  for (const room of rooms.values()) {
    if (room.hostId === hostId) return room;
  }
  return null;
}

function publicRoomView(room) {
  return {
    code: room.code,
    state: room.state,
    gameId: room.gameId,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      nickname: p.nickname,
      ready: p.ready,
      connected: p.connected,
    })),
  };
}

// The host disconnecting used to delete the room outright, which on the
// Android deployment meant backgrounding the browser tab destroyed the game.
function markHostDisconnected(hostId) {
  const room = findRoomByHost(hostId);
  if (!room) return null;
  room.hostConnected = false;
  room.hostDisconnectedAt = Date.now();
  return room;
}

function reclaimHost(code, hostId) {
  const room = getRoom(code);
  if (!room || room.hostId !== hostId) return null;
  room.hostConnected = true;
  room.hostDisconnectedAt = null;
  return room;
}

module.exports = {
  removePlayer,
  createRoom,
  getRoom,
  joinRoom,
  markPlayerDisconnected,
  sweepAbandonedRooms,
  findRoomByHost,
  publicRoomView,
  markHostDisconnected,
  reclaimHost,
};
