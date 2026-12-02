// routes/bingoRoutes.js

const express = require("express");
const router = express.Router();

const bingo = require("../controllers/bingoController");

// (IF you use auth) — uncomment when needed
const { verifyToken } = require("../middleware/authMiddleware");
const verifyAdmin = require("../middleware/verifyAdmin");

// PUBLIC ROUTES (no auth needed)
// Create room (admin can hit this)
router.post("/create-room", verifyToken, verifyAdmin, bingo.createRoom);
router.post("/start", verifyToken, bingo.startCountdown);

router.get("/current-countdown/:room_id", bingo.getCurrentCountdown);


// Get all available rooms
router.get("/rooms", bingo.getAvailableRooms);

// -----------------------------------------------
// PROTECTED ROUTES (if using token auth)
// Uncomment verifyToken if needed
// -----------------------------------------------

// Join room
router.post("/join", verifyToken, bingo.joinRoom);
// router.post("/join", bingo.joinRoom);

// Select card
router.post("/select-card", verifyToken, bingo.selectCard);
// router.post("/select-card", bingo.selectCard);

// Confirm card + deduct balance + start countdown
router.post("/confirm-card", verifyToken, bingo.confirmCard);
// router.post("/confirm-card", bingo.confirmCard);
router.post("/cancel-card", verifyToken, bingo.cancelCard);
router.get("/taken/:room_id", bingo.getTakenNumbers);
router.get("/prize/:roomId", bingo.getPrize);

// Admin room history
router.get("/admin/history", verifyToken, verifyAdmin, bingo.getRoomHistory);

// Get room state
router.get("/state", verifyToken, bingo.getRoomState);
router.get("/my-active-game", verifyToken, bingo.getMyActiveGame);
router.get("/my-history", verifyToken, bingo.getMyHistory);

// Claim bingo
router.post("/claim", verifyToken, bingo.claimBingo);
 


// router.post("/claim", bingo.claimBingo);

module.exports = router;
