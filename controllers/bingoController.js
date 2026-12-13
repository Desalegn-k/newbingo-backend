// controllers/bingoController.js
const db = require("../config/db");
const { generateBingoCard } = require("../utils/generateCard");
const engine = require("../socket/engine");

// ------------------------------------------------------
// CREATE ROOM
// ------------------------------------------------------
// exports.createRoom = async (req, res) => {
//   try {
//     const {
//       room_name,
//       entry_fee = 0,
//       max_players = 100,
//       start_in_seconds = 10,
//     } = req.body;

//     const [result] = await db.query(
//       `INSERT INTO bingo_rooms (room_name, entry_fee, max_players, start_time)
//        VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))`,
//       [room_name, entry_fee, max_players, start_in_seconds]
//     );

//     const roomId = result.insertId;

//     const [[room]] = await db.query(
//       "SELECT start_time FROM bingo_rooms WHERE id=?",
//       [roomId]
//     );

//     // ⏳ Schedule countdown & drawing
//     engine.scheduleRoomStart(req.io, roomId, room.start_time);

//     res.json({ success: true, room_id: roomId });
//   } catch (err) {
//     console.error(err);
//     res.status(500).json({ msg: "Server error" });
//   }
// };


exports.createRoom = async (req, res) => {
  try {
    const { room_name, entry_fee = 0, max_players = 100 } = req.body;

    const [result] = await db.query(
      "INSERT INTO bingo_rooms (room_name, entry_fee, max_players, status) VALUES (?, ?, ?, 'waiting')",
      [room_name, entry_fee, max_players]
    );

    res.json({ success: true, room_id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Server error" });
  }
};


// ------------------------------------------------------
// GET AVAILABLE ROOMS
// ------------------------------------------------------
// exports.getAvailableRooms = async (req, res) => {
//   const [rooms] = await db.query(
//     "SELECT * FROM bingo_rooms WHERE status='waiting'"
//   );
//   res.json(rooms);
// };

exports.getAvailableRooms = async (req, res) => {
  const [rooms] = await db.query(
    `SELECT b.*,
            (SELECT COUNT(*) FROM bingo_player_cards bpc
             WHERE bpc.room_id = b.id AND bpc.is_confirmed = 1) AS confirmed_card_count
FROM bingo_rooms b
JOIN (
    SELECT entry_fee, MIN(id) AS min_id
    FROM bingo_rooms
    WHERE status IN ('waiting', 'countdown', 'started')
    GROUP BY entry_fee
) x
ON b.id = x.min_id
ORDER BY b.entry_fee ASC;


`
  );
  res.json(rooms);
};

//start countdown when userclik confirm and joins button

// controller/bingocontroller.js
// controller/bingocontroller.js
const countdownIntervals = {};
const countdownStarting = new Set();

async function refundConfirmedRoomCards(roomId) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[room]] = await connection.query(
      "SELECT entry_fee FROM bingo_rooms WHERE id = ? FOR UPDATE",
      [roomId],
    );
    if (!room) throw new Error(`Room ${roomId} was not found during refund`);

    await connection.query(
      `UPDATE users u
       JOIN (
         SELECT user_id, COUNT(*) AS card_count
         FROM bingo_player_cards
         WHERE room_id = ? AND is_confirmed = 1
         GROUP BY user_id
       ) confirmed_cards ON confirmed_cards.user_id = u.id
       SET u.main_balance = u.main_balance + (? * confirmed_cards.card_count)`,
      [roomId, room.entry_fee],
    );
    await connection.query(
      "UPDATE bingo_player_cards SET is_confirmed = 0, prize = 0 WHERE room_id = ?",
      [roomId],
    );
    await connection.query(
      "UPDATE bingo_players SET prize = 0 WHERE room_id = ?",
      [roomId],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

exports.startCountdown = async (req, res) => {
  const { room_id, seconds = 60 } = req.body;
  const roomKey = String(room_id);
  const countdownSeconds = Number(seconds);

  if (room_id === undefined || room_id === null || !Number.isInteger(countdownSeconds) || countdownSeconds < 1) {
    return res.status(400).json({ msg: "A room and a positive countdown are required." });
  }

  if (countdownIntervals[roomKey]) {
    return res.json({
      success: false,
      status: "countdown",
      seconds: countdownIntervals[roomKey].secondsLeft,
      msg: "Countdown already started",
    });
  }
  if (countdownStarting.has(roomKey)) {
    return res.json({
      success: false,
      status: "countdown",
      seconds: countdownSeconds,
      msg: "Countdown is starting",
    });
  }
  countdownStarting.add(roomKey);

  try {
    const [[room]] = await db.query(
      "SELECT status FROM bingo_rooms WHERE id=?",
      [room_id],
    );
    if (!room) return res.status(404).json({ msg: "Room not found" });
    if (room.status === "countdown" || room.status === "started") {
      return res.json({
        success: false,
        status: room.status,
        seconds: countdownSeconds,
        msg: "Countdown already started",
      });
    }

    await db.query("UPDATE bingo_rooms SET status='countdown' WHERE id=?", [
      room_id,
    ]);

    const io = req.io;
    io.to(`room_${room_id}`).emit("countdown_started", {
      room_id,
      seconds: countdownSeconds,
    });

    let secondsLeft = countdownSeconds;

    // Create interval and store with restarted = false
    const intervalId = setInterval(async () => {
      secondsLeft--;
      io.to(`room_${room_id}`).emit("countdown_tick", {
        room_id,
        seconds: secondsLeft,
      });

      // Update memory
      if (countdownIntervals[room_id]) {
        countdownIntervals[room_id].secondsLeft = secondsLeft;
      }

      if (secondsLeft <= 0) {
        clearInterval(intervalId);
        const countdownData = countdownIntervals[room_id]; // get stored data (includes restarted flag)
        delete countdownIntervals[room_id];

        // ------------------------------------------------------------
        // ✅ Check number of confirmed players (prize > 0)
        // ------------------------------------------------------------
        const [[{ count: confirmedCount }]] = await db.query(
          "SELECT COUNT(DISTINCT user_id) AS count FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1",
          [room_id],
        );

        if (confirmedCount >= 2) {
          // Enough players – start the game
          await db.query(
            "UPDATE bingo_rooms SET status='started', started_at=COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id=?",
            [room_id],
          );

          io.to(`room_${room_id}`).emit("countdown_finished", { room_id });

          const engine = require("../socket/engine");
          engine.startGameEngine(io, room_id).catch(console.error);
        } else {
          // Not enough players – decide whether to restart or cancel
          if (!countdownData?.restarted) {
            // First failure – restart countdown once
            io.to(`room_${room_id}`).emit("countdown_restarting", {
              room_id,
              reason: "Not enough players. Restarting countdown...",
            });

            // Restart countdown with original seconds
            const newSeconds = countdownSeconds; // or use a fixed value like 60
            await db.query(
              "UPDATE bingo_rooms SET status='countdown' WHERE id=?",
              [room_id],
            );

            io.to(`room_${room_id}`).emit("countdown_started", {
              room_id,
              seconds: newSeconds,
            });

            let newSecondsLeft = newSeconds;
            const newIntervalId = setInterval(async () => {
              newSecondsLeft--;
              io.to(`room_${room_id}`).emit("countdown_tick", {
                room_id,
                seconds: newSecondsLeft,
              });
              if (countdownIntervals[room_id]) {
                countdownIntervals[room_id].secondsLeft = newSecondsLeft;
              }

              if (newSecondsLeft <= 0) {
                clearInterval(newIntervalId);
                delete countdownIntervals[room_id];

                // Check player count again
                const [[{ count: finalCount }]] = await db.query(
                  "SELECT COUNT(DISTINCT user_id) AS count FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1",
                  [room_id],
                );

                if (finalCount >= 2) {
                  // Enough players now – start game
                  await db.query(
                    "UPDATE bingo_rooms SET status='started', started_at=COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id=?",
                    [room_id],
                  );
                  io.to(`room_${room_id}`).emit("countdown_finished", {
                    room_id,
                  });

                  const engine = require("../socket/engine");
                  engine.startGameEngine(io, room_id).catch(console.error);
                } else {
                  // Still not enough – cancel permanently
                  await db.query(
                    "UPDATE bingo_rooms SET status='waiting' WHERE id=?",
                    [room_id],
                  );

                  await refundConfirmedRoomCards(room_id);

                  io.to(`room_${room_id}`).emit("countdown_cancelled", {
                    room_id,
                    reason:
                      "Not enough players(only You.Back to home and Try again.",
                  });
                }
              }
            }, 1000);

            // Store new interval with restarted = true
            countdownIntervals[room_id] = {
              intervalId: newIntervalId,
              secondsLeft: newSeconds,
              restarted: true,
            };
          } else {
            // Already restarted once – cancel permanently
            await db.query(
              "UPDATE bingo_rooms SET status='waiting' WHERE id=?",
              [room_id],
            );

            await refundConfirmedRoomCards(room_id);

            io.to(`room_${room_id}`).emit("countdown_cancelled", {
              room_id,
              reason: "Not enough players. Game cancelled.",
            });
          }
        }
      }
    }, 1000);

    // Store interval + secondsLeft + restarted flag
    countdownIntervals[room_id] = { intervalId, secondsLeft, restarted: false };

    res.json({ success: true, status: "countdown", seconds: countdownSeconds });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Server error" });
  } finally {
    countdownStarting.delete(roomKey);
  }
};


// ------------------- NEW API -------------------
// GET /bingo/current-countdown/:room_id
exports.getCurrentCountdown = (req, res) => {
  const { room_id } = req.params;
  const countdown = countdownIntervals[room_id];

  if (!countdown) return res.json({ status: "waiting", seconds: 0 });

  return res.json({ status: "countdown", seconds: countdown.secondsLeft });
};




// ------------------------------------------------------
// JOIN ROOM
// ------------------------------------------------------
exports.joinRoom = async (req, res) => {
  const user_id = req.user.id;
  const { room_id } = req.body;

  await db.query(
    `INSERT INTO bingo_players (room_id, user_id)
     SELECT ?, ? FROM DUAL
     WHERE NOT EXISTS (
       SELECT 1 FROM bingo_players WHERE room_id=? AND user_id=?
     )`,
    [room_id, user_id, room_id, user_id]
  );

  res.json({ message: "Joined" });
};

// ------------------------------------------------------
// SELECT CARD
// ------------------------------------------------------
// exports.selectCard = async (req, res) => {
//   const user_id = req.user.id;
//   const { room_id } = req.body;

//   const card = generateBingoCard();

//   await db.query(
//     "UPDATE bingo_players SET card=?, marked=? WHERE room_id=? AND user_id=?",
//     [JSON.stringify(card), "[]", room_id, user_id]
//   );

//   res.json({ card });
// };

// it comments after 1-150
// exports.selectCard = async (req, res) => {
//   const user_id = req.user.id;
//   const { room_id } = req.body;

//   try {
//     // Check if this line is the failure point
//     const card = generateBingoCard();

//     // Check if this line is the failure point
//     await db.query(
//       "UPDATE bingo_players SET card=?, marked=? WHERE room_id=? AND user_id=?",
//       [JSON.stringify(card), "[]", room_id, user_id]
//     );

//     res.json({ card });
//   } catch (error) {
//     // THIS WILL PRINT THE ERROR TO YOUR SERVER CONSOLE
//     console.error("Error in selectCard:", error);

//     // Send the error message back to the client for temporary debugging
//     res
//       .status(500)
//       .json({
//         message: "Server Error during card selection",
//         error: error.message,
//       });
//   }
// };

// exports.selectCard = async (req, res) => {
//   const user_id = req.user.id;
//   const { room_id, card_number } = req.body; // <-- IMPORTANT

//   if (!card_number)
//     return res.status(400).json({ message: "Card number is required" });

//   try {
//     // 1. Fetch fixed card from DB
//     const [rows] = await db.query("SELECT card FROM fixed_cards WHERE id = ?", [
//       card_number,
//     ]);

//     if (rows.length === 0)
//       return res.status(404).json({ message: "Card not found" });

//     const fixedCard = JSON.parse(rows[0].card);

//     // 2. Update bingo_players with selected card
//     await db.query(
//       "UPDATE bingo_players SET card=?, marked=? WHERE room_id=? AND user_id=?",
//       [JSON.stringify(fixedCard), "[]", room_id, user_id]
//     );

//     res.json({ card: fixedCard });
//   } catch (error) {
//     console.error("selectCard error:", error);
//     res.status(500).json({ message: "Server error", error: error.message });
//   }
// };

//for alrady token
exports.selectCard = async (req, res) => {
  const user_id = req.user.id;
  const { room_id, card_number } = req.body;

  const cardNumber = Number(card_number);
  if (!Number.isInteger(cardNumber) || cardNumber < 1 || cardNumber > 100) {
    return res.status(400).json({ message: "Choose a card number from 1 to 100." });
  }

  let connection;
  let response;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    const [[room]] = await connection.query(
      "SELECT status FROM bingo_rooms WHERE id = ? FOR UPDATE",
      [room_id],
    );
    if (!room) {
      await connection.rollback();
      return res.status(404).json({ message: "Room not found." });
    }
    if (!["waiting", "countdown"].includes(room.status)) {
      await connection.rollback();
      return res.status(400).json({ message: "Card selection is closed." });
    }

    const [[player]] = await connection.query(
      "SELECT id FROM bingo_players WHERE room_id = ? AND user_id = ? FOR UPDATE",
      [room_id, user_id],
    );
    if (!player) {
      await connection.rollback();
      return res.status(403).json({ message: "Join the room before selecting a card." });
    }

    const [[existingCard]] = await connection.query(
      `SELECT id, is_confirmed FROM bingo_player_cards
       WHERE room_id = ? AND user_id = ? AND card_number = ?
       FOR UPDATE`,
      [room_id, user_id, cardNumber],
    );
    if (existingCard) {
      if (Number(existingCard.is_confirmed) === 1) {
        await connection.rollback();
        return res.status(400).json({
          message: "Confirmed cards can only be removed with the refund button.",
        });
      }

      await connection.query("DELETE FROM bingo_player_cards WHERE id = ?", [
        existingCard.id,
      ]);
      const [[nextCard]] = await connection.query(
        `SELECT card_number, card FROM bingo_player_cards
         WHERE room_id = ? AND user_id = ? ORDER BY id LIMIT 1`,
        [room_id, user_id],
      );
      await connection.query(
        "UPDATE bingo_players SET selected_number = ?, card = ? WHERE id = ?",
        [nextCard?.card_number ?? null, nextCard?.card ?? null, player.id],
      );
      response = { selected: false, card_number: cardNumber };
    } else {
      const [[cardOwner]] = await connection.query(
        `SELECT user_id FROM bingo_player_cards
         WHERE room_id = ? AND card_number = ? AND is_confirmed = 1
         FOR UPDATE`,
        [room_id, cardNumber],
      );
      if (cardOwner) {
        await connection.rollback();
        return res.status(400).json({ message: "Card number already taken!" });
      }

      const [[{ card_count: cardCount }]] = await connection.query(
        "SELECT COUNT(*) AS card_count FROM bingo_player_cards WHERE room_id = ? AND user_id = ?",
        [room_id, user_id],
      );
      if (Number(cardCount) >= 4) {
        await connection.rollback();
        return res.status(400).json({ message: "You can select up to 4 cards per game." });
      }

      const [[fixedCardRow]] = await connection.query(
        "SELECT card FROM fixed_cards WHERE id = ?",
        [cardNumber],
      );
      if (!fixedCardRow) {
        await connection.rollback();
        return res.status(404).json({ message: "Card not found." });
      }

      const card = typeof fixedCardRow.card === "string"
        ? JSON.parse(fixedCardRow.card)
        : fixedCardRow.card;
      const [insertResult] = await connection.query(
        `INSERT INTO bingo_player_cards
           (room_id, user_id, card_number, card)
         VALUES (?, ?, ?, ?)`,
        [room_id, user_id, cardNumber, JSON.stringify(card)],
      );
      const [[firstCard]] = await connection.query(
        `SELECT card_number, card FROM bingo_player_cards
         WHERE room_id = ? AND user_id = ? ORDER BY id LIMIT 1`,
        [room_id, user_id],
      );
      await connection.query(
        "UPDATE bingo_players SET selected_number = ?, card = ? WHERE id = ?",
        [firstCard.card_number, firstCard.card, player.id],
      );
      response = {
        selected: true,
        card_number: cardNumber,
        card_id: insertResult.insertId,
        card,
      };
    }

    await connection.commit();
    res.json(response);
    if (req.io) {
      req.io.to(`room_${room_id}`).emit("player_selected_card");
    }
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("selectCard error:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ message: "Card number already taken!" });
    }
    res.status(500).json({ message: "Server error" });
  } finally {
    if (connection) connection.release();
  }
};


// In bingoController.js – updated confirmCard

exports.confirmCard = async (req, res) => {
  const user_id = req.user.id;
  const { room_id } = req.body;

  let connection;
  let prize;
  let newConfirmedCount;
  let newConfirmedCardCount;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    const reject = async (status, message) => {
      await connection.rollback();
      return res.status(status).json({ message });
    };

    const [[room]] = await connection.query(
      "SELECT status, entry_fee FROM bingo_rooms WHERE id=? FOR UPDATE",
      [room_id],
    );
    if (!room) return await reject(404, "Room not found");

    const [[player]] = await connection.query(
      "SELECT id FROM bingo_players WHERE room_id=? AND user_id=? FOR UPDATE",
      [room_id, user_id],
    );
    if (!player) return await reject(403, "Join the room before confirming cards.");

    if (room.status !== "waiting" && room.status !== "countdown") {
      return await reject(
        400,
        "Cannot confirm now. Room is not open for joining.",
      );
    }
    const [selectedCards] = await connection.query(
      `SELECT id, card_number FROM bingo_player_cards
       WHERE room_id = ? AND user_id = ? AND is_confirmed = 0
       ORDER BY id FOR UPDATE`,
      [room_id, user_id],
    );
    if (selectedCards.length === 0) {
      const [[{ confirmed_count: confirmedCount }]] = await connection.query(
        `SELECT COUNT(*) AS confirmed_count FROM bingo_player_cards
         WHERE room_id = ? AND user_id = ? AND is_confirmed = 1`,
        [room_id, user_id],
      );
      if (Number(confirmedCount) > 0) {
        const [[currentPrize]] = await connection.query(
          "SELECT MAX(prize) AS prize FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1",
          [room_id],
        );
        await connection.commit();
        return res.json({
          message: "Already confirmed",
          prize: Number(currentPrize.prize) || 0,
          alreadyConfirmed: true,
          room_status: room.status,
        });
      }
      return await reject(400, "Select a card first.");
    }

    const [conflictingCards] = await connection.query(
      `SELECT pending.card_number
       FROM bingo_player_cards pending
       JOIN bingo_player_cards confirmed
         ON confirmed.room_id = pending.room_id
        AND confirmed.card_number = pending.card_number
        AND confirmed.is_confirmed = 1
        AND confirmed.user_id <> pending.user_id
       WHERE pending.room_id = ?
         AND pending.user_id = ?
         AND pending.is_confirmed = 0
       ORDER BY pending.card_number`,
      [room_id, user_id],
    );
    if (conflictingCards.length > 0) {
      const cardNumbers = conflictingCards
        .map(({ card_number }) => card_number)
        .join(", ");
      return await reject(
        409,
        `Card number ${cardNumbers} was confirmed by another player. Remove it and select a different card.`,
      );
    }

    const selectedCardNumbers = selectedCards.map(({ card_number }) => card_number);
    const placeholders = selectedCardNumbers.map(() => "?").join(", ");
    const [otherPendingCards] = await connection.query(
      `SELECT id, user_id FROM bingo_player_cards
       WHERE room_id = ? AND card_number IN (${placeholders})
         AND user_id <> ? AND is_confirmed = 0
       FOR UPDATE`,
      [room_id, ...selectedCardNumbers, user_id],
    );
    if (otherPendingCards.length > 0) {
      const pendingCardIds = otherPendingCards.map(({ id }) => id);
      const deletePlaceholders = pendingCardIds.map(() => "?").join(", ");
      await connection.query(
        `DELETE FROM bingo_player_cards WHERE id IN (${deletePlaceholders})`,
        pendingCardIds,
      );

      const affectedUserIds = new Set(
        otherPendingCards.map(({ user_id: pendingUserId }) => pendingUserId),
      );
      for (const pendingUserId of affectedUserIds) {
        const [[nextCard]] = await connection.query(
          `SELECT card_number, card FROM bingo_player_cards
           WHERE room_id = ? AND user_id = ? ORDER BY id LIMIT 1`,
          [room_id, pendingUserId],
        );
        await connection.query(
          `UPDATE bingo_players SET selected_number = ?, card = ?
           WHERE room_id = ? AND user_id = ?`,
          [
            nextCard?.card_number ?? null,
            nextCard?.card ?? null,
            room_id,
            pendingUserId,
          ],
        );
      }
    }

    const [[{ card_count: activeCardCount }]] = await connection.query(
      "SELECT COUNT(*) AS card_count FROM bingo_player_cards WHERE room_id = ? AND user_id = ?",
      [room_id, user_id],
    );
    if (Number(activeCardCount) > 4) {
      return await reject(400, "You can select up to 4 cards per game.");
    }

    const [[user]] = await connection.query(
      "SELECT main_balance, bonus_balance FROM users WHERE id=? FOR UPDATE",
      [user_id],
    );
    if (!user) return await reject(404, "User not found");

    const main_balance = Number(user.main_balance);
    const bonus_balance = Number(user.bonus_balance || 0);
    const entry_fee = Number(room.entry_fee);
    const confirmationTotal = Math.round(entry_fee * selectedCards.length * 100) / 100;
    const bonusDeduction = Math.min(bonus_balance, confirmationTotal);
    const mainDeduction = confirmationTotal - bonusDeduction;
    if (main_balance < mainDeduction) {
      return await reject(400, "Insufficient balance(በቂ ብር የለዎትም).");
    }

    await connection.query(
      `UPDATE users
       SET bonus_balance = COALESCE(bonus_balance, 0) - ?,
           main_balance = main_balance - ?
       WHERE id = ?`,
      [bonusDeduction, mainDeduction, user_id],
    );

    await connection.query(
      `UPDATE bingo_player_cards SET is_confirmed = 1
       WHERE room_id = ? AND user_id = ? AND is_confirmed = 0`,
      [room_id, user_id],
    );

    const [[{ count: confirmedCardCount }]] = await connection.query(
      "SELECT COUNT(*) AS count FROM bingo_player_cards WHERE room_id=? AND is_confirmed = 1",
      [room_id],
    );

    const totalPool = entry_fee * Number(confirmedCardCount);
    const platformFee = totalPool * 0.2;
    prize = totalPool - platformFee;

    await connection.query(
      "UPDATE bingo_player_cards SET prize = ? WHERE room_id = ? AND is_confirmed = 1",
      [prize, room_id],
    );

    const [[{ count }]] = await connection.query(
      "SELECT COUNT(DISTINCT user_id) AS count FROM bingo_player_cards WHERE room_id=? AND is_confirmed = 1",
      [room_id],
    );
    newConfirmedCount = Number(count);
    newConfirmedCardCount = Number(confirmedCardCount);
    await connection.query(
      `UPDATE bingo_players bp
       LEFT JOIN (
         SELECT room_id, user_id
         FROM bingo_player_cards
         WHERE room_id = ? AND is_confirmed = 1
         GROUP BY room_id, user_id
       ) confirmed_players
         ON confirmed_players.room_id = bp.room_id
        AND confirmed_players.user_id = bp.user_id
       SET bp.prize = IF(confirmed_players.user_id IS NULL, 0, ?)
       WHERE bp.room_id = ?`,
      [room_id, prize, room_id],
    );

    await connection.commit();
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("confirmCard error:", error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message:
          "A selected card was confirmed by another player. Remove it and select a different card.",
      });
    }
    return res.status(500).json({ message: "Server error" });
  } finally {
    if (connection) connection.release();
  }

  // 8. Emit prize update to the room
  if (req.io) {
    req.io.to(`room_${room_id}`).emit(`room_${room_id}_prize_update`, prize);
  }

  // 9. Emit updated confirmed player count
  if (req.io) {
    req.io.to(`room_${room_id}`).emit("confirmed_player_count", newConfirmedCount);
    req.io.to(`room_${room_id}`).emit("confirmed_card_count", newConfirmedCardCount);
    req.io.to(`room_${room_id}`).emit("player_selected_card");
  }

  res.json({
    message: "Confirmed",
    prize,
    cardsConfirmed: true,
    confirmedCardCount: newConfirmedCardCount,
  });
};

