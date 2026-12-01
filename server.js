require("dotenv").config();
const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");

const userRoutes = require("./routes/userRoutes");
const withdrawRoutes = require("./routes/withdrawRoutes");
const depositRoutes = require("./routes/depositRoutes");
const bingoRoutes = require("./routes/bingoRouts");
const { startTelegramBot } = require("./config/telegramBot");
const { configureSocket } = require("./socket");

const app = express();
const server = http.createServer(app);
const frontendOrigin = process.env.FRONTEND_URL
  ? new URL(process.env.FRONTEND_URL).origin
  : "*";
const allowedOrigins =
  frontendOrigin === "*"
    ? "*"
    : [
        frontendOrigin,
        ...(process.env.NODE_ENV === "production"
          ? []
          : ["http://localhost:3000", "http://127.0.0.1:3000"]),
      ];

const io = new Server(server, { cors: { origin: allowedOrigins } });
// make io available to controllers via req.io

app.use((req, res, next) => {
  req.io = io;
  next();
});

app.use(express.json());
app.use(cors({ origin: allowedOrigins }));

// Routes
app.use("/api/auth", userRoutes);
app.use("/api/withdraw", withdrawRoutes);
app.use("/api/deposit", depositRoutes);
app.use("/api/bingo", bingoRoutes);

startTelegramBot();
configureSocket(io);

// Start server
const PORT = process.env.PORT || 5000;
server.listen(PORT, "0.0.0.0", () =>
  console.log(`🚀 Server + Socket running on port ${PORT}`),
);
