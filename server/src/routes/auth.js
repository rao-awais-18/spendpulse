import express from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { ObjectId } from "mongodb";
import { connectDB } from "../config/db.js";
import { signToken, requireAuth } from "../middleware/auth.js";

const router = express.Router();

// POST /api/v1/auth/register
router.post("/register", async (req, res) => {
  try {
    const db = await connectDB();
    const { name, email, password } = req.body;
    if (!name || !email || !password || password.length < 6) {
      return res.status(400).json({ error: "Name, email, and password (min 6 chars) are required" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const exists = await db.collection("users").findOne({ email: normalizedEmail });
    if (exists) return res.status(409).json({ error: "Email already registered" });

    const passwordHash = await bcrypt.hash(password, 10);
    const apiKey = "sp_" + crypto.randomBytes(18).toString("hex");

    const user = {
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash,
      apiKey,
      webhookUrl: "",
      createdAt: new Date(),
    };

    const result = await db.collection("users").insertOne(user);
    const token = signToken({ ...user, _id: result.insertedId });

    res.status(201).json({
      token,
      user: {
        id: result.insertedId,
        name: user.name,
        email: user.email,
        apiKey: user.apiKey,
        webhookUrl: user.webhookUrl,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/v1/auth/login
router.post("/login", async (req, res) => {
  try {
    const db = await connectDB();
    const { email, password } = req.body;
    const normalizedEmail = String(email || "").trim().toLowerCase();
    const user = await db.collection("users").findOne({ email: normalizedEmail });
    if (!user) return res.status(401).json({ error: "Invalid email or password" });

    const ok = await bcrypt.compare(password || "", user.passwordHash);
    if (!ok) return res.status(401).json({ error: "Invalid email or password" });

    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        apiKey: user.apiKey,
        webhookUrl: user.webhookUrl || "",
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/v1/auth/me
router.get("/me", requireAuth, async (req, res) => {
  try {
    const db = await connectDB();
    const user = await db.collection("users").findOne(
      { _id: new ObjectId(req.user.userId) },
      { projection: { passwordHash: 0 } }
    );
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({
      id: user._id,
      name: user.name,
      email: user.email,
      apiKey: user.apiKey,
      webhookUrl: user.webhookUrl || "",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/v1/auth/webhook
router.patch("/webhook", requireAuth, async (req, res) => {
  try {
    const db = await connectDB();
    const webhookUrl = String(req.body.webhookUrl || "").trim();
    await db.collection("users").updateOne(
      { _id: new ObjectId(req.user.userId) },
      { $set: { webhookUrl } }
    );
    res.json({ ok: true, webhookUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