exports.cancelCard = async (req, res) => {
  const user_id = req.user.id;
  const { room_id, card_number } = req.body;
  const cardNumber = Number(card_number);
  if (!Number.isInteger(cardNumber) || cardNumber < 1 || cardNumber > 100) {
    return res.status(400).json({ message: "Choose a valid card number." });
  }

  let connection;
  let balance;
  let remainingPlayers;
  let remainingCards;
  let prize;
  let refundAmount;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    const reject = async (status, message) => {
      await connection.rollback();
      return res.status(status).json({ message });
    };

    const [[room]] = await connection.query(
      "SELECT status, entry_fee FROM bingo_rooms WHERE id = ? FOR UPDATE",
      [room_id],
    );
    if (!room) return await reject(404, "Room not found.");
    if (!["waiting", "countdown"].includes(room.status)) {
      return await reject(400, "Cards can only be canceled before the game starts.");
    }

    const [[player]] = await connection.query(
      "SELECT id FROM bingo_players WHERE room_id = ? AND user_id = ? FOR UPDATE",
      [room_id, user_id],
    );
    if (!player) return await reject(404, "Player not found in this room.");

    const [[card]] = await connection.query(
      `SELECT id, is_confirmed FROM bingo_player_cards
       WHERE room_id = ? AND user_id = ? AND card_number = ?
       FOR UPDATE`,
      [room_id, user_id, cardNumber],
    );
    if (!card) return await reject(404, "This card is no longer active.");
    if (Number(card.is_confirmed) !== 1) {
      return await reject(400, "Only confirmed cards can be canceled for a refund.");
    }

    const [[user]] = await connection.query(
      "SELECT main_balance FROM users WHERE id = ? FOR UPDATE",
      [user_id],
    );
    if (!user) return await reject(404, "User not found.");

    await connection.query("DELETE FROM bingo_player_cards WHERE id = ?", [card.id]);
    refundAmount = Number(room.entry_fee);
    await connection.query(
      "UPDATE users SET main_balance = main_balance + ? WHERE id = ?",
      [refundAmount, user_id],
    );

    const [[remainingCard]] = await connection.query(
      `SELECT card_number, card FROM bingo_player_cards
       WHERE room_id = ? AND user_id = ? ORDER BY id LIMIT 1`,
      [room_id, user_id],
    );
    await connection.query(
      "UPDATE bingo_players SET selected_number = ?, card = ? WHERE id = ?",
      [remainingCard?.card_number ?? null, remainingCard?.card ?? null, player.id],
    );

    const [[{ count: confirmedCardCount }]] = await connection.query(
      "SELECT COUNT(*) AS count FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1",
      [room_id],
    );
    remainingCards = Number(confirmedCardCount);
    const totalPool = Number(room.entry_fee) * remainingCards;
    prize = totalPool - totalPool * 0.2;
    await connection.query(
      "UPDATE bingo_player_cards SET prize = ? WHERE room_id = ? AND is_confirmed = 1",
      [prize, room_id],
    );
    await connection.query(
      `UPDATE bingo_players bp
       LEFT JOIN (
         SELECT room_id, user_id
         FROM bingo_player_cards
         WHERE room_id = ? AND is_confirmed = 1
         GROUP BY room_id, user_id
       ) confirmed_players
         ON confirmed_players.room_id = bp.room_id
        AND confirmed_players.user_id = bp.user_id
       SET bp.prize = IF(confirmed_players.user_id IS NULL, 0, ?)
       WHERE bp.room_id = ?`,
      [room_id, prize, room_id],
    );

    const [[{ count: playerCount }]] = await connection.query(
      "SELECT COUNT(DISTINCT user_id) AS count FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1",
      [room_id],
    );
    remainingPlayers = Number(playerCount);
    balance = Number(user.main_balance) + refundAmount;
    await connection.commit();
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("cancelCard error:", error);
    return res.status(500).json({ message: "Unable to cancel this card." });
  } finally {
    if (connection) connection.release();
  }

  if (req.io) {
    req.io.to(`room_${room_id}`).emit(`room_${room_id}_prize_update`, prize);
    req.io.to(`room_${room_id}`).emit("confirmed_player_count", remainingPlayers);
    req.io.to(`room_${room_id}`).emit("confirmed_card_count", remainingCards);
    req.io.to(`room_${room_id}`).emit("player_selected_card");
  }
  return res.json({
    message: "Card canceled and entry fee refunded.",
    refund: refundAmount,
    balance,
  });
};

