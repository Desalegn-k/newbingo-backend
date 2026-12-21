const db = require("../config/db");

let telegramApi = null;

function setTelegramBot(bot) {
  telegramApi = bot?.api || null;
}

async function notifyDepositDecision(userId, status, amount) {
  if (!telegramApi) {
    console.error("Telegram deposit notification was not sent: bot is unavailable.");
    return false;
  }

  if (status !== "approved" && status !== "rejected") {
    console.error(`Telegram deposit notification has invalid status: ${status}`);
    return false;
  }

  try {
    const [users] = await db.query(
      `SELECT telegram_id
       FROM users
       WHERE id = ? AND is_verified = 1
         AND telegram_id IS NOT NULL`,
      [userId],
    );
    const telegramId = users[0]?.telegram_id;
    if (!telegramId) {
      console.warn(
        `Telegram deposit notification was not sent: user ${userId} has no verified Telegram account.`,
      );
      return false;
    }

    const approved = status === "approved";
    const statusLabel = approved
      ? "✅APPROVED / ጸድቋል"
      : "❌REJECTED / ውድቅ ተደርጓል";
    const amountLabel = Number(amount).toLocaleString("en-US", {
      maximumFractionDigits: 2,
    });
    const message = [
      `💵Deposit request update / የተቀማጭ ብር ጥያቄ\n`,
      `📊Status / ሁኔታ: ${statusLabel}`,
      `💰Amount / መጠን: ${amountLabel} ETB\n 👉/start bot`,
      approved
        ? "\n✅The amount has been added to your balance. / ገንዘቡ ወደ ቀሪ ሂሳብዎ ተጨምሯል።\n"
        : "If you need help, please contact support. / እርዳታ ከፈለጉ እባክዎ እዚህ ጋ ይላኩልን።",
      `Support / ድጋፍ: https://t.me/BrightBingoSupporter`,
    ].join("\n");

    await telegramApi.sendMessage(String(telegramId), message);
    return true;
  } catch (error) {
    console.error(
      `Telegram deposit notification failed for user ${userId}:`,
      error,
    );
    return false;
  }
}

module.exports = { notifyDepositDecision, setTelegramBot };
