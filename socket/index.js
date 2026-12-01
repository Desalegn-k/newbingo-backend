const jwt = require("jsonwebtoken");
const db = require("../config/db");
const {
  authenticateTelegramInitData,
  jwtSecret,
} = require("../middleware/authMiddleware");

const activePlayerSockets = new Map();

function getIdentityKey(user) {
  return user.telegram_id
    ? `telegram:${user.telegram_id}`
    : `user:${user.id}`;
}

async function authenticateSocket(socket, next) {
  try {
    const { initData, token } = socket.handshake.auth || {};
    let user;

    if (initData) {
      const result = await authenticateTelegramInitData(initData);
      if (result.error || !result.user) {
        return next(new Error("Telegram authentication failed"));
      }
      user = result.user;
    } else if (token) {
      const identity = jwt.verify(token, jwtSecret());
      const [rows] = await db.query(
        `SELECT id, telegram_id, username, first_name, last_name,
                telegram_username, phone, main_balance, bonus_balance, role
         FROM users WHERE id = ? LIMIT 1`,
        [identity.id],
      );
      user = rows[0];
      if (!user) return next(new Error("User account not found"));
    } else {
      return next(new Error("Authentication required"));
    }

    socket.user = {
      ...user,
      telegramId: user.telegram_id ? String(user.telegram_id) : null,
    };
    return next();
  } catch (error) {
    console.error("Socket authentication failed:", error.message);
    return next(new Error("Socket authentication failed"));
  }
}

function configureSocket(io) {
  io.use(authenticateSocket);

  io.on("connection", async (socket) => {
    const identityKey = getIdentityKey(socket.user);
    const connectedSockets = activePlayerSockets.get(identityKey) || new Set();
    connectedSockets.add(socket.id);
    activePlayerSockets.set(identityKey, connectedSockets);

    socket.on("join_room", async ({ room_id } = {}, acknowledge) => {
      if (room_id === undefined || room_id === null) return;
      try {
        const [players] = await db.query(
          "SELECT 1 FROM bingo_players WHERE room_id = ? AND user_id = ? LIMIT 1",
          [room_id, socket.user.id],
        );
        if (players.length === 0) {
          socket.emit("room_join_error", { message: "Join the room first." });
          if (typeof acknowledge === "function") {
            acknowledge({ success: false });
          }
          return;
        }
        socket.join(`room_${room_id}`);
        if (typeof acknowledge === "function") acknowledge({ success: true });
      } catch (error) {
        console.error("Unable to join socket room:", error);
        socket.emit("room_join_error", {
          message: "Unable to join the room.",
        });
        if (typeof acknowledge === "function") {
          acknowledge({ success: false });
        }
      }
    });

    socket.on("get_game_state", async ({ room_id } = {}) => {
      if (room_id === undefined || room_id === null) return;
      try {
        const [players] = await db.query(
          "SELECT 1 FROM bingo_players WHERE room_id = ? AND user_id = ? LIMIT 1",
          [room_id, socket.user.id],
        );
        if (players.length === 0) return;

        const engine = require("./engine");
        socket.emit("game_state", engine.getGameState(room_id) || {
          drawn: [],
          latest: null,
        });
      } catch (error) {
        console.error("Unable to restore bingo game state:", error);
      }
    });

    socket.on("leave_room", ({ room_id } = {}) => {
      if (room_id !== undefined && room_id !== null) {
        socket.leave(`room_${room_id}`);
      }
    });

    socket.on("disconnect", () => {
      const sockets = activePlayerSockets.get(identityKey);
      if (!sockets) return;
      sockets.delete(socket.id);
      if (sockets.size === 0) activePlayerSockets.delete(identityKey);
    });

    try {
      const [rooms] = await db.query(
        `SELECT bp.room_id
         FROM bingo_players bp
         JOIN bingo_rooms r ON r.id = bp.room_id
         WHERE bp.user_id = ? AND r.status IN ('waiting', 'countdown', 'started')`,
        [socket.user.id],
      );
      rooms.forEach(({ room_id }) => socket.join(`room_${room_id}`));
      socket.emit("reconnected_rooms", rooms.map(({ room_id }) => room_id));
    } catch (error) {
      console.error("Unable to restore socket room memberships:", error);
    }
  });
}

module.exports = { configureSocket };