//prize


// ---------------------------
// Get confirmed prize for a room
exports.getPrize = async (req, res) => {
  const { roomId } = req.params;

  try {
    const [rows] = await db.query(
      "SELECT prize FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1 ORDER BY id LIMIT 1",
      [roomId]
    );

    if (!rows || rows.length === 0) {
      return res.json({ prize: 0 });
    }

    const prize = Number(rows[0].prize) || 0;
    return res.json({ prize });
  } catch (err) {
    console.error("getPrize error:", err);
    return res.status(500).json({ error: "Server error" });
  }
};





exports.getTakenNumbers = async (req, res) => {
  const { room_id } = req.params;

  try {
    const [rows] = await db.query(
      "SELECT card_number FROM bingo_player_cards WHERE room_id = ? AND is_confirmed = 1",
      [room_id]
    );

    const taken = rows.map((r) => r.card_number);

    res.json({ taken });
  } catch (error) {
    console.error("getTakenNumbers error:", error);
    res.status(500).json({ message: "Server error" });
  }
};


// ------------------------------------------------------
// GET ROOM STATE
// ------------------------------------------------------
// exports.getRoomState = async (req, res) => {
//   const { room_id } = req.query;

//   const [[room]] = await db.query("SELECT * FROM bingo_rooms WHERE id=?", [
//     room_id,
//   ]);
//   const [players] = await db.query(
//     "SELECT user_id, card, is_winner FROM bingo_players WHERE room_id=?",
//     [room_id]
//   );

