const { Bot, InlineKeyboard, Keyboard } = require("grammy");
const db = require("./db");
const User = require("../models/userModel");
const { createDirectWithdrawRequest } = require("../controllers/withdrawController");
const { normalizeTelegramPhone } = require("../utils/phoneValidation");

const SUPPORT_URL = "https://t.me/BrightBingoSupporter";
const userLanguages = new Map();
const walletFlows = new Map();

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
  const profileUrl = getFrontendUrl("/profile");

  const keyboard = new InlineKeyboard();
  if (playUrl) keyboard.webApp(text.play, playUrl).row();
  keyboard.text(text.deposit, "wallet:deposit").row();
  keyboard.text(text.withdraw, "wallet:withdraw");
  if (profileUrl) keyboard.webApp(text.profile, profileUrl);
  keyboard
    .row()
    .text(text.mainMenu, "main_menu")
    .text(text.changeLanguage, "change_language")
    .row()
    .url(text.support, SUPPORT_URL);
  return keyboard;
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

function getWalletCancelKeyboard() {
  return new InlineKeyboard().text("Cancel", "wallet:cancel");
}

function getDepositMethodKeyboard() {
  return new InlineKeyboard()
    .text("TELEBirr", "wallet:deposit-method:telebirr")
    .text("CBE", "wallet:deposit-method:cbebirr")
    .row()
    .text("Cancel", "wallet:cancel");
}

function getWithdrawMethodKeyboard() {
  return new InlineKeyboard()
    .text("TELEBirr", "wallet:withdraw-method:telebirr")
    .text("CBE", "wallet:withdraw-method:cbebirr")
    .row()
    .text("Cancel", "wallet:cancel");
}

function getTelegramUserKey(ctx) {
  return ctx.from ? String(ctx.from.id) : null;
}

async function findPrivateTelegramUser(ctx) {
  if (!ctx.from || ctx.chat?.type !== "private") return null;
  return User.findVerifiedByTelegramId(ctx.from.id);
}

async function startWalletFlow(ctx, flow) {
  await ctx.answerCallbackQuery();
  const user = await findPrivateTelegramUser(ctx);
  if (!user) {
    await replyWithContactKeyboard(ctx, getText(ctx).registerFirst);
    return;
  }

  const state =
    flow === "deposit"
      ? { flow, step: "deposit_amount", userId: user.id }
      : { flow, step: "withdraw_method", userId: user.id };
  walletFlows.set(getTelegramUserKey(ctx), state);

  if (flow === "deposit") {
    await ctx.reply("Enter the deposit amount in ETB:", {
      reply_markup: getWalletCancelKeyboard(),
    });
  } else {
    await ctx.reply("Choose a withdrawal method:", {
      reply_markup: getWithdrawMethodKeyboard(),
    });
  }
}

