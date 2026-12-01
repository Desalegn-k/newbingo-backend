const { Bot, InlineKeyboard, Keyboard } = require("grammy");
const User = require("../models/userModel");
const { normalizeTelegramPhone } = require("../utils/phoneValidation");

function getFrontendUrl(path) {
  const configuredUrl = process.env.FRONTEND_URL;
  if (!configuredUrl) return null;

  try {
    const base = new URL(configuredUrl);
    if (base.protocol !== "https:") return null;
    return new URL(path, base).toString();
  } catch {
    return null;
  }
}

function getMainMenuKeyboard() {
  const playUrl = getFrontendUrl("/play");
  const depositUrl = getFrontendUrl("/deposit");
  const withdrawUrl = getFrontendUrl("/withdraw");
  const profileUrl = getFrontendUrl("/profile");

  if (!playUrl || !depositUrl || !withdrawUrl || !profileUrl) return null;

  return new InlineKeyboard()
    .webApp("🎱 Play Bingo", playUrl)
    .webApp("💰 Deposit", depositUrl)
    .row()
    .webApp("💸 Withdraw", withdrawUrl)
    .webApp("📜 History / Profile", profileUrl);
}

async function showMainMenu(ctx, user) {
  const keyboard = getMainMenuKeyboard();
  if (!keyboard) {
    await ctx.reply(
      "The Mini App is not configured yet. Please try again later.",
      { reply_markup: { remove_keyboard: true } },
    );
    return;
  }

  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  await ctx.reply(
    `Welcome to Desu Bingo, ${name || user.username}!\n\n` +
      `📱 Phone: ${user.phone}\n` +
      `💰 Main balance: ${user.main_balance}\n` +
      `🎁 Bonus balance: ${user.bonus_balance}`,
    { reply_markup: keyboard },
  );
}

function getContactKeyboard() {
  return new Keyboard()
    .requestContact("📱 Share Phone Number")
    .resized()
    .oneTime();
}

function startTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.info("Telegram bot is disabled: TELEGRAM_BOT_TOKEN is not set.");
    return null;
  }

  const bot = new Bot(token);

  bot.command("start", async (ctx) => {
    if (!ctx.from) return;
    if (ctx.chat.type !== "private") {
      await ctx.reply("Please open a private chat with this bot to register.");
      return;
    }
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user);
      return;
    }

    await ctx.reply(
      "Welcome to Desu Bingo! Share your own phone number to register and open the Mini App.",
      { reply_markup: getContactKeyboard() },
    );
  });

  bot.command("menu", async (ctx) => {
    if (!ctx.from) return;
    if (ctx.chat.type !== "private") {
      await ctx.reply("Please open a private chat with this bot to use the menu.");
      return;
    }
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user);
      return;
    }

    await ctx.reply(
      "Please register first by sharing your own phone number.",
      { reply_markup: getContactKeyboard() },
    );
  });

  bot.on("message:contact", async (ctx) => {
    const contact = ctx.message.contact;
    if (
      ctx.chat.type !== "private" ||
      !ctx.from ||
      contact.user_id !== ctx.from.id
    ) {
      await ctx.reply(
        "Please share your own phone number using the button below.",
        { reply_markup: getContactKeyboard() },
      );
      return;
    }

    const phone = normalizeTelegramPhone(contact.phone_number);
    if (!phone) {
      await ctx.reply(
        "That phone number could not be validated. Please share a valid number.",
        { reply_markup: getContactKeyboard() },
      );
      return;
    }

    let user;
    try {
      user = await User.upsertTelegramUser({
        telegramId: ctx.from.id,
        firstName: ctx.from.first_name,
        lastName: ctx.from.last_name || null,
        username: ctx.from.username || null,
        phone,
        initialBonusBalance: process.env.INITIAL_BONUS_BALANCE,
      });
    } catch (error) {
      console.error("Telegram account registration failed:", error.message);
      await ctx.reply("Registration could not be completed. Please try again.");
      return;
    }

    await ctx.reply("Your account is ready.", {
      reply_markup: { remove_keyboard: true },
    });
    await showMainMenu(ctx, user);
  });

  bot.catch((error) => {
    console.error("Telegram update failed:", error.message);
  });

  bot.start().catch((error) => {
    console.error("Telegram bot polling failed:", error.message);
  });
  console.info("Telegram bot polling is enabled.");
  return bot;
}

module.exports = { startTelegramBot };
