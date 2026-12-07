const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const dbPath = require.resolve("../config/db");
let connection;
let connectionRequests;
const dbModule = new Module(dbPath);
dbModule.filename = dbPath;
dbModule.loaded = true;
dbModule.exports = {
  getConnection: async () => {
    connectionRequests += 1;
    return connection;
  },
};
require.cache[dbPath] = dbModule;

const { createDirectWithdrawRequest } = require("../controllers/withdrawController");

function createConnection(balance = 500) {
  const queries = [];
  const calls = { committed: 0, rolledBack: 0 };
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
    release: () => {},
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("SELECT phone, main_balance")) {
        return [[{ phone: "0912345678", main_balance: balance }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
  };
}

test("direct withdrawal saves recipient details and deducts balance in one transaction", async () => {
  connectionRequests = 0;
  connection = createConnection();

  const result = await createDirectWithdrawRequest({
    userId: 7,
    amount: "125",
    method: "cbebirr",
    recipientAccountNumber: "1000370116327",
    recipientAccountHolder: "Desalegn Kerie",
  });

  const insert = connection.queries.find(({ sql }) =>
    sql.includes("INSERT INTO direct_withdraws"),
  );
  assert.deepEqual(result, {
    phone: "0912345678",
    amount: 125,
    method: "cbebirr",
  });
  assert.deepEqual(insert.params, [
    "0912345678",
    125,
    "cbebirr",
    "0912345678",
    "1000370116327",
    "Desalegn Kerie",
  ]);
  assert.equal(connection.calls.committed, 1);
  assert.equal(connection.calls.rolledBack, 0);
});

test("direct withdrawal enforces the minimum before opening a database connection", async () => {
  connectionRequests = 0;

  await assert.rejects(
    createDirectWithdrawRequest({
      userId: 7,
      amount: 99,
      method: "telebirr",
    }),
    { status: 400, message: "Minimum withdraw is 100 ETB" },
  );
  assert.equal(connectionRequests, 0);
});

test("direct withdrawal rolls back when the balance is insufficient", async () => {
  connectionRequests = 0;
  connection = createConnection(99);

  await assert.rejects(
    createDirectWithdrawRequest({
      userId: 7,
      amount: 100,
      method: "telebirr",
      recipientPhone: "0912345678",
    }),
    { status: 400, message: "Insufficient Balance" },
  );
  assert.equal(connection.calls.committed, 0);
  assert.equal(connection.calls.rolledBack, 1);
  assert.equal(
    connection.queries.some(({ sql }) => sql.includes("INSERT INTO direct_withdraws")),
    false,
  );
});
