
const db = require("../config/db");
const bcrypt = require("bcryptjs");

async function createDirectWithdrawRequest({
  userId,
  amount,
  method,
  recipientPhone,
  recipientAccountNumber,
  recipientAccountHolder,
}) {
  const withdrawAmount = Number(amount);
  if (!Number.isFinite(withdrawAmount) || withdrawAmount < 100) {
    const error = new Error("Minimum withdraw is 100 ETB");
    error.status = 400;
    throw error;
  }
  if (!["telebirr", "cbebirr"].includes(method)) {
    const error = new Error("Invalid withdrawal method");
    error.status = 400;
    throw error;
  }
  if (recipientPhone && !/^09\d{8}$/.test(recipientPhone)) {
    const error = new Error("Enter a valid mobile number starting with 09");
    error.status = 400;
    throw error;
  }
  if (
    recipientAccountNumber &&
    !/^\d+$/.test(String(recipientAccountNumber).trim())
  ) {
    const error = new Error("Account number must be a number");
    error.status = 400;
    throw error;
  }
  if (recipientAccountHolder && !recipientAccountHolder.trim()) {
    const error = new Error("Account holder name is required");
    error.status = 400;
    throw error;
  }

  let connection;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [[user]] = await connection.query(
      "SELECT phone, main_balance FROM users WHERE id = ? FOR UPDATE",
      [userId],
    );
    if (!user) {
      const error = new Error("User not found");
      error.status = 404;
      throw error;
    }
    if (Number(user.main_balance) < withdrawAmount) {
      const error = new Error("Insufficient Balance(በቂ ብር የለዎትም)");
      error.status = 400;
      throw error;
    }

    await connection.query(
      "UPDATE users SET main_balance = main_balance - ? WHERE id = ?",
      [withdrawAmount, userId],
    );
    await connection.query(
      `
      INSERT INTO direct_withdraws 
      (phone, amount, method, recipient_phone, recipient_account_number, recipient_account_holder)
      VALUES (?, ?, ?, ?, ?, ?)
      `,
      [
        user.phone,
        withdrawAmount,
        method,
        recipientPhone || user.phone,
        recipientAccountNumber || null,
        recipientAccountHolder || null,
      ],
    );
    await connection.commit();

    return { phone: user.phone, amount: withdrawAmount, method };
  } catch (err) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Direct withdrawal rollback failed:", rollbackError);
      }
    }
    if (err.status) throw err;
    console.error("Direct withdrawal failed:", err);
    const error = new Error("Server error");
    error.status = 500;
    throw error;
  } finally {
    if (connection) connection.release();
  }
}

exports.createDirectWithdrawRequest = createDirectWithdrawRequest;

exports.directWithdraw = async (req, res) => {
  const { amount, method, recipientPhone } = req.body;
  if (!amount || !method)
    return res.status(400).json({ msg: "All fields required" });

  try {
    await createDirectWithdrawRequest({
      userId: req.user.id,
      amount,
      method,
      recipientPhone,
    });
    return res.json({
      msg: "✅ Direct withdrawal successful. The balance will be added to your account in a few minutes.",
    });
  } catch (err) {
    return res.status(err.status || 500).json({ msg: err.message });
  }
};
// write admin controllers to get withdraw requests
exports.getDirectWithdraws = async (req, res) => {
  try {   
    const [rows] = await db.query("SELECT * FROM direct_withdraws ORDER BY created_at ASC");
    return res.json(rows);
  } catch (err) {     
    console.log(err);
    return res.status(500).json({ msg: "Server error" });
  }           
};
// write admin controllers to get manual withdraw requests
exports.getManualWithdraws = async (req, res) => {
  try {     
    const [rows] = await db.query("SELECT * FROM manual_withdraw_requests ORDER BY created_at ASC");
    return res.json(rows);
  } catch (err) {     
    console.log(err);
    return res.status(500).json({ msg: "Server error" });
  } 
};