//   res.json({ room, players });
// };


// Optional: get room state
exports.getRoomState = async (req, res) => {
  const { room_id } = req.query;

  const [[room]] = await db.query(
    "SELECT * FROM bingo_rooms WHERE id=?",
    [room_id]
  );

  const [rows] = await db.query(
    `SELECT bp.user_id, bp.card AS legacy_card,
            bp.selected_number AS legacy_selected_number, bp.prize AS player_prize,
            bpc.id AS card_id, bpc.card, bpc.card_number AS selected_number,
            bpc.is_confirmed, bpc.is_winner, bpc.prize
     FROM bingo_players bp
     LEFT JOIN bingo_player_cards bpc
       ON bpc.room_id = bp.room_id AND bpc.user_id = bp.user_id
     WHERE bp.room_id = ?
     ORDER BY bp.id, bpc.id`,
    [room_id]
  );

  const playersByUser = new Map();
  for (const row of rows) {
    const userKey = String(row.user_id);
    if (!playersByUser.has(userKey)) {
      playersByUser.set(userKey, {
        user_id: row.user_id,
        card: row.legacy_card,
        selected_number: row.legacy_selected_number,
        prize: row.player_prize,
        cards: [],
      });
    }
    if (row.card_id !== null) {
      playersByUser.get(userKey).cards.push({
        id: row.card_id,
        card: row.card,
        selected_number: row.selected_number,
        is_confirmed: row.is_confirmed,
        is_winner: row.is_winner,
        prize: row.prize,
      });
    }
  }
  const players = Array.from(playersByUser.values());
  const currentPlayer =
    players.find(
      (player) => String(player.user_id) === String(req.user.id),
    ) || null;
  const gameState = require("../socket/engine").getGameState(room_id);

  res.json({
    room,
    players,
    current_player: currentPlayer,
    cards: players.flatMap((player) =>
      player.cards.map((card) => ({ ...card, user_id: player.user_id })),
    ),
    game_state: gameState,
  });
};

