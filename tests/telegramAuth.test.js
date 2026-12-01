const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { verifyTelegramInitData } = require("../utils/telegramAuth");

const botToken = "test-bot-token";

function createInitData(authDate = Math.floor(Date.now() / 1000)) {
  const values = new Map([
    ["auth_date", String(authDate)],
    ["query_id", "AAEAAExample"],
    ["user", JSON.stringify({ id: 123456789, first_name: "Player" })],
  ]);
  const checkString = [...values.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const hash = crypto
    .createHmac("sha256", secretKey)
    .update(checkString)
    .digest("hex");

  return new URLSearchParams([...values, ["hash", hash]]).toString();
}

test("accepts a signed and current Telegram initData payload", () => {
  const user = verifyTelegramInitData(createInitData(), botToken);
  assert.equal(user.id, 123456789);
});

test("rejects modified and expired Telegram initData payloads", () => {
  const valid = createInitData();
  assert.equal(
    verifyTelegramInitData(valid.replace("Player", "Spoofed"), botToken),
    null,
  );
  assert.equal(
    verifyTelegramInitData(
      createInitData(Math.floor(Date.now() / 1000) - 25 * 60 * 60),
      botToken,
    ),
    null,
  );
});
