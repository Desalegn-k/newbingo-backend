ALTER TABLE direct_withdraws
  ADD COLUMN recipient_phone VARCHAR(32) NULL,
  ADD COLUMN recipient_account_number VARCHAR(64) NULL,
  ADD COLUMN recipient_account_holder VARCHAR(255) NULL;
