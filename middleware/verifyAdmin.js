const { verifyToken } = require("./authMiddleware");

function requireAdmin(req, res, next) {
  if (req.user) {
    if (req.user.role !== "admin") {
      return res.status(403).json({ msg: "Access denied. Admin only." });
    }
    return next();
  }

  return verifyToken(req, res, () => {
    if (req.user.role !== "admin") {
      return res.status(403).json({ msg: "Access denied. Admin only." });
    }
    return next();
  });
}

module.exports = requireAdmin;
