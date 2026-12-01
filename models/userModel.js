const db = require("../config/db");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");

function getInitialBonusBalance(value) {
  const parsed = value === undefined || value === "" ? 10 : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error("INITIAL_BONUS_BALANCE must be a non-negative number");
  }
  return parsed;
}

function makeReferralCode() {
  return crypto.randomBytes(5).toString("hex").slice(0, 9);
}

const User = {
  create: async ({ username, phone, email, password, otp, referral_code }) => {
    const sql = `
      INSERT INTO users (username, phone, email, password, otp, referral_code)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    await db.query(sql, [username, phone, email, password, otp, referral_code]);
  },

  findByPhone: async (phone) => {
    const [rows] = await db.query("SELECT * FROM users WHERE phone = ?", [
      phone,
    ]);
    return rows;
  },

  verifyOTP: async (phone, otp) => {
    const [result] = await db.query(
      "UPDATE users SET is_verified = TRUE WHERE phone = ? AND otp = ?",
      [phone, otp]
    );
    return result;
  },

  findVerifiedByTelegramId: async (telegramId) => {
    const [rows] = await db.query(
      `SELECT id, telegram_id, username, first_name, last_name,
              telegram_username, phone, main_balance, bonus_balance, is_verified
       FROM users
       WHERE telegram_id = ? AND is_verified = 1
         AND phone IS NOT NULL AND phone <> ''
       LIMIT 1`,
      [String(telegramId)],
    );
    return rows[0] || null;
  },

  upsertTelegramUser: async ({
    telegramId,
    firstName,
    lastName,
    username,
    phone,
    initialBonusBalance,
  }) => {
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [matches] = await connection.query(
        `SELECT id, telegram_id, phone
         FROM users
         WHERE telegram_id = ? OR phone = ?
         FOR UPDATE`,
        [String(telegramId), phone],
      );

      const telegramMatch = matches.find(
        (row) => String(row.telegram_id) === String(telegramId),
      );
      const phoneMatch = matches.find(
        (row) => String(row.phone) === String(phone),
      );
      if (
        (telegramMatch && phoneMatch && telegramMatch.id !== phoneMatch.id) ||
        (phoneMatch?.telegram_id &&
          String(phoneMatch.telegram_id) !== String(telegramId))
      ) {
        throw new Error("This phone number is linked to another Telegram account");
      }

      let userId;
      if (telegramMatch || phoneMatch) {
        userId = (telegramMatch || phoneMatch).id;
        await connection.query(
          `UPDATE users
           SET telegram_id = ?, telegram_username = ?, first_name = ?,
               last_name = ?, phone = ?, is_verified = 1,
               main_balance = COALESCE(main_balance, 0),
               bonus_balance = COALESCE(bonus_balance, ?)
           WHERE id = ?`,
          [
            String(telegramId),
            username,
            firstName,
            lastName,
            phone,
            getInitialBonusBalance(initialBonusBalance),
            userId,
          ],
        );
      } else {
        const passwordHash = await bcrypt.hash(
          crypto.randomBytes(32).toString("hex"),
          10,
        );
        const referralCode = makeReferralCode();
        let appUsername = username || `tg_${telegramId}`;
        const [usernameMatches] = await connection.query(
          "SELECT id FROM users WHERE username = ? LIMIT 1",
          [appUsername],
        );
        if (usernameMatches.length > 0) appUsername = `tg_${telegramId}`;
        const bonusBalance = getInitialBonusBalance(initialBonusBalance);
        const [result] = await connection.query(
          `INSERT INTO users
             (username, phone, email, password, otp, referral_code, is_verified,
              telegram_id, telegram_username, first_name, last_name,
              main_balance, bonus_balance)
           VALUES (?, ?, NULL, ?, NULL, ?, 1, ?, ?, ?, ?, 0, ?)`,
          [
            appUsername,
            phone,
            passwordHash,
            referralCode,
            String(telegramId),
            username,
            firstName,
            lastName,
            bonusBalance,
          ],
        );
        userId = result.insertId;
      }

      const [[user]] = await connection.query(
        `SELECT id, telegram_id, username, first_name, last_name,
                telegram_username, phone, main_balance, bonus_balance, is_verified
         FROM users WHERE id = ?`,
        [userId],
      );
      await connection.commit();
      return user;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  },
};

module.exports = User;
