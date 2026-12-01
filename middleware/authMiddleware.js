const jwt = require("jsonwebtoken");
const db = require("../config/db");
const { verifyTelegramInitData } = require("../utils/telegramAuth");

const jwtSecret = () => {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }
  return process.env.JWT_SECRET;
};

async function findTelegramAccount(telegramId) {
  const [rows] = await db.query(
    `SELECT id, telegram_id, username, first_name, last_name,
            telegram_username, phone, main_balance, bonus_balance, role,
            is_verified
     FROM users
     WHERE telegram_id = ? AND is_verified = 1
     LIMIT 1`,
    [String(telegramId)],
  );
  return rows[0] || null;
}

async function authenticateTelegramInitData(initData) {
  const telegramUser = verifyTelegramInitData(initData);
  if (!telegramUser) {
    return { error: "invalid" };
  }

  const user = await findTelegramAccount(telegramUser.id);
  if (!user || !user.phone) {
    return { error: "unregistered" };
  }

  return { user };
}

exports.authenticateTelegramInitData = authenticateTelegramInitData;
exports.jwtSecret = jwtSecret;

exports.verifyToken = async (req, res, next) => {
  const initData = req.get("x-telegram-init-data");
  if (initData) {
    try {
      const result = await authenticateTelegramInitData(initData);
      if (result.error === "unregistered") {
        return res.status(404).json({
          success: false,
          message: "Register with the bot before opening the Mini App.",
        });
      }
      if (result.error) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired Telegram Web App data.",
        });
      }

      req.user = result.user;
      req.user.telegramId = String(result.user.telegram_id);
      return next();
    } catch (error) {
      console.error("Telegram authentication failed:", error.message);
      return res.status(500).json({
        success: false,
        message: "Unable to authenticate Telegram account.",
      });
    }
  }

  const authHeader = req.get("authorization");
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Access denied. Authentication is required.",
    });
  }

  try {
    req.user = jwt.verify(token, jwtSecret());
    return next();
  } catch (error) {
    console.error("Invalid bearer token:", error.message);
    return res.status(403).json({
      success: false,
      message: "Invalid or expired token.",
    });
  }
};
