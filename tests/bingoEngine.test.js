const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const card = {
  B: [1, 2, 3, 4, 5],
  I: [16, 17, 18, 19, 20].map((value) => ({ value, marked: true })),
  N: [31, 32, "FREE", 34, 35].map((value) =>
    value === "FREE" ? value : { value, marked: true },
  ),
  G: [46, 47, 48, 49, 50].map((value) => ({ value, marked: true })),
  O: [61, 62, 63, 64, 65].map((value) => ({ value, marked: true })),
};

const events = [];
const payoutInsert = [];
let roomStatus = "started";
let savedCard;

const dbPath = require.resolve("../config/db");
const dbModule = new Module(dbPath);
dbModule.filename = dbPath;
dbModule.loaded = true;
dbModule.exports = {
  query: async (sql, params = []) => {
    const statement = sql.replace(/\s+/g, " ").trim();
    if (statement.startsWith("SELECT status FROM bingo_rooms")) {
      return [[{ status: roomStatus }], []];
    }
    if (statement.startsWith("SELECT id, user_id, card, card_number")) {
      return [[{
        id: 21,
        user_id: 7,
        card: JSON.stringify(card),
        card_number: 14,
      }], []];
    }
    if (statement.startsWith("UPDATE bingo_player_cards SET card=")) {
      savedCard = JSON.parse(params[0]);
      return [{ affectedRows: 1 }, []];
    }
    if (statement.startsWith("SELECT entry_fee FROM bingo_rooms")) {
      return [[{ entry_fee: 10 }], []];
    }
    if (statement.startsWith("SELECT COUNT(*) AS cnt")) {
      return [[{ cnt: 2 }], []];
    }
    if (statement.startsWith("SELECT u.username, bpc.card_number")) {
      return [[{ username: "Winner", card_number: 14 }], []];
    }
    if (statement.startsWith("UPDATE bingo_rooms SET status='finished'")) {
      roomStatus = "finished";
      return [{ affectedRows: 1 }, []];
    }
    throw new Error(`Unexpected database query: ${statement}`);
  },
  getConnection: async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, params = []) => {
      const statement = sql.replace(/\s+/g, " ").trim();
      if (statement.startsWith("INSERT INTO bingo_payouts")) {
        payoutInsert.push({ statement, params });
        return [{ insertId: 1 }, []];
      }
      if (
        statement.startsWith("UPDATE bingo_player_cards SET is_winner=1") ||
        statement.startsWith("UPDATE bingo_players SET is_winner=1") ||
        statement.startsWith("UPDATE users SET main_balance = main_balance + ?")
      ) {
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected transaction query: ${statement}`);
    },
  }),
};
require.cache[dbPath] = dbModule;

const drawPath = require.resolve("../utils/randomDraw");
const drawModule = new Module(drawPath);
drawModule.filename = drawPath;
drawModule.loaded = true;
drawModule.exports = { generateDrawSequence: () => ["B1"] };
require.cache[drawPath] = drawModule;

const { startGameEngine } = require("../socket/engine");

test("a winning card automatically pays out and ends the game", async () => {
  const io = {
    to: (room) => ({
      emit: (event, payload) => events.push({ room, event, payload }),
    }),
  };

  await startGameEngine(io, 3);
  await new Promise((resolve) => setTimeout(resolve, 1100));

  assert.equal(savedCard.B[0].marked, true);
  assert.equal(payoutInsert.length, 1);
  assert.deepEqual(payoutInsert[0].params, [3, 7, 20, 4, 16]);
  assert.ok(events.some(({ event }) => event === "winner_declared"));
  assert.ok(events.some(({ event }) => event === "room_3_finished"));
  assert.equal(roomStatus, "finished");
});
