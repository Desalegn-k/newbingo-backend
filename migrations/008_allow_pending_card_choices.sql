ALTER TABLE bingo_player_cards
  DROP INDEX uq_bingo_room_card,
  ADD COLUMN confirmed_card_number INT UNSIGNED
    GENERATED ALWAYS AS (
      CASE WHEN is_confirmed = 1 THEN card_number ELSE NULL END
    ) STORED,
  ADD UNIQUE KEY uq_bingo_room_confirmed_card (room_id, confirmed_card_number);