async function handleWalletMessage(ctx) {
  const key = getTelegramUserKey(ctx);
  const state = key ? walletFlows.get(key) : null;
  if (!state || !ctx.message?.text || ctx.message.text.startsWith("/")) return;

  const value = ctx.message.text.trim();
  try {
    if (state.step === "deposit_amount") {
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount <= 0) {
        await ctx.reply("Enter a valid amount greater than 0 ETB.", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.amount = amount;
      state.step = "deposit_method";
      await ctx.reply("Choose a deposit method:", {
        reply_markup: getDepositMethodKeyboard(),
      });
      return;
    }

    if (state.step === "deposit_reference") {
      if (!value) {
        await ctx.reply("Please send the receipt link or transaction/reference text.", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }

      await db.query(
        `INSERT INTO transactions (user_id, type, amount, method, status, external_ref)
         VALUES (?, 'deposit', ?, ?, 'pending', ?)`,
        [state.userId, state.amount, state.method, value],
      );
      walletFlows.delete(key);
      await ctx.reply(
        "Your deposit request has been submitted successfully. The admin will verify it as soon as possible. Please restart the bot to see your updated balance.",
      );
      return;
    }

    if (state.step === "withdraw_method") {
      await ctx.reply("Choose a withdrawal method using the buttons above.", {
        reply_markup: getWithdrawMethodKeyboard(),
      });
      return;
    }

    if (state.step === "telebirr_phone") {
      if (!/^09\d{8}$/.test(value)) {
        await ctx.reply("Enter a valid TELEBirr mobile number starting with 09 (10 digits).", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientPhone = value;
      state.step = "withdraw_amount";
      await ctx.reply("Enter the amount you want to withdraw in ETB (minimum 100 ETB):", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "cbe_account") {
      if (!/^\d+$/.test(value)) {
        await ctx.reply("Send an account number containing digits only.", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientAccountNumber = value;
      state.step = "cbe_account_holder";
      await ctx.reply("Enter the account holder name:", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "cbe_account_holder") {
      if (!value) {
        await ctx.reply("Enter the account holder name:", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientAccountHolder = value;
      state.step = "withdraw_amount";
      await ctx.reply("Enter the amount you want to withdraw in ETB (minimum 100 ETB):", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "withdraw_amount") {
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount < 100) {
        await ctx.reply("Minimum withdraw is 100 ETB. Enter a valid amount:", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }

      await createDirectWithdrawRequest({
        userId: state.userId,
        amount,
        method: state.method,
        recipientPhone: state.recipientPhone,
        recipientAccountNumber: state.recipientAccountNumber,
        recipientAccountHolder: state.recipientAccountHolder,
      });
      walletFlows.delete(key);
      await ctx.reply(
        "Your withdrawal request was submitted successfully. The admin will process it shortly.",
      );
    }
  } catch (error) {
    console.error("Telegram wallet request failed:", error);
    await ctx.reply(
      error.status && error.status < 500
        ? error.message
        : "We could not complete your request right now. Please try again.",
      { reply_markup: getWalletCancelKeyboard() },
    );
  }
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
      { command: "cancel", description: "Cancel the current wallet request" },
      { command: "language", description: "Change language" },
      { command: "support", description: "Contact support" },
    ])
    .catch((error) =>
      console.error("Telegram bot commands could not be configured:", error.message),
    );

  bot.command("start", async (ctx) => {
    const text = getText(ctx);
    walletFlows.delete(getTelegramUserKey(ctx));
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
    walletFlows.delete(getTelegramUserKey(ctx));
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
    walletFlows.delete(getTelegramUserKey(ctx));
    if (!ctx.from || ctx.chat.type !== "private") return;
    const user = await User.findVerifiedByTelegramId(ctx.from.id);
    if (user) {
      await showMainMenu(ctx, user);
      return;
    }
    await replyWithContactKeyboard(ctx, getText(ctx).registerFirst);
  });

  bot.callbackQuery("wallet:deposit", (ctx) =>
    startWalletFlow(ctx, "deposit"),
  );

  bot.callbackQuery("wallet:withdraw", (ctx) =>
    startWalletFlow(ctx, "withdraw"),
  );

  bot.callbackQuery(/^wallet:deposit-method:(telebirr|cbebirr)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const key = getTelegramUserKey(ctx);
    const state = key ? walletFlows.get(key) : null;
    if (!state || state.flow !== "deposit" || state.step !== "deposit_method") {
      await ctx.reply("Start a new deposit from the main menu.");
      return;
    }
    state.method = ctx.match[1];
    state.step = "deposit_reference";
    const paymentDetails =
      state.method === "telebirr"
        ? "TELEBirr\nAccount (Desalegn)\nAccount Number: 0924644564\nCopy: 0924644564\n\nTo verify your payment, paste the receipt link OR the transaction/reference text you received from TELEBirr.\n\nYou can paste any of these:\n1) TELEBirr receipt link: https://transactioninfo.ethiotelecom.et/receipt/CKM8P4YJNQ\n2) TELEBirr transaction ID only: CKM8P4YJNQ\n3) The full SMS/email text (copy/paste)."
        : "CBE account\nAccount (Desalegn Kerie)\nAccount Number: 1000370116327\nCopy: 01000370116327\n\nTo verify your payment, paste the receipt link OR the transaction/reference text you received from CBE.\n\nYou can paste any of these:\n1) CBE link: https://apps.cbe.com.et:100/?id=FT25391XM4KP07823491\n2) CBE reference only: FT25391XM4KP\n3) The full SMS/email text (copy/paste).";
    await ctx.reply(
      `${paymentDetails}\n\nSend your receipt link or transaction/reference text to submit the deposit.`,
      { reply_markup: getWalletCancelKeyboard() },
    );
  });

  bot.callbackQuery(/^wallet:withdraw-method:(telebirr|cbebirr)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const key = getTelegramUserKey(ctx);
    const state = key ? walletFlows.get(key) : null;
    if (!state || state.flow !== "withdraw" || state.step !== "withdraw_method") {
      await ctx.reply("Start a new withdrawal from the main menu.");
      return;
    }
    state.method = ctx.match[1];
    if (state.method === "telebirr") {
      state.step = "telebirr_phone";
      await ctx.reply("Enter the TELEBirr mobile number to receive the withdrawal (starts with 09):", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }
    state.step = "cbe_account";
    await ctx.reply("Enter your CBE account number:", {
      reply_markup: getWalletCancelKeyboard(),
    });
  });

  bot.callbackQuery("wallet:cancel", async (ctx) => {
    await ctx.answerCallbackQuery();
    walletFlows.delete(getTelegramUserKey(ctx));
    await ctx.editMessageText("Wallet request cancelled. Use /menu to return to the main menu.", {
      reply_markup: { inline_keyboard: [] },
    });
  });

  bot.command("cancel", async (ctx) => {
    walletFlows.delete(getTelegramUserKey(ctx));
    await ctx.reply("Wallet request cancelled. Use /menu to return to the main menu.");
  });

  bot.on("message:text", handleWalletMessage);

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
