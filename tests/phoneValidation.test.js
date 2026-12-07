const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeTelegramPhone,
  validatePhoneByCountry,
} = require("../utils/phoneValidation");

test("accepts Ethiopian Ethio telecom and Safaricom numbers", () => {
  assert.equal(validatePhoneByCountry("+251912345678"), true);
  assert.equal(validatePhoneByCountry("+251712345678"), true);
  assert.equal(normalizeTelegramPhone("0712345678"), "+251712345678");
  assert.equal(normalizeTelegramPhone("251712345678"), "+251712345678");
});

test("rejects Ethiopian mobile numbers with unsupported prefixes or lengths", () => {
  assert.equal(validatePhoneByCountry("+251612345678"), false);
  assert.equal(validatePhoneByCountry("+25171234567"), false);
  assert.equal(normalizeTelegramPhone("071234567"), null);
});