exports.getMyWithdrawHistory = async (req, res) => {
  try {
    const [[user]] = await db.query("SELECT phone FROM users WHERE id = ?", [
      req.user.id,
    ]);

    if (!user) return res.status(404).json({ msg: "User not found" });

    const [directWithdraws] = await db.query(
      `SELECT id, amount, method, status, created_at, 'direct' AS withdrawal_type
       FROM direct_withdraws
       WHERE phone = ?
       ORDER BY created_at DESC, id DESC`,
      [user.phone],
    );
    const [manualWithdraws] = await db.query(
      `SELECT id, amount, bank AS method, status, created_at, 'bank' AS withdrawal_type
       FROM manual_withdraw_requests
       WHERE user_phone = ?
       ORDER BY created_at DESC, id DESC`,
      [user.phone],
    );

    const withdrawals = [...directWithdraws, ...manualWithdraws]
      .map((withdrawal) => ({
        ...withdrawal,
        status: withdrawal.status === "verified" ? "success" : withdrawal.status,
      }))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    res.json(withdrawals);
  } catch (error) {
    console.error("getMyWithdrawHistory error:", error);
    res.status(500).json({ msg: "Unable to load withdrawal history" });
  }
};

exports.requestManualWithdraw = async (req, res) => {
  const { amount, bank, accountNumber, accountHolder, password } = req.body;
  const withdrawAmount = Number(amount);

  if (
    !amount ||
    !bank ||
    !accountNumber ||
    !accountHolder ||
    typeof password !== "string" ||
    !password
  ) {
    return res.status(400).json({ msg: "All fields required" });
  }

  if (!/^\d+$/.test(String(accountNumber))) {
    return res.status(400).json({ msg: "Account number must be a number" });
  }

  if (!Number.isFinite(withdrawAmount) || withdrawAmount < 100) {
    return res.status(400).json({ msg: "Minimum withdraw is 100 ETB" });
  }

  let connection;
  let transactionStarted = false;

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [users] = await connection.query(
      "SELECT phone, password, main_balance FROM users WHERE id = ? FOR UPDATE",
      [req.user.id],
    );
    const user = users[0];

    if (!user) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ msg: "User not found" });
    }

    if (!(await bcrypt.compare(password, user.password))) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(401).json({ msg: "Incorrect password" });
    }

    if (Number(user.main_balance) < withdrawAmount) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({ msg: "Insufficient Balance(በቂ ብር የለዎትም)" });
    }

    await connection.query(
      "UPDATE users SET main_balance = main_balance - ? WHERE id = ?",
      [withdrawAmount, req.user.id],
    );
    await connection.query(
      `INSERT INTO manual_withdraw_requests
       (user_phone, amount, bank, account_number, account_holder, otp)
       VALUES (?, ?, ?, ?, ?, NULL)`,
      [user.phone, withdrawAmount, bank, accountNumber, accountHolder],
    );

    await connection.commit();
    transactionStarted = false;

    return res.json({
      msg: "Bank withdrawal request submitted for admin review.",
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Manual withdrawal rollback failed:", rollbackError);
      }
    }
    console.error("Manual withdrawal request failed:", error);
    return res.status(500).json({ msg: "Server error" });
  } finally {
    if (connection) connection.release();
  }
};
// update manual withdraw status
exports.updateWithdrawStatus = async (req, res) => {
  const { id, status } = req.body;

  if (!["verified", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  try {
    const [result] = await db.query(
      "UPDATE manual_withdraw_requests SET status = ? WHERE id = ? AND status = 'pending'",
      [status, id],
    );

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ message: "Withdraw not found or already processed" });
    }

    res.json({ message: "Status updated successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};
// update direct withdraw status (optional)
exports.updateDirectWithdrawStatus = async (req, res) => {
  const { id, status } = req.body;

  if (!["verified", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  let connection;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [withdrawRows] = await connection.query(
      "SELECT * FROM direct_withdraws WHERE id = ? AND status = 'pending' FOR UPDATE",
      [id],
    );

    if (withdrawRows.length === 0) {
      await connection.rollback();
      return res
        .status(404)
        .json({ message: "Withdraw not found or already processed" });
    }

    const withdraw = withdrawRows[0];

    if (status === "rejected") {
      await connection.query(
        "UPDATE users SET main_balance = main_balance + ? WHERE phone = ?",
        [withdraw.amount, withdraw.phone],
      );
    }

    await connection.query(
      "UPDATE direct_withdraws SET status = ? WHERE id = ? AND status = 'pending'",
      [status, id],
    );
    await connection.commit();

    res.json({ message: `Withdraw ${status} successfully` });
  } catch (err) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Direct withdrawal status rollback failed:", rollbackError);
      }
    }
    console.error(err);
    res.status(500).json({ message: "Server error" });
  } finally {
    if (connection) connection.release();
  }
};
