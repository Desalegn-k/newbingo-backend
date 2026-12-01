ALTER TABLE users
  ADD COLUMN telegram_id BIGINT UNSIGNED NULL,
  ADD COLUMN telegram_username VARCHAR(255) NULL,
  ADD COLUMN first_name VARCHAR(255) NULL,
  ADD COLUMN last_name VARCHAR(255) NULL,
  ADD UNIQUE INDEX uq_users_telegram_id (telegram_id);
