const { Bot, InlineKeyboard, Keyboard } = require("grammy");
const db = require("./db");
const User = require("../models/userModel");
const { createDirectWithdrawRequest } = require("../controllers/withdrawController");
const { normalizeTelegramPhone } = require("../utils/phoneValidation");
const { setTelegramBot } = require("../services/telegramNotifications");

const SUPPORT_URL = "https://t.me/BrightBingoSupporter";
const userLanguages = new Map();
const walletFlows = new Map();

const translations = {
  en: {
    menuUnavailable:
      "The Mini App is not configured yet. Please try again later.",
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
    register:
      "እንኳን ወደ Bright Bingo በደና መጡ! እባክዎ ለመመዝገብና ጨዋታዉን ለመክፈት ከታች ያለውን በመንካት ስልክ ቁጥር ያጋሩ።",
    registerFirst: "በመጀመሪያ ስልክ ቁጥርዎን በማጋራት ይመዝገቡ።",
    sharePhone: "📱 ስልክ ቁጥር ያጋሩ",
    shareOwnPhone: "እባክዎ ከታች ባለው ቁልፍ የራስዎን ስልክ ቁጥር ያጋሩ።",
    invalidPhone:
      "That phone number could not be validated. Please share a valid number.",
    registrationFailed:
      "Registration could not be completed. Please try again.",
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
    register:
      "ወደ Bright Bingo እንኳን በደህና መጡ! ለመመዝገብና Mini App ለመክፈት የራስዎን ስልክ ቁጥር ያጋሩ።",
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
    await ctx.reply("✅ማስገባት የፈልጉትን የገንዘብ መጠን ያስገቡ:", {
      reply_markup: getWalletCancelKeyboard(),
    });
  } else {
    await ctx.reply("✅ገንዘብ የማዉጫ መንገድ ይምረጡ:", {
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
        await ctx.reply("❌ትክክለኛ ከ 0 የበለጠ የብር መጥን ያስገቡ.", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.amount = amount;
      state.step = "deposit_method";
      await ctx.reply("✅የማስገቢያ መንገድ ይምረጡ:", {
        reply_markup: getDepositMethodKeyboard(),
      });
      return;
    }

    if (state.step === "deposit_reference") {
      if (!value) {
        await ctx.reply(
          "❌እባክዎ የክፍያ ደረሰኙን ሊንክ ወይም የግብይት መለያ ቁጥሩን / የገባልዎትን ሙሉ ሚሴጅ ይላኩ።.",
          {
            reply_markup: getWalletCancelKeyboard(),
          },
        );
        return;
      }

      await db.query(
        `INSERT INTO transactions (user_id, type, amount, method, status, external_ref)
         VALUES (?, 'deposit', ?, ?, 'pending', ?)`,
        [state.userId, state.amount, state.method, value],
      );
      walletFlows.delete(key);
      await ctx.reply(
        "✅የገንዘብ ማስቀመጥ ጥያቄዎ በተሳካ ሁኔታ ተቀባይነት አኝቷል። ባለቤቱ  ብፍጥነት ያረጋግጠዋል። ሂሳብዎን ለማየት እባክዎ ቦቱን እንደገና ያስጀምሩ። 👉 /start bot.",
      );
      return;
    }

    if (state.step === "withdraw_method") {
      await ctx.reply("✅ገንዘብ የማዉጫ መንገድ ይምረጡ:", {
        reply_markup: getWithdrawMethodKeyboard(),
      });
      return;
    }

    if (state.step === "telebirr_phone") {
      if (!/^09\d{8}$/.test(value)) {
        await ctx.reply("❌ትክክለኛ የTELEBirr ስልክ ቁጥር ይላኩ (በ09 የሚጀምር).", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientPhone = value;
      state.step = "telebirr_account_holder";
      await ctx.reply("✅የTELEBirr አካዉንት ባለቤቱን ሙሉ ስም ይላኩ:", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "telebirr_account_holder") {
      if (!value) {
        await ctx.reply("✅የTELEBirr አካዉንት ባለቤቱን ሙሉ ስም ይላኩ:", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientAccountHolder = value;
      state.step = "withdraw_amount";
      await ctx.reply("✅እባክዎ ማዉጣት የሚፈልጉትን የብር መጠን ያስገቡ (minimum 100 ETB):", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "cbe_account") {
      if (!/^\d+$/.test(value)) {
        await ctx.reply("❌ቁጥሮችን ብቻ የያዘ አካዉንት ቁጥር ይላኩ.", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientAccountNumber = value;
      state.step = "cbe_account_holder";
      await ctx.reply("✅የአካዉንት ባለቤቱን ስም ይላኩ:", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "cbe_account_holder") {
      if (!value) {
        await ctx.reply("✅የአካዉንት ባለቤቱን ስም ይላኩ:", {
          reply_markup: getWalletCancelKeyboard(),
        });
        return;
      }
      state.recipientAccountHolder = value;
      state.step = "withdraw_amount";
      await ctx.reply("✅እባክዎ ማዉጣት የሚፈልጉትን የብር መጠን ያስገቡ (minimum 100 ETB):", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }

    if (state.step === "withdraw_amount") {
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount < 100) {
        await ctx.reply("❌ከ100 ብር ያነሰ ማውጣት አይችሉም. እባክዎ ትክክለኛውን ያስገቡ:", {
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
        "✅የገንዘብ ማውጣት ጥያቄዎ በተሳካ ሁኔታ ተልኳል።. በደቂቆች ዉስጥ የጠየቁት ገንዘብ ይላክልዎታል 👉 /start bot.",
      );
    }
  } catch (error) {
    console.error("Telegram wallet request failed:", error);
    await ctx.reply(
      error.status && error.status < 500
        ? error.message
        : "❌ጥያቄዎን አሁን ላይ ማስተናገድ አልተቻልም. እባክዎ እንደገና ይሞክሩ /menu.",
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
  setTelegramBot(bot);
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
      await ctx.reply("✅Start a new deposit from the main menu.");
      return;
    }
    state.method = ctx.match[1];
    state.step = "deposit_reference";
    const paymentDetails =
      state.method === "telebirr"
        ? "ወደዚህ TELEBirr አካዉንት ይላኩ\nAccount Name:Desalegn\nAccount Number: 0924644564\n\nክፍያዎን ለማረጋገጥ እባክዎ ከታች ካሉት አማራጮች አንዱን ይላኩ, (paste the receipt link OR the transaction/reference text you received from TELEBirr).\n\n\n1) የTELEBirr ደረሰኝ link, ምሳሌ: https://transactioninfo.ethiotelecom.et/receipt/CKM8P4YJNQ\n2) የTELEBirr transaction ID(መለያ ቁጥር) ብቻ,ምሳሌ: CKM8P4YJNQ\n3) ሲከፍሉ የገባልዎትን ሁሉንም ሚሴጅ (copy/paste) አድርገው ይላኩ."
        : "CBE account\nAccount Name: Desalegn Kerie\nAccount Number: 1000370116327\n\nክፍያዎን ለማረጋገጥ እባክዎ ከታች ካሉት አማራጮች አንዱን ይላኩ.\n\n\n1) የCBE ደረሰኝ  link, ምሳሌ: https://apps.cbe.com.et:100/?id=FT25391XM4KP07823491\n2) የCBE reference(መለያ)  ብቻ፣ ምሳሌ: FT25391XM4KP\n3) ሲከፍሉ የገባልዎትን ሁሉንም ሚሴጅ (copy/paste) አድርገው ይላኩ.";
    const copyKeyboard = new InlineKeyboard()
      .copyText(
        state.method === "telebirr"
          ? "📋 Copy TELEBirr Number"
          : "📋 Copy CBE Account Number",
        state.method === "telebirr" ? "0924644564" : "1000370116327",
      )
      .row()
      .text("Cancel", "wallet:cancel");
    await ctx.reply(
      `${paymentDetails}\n\nተቀማጭ ገንዘቡን ለማስገባት እባክዎ ከላይ ከተቀመጡት አማራጮች አንዱን ይላኩ.`,
      { reply_markup: copyKeyboard },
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
      await ctx.reply("✅ትክክለኛ የTELEBirr ስልክ ቁጥር ይላኩ (በ09 የሚጀምር):", {
        reply_markup: getWalletCancelKeyboard(),
      });
      return;
    }
    state.step = "cbe_account";
    await ctx.reply("✅ትክክለኛ የCBE አካውንት ቁጥር ይላኩ:", {
      reply_markup: getWalletCancelKeyboard(),
    });
  });

  bot.callbackQuery("wallet:cancel", async (ctx) => {
    await ctx.answerCallbackQuery();
    walletFlows.delete(getTelegramUserKey(ctx));
    await ctx.editMessageText(
      "❌ጥያቄዎ ብትክክል ተቋርጧል. ወደ ዋናው ዝርዝር ለመለስ እሄን 👉/menu ይንኩ.",
      {
        reply_markup: { inline_keyboard: [] },
      },
    );
  });

  bot.command("cancel", async (ctx) => {
    walletFlows.delete(getTelegramUserKey(ctx));
    await ctx.reply("❌ጥያቄዎ ብትክክል ተቋርጧል. ወደ ዋናው ዝርዝር ለመለስ እሄን 👉/menu ይንኩ.");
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
      console.error("❌Telegram account registration failed:", error.message);
      await ctx.reply(text.registrationFailed);
      return;
    }

    await ctx.reply(text.accountReady, {
      reply_markup: { remove_keyboard: true },
    });
    await showMainMenu(ctx, user);
  });

  bot.catch((error) => {
    console.error("❌Telegram update failed:", error.message);
  });

  bot.start().catch((error) => {
    console.error("❌Telegram bot polling failed:", error.message);
  });
  console.info("Telegram bot polling is enabled.");
  return bot;
}

module.exports = { startTelegramBot };
