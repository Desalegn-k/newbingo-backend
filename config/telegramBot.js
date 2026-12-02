const { Bot, InlineKeyboard, Keyboard } = require("grammy");
const User = require("../models/userModel");
const { normalizeTelegramPhone } = require("../utils/phoneValidation");

const SUPPORT_URL = "https://t.me/BrightBingoSupporter";
const userLanguages = new Map();

const translations = {
  en: {
    menuUnavailable: "The Mini App is not configured yet. Please try again later.",
    welcome: (name, user) =>
      `Welcome to Bright Bingo, ${name || user.username}!\n\n` +
      `📱 Phone: ${user.phone}\n` +
      `💰 Main balance: ${user.main_balance}\n` +
      `🎁 Bonus balance: ${user.bonus_balance}`,
    play: "🎱 Play Bingo",
    deposit: "💰 Deposit",
    withdraw: "💸 Withdraw",
    profile: "📜 History / Profile",
    mainMenu: "🔄 Restart Menu",
    changeLanguage: "🌐 Change Language",
    support: "🆘 Support",
    chooseLanguage: "Choose your language:",
    languageChanged: "Language updated.",
    english: "English",
    amharic: "አማርኛ",
    privateStart: "Please open a private chat with this bot to register.",
    privateMenu: "Please open a private chat with this bot to use the menu.",
    register: "Welcome to Briht Bingo! Share your own phone number to register and open the Mini App.",
    registerFirst: "Please register first by sharing your own phone number.",
    sharePhone: "📱 Share Phone Number",
    shareOwnPhone: "Please share your own phone number using the button below.",
    invalidPhone: "That phone number could not be validated. Please share a valid number.",
    registrationFailed: "Registration could not be completed. Please try again.",
    accountReady: "Your account is ready.",
  },
  am: {
    menuUnavailable: "Mini App አልተዘጋጀም። እባክዎ ቆይተው እንደገና ይሞክሩ።",
    welcome: (name, user) =>
      `ወደ Bright Bingo እንኳን በደህና መጡ፣ ${name || user.username}!\n\n` +
      `📱 ስልክ: ${user.phone}\n` +
      `💰 ዋና ቀሪ ሂሳብ: ${user.main_balance}\n` +
      `🎁 የቦነስ ቀሪ ሂሳብ: ${user.bonus_balance}`,
    play: "🎱 ቢንጎ ይጫወቱ",
    deposit: "💰 ገንዘብ ያስገቡ",
    withdraw: "💸 ገንዘብ ያውጡ",
    profile: "📜 ታሪክ / መገለጫ",
    mainMenu: "🔄 ዋና ማውጫ",
    changeLanguage: "🌐 ቋንቋ ቀይር",
    support: "🆘 ድጋፍ",
    chooseLanguage: "የሚፈልጉትን ቋንቋ ይምረጡ፦",
    languageChanged: "ቋንቋው ተቀይሯል።",
    english: "English",
    amharic: "አማርኛ",
    privateStart: "ለመመዝገብ እባክዎ ከቦቱ ጋር በግል ውይይት ይክፈቱ።",
    privateMenu: "ማውጫውን ለመጠቀም እባክዎ ከቦቱ ጋር በግል ውይይት ይክፈቱ።",
    register: "ወደ Bright Bingo እንኳን በደህና መጡ! ለመመዝገብና Mini App ለመክፈት የራስዎን ስልክ ቁጥር ያጋሩ።",
    registerFirst: "እባክዎ የራስዎን ስልክ ቁጥር በማጋራት መጀመሪያ ይመዝገቡ።",
    sharePhone: "📱 ስልክ ቁጥር ያጋሩ",
    shareOwnPhone: "እባክዎ ከታች ባለው ቁልፍ የራስዎን ስልክ ቁጥር ያጋሩ።",
    invalidPhone: "የስልክ ቁጥሩ ማረጋገጥ አልተቻለም። እባክዎ ትክክለኛ ቁጥር ያጋሩ።",
    registrationFailed: "ምዝገባው አልተሳካም። እባክዎ እንደገና ይሞክሩ።",
    accountReady: "መለያዎ ተዘጋጅቷል።",
  },
};

function getLanguage(ctx) {
  const telegramId = ctx.from?.id;
  if (telegramId !== undefined && userLanguages.has(String(telegramId))) {
    return userLanguages.get(String(telegramId));
  }
  return ctx.from?.language_code?.startsWith("am") ? "am" : "en";
}

function getText(ctx) {
  return translations[getLanguage(ctx)];
}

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

