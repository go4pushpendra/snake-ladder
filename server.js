const { createServer } = require('http');
const { Server } = require('socket.io');
const next = require('next');
const express = require('express');
const { v4: uuidv4 } = require('uuid');

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || 'localhost';
const port = process.env.PORT || 3000;

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// ─── Game constants ───────────────────────────────────────────────────────────

const SNAKES = {
  99: 78, 95: 75, 93: 73, 87: 24,
  64: 60, 62: 19, 54: 34, 17: 7,
};

const LADDERS = {
  4: 14, 9: 31, 20: 38, 28: 84,
  40: 59, 51: 67, 63: 81, 71: 91,
};

const COLORS = ['#EF4444', '#3B82F6', '#22C55E', '#F59E0B'];
const COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow'];

// ─── In-memory room store ─────────────────────────────────────────────────────

const rooms = new Map();

function newRoom(roomId) {
  return {
    id: roomId,
    players: [],
    gameState: 'waiting', // waiting | playing | finished
    currentPlayerIndex: 0,
    winner: null,
    lastDiceRoll: null,
    log: [],
  };
}

function applyMove(player, roll) {
  const newPos = player.position + roll;
  let finalPos = newPos;
  let emoji = '';
  let suffix = '';

  if (newPos > 100) {
    finalPos = player.position;
    suffix = `— can't move, would exceed 100`;
  } else if (newPos === 100) {
    finalPos = 100;
    emoji = '🏆';
  } else if (SNAKES[newPos]) {
    finalPos = SNAKES[newPos];
    emoji = '🐍';
    suffix = `→ snake! Slides down to ${finalPos}`;
  } else if (LADDERS[newPos]) {
    finalPos = LADDERS[newPos];
    emoji = '🪜';
    suffix = `→ ladder! Climbs up to ${finalPos}`;
  }

  const moveLine = suffix
    ? `${emoji} ${player.name} rolled ${roll}, moved to ${newPos} ${suffix}`
    : newPos > 100
    ? `${player.name} rolled ${roll} ${suffix}`
    : `${player.name} rolled ${roll} → moved to ${finalPos}`;

  return { finalPos, logLine: moveLine };
}

// ─── Socket.io ────────────────────────────────────────────────────────────────

app.prepare().then(() => {
  const expressApp = express();
  const httpServer = createServer(expressApp);

  const io = new Server(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  io.on('connection', (socket) => {
    // ── Create room ──────────────────────────────────────────────────────────
    socket.on('create-room', ({ playerName }, callback) => {
      const roomId = uuidv4().substring(0, 6).toUpperCase();
      const room = newRoom(roomId);
      const player = {
        id: socket.id,
        name: playerName.trim().substring(0, 16),
        color: COLORS[0],
        colorName: COLOR_NAMES[0],
        position: 0,
        isHost: true,
      };
      room.players.push(player);
      rooms.set(roomId, room);
      socket.join(roomId);
      callback({ roomId, room });
    });

    // ── Join room ────────────────────────────────────────────────────────────
    socket.on('join-room', ({ roomId, playerName }, callback) => {
      const room = rooms.get(roomId);
      if (!room) return callback({ error: 'Room not found. Check the code and try again.' });
      if (room.gameState !== 'waiting') return callback({ error: 'Game already started.' });
      if (room.players.length >= 4) return callback({ error: 'Room is full (max 4 players).' });

      const idx = room.players.length;
      const player = {
        id: socket.id,
        name: playerName.trim().substring(0, 16),
        color: COLORS[idx],
        colorName: COLOR_NAMES[idx],
        position: 0,
        isHost: false,
      };
      room.players.push(player);
      socket.join(roomId);
      io.to(roomId).emit('room-update', room);
      callback({ room });
    });

    // ── Start game ───────────────────────────────────────────────────────────
    socket.on('start-game', ({ roomId }) => {
      const room = rooms.get(roomId);
      if (!room) return;
      const me = room.players.find((p) => p.id === socket.id);
      if (!me?.isHost) return;
      if (room.players.length < 2) return;

      room.gameState = 'playing';
      room.log = [`🎮 Game started! ${room.players[0].name} goes first.`];
      io.to(roomId).emit('room-update', room);
    });

    // ── Roll dice ────────────────────────────────────────────────────────────
    socket.on('roll-dice', ({ roomId }) => {
      const room = rooms.get(roomId);
      if (!room || room.gameState !== 'playing') return;

      const current = room.players[room.currentPlayerIndex];
      if (current.id !== socket.id) return;

      const roll = Math.floor(Math.random() * 6) + 1;
      room.lastDiceRoll = roll;

      const { finalPos, logLine } = applyMove(current, roll);
      current.position = finalPos;

      room.log.unshift(logLine);
      if (room.log.length > 30) room.log.length = 30;

      if (finalPos === 100) {
        room.gameState = 'finished';
        room.winner = current;
        room.log.unshift(`🏆 ${current.name} wins the game!`);
      } else {
        room.currentPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
        room.log.unshift(`🎲 ${room.players[room.currentPlayerIndex].name}'s turn`);
      }

      io.to(roomId).emit('room-update', room);
    });

    // ── Play again ───────────────────────────────────────────────────────────
    socket.on('play-again', ({ roomId }) => {
      const room = rooms.get(roomId);
      if (!room) return;
      const me = room.players.find((p) => p.id === socket.id);
      if (!me?.isHost) return;

      room.gameState = 'waiting';
      room.currentPlayerIndex = 0;
      room.winner = null;
      room.lastDiceRoll = null;
      room.log = [];
      room.players.forEach((p) => (p.position = 0));

      io.to(roomId).emit('room-update', room);
    });

    // ── Disconnect ───────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      for (const [roomId, room] of rooms) {
        const idx = room.players.findIndex((p) => p.id === socket.id);
        if (idx === -1) continue;

        const [leaving] = room.players.splice(idx, 1);
        room.log.unshift(`👋 ${leaving.name} left the game`);

        if (room.players.length === 0) {
          rooms.delete(roomId);
          continue;
        }

        if (leaving.isHost) room.players[0].isHost = true;
        if (room.currentPlayerIndex >= room.players.length) room.currentPlayerIndex = 0;

        io.to(roomId).emit('room-update', room);
      }
    });
  });

  expressApp.all('*', (req, res) => handle(req, res));

  httpServer.listen(port, () => {
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
