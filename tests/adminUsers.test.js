const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

const dbPath = require.resolve("../config/db");
const queries = [];
let queryHandler;
const dbModule = new Module(dbPath);
dbModule.filename = dbPath;
dbModule.loaded = true;
dbModule.exports = {
  query: async (sql, params) => {
    queries.push({ sql, params });
    return queryHandler(sql, params);
  },
};
require.cache[dbPath] = dbModule;

const {
  deleteUserByAdmin,
  getAllUsers,
  updateUserByAdmin,
} = require("../controllers/userController");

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

function validUpdate() {
  return {
    username: "Updated User",
    email: "updated@example.com",
    phone: "+251912345678",
    main_balance: "15.5",
    bonus_balance: "2",
    role: "user",
    is_verified: true,
  };
}

test("admin user list does not return credential fields", async () => {
  queries.length = 0;
  queryHandler = async () => [[{ id: 2, username: "Player" }], []];
  const res = createResponse();
  await getAllUsers({}, res);

  assert.equal(res.statusCode, 200);
  assert.doesNotMatch(queries[0].sql, /SELECT\s+\*/i);
  assert.doesNotMatch(queries[0].sql, /password|otp/i);
});

test("admin user update validates fields and only updates the allowlisted columns", async () => {
  queries.length = 0;
  queryHandler = async (sql) => {
    if (sql.includes("WHERE id = ? LIMIT 1")) return [[{ id: 2 }], []];
    if (sql.includes("WHERE id <> ?")) return [[], []];
    if (sql.startsWith("UPDATE users")) return [{ affectedRows: 1 }, []];
    throw new Error(`Unexpected query: ${sql}`);
  };

  const res = createResponse();
  await updateUserByAdmin(
    {
      params: { id: "2" },
      user: { id: 1 },
      body: validUpdate(),
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  const updateQuery = queries.find(({ sql }) => sql.startsWith("UPDATE users"));
  assert.ok(updateQuery);
  assert.match(updateQuery.sql, /username = \?, email = \?, phone = \?/);
  assert.doesNotMatch(updateQuery.sql, /password|otp|telegram_id/);
});

test("admin user update rejects invalid balances before querying the database", async () => {
  queries.length = 0;
  const res = createResponse();
  await updateUserByAdmin(
    {
      params: { id: "2" },
      user: { id: 1 },
      body: { ...validUpdate(), main_balance: "-1" },
    },
    res,
  );

  assert.equal(res.statusCode, 400);
  assert.equal(queries.length, 0);
});

test("admin cannot delete their own account", async () => {
  queries.length = 0;
  const res = createResponse();
  await deleteUserByAdmin({ params: { id: "1" }, user: { id: 1 } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(queries.length, 0);
});

test("admin user deletion reports related-record conflicts", async () => {
  queryHandler = async () => {
    const error = new Error("Referenced row");
    error.code = "ER_ROW_IS_REFERENCED_2";
    throw error;
  };
  const res = createResponse();
  await deleteUserByAdmin({ params: { id: "2" }, user: { id: 1 } }, res);

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /related records/);
});
