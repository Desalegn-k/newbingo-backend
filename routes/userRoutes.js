const db = require("../config/db");
const express = require("express");
const router = express.Router();
const { verifyToken } = require("../middleware/authMiddleware");
// const userController = require("../controllers/userController");
const {
  // sendOTP,
  register,
  verifyOTP,
  login,
  getProfile,
  sendResetOTP,
  resetPassword,
  updateProfile,
  createAdmin,
  getAllUsers,
  updateUserByAdmin,
  deleteUserByAdmin,
} = require("../controllers/userController");
const verifyAdmin = require("../middleware/verifyAdmin");

// router.post("/send-otp", sendOTP);
router.post("/register", register);
router.post("/verify-otp", verifyOTP);
router.post("/login", login);
//to get user data from the table
// GET /api/auth/me
router.get("/me", verifyToken, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id, telegram_id, telegram_username, first_name, last_name,
              phone, username, main_balance, bonus_balance, role
       FROM users WHERE id = ?`,
      [req.user.id]
    );

    if (rows.length === 0)
      return res.status(404).json({ message: "User not found" });

    return res.json({
      ...rows[0],
      telegramId: rows[0].telegram_id,
    });
  } catch (err) {
    console.log(err);
    return res.status(500).json({ message: "Server error" });
  }
});

// Password reset flow
router.post("/send-reset-otp", sendResetOTP);
router.post("/reset-password", resetPassword);
// protected route
router.get("/get-profile", verifyToken, getProfile);
router.put("/update-profile", verifyToken, updateProfile);

//create admin

router.post("/create-admin", verifyToken, verifyAdmin, createAdmin);
// get user list
router.get("/get-users", verifyToken, verifyAdmin, getAllUsers);
router.put("/admin/users/:id", verifyToken, verifyAdmin, updateUserByAdmin);
router.delete("/admin/users/:id", verifyToken, verifyAdmin, deleteUserByAdmin);

module.exports = router;
