const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const dbPath = require.resolve("../config/db");
let activeDatabase;
let databaseQuery;
const dbModule = new Module(dbPath);
dbModule.filename = dbPath;
dbModule.loaded = true;
dbModule.exports = {
  getConnection: async () => activeDatabase.connection,
  query: async (...args) => databaseQuery(...args),
};
require.cache[dbPath] = dbModule;

const {
  cancelCard,
  confirmCard,
  getTakenNumbers,
  selectCard,
} = require("../controllers/bingoController");

function createDatabase(overrides = {}) {
  const state = {
    room: { status: "waiting", entry_fee: 10 },
    player: { id: 77, room_id: 5, user_id: 1, prize: 0 },
    user: { main_balance: 12, bonus_balance: 0 },
    cards: [],
    fixedCards: new Map(
      Array.from({ length: 100 }, (_, index) => [
        index + 1,
        JSON.stringify({ B: [index + 1], I: [2], N: [3], G: [4], O: [5] }),
      ]),
    ),
    nextCardId: 1,
    ...overrides,
  };
  state.players = overrides.players || [state.player];

  const connection = {
    async beginTransaction() {
      this.snapshot = JSON.parse(JSON.stringify(state));
    },
    async commit() {
      this.snapshot = null;
    },
    async rollback() {
      if (this.snapshot) {
        Object.keys(state).forEach((key) => delete state[key]);
        Object.assign(state, this.snapshot);
        this.snapshot = null;
      }
    },
    release() {},
    async query(statement, params = []) {
      const sql = statement.replace(/\s+/g, " ").trim();
      if (sql.startsWith("SELECT status FROM bingo_rooms")) {
        return [[{ status: state.room.status }], []];
      }
      if (sql.startsWith("SELECT status, entry_fee FROM bingo_rooms")) {
        return [[state.room], []];
      }
      if (sql.startsWith("SELECT id FROM bingo_players")) {
        const [, userId] = params;
        const player = state.players.find(
          (item) => item.user_id === Number(userId),
        );
        return [[player ? { id: player.id } : undefined].filter(Boolean), []];
      }
      if (sql.startsWith("SELECT id, user_id FROM bingo_player_cards")) {
        const [roomId, ...paramsAfterRoom] = params;
        const userId = Number(paramsAfterRoom.pop());
        const cardNumbers = paramsAfterRoom.map(Number);
        const cards = state.cards
          .filter(
            (item) =>
              item.room_id === Number(roomId) &&
              item.user_id !== userId &&
              item.is_confirmed === 0 &&
              cardNumbers.includes(item.card_number),
          )
          .map(({ id, user_id }) => ({ id, user_id }));
        return [cards, []];
      }
      if (sql.startsWith("SELECT id, is_confirmed FROM bingo_player_cards")) {
        const [roomId, userId, cardNumber] = params;
        const card = state.cards.find(
          (item) =>
            item.room_id === Number(roomId) &&
            item.user_id === Number(userId) &&
            item.card_number === Number(cardNumber),
        );
        return [[card ? { id: card.id, is_confirmed: card.is_confirmed } : undefined].filter(Boolean), []];
      }
      if (sql.startsWith("SELECT pending.card_number FROM bingo_player_cards")) {
        const [roomId, userId] = params;
        const pendingCards = state.cards.filter(
          (item) =>
            item.room_id === Number(roomId) &&
            item.user_id === Number(userId) &&
            item.is_confirmed === 0,
        );
        const cardNumbers = pendingCards
          .filter((pending) =>
            state.cards.some(
              (confirmed) =>
                confirmed.room_id === pending.room_id &&
                confirmed.card_number === pending.card_number &&
                confirmed.user_id !== pending.user_id &&
                confirmed.is_confirmed === 1,
            ),
          )
          .map(({ card_number }) => ({ card_number }));
        return [cardNumbers, []];
      }
      if (sql.startsWith("SELECT user_id FROM bingo_player_cards")) {
        const [roomId, cardNumber] = params;
        const card = state.cards.find(
          (item) =>
            item.room_id === Number(roomId) &&
            item.card_number === Number(cardNumber) &&
            (!sql.includes("is_confirmed = 1") || item.is_confirmed === 1),
        );
        return [[card ? { user_id: card.user_id } : undefined].filter(Boolean), []];
      }
      if (sql.startsWith("SELECT COUNT(*) AS card_count FROM bingo_player_cards")) {
        const [roomId, userId] = params;
        const card_count = state.cards.filter(
          (item) =>
            item.room_id === Number(roomId) &&
            item.user_id === Number(userId),
        ).length;
        return [[{ card_count }], []];
      }
      if (sql.startsWith("SELECT id, card_number FROM bingo_player_cards")) {
        const [roomId, userId] = params;
        const cards = state.cards
          .filter(
            (item) =>
              item.room_id === Number(roomId) &&
              item.user_id === Number(userId) &&
              item.is_confirmed === 0,
          )
          .map(({ id, card_number }) => ({ id, card_number }));
        return [cards, []];
      }
      if (sql.startsWith("SELECT COUNT(*) AS confirmed_count FROM bingo_player_cards")) {
        const [roomId, userId] = params;
        const confirmed_count = state.cards.filter(
          (item) =>
            item.room_id === Number(roomId) &&
            item.user_id === Number(userId) &&
            item.is_confirmed === 1,
        ).length;
        return [[{ confirmed_count }], []];
      }
      if (sql.startsWith("SELECT MAX(prize) AS prize FROM bingo_player_cards")) {
        const prize = Math.max(0, ...state.cards.map((card) => card.prize));
        return [[{ prize }], []];
      }
      if (sql.startsWith("SELECT card FROM fixed_cards")) {
        const card = state.fixedCards.get(Number(params[0]));
        return [[card ? { card } : undefined].filter(Boolean), []];
      }
      if (sql.startsWith("INSERT INTO bingo_player_cards")) {
        const [roomId, userId, cardNumber, card] = params;
        const inserted = {
          id: state.nextCardId++,
          room_id: Number(roomId),
          user_id: Number(userId),
          card_number: Number(cardNumber),
          card,
          is_confirmed: 0,
          prize: 0,
        };
        state.cards.push(inserted);
        return [{ insertId: inserted.id }, []];
      }
      if (sql.startsWith("DELETE FROM bingo_player_cards")) {
        const deletedIds = sql.includes(" IN ")
          ? params.map(Number)
          : [Number(params[0])];
        state.cards = state.cards.filter((card) => !deletedIds.includes(card.id));
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("SELECT card_number, card FROM bingo_player_cards")) {
        const [roomId, userId] = params;
        const card = state.cards.find(
          (item) =>
            item.room_id === Number(roomId) &&
            item.user_id === Number(userId),
        );
        return [[card ? { card_number: card.card_number, card: card.card } : undefined].filter(Boolean), []];
      }
      if (sql.startsWith("SELECT main_balance FROM users")) {
        return [[state.user], []];
      }
      if (sql.startsWith("SELECT main_balance, bonus_balance FROM users")) {
        return [[state.user], []];
      }
      if (sql.startsWith("UPDATE users SET bonus_balance")) {
        state.user.bonus_balance -= Number(params[0]);
        state.user.main_balance -= Number(params[1]);
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("UPDATE users SET main_balance = main_balance + ?")) {
        state.user.main_balance += Number(params[0]);
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("UPDATE bingo_player_cards SET is_confirmed = 1")) {
        const [roomId, userId] = params;
        state.cards.forEach((card) => {
          if (
            card.room_id === Number(roomId) &&
            card.user_id === Number(userId) &&
            card.is_confirmed === 0
          ) {
            card.is_confirmed = 1;
          }
        });
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("SELECT COUNT(*) AS count FROM bingo_player_cards")) {
        const [roomId] = params;
        const count = state.cards.filter(
          (card) => card.room_id === Number(roomId) && card.is_confirmed === 1,
        ).length;
        return [[{ count }], []];
      }
      if (sql.startsWith("SELECT COUNT(DISTINCT user_id) AS count")) {
        const [roomId] = params;
        const userIds = new Set(
          state.cards
            .filter(
              (card) =>
                card.room_id === Number(roomId) && card.is_confirmed === 1,
            )
            .map((card) => card.user_id),
        );
        return [[{ count: userIds.size }], []];
      }
      if (sql.startsWith("UPDATE bingo_players SET selected_number")) {
        const [selectedNumber, card, roomIdOrPlayerId, userId] = params;
        const player = userId === undefined
          ? state.players.find((item) => item.id === Number(roomIdOrPlayerId))
          : state.players.find(
              (item) =>
                item.room_id === Number(roomIdOrPlayerId) &&
                item.user_id === Number(userId),
            );
        if (player) {
          player.selected_number = selectedNumber;
          player.card = card;
        }
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("UPDATE bingo_player_cards SET prize")) {
        const [prize, roomId] = params;
        state.cards.forEach((card) => {
          if (
            card.room_id === Number(roomId) &&
            card.is_confirmed === 1
          ) {
            card.prize = Number(prize);
          }
        });
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("UPDATE bingo_players bp LEFT JOIN")) {
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  return { connection, state };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

function request(body = {}, userId = 1) {
  return { body: { room_id: 5, ...body }, user: { id: userId } };
}

test("card selection toggles a pending choice and enforces the four-card limit", async () => {
  const database = createDatabase();
  activeDatabase = database;

  for (let cardNumber = 1; cardNumber <= 4; cardNumber += 1) {
    const res = createResponse();
    await selectCard(request({ card_number: cardNumber }), res);
    assert.equal(res.statusCode, 200);
  }
  const limitResponse = createResponse();
  await selectCard(request({ card_number: 5 }), limitResponse);
  assert.equal(limitResponse.statusCode, 400);
  assert.equal(database.state.cards.length, 4);

  const res = createResponse();
  await selectCard(request({ card_number: 2 }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.selected, false);
  assert.equal(database.state.cards.length, 3);
});

test("a pending card number remains available to other players", async () => {
  const database = createDatabase({
    cards: [
      {
        id: 8,
        room_id: 5,
        user_id: 2,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 0,
        prize: 0,
      },
    ],
  });
  activeDatabase = database;
  const res = createResponse();

  await selectCard(request({ card_number: 12 }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(database.state.cards.length, 2);
  assert.ok(database.state.cards.every((card) => card.is_confirmed === 0));
});

test("a confirmed card number cannot be selected by another player", async () => {
  const database = createDatabase({
    cards: [
      {
        id: 8,
        room_id: 5,
        user_id: 2,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 1,
        prize: 0,
      },
    ],
  });
  activeDatabase = database;
  const res = createResponse();

  await selectCard(request({ card_number: 12 }), res);

  assert.equal(res.statusCode, 400);
  assert.equal(database.state.cards.length, 1);
});

test("confirmation rejects a pending card already confirmed by another player", async () => {
  const database = createDatabase({
    user: { main_balance: 100, bonus_balance: 0 },
    cards: [
      {
        id: 8,
        room_id: 5,
        user_id: 2,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 1,
        prize: 0,
      },
      {
        id: 9,
        room_id: 5,
        user_id: 1,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 0,
        prize: 0,
      },
    ],
  });
  activeDatabase = database;
  const res = createResponse();

  await confirmCard(request(), res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /card number 12 was confirmed by another player/i);
  assert.equal(database.state.user.main_balance, 100);
  assert.equal(
    database.state.cards.find((card) => card.user_id === 1).is_confirmed,
    0,
  );
});

test("confirming a card removes the same pending card from other players", async () => {
  const database = createDatabase({
    user: { main_balance: 100, bonus_balance: 0 },
    players: [
      { id: 77, room_id: 5, user_id: 1, prize: 0 },
      { id: 78, room_id: 5, user_id: 2, prize: 0 },
    ],
    cards: [
      {
        id: 8,
        room_id: 5,
        user_id: 1,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 0,
        prize: 0,
      },
      {
        id: 9,
        room_id: 5,
        user_id: 2,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 0,
        prize: 0,
      },
      {
        id: 10,
        room_id: 5,
        user_id: 2,
        card_number: 13,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 0,
        prize: 0,
      },
    ],
  });
  activeDatabase = database;
  const res = createResponse();

  await confirmCard(request(), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    database.state.cards
      .filter((card) => card.user_id === 2)
      .map((card) => card.card_number),
    [13],
  );
  const otherPlayer = database.state.players.find(
    (player) => player.user_id === 2,
  );
  assert.equal(otherPlayer.selected_number, 13);
  assert.equal(
    otherPlayer.card,
    database.state.cards.find((card) => card.user_id === 2).card,
  );
});

test("taken-number list includes confirmed cards only", async () => {
  databaseQuery = async (sql, params) => {
    assert.match(sql, /is_confirmed = 1/);
    assert.deepEqual(params, ["5"]);
    return [[{ card_number: 12 }], []];
  };
  const res = createResponse();

  await getTakenNumbers({ params: { room_id: "5" } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { taken: [12] });
});

test("confirmation charges every selected card in one transaction", async () => {
  const database = createDatabase({
    user: { main_balance: 50, bonus_balance: 5 },
    cards: [1, 2].map((cardNumber) => ({
      id: cardNumber,
      room_id: 5,
      user_id: 1,
      card_number: cardNumber,
      card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
      is_confirmed: 0,
      prize: 0,
    })),
  });
  activeDatabase = database;
  const res = createResponse();

  await confirmCard(request(), res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.confirmedCardCount, 2);
  assert.equal(database.state.user.bonus_balance, 0);
  assert.equal(database.state.user.main_balance, 35);
  assert.ok(database.state.cards.every((card) => card.is_confirmed === 1));
  assert.ok(database.state.cards.every((card) => card.prize === 16));
});

test("confirmed card cancellation refunds once and deletes the reservation", async () => {
  const database = createDatabase({
    cards: [
      {
        id: 9,
        room_id: 5,
        user_id: 1,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 1,
        prize: 8,
      },
    ],
  });
  activeDatabase = database;
  const res = createResponse();

  await cancelCard(request({ card_number: 12 }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.refund, 10);
  assert.equal(database.state.user.main_balance, 22);
  assert.equal(database.state.cards.length, 0);

  const duplicateResponse = createResponse();
  await cancelCard(request({ card_number: 12 }), duplicateResponse);
  assert.equal(duplicateResponse.statusCode, 404);
  assert.equal(database.state.user.main_balance, 22);
});

test("confirmed cards cannot be canceled after the room starts", async () => {
  const database = createDatabase({
    room: { status: "started", entry_fee: 10 },
    cards: [
      {
        id: 9,
        room_id: 5,
        user_id: 1,
        card_number: 12,
        card: JSON.stringify({ B: [1], I: [2], N: [3], G: [4], O: [5] }),
        is_confirmed: 1,
        prize: 8,
      },
    ],
  });
  activeDatabase = database;
  const res = createResponse();

  await cancelCard(request({ card_number: 12 }), res);

  assert.equal(res.statusCode, 400);
  assert.equal(database.state.user.main_balance, 12);
  assert.equal(database.state.cards.length, 1);
});
