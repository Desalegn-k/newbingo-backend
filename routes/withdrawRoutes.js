const express = require("express");
const router = express.Router();
const withdrawController = require("../controllers/withdrawController");
const { verifyToken } = require("../middleware/authMiddleware");
const verifyAdmin = require("../middleware/verifyAdmin");

router.post("/direct", verifyToken, withdrawController.directWithdraw);
router.get("/history", verifyToken, withdrawController.getMyWithdrawHistory);
router.post(
  "/manual/request",
  verifyToken,
  withdrawController.requestManualWithdraw,
);
// Admin route to get manual withdraw requests
router.get(
  "/admin/manual-withdraws",
  verifyToken,
  verifyAdmin,
  withdrawController.getManualWithdraws,
);
// Admin route to get direct withdraw requests
router.get(
  "/admin/direct-withdraws",
  verifyToken,
  verifyAdmin,
  withdrawController.getDirectWithdraws,
);
// admin route to approve manual withdraw
router.post(
  "/admin/manual-withdraws/update-status",
  verifyToken,
  verifyAdmin,
  withdrawController.updateWithdrawStatus,
);
// admin route to approve direct withdraw
router.post(
  "/admin/direct-withdraws/update-status",
  verifyToken,
  verifyAdmin,
  withdrawController.updateDirectWithdrawStatus,
);

module.exports = router;
