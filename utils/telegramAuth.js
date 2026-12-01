const crypto = require("crypto");

const MAX_INIT_DATA_AGE_SECONDS = 24 * 60 * 60;

function verifyTelegramInitData(initData, botToken = process.env.TELEGRAM_BOT_TOKEN) {
  if (
    typeof initData !== "string" ||
    !initData ||
    initData.length > 16_384 ||
    !botToken
  ) {
    return null;
  }

  const params = new URLSearchParams(initData);
  const values = new Map();
  for (const [key, value] of params.entries()) {
    if (values.has(key)) return null;
    values.set(key, value);
  }

  const receivedHash = values.get("hash");
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) return null;

  const authDate = Number(values.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(authDate) ||
    authDate > now + 60 ||
    now - authDate > MAX_INIT_DATA_AGE_SECONDS
  ) {
    return null;
  }

  const dataCheckString = [...values.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest();
  const suppliedHash = Buffer.from(receivedHash, "hex");

  if (
    suppliedHash.length !== calculatedHash.length ||
    !crypto.timingSafeEqual(suppliedHash, calculatedHash)
  ) {
    return null;
  }

  try {
    const user = JSON.parse(values.get("user"));
    if (!user || !Number.isSafeInteger(user.id)) return null;
    return user;
  } catch {
    return null;
  }
}

module.exports = { verifyTelegramInitData };
