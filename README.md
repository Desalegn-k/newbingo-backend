# Telegram Mini App setup

The grammY bot lives in `config/telegramBot.js`, the Web App HMAC verifier in
`utils/telegramAuth.js`, and the account/socket authentication middleware in
`middleware/` and `socket/`. The React SDK provider and deep-link routes live in
`bingo-frontend/src/context/TelegramContext.jsx` and `bingo-frontend/src/App.js`.

## Local test

1. Copy `bingo-backend/.env.example` to `bingo-backend/.env` and set the
   database URL, bot token, and frontend origin.
2. Apply migrations `004_add_telegram_mini_app_columns.sql`,
   `005_remove_telegram_registration_tokens.sql`, and
   `006_add_multiple_bingo_cards.sql` to the database. Migration 006 creates
   per-card storage and copies existing selected cards from `bingo_players`.
3. Copy `bingo-frontend/.env.example` to `bingo-frontend/.env`. Use the local
   backend URLs shown there and run `npm start` in each project directory.
4. To launch from Telegram, expose the React development server over HTTPS,
   set `FRONTEND_URL` to that HTTPS origin, and configure the bot's Web App
   domain with BotFather. Start the bot, send `/start`, share your own phone,
   then try `/menu`, the main-menu restart button, the English/Amharic language
   selector, the support button, and each Mini App route.
5. Backend auth tests run with `npm test` from `bingo-backend`; frontend
   production compilation runs with `npm run build` from `bingo-frontend`.

## Production

Set `TELEGRAM_BOT_TOKEN`, `FRONTEND_URL`, `DATABASE_URL`, and a strong
`JWT_SECRET` in the backend deployment environment. Changing `JWT_SECRET`
invalidates existing browser sessions, which can log in again. Deploy the HTTPS React
origin, run the documented migrations once, and configure that exact origin as the
bot's Web App domain. Set `REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` before
building the frontend. `REACT_APP_SOCKET_URL` must be the backend origin
(for example, `https://backend.example.com`), without `/socket` or
`/socket.io`. The `public/_redirects` rule serves `index.html` for
deep links such as `/play`, `/deposit`, `/withdraw`, and `/profile`.

Telegram-linked accounts are found by verified Telegram ID and phone. Existing
web accounts sharing that verified phone are linked without replacing their
balances; new Telegram accounts receive `INITIAL_BONUS_BALANCE`. Bingo entry
fees spend bonus balance first, then main balance; winnings continue to credit
main balance.