function getMainMenuKeyboard(text) {
  const playUrl = getFrontendUrl("/play");
  const depositUrl = getFrontendUrl("/deposit");
  const withdrawUrl = getFrontendUrl("/withdraw");
  const profileUrl = getFrontendUrl("/profile");
    const howToPlayUrl = getFrontendUrl("/how-to-play");

  if (!playUrl || !depositUrl || !withdrawUrl || !profileUrl || !howToPlayUrl) return null;

  return new InlineKeyboard()
    .webApp(text.play, playUrl)
    .webApp(text.deposit, depositUrl)
    .row()
    .webApp(text.withdraw, withdrawUrl)
    .webApp(text.profile, profileUrl)
    .row()
    .text(text.mainMenu, "main_menu")
    .text(text.changeLanguage, "change_language")
    .row()
    .webApp(text.howToPlay, howToPlayUrl)
    .url(text.support, SUPPORT_URL);
}

async function showMainMenu(ctx, user, editMessage = false) {
  const text = getText(ctx);
  const keyboard = getMainMenuKeyboard(text);
  if (!keyboard) {
    const message = text.menuUnavailable;
    if (editMessage && ctx.callbackQuery?.message) {
      await ctx.editMessageText(message, {
        reply_markup: { inline_keyboard: [] },
      });
    } else {
      await ctx.reply(message, {
        reply_markup: { remove_keyboard: true },
      });
    }
    return;
  }

  const name = [user.first_name, user.last_name].filter(Boolean).join(" ");
  const message = text.welcome(name, user);
  if (editMessage && ctx.callbackQuery?.message) {
    await ctx.editMessageText(message, { reply_markup: keyboard });
  } else {
    await ctx.reply(message, { reply_markup: keyboard });
  }
}

function getContactKeyboard(text) {
  return new Keyboard()
    .requestContact(text.sharePhone)
    .resized()
    .oneTime();
}

function getLanguageKeyboard() {
  return new InlineKeyboard()
    .text(translations.en.english, "set_language:en")
    .text(translations.am.amharic, "set_language:am");
}

async function replyWithContactKeyboard(ctx, message) {
  await ctx.reply(message, { reply_markup: getContactKeyboard(getText(ctx)) });
}

function startTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.info("Telegram bot is disabled: TELEGRAM_BOT_TOKEN is not set.");
    return null;
  }

  const bot = new Bot(token);
  bot.api
    .setMyCommands([
      { command: "start", description: "Open or restart the main menu" },
      { command: "menu", description: "Show the main menu" },
      { command: "language", description: "Change language" },
      { command: "support", description: "Contact support" },
    ])
    .catch((error) =>
      console.error("Telegram bot commands could not be configured:", error.message),
    );

  bot.command("start", async (ctx) => {
    const text = getText(ctx);
    if (!ctx.from) return;
    if (ctx.chat.type !== "private") {
      await ctx.reply(text.privateStart);
      return;
    }
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user);
      return;
    }

    await replyWithContactKeyboard(ctx, text.register);
  });

  bot.command("menu", async (ctx) => {
    const text = getText(ctx);
    if (!ctx.from) return;
    if (ctx.chat.type !== "private") {
      await ctx.reply(text.privateMenu);
      return;
    }
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user);
      return;
    }

    await replyWithContactKeyboard(ctx, text.registerFirst);
  });

  bot.command("language", async (ctx) => {
    await ctx.reply(getText(ctx).chooseLanguage, {
      reply_markup: getLanguageKeyboard(),
    });
  });

  bot.command("support", async (ctx) => {
    await ctx.reply(getText(ctx).support, {
      reply_markup: new InlineKeyboard().url(getText(ctx).support, SUPPORT_URL),
    });
  });

  bot.callbackQuery("main_menu", async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!ctx.from || ctx.chat.type !== "private") return;
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user);
      return;
    }
    await replyWithContactKeyboard(ctx, getText(ctx).registerFirst);
  });

  bot.callbackQuery("change_language", async (ctx) => {
    await ctx.answerCallbackQuery();
    const text = getText(ctx);
    await ctx.editMessageText(text.chooseLanguage, {
      reply_markup: getLanguageKeyboard(),
    });
  });

  bot.callbackQuery(/^set_language:(en|am)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    if (!ctx.from) return;
    const language = ctx.match[1];
    userLanguages.set(String(ctx.from.id), language);
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user, true);
      return;
    }
    await ctx.editMessageText(translations[language].languageChanged);
  });

  bot.on("message:contact", async (ctx) => {
    const text = getText(ctx);
    const contact = ctx.message.contact;
    if (
      ctx.chat.type !== "private" ||
      !ctx.from ||
      contact.user_id !== ctx.from.id
    ) {
      await replyWithContactKeyboard(ctx, text.shareOwnPhone);
      return;
    }

    const phone = normalizeTelegramPhone(contact.phone_number);
    if (!phone) {
      await replyWithContactKeyboard(ctx, text.invalidPhone);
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
      await ctx.reply(text.registrationFailed);
      return;
    }

    await ctx.reply(text.accountReady, {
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
