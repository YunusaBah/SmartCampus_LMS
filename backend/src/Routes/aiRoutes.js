const express = require("express");
const rateLimit = require("express-rate-limit");
const router = express.Router();
const { askAI } = require("../controllers/aiController");
const authMiddleware = require("../middlewares/authMiddleware");

// AI requests can incur third-party usage charges and consume significant CPU.
// Limit each authenticated account independently so one user cannot exhaust
// the shared AI allowance for everyone else.
const aiRequestLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    keyGenerator: (req) => String(req.user.id),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "The AI assistant is limited to 10 requests per minute. Please wait before trying again."
    }
});

router.post("/ask", authMiddleware, aiRequestLimiter, askAI);

module.exports = router;
