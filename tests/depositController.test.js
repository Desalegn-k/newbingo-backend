const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const dbPath = require.resolve("../config/db");
let connection;
let rejectionResult;
let rejectionQuery;
let adminRows;
let adminQuery;
let pendingDeposit;
let notificationUsers;
let sentMessages;
const dbModule = new Module(dbPath);
dbModule.filename = dbPath;
dbModule.loaded = true;
dbModule.exports = {
  getConnection: async () => connection,
  query: async (...args) => {
    if (args[0].includes("UPDATE transactions")) {
      rejectionQuery = args;
      return [rejectionResult, []];
    }
    if (args[0].includes("SELECT user_id, amount")) {
      return [[pendingDeposit].filter(Boolean), []];
    }
    if (args[0].includes("SELECT telegram_id")) {
      return [notificationUsers, []];
    }
    adminQuery = args;
    return [adminRows, []];
  },
};
require.cache[dbPath] = dbModule;

const {
  confirmDeposit,
  getPendingDeposits,
  rejectDeposit,
} = require("../controllers/depositController");
const { setTelegramBot } = require("../services/telegramNotifications");

function createConnection(transaction) {
  const queries = [];
  const calls = { committed: 0, rolledBack: 0, released: 0 };
  return {
    queries,
    calls,
    beginTransaction: async () => {},
    commit: async () => {
      calls.committed += 1;
    },
    rollback: async () => {
      calls.rolledBack += 1;
    },
    release: () => {
      calls.released += 1;
    },
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("SELECT * FROM transactions")) {
        return [[transaction], []];
      }
      return [{ affectedRows: 1 }, []];
    },
  };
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

function configureTestTelegramBot() {
  sentMessages = [];
  notificationUsers = [{ telegram_id: "tg-user-7" }];
  setTelegramBot({
    api: {
      sendMessage: async (telegramId, message) => {
        sentMessages.push({ telegramId, message });
      },
    },
  });
}

test("deposit approval credits balance and stores approved status atomically", async () => {
  configureTestTelegramBot();
  connection = createConnection({
    id: 11,
    type: "deposit",
    amount: 125,
    user_id: 7,
    status: "pending",
  });
  const response = createResponse();

  await confirmDeposit({ body: { transactionId: 11 } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(connection.calls.committed, 1);
  assert.equal(connection.calls.rolledBack, 0);
  assert.equal(connection.calls.released, 1);
  assert.equal(
    connection.queries.some(
      ({ sql }) =>
        sql.includes("UPDATE users SET main_balance = main_balance + ?") ,
    ),
    true,
  );
  assert.equal(
    connection.queries.some(({ sql }) =>
      sql.includes("SET status = 'approved'"),
    ),
    true,
  );
  assert.match(sentMessages[0].message, /APPROVED/);
  assert.match(sentMessages[0].message, /125 ETB/);
});

test("deposit approval does not credit a transaction that is not pending", async () => {
  connection = createConnection({
    id: 11,
    type: "deposit",
    amount: 125,
    user_id: 7,
    status: "rejected",
  });
  const response = createResponse();

  await confirmDeposit({ body: { transactionId: 11 } }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(connection.calls.committed, 0);
  assert.equal(connection.calls.rolledBack, 1);
  assert.equal(
    connection.queries.some(({ sql }) => sql.includes("UPDATE users")),
    false,
  );
});

test("deposit rejection changes only a pending deposit", async () => {
  configureTestTelegramBot();
  pendingDeposit = { user_id: 7, amount: 125 };
  rejectionResult = { affectedRows: 1 };
  rejectionQuery = null;
  const response = createResponse();

  await rejectDeposit({ body: { transactionId: 11 } }, response);

  assert.equal(response.statusCode, 200);
  assert.match(rejectionQuery[0], /status = 'rejected'/);
  assert.match(rejectionQuery[0], /type = 'deposit' AND status = 'pending'/);
  assert.deepEqual(rejectionQuery[1], [11]);
  assert.match(sentMessages[0].message, /REJECTED/);
  assert.match(sentMessages[0].message, /125 ETB/);

  rejectionResult = { affectedRows: 0 };
  const alreadyProcessedResponse = createResponse();
  await rejectDeposit({ body: { transactionId: 11 } }, alreadyProcessedResponse);
  assert.equal(alreadyProcessedResponse.statusCode, 400);
});

test("admin deposit list includes pending, approved, and rejected rows", async () => {
  adminRows = [
    { id: 11, status: "pending" },
    { id: 12, status: "approved" },
    { id: 13, status: "rejected" },
  ];
  const response = createResponse();

  await getPendingDeposits({}, response);

  assert.deepEqual(response.body, adminRows);
  assert.match(adminQuery[0], /WHERE transactions\.type = 'deposit'/);
  assert.doesNotMatch(adminQuery[0], /transactions\.status\s*=\s*'pending'/);
});
