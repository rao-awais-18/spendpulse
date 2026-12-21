import express from "express";
import { ObjectId } from "mongodb";
import { connectDB } from "../config/db.js";

const router = express.Router();

// GET /api/v1/analytics/overview — KPIs, $setWindowFields anomaly detection, provider share, top endpoints
router.get("/analytics/overview", async (req, res) => {
  try {
    const db = await connectDB();
    const hours = Number(req.query.hours) || 48;
    const since = new Date(Date.now() - hours * 3600 * 1000);

    // 1. $setWindowFields pipeline: Hourly spend vs 6-hour rolling baseline
    const timeline = await db.collection("api_logs").aggregate([
      { $match: { timestamp: { $gte: since } } },
      {
        $group: {
          _id: {
            $dateTrunc: { date: "$timestamp", unit: "hour" },
          },
          spendUsd: { $sum: "$costUsd" },
          calls: { $sum: 1 },
          avgLatencyMs: { $avg: "$latencyMs" },
          errors: {
            $sum: { $cond: [{ $gte: ["$statusCode", 400] }, 1, 0] },
          },
        },
      },
      { $sort: { _id: 1 } },
      {
        $setWindowFields: {
          sortBy: { _id: 1 },
          output: {
            baselineUsd: {
              $avg: "$spendUsd",
              window: { documents: [-6, -1] },
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          hour: "$_id",
          spendUsd: { $round: ["$spendUsd", 2] },
          baselineUsd: { $round: [{ $ifNull: ["$baselineUsd", "$spendUsd"] }, 2] },
          calls: 1,
          avgLatencyMs: { $round: ["$avgLatencyMs", 0] },
          errors: 1,
          isAnomaly: {
            $and: [
              { $gt: ["$baselineUsd", 0] },
              { $gte: ["$spendUsd", { $multiply: ["$baselineUsd", 2.2] }] },
            ],
          },
        },
      },
    ]).toArray();

    // 2. Provider Share (Donut Chart)
    const providerBreakdown = await db.collection("api_logs").aggregate([
      { $match: { timestamp: { $gte: since } } },
      {
        $group: {
          _id: "$meta.provider",
          spendUsd: { $sum: "$costUsd" },
          calls: { $sum: 1 },
        },
      },
      { $sort: { spendUsd: -1 } },
      {
        $project: {
          _id: 0,
          provider: "$_id",
          spendUsd: { $round: ["$spendUsd", 2] },
          calls: 1,
        },
      },
    ]).toArray();

    // 3. Top Cost-Driving Endpoints
    const topEndpoints = await db.collection("api_logs").aggregate([
      { $match: { timestamp: { $gte: since } } },
      {
        $group: {
          _id: { provider: "$meta.provider", endpoint: "$meta.endpoint" },
          spendUsd: { $sum: "$costUsd" },
          calls: { $sum: 1 },
          avgLatencyMs: { $avg: "$latencyMs" },
        },
      },
      { $sort: { spendUsd: -1 } },
      { $limit: 6 },
      {
        $project: {
          _id: 0,
          provider: "$_id.provider",
          endpoint: "$_id.endpoint",
          spendUsd: { $round: ["$spendUsd", 2] },
          calls: 1,
          avgLatencyMs: { $round: ["$avgLatencyMs", 0] },
        },
      },
    ]).toArray();

    // 4. Summary KPIs
    const totalSpend = Number(
      timeline.reduce((acc, row) => acc + row.spendUsd, 0).toFixed(2)
    );
    const totalCalls = timeline.reduce((acc, row) => acc + row.calls, 0);
    const openAnomalies = await db.collection("anomalies").countDocuments({ status: "OPEN" });
    const projectedMonthlyBurn = Number(((totalSpend / hours) * 24 * 30).toFixed(2));

    res.json({
      kpis: {
        totalSpend,
        projectedMonthlyBurn,
        openAnomalies,
        totalCalls,
        topEndpoint: topEndpoints[0]?.endpoint || "N/A",
      },
      timeline,
      providerBreakdown,
      topEndpoints,
    });
  } catch (err) {
    console.error("overview error:", err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/v1/logs — Filtered logs + LIVE .explain("executionStats") proof for viva
router.get("/logs", async (req, res) => {
  try {
    const db = await connectDB();
    const { provider, endpoint, limit = 50 } = req.query;
    const filter = {};
    if (provider && provider !== "ALL") filter["meta.provider"] = provider;
    if (endpoint) filter["meta.endpoint"] = endpoint;

    const cursor = db
      .collection("api_logs")
      .find(filter)
      .sort({ timestamp: -1 })
      .limit(Math.min(Number(limit), 200));

    const [logs, explain] = await Promise.all([
      cursor.toArray(),
      db
        .collection("api_logs")
        .find(filter)
        .sort({ timestamp: -1 })
        .limit(Math.min(Number(limit), 200))
        .explain("executionStats"),
    ]);

    const stats = explain.executionStats || {};
    const stage =
      explain.queryPlanner?.winningPlan?.inputStage?.stage ||
      explain.queryPlanner?.winningPlan?.stage ||
      "COLLSCAN";

    res.json({
      logs,
      explainStats: {
        executionTimeMillis: stats.executionTimeMillis ?? 0,
        totalDocsExamined: stats.totalDocsExamined ?? 0,
        nReturned: stats.nReturned ?? logs.length,
        stage,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/v1/ingest — Ingest single API log event
router.post("/ingest", async (req, res) => {
  try {
    const db = await connectDB();
    const { provider, endpoint, tenantId = "tenant_alpha", costUsd, latencyMs = 200, statusCode = 200 } = req.body;
    if (!provider || !endpoint || typeof costUsd !== "number") {
      return res.status(400).json({ error: "provider, endpoint, and numeric costUsd are required" });
    }
    const doc = {
      timestamp: new Date(),
      meta: { provider, endpoint, tenantId },
      costUsd,
      latencyMs,
      statusCode,
    };
    await db.collection("api_logs").insertOne(doc);
    res.status(201).json({ ok: true, doc });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/v1/simulate-spike — Live demo button for viva!
router.post("/simulate-spike", async (req, res) => {
  try {
    const db = await connectDB();
    const { provider = "OpenAI", endpoint = "/api/v1/chat", type = "SPIKE" } = req.body;
    const now = Date.now();
    const count = type === "SPIKE" ? 30 : 8;
    const costMin = type === "SPIKE" ? 0.16 : 0.02;
    const costMax = type === "SPIKE" ? 0.28 : 0.05;

    const batch = Array.from({ length: count }, (_, i) => ({
      timestamp: new Date(now - i * 1500),
      meta: { provider, endpoint, tenantId: "tenant_alpha" },
      costUsd: Number((costMin + Math.random() * (costMax - costMin)).toFixed(4)),
      latencyMs: Math.floor(600 + Math.random() * 900),
      statusCode: type === "SPIKE" && Math.random() < 0.25 ? 429 : 200,
    }));

    await db.collection("api_logs").insertMany(batch);
    const totalInjected = Number(batch.reduce((s, x) => s + x.costUsd, 0).toFixed(2));

    let createdAnomaly = null;
    if (type === "SPIKE") {
      createdAnomaly = {
        provider,
        endpoint,
        severity: "CRITICAL",
        status: "OPEN",
        multiplier: Number((3.4 + Math.random() * 1.8).toFixed(1)),
        actualSpendUsd: totalInjected,
        baselineSpendUsd: 1.25,
        message: `Live spike simulated on ${provider} ${endpoint} ($${totalInjected} injected)`,
        detectedAt: new Date(),
      };
      await db.collection("anomalies").insertOne(createdAnomaly);
    }

    res.status(201).json({
      ok: true,
      injectedLogs: batch.length,
      totalInjectedUsd: totalInjected,
      anomaly: createdAnomaly,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/v1/anomalies
router.get("/anomalies", async (req, res) => {
  try {
    const db = await connectDB();
    const { status } = req.query;
    const filter = status && status !== "ALL" ? { status } : {};
    const anomalies = await db
      .collection("anomalies")
      .find(filter)
      .sort({ detectedAt: -1 })
      .toArray();
    res.json(anomalies);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/v1/anomalies/:id
router.patch("/anomalies/:id", async (req, res) => {
  try {
    const db = await connectDB();
    const { status } = req.body;
    if (!["OPEN", "ACKNOWLEDGED", "RESOLVED"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }
    await db
      .collection("anomalies")
      .updateOne({ _id: new ObjectId(req.params.id) }, { $set: { status } });
    res.json({ ok: true, id: req.params.id, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET & POST /api/v1/alert-rules (tests $jsonSchema validation live!)
router.get("/alert-rules", async (req, res) => {
  try {
    const db = await connectDB();
    const rules = await db.collection("alert_rules").find({}).sort({ createdAt: -1 }).toArray();
    res.json(rules);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/alert-rules", async (req, res) => {
  try {
    const db = await connectDB();
    const { name, provider, thresholdUsd, multiplier } = req.body;
    const rule = {
      name,
      provider,
      thresholdUsd: Number(thresholdUsd),
      multiplier: Number(multiplier),
      enabled: true,
      createdAt: new Date(),
    };
    const result = await db.collection("alert_rules").insertOne(rule);
    res.status(201).json({ ...rule, _id: result.insertedId });
  } catch (err) {
    // Returns MongoDB $jsonSchema validation error directly for demo!
    res.status(400).json({ error: err.message });
  }
});

export default router;