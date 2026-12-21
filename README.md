# Bright Bingo setup

This repository contains the Express/MySQL API and grammY Telegram bot in
`bingo-backend`, and the React app in `bingo-frontend`.

## Requirements

- Node.js and npm
- A MySQL database with the application's existing tables
- A Telegram bot token from BotFather to run the Telegram bot

## Configure and run locally

1. In `bingo-backend`, copy `.env.example` to `.env`. Set `DATABASE_URL`,
   `JWT_SECRET`, `TELEGRAM_BOT_TOKEN`, and `FRONTEND_URL`. `FRONTEND_URL` must
   be the public HTTPS frontend origin when using Telegram Web Apps.
2. In `bingo-frontend`, copy `.env.example` to `.env`. The sample API and
   socket URLs use `http://localhost:5000`.
3. Apply the database migrations needed by your installation. Telegram account
   linking uses migrations 004 and 005; migration 006 adds multiple bingo-card
   storage. Apply `008_allow_pending_card_choices.sql` so players can select
   the same card while choices are pending; a card is reserved when confirmed.
   Apply `007_add_withdrawal_recipient_details.sql` before using the Telegram
   withdrawal flow, and `009_allow_deposit_decision_statuses.sql` to support
   approved and rejected deposit statuses. Run each migration once against the
   same database configured by `DATABASE_URL`.
4. Install dependencies and start the backend in one terminal:

   ```powershell
   cd bingo-backend
   npm install
   npm start
   ```

5. Start the frontend in another terminal:

   ```powershell
   cd bingo-frontend
   npm install
   npm start
   ```

6. To test Telegram, expose the frontend over HTTPS, set its origin as
   `FRONTEND_URL`, and configure that exact domain with BotFather. Send `/start`
   to the bot and share your own phone number to link your account.

## Telegram wallet flows

- **Deposit:** choose Deposit, send an amount, select TELEBirr or CBE, then
  paste the receipt link, transaction/reference, or full payment message.
  Requests appear in the admin deposit transaction list as pending; approving
  one credits the user's main balance, and rejecting one records its rejected
  status without crediting the balance.
- **Withdraw:** choose Withdraw and a method. TELEBirr asks for a receiving
  mobile number; CBE asks for the account number and holder name. The bot checks
  the 100 ETB minimum and available main balance, deducts the amount, and adds a
  pending request to the direct-withdraw admin list. Rejected requests refund
  the user's balance.
- `/cancel` abandons an in-progress wallet flow. Wallet requests are kept in
  bot memory until submitted/cancelled, so an unfinished flow restarts from the
  beginning if the backend process restarts.

## Checks

Run backend tests:

```powershell
cd bingo-backend
npm test
```

Build the frontend:

```powershell
cd bingo-frontend
npm run build
```

## Production

Set `DATABASE_URL`, `JWT_SECRET`, `TELEGRAM_BOT_TOKEN`, and `FRONTEND_URL` in
the backend deployment environment. Deploy the frontend on HTTPS and set
`REACT_APP_API_URL` and `REACT_APP_SOCKET_URL` before building it. The socket
URL is the backend origin without `/socket` or `/socket.io`. Run the necessary
database migrations once during deployment and configure the frontend domain
with BotFather. Changing `JWT_SECRET` invalidates existing browser sessions.

Telegram-linked accounts are found by verified Telegram ID and phone. Existing
web accounts sharing that verified phone are linked without replacing their
balances; new Telegram accounts receive `INITIAL_BONUS_BALANCE`. Bingo entry
fees spend bonus balance first, then main balance; winnings continue to credit
main balance.
