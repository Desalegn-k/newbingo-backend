CREATE TABLE IF NOT EXISTS bingo_player_cards (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  room_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  card_number INT UNSIGNED NOT NULL,
  card LONGTEXT NOT NULL,
  is_confirmed TINYINT(1) NOT NULL DEFAULT 0,
  is_winner TINYINT(1) NOT NULL DEFAULT 0,
  prize DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bingo_room_card (room_id, card_number),
  KEY ix_bingo_player_cards_room_user (room_id, user_id),
  KEY ix_bingo_player_cards_user_room (user_id, room_id)
);

INSERT IGNORE INTO bingo_player_cards
  (room_id, user_id, card_number, card, is_confirmed, is_winner, prize)
SELECT
  bp.room_id,
  bp.user_id,
  bp.selected_number,
  bp.card,
  bp.prize > 0,
  COALESCE(bp.is_winner, 0),
  COALESCE(bp.prize, 0)
FROM bingo_players bp
WHERE bp.selected_number BETWEEN 1 AND 100
  AND bp.card IS NOT NULL
ORDER BY bp.room_id, bp.selected_number, (bp.prize > 0) DESC, bp.id;