exports.getRoomHistory = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT
         r.id AS room_id,
         r.room_name,
         r.status,
         r.entry_fee,
         r.started_at,
         r.ended_at,
         COALESCE(payout.total_pool, player_totals.card_count * r.entry_fee, 0) AS total,
         COALESCE(payout.platform_fee, player_totals.card_count * r.entry_fee * 0.2, 0) AS fee,
         COALESCE(payout.prize_amount, player_totals.current_prize, 0) AS prize,
         bpc.id AS player_id,
         u.username AS player_name,
         bpc.card_number,
         bpc.is_confirmed AS confirmed,
         bpc.is_winner
       FROM bingo_rooms r
       LEFT JOIN bingo_player_cards bpc ON bpc.room_id = r.id
       LEFT JOIN users u ON u.id = bpc.user_id
       LEFT JOIN (
         SELECT room_id, COUNT(*) AS card_count, MAX(prize) AS current_prize
         FROM bingo_player_cards
         WHERE is_confirmed = 1
         GROUP BY room_id
       ) player_totals ON player_totals.room_id = r.id
       LEFT JOIN (
         SELECT
           room_id,
           MAX(total_pool) AS total_pool,
           MAX(platform_fee) AS platform_fee,
           MAX(prize_amount) AS prize_amount
         FROM bingo_payouts
         GROUP BY room_id
       ) payout ON payout.room_id = r.id
       WHERE r.status = 'finished'
       ORDER BY r.ended_at DESC, r.id DESC, bpc.id ASC`,
    );

    const rooms = new Map();
    for (const row of rows) {
      if (!rooms.has(row.room_id)) {
        rooms.set(row.room_id, {
          room_id: row.room_id,
          room_name: row.room_name,
          status: row.status,
          entry_fee: row.entry_fee,
          total: row.total,
          fee: row.fee,
          prize: row.prize,
          started_at: row.started_at,
          ended_at: row.ended_at,
          players: [],
          winner_name: null,
        });
      }

      const room = rooms.get(row.room_id);
      if (row.player_id) {
        room.players.push({
          name: row.player_name,
          card_number: row.card_number,
          confirmed: Number(row.confirmed) === 1,
        });
        if (Number(row.is_winner) === 1) room.winner_name = row.player_name;
      }
    }

    res.json(Array.from(rooms.values()));
  } catch (error) {
    console.error("getRoomHistory error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getMyActiveGame = async (req, res) => {
  try {
    const [[room]] = await db.query(
      `SELECT r.id
       FROM bingo_rooms r
       JOIN bingo_player_cards bpc ON bpc.room_id = r.id
       WHERE bpc.user_id = ? AND bpc.is_confirmed = 1 AND r.status = 'started'
       ORDER BY r.id DESC
       LIMIT 1`,
      [req.user.id]
    );

    res.json({ room_id: room?.id ?? null });
  } catch (error) {
    console.error("getMyActiveGame error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.getMyHistory = async (req, res) => {
  try {
    const [games] = await db.query(
      `SELECT
         r.id AS room_id,
         r.room_name,
         r.entry_fee,
         r.ended_at,
         MAX(bpc.is_winner) AS is_winner,
         COALESCE(payout.prize_amount, 0) AS winnings
       FROM bingo_player_cards bpc
       JOIN bingo_rooms r ON r.id = bpc.room_id
       LEFT JOIN bingo_payouts payout
          ON payout.room_id = r.id AND payout.winner_user_id = bpc.user_id
       WHERE bpc.user_id = ?
          AND bpc.is_confirmed = 1
         AND r.status = 'finished'
       GROUP BY r.id, r.room_name, r.entry_fee, r.ended_at, payout.prize_amount
       ORDER BY r.ended_at DESC, r.id DESC`,
      [req.user.id],
    );

    res.json(games);
  } catch (error) {
    console.error("getMyHistory error:", error);
    res.status(500).json({ message: "Unable to load game history" });
  }
};

// ------------------------------------------------------
// CLAIM BINGO
// ------------------------------------------------------
exports.claimBingo = async (req, res) => {
  const user_id = req.user.id;
  const { room_id } = req.body;

  const [[player]] = await db.query(
    "SELECT id FROM bingo_players WHERE room_id = ? AND user_id = ?",
    [room_id, user_id]
  );

  if (!player) return res.status(404).json({ message: "Player not found" });

  const [cards] = await db.query(
    `SELECT card FROM bingo_player_cards
     WHERE room_id = ? AND user_id = ? AND is_confirmed = 1`,
    [room_id, user_id],
  );
  if (cards.length === 0) {
    return res.status(400).json({ message: "No confirmed cards found." });
  }

  const isWinner = cards.some(({ card }) => {
    const parsedCard = typeof card === "string" ? JSON.parse(card) : card;
    return require("../utils/checkWinner").checkBingoWinner(parsedCard);
  });

  await db.query(
    `INSERT INTO bingo_claims (room_id, player_id, user_id, is_validated, validation_msg)
     VALUES (?, ?, ?, ?, ?)`,
    [
      room_id,
      player.id,
      user_id,
      isWinner ? 1 : 0,
      isWinner ? "WIN" : "INVALID",
    ]
  );

  res.json({
    message: isWinner ? " You WON The Game!" : "Invalid Bingo",
  });
};
