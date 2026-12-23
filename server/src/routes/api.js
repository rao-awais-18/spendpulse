import express from "express";
import { ObjectId } from "mongodb";
import { connectDB } from "../config/db.js";

const router = express.Router();

// Helper: Fire Discord/Slack/Generic Webhook on CRITICAL anomaly
async function sendWebhookAlert(db, anomaly) {
  try {
    const users = await db.collection("users").find({ webhookUrl: { $ne: "" } }).toArray();
    for (const u of users) {
      if (!u.webhookUrl) continue;
      const payload = u.webhookUrl.includes("discord.com")
        ? { content: `**[SpendPulse ${anomaly.severity}]** ${anomaly.message} (${anomaly.provider} \`${anomaly.endpoint}\`)` }
        : { text: `[SpendPulse ${anomaly.severity}] ${anomaly.message} (${anomaly.provider} ${anomaly.endpoint})` };

      fetch(u.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
  } catch {}
}

// Helper: Fetch active threshold rule for a provider
async function getActiveThreshold(db, provider = "ALL") {
  const rules = await db
    .collection("alert_rules")
    .find({ enabled: true, provider: { $in: [provider, "ALL"] } })
    .sort({ multiplier: 1 })
    .toArray();
  const specific = rules.find((r) => r.provider === provider);
  const chosen = specific || rules[0];
  return chosen
    ? {
        thresholdUsd: chosen.thresholdUsd,
        multiplier: chosen.multiplier,
        maxCallsPerDay: chosen.maxCallsPerDay ?? null,
        name: chosen.name,
      }
    : { thresholdUsd: 1.5, multiplier: 2.2, maxCallsPerDay: null, name: "Default Fallback" };
}

// GET /api/v1/analytics/overview
router.get("/analytics/overview", async (req, res) => {
  try {
    const db = await connectDB();
    const hours = Number(req.query.hours) || 48;
    const since = new Date(Date.now() - hours * 3600 * 1000);
    const activeRule = await getActiveThreshold(db, "ALL");

    const timeline = await db.collection("api_logs").aggregate([
      { $match: { timestamp: { $gte: since } } },
      {
        $group: {
          _id: { $dateTrunc: { date: "$timestamp", unit: "hour" } },
          spendUsd: { $sum: "$costUsd" },
          calls: { $sum: 1 },
          avgLatencyMs: { $avg: "$latencyMs" },
          errors: { $sum: { $cond: [{ $gte: ["$statusCode", 400] }, 1, 0] } },
        },
      },
      { $sort: { _id: 1 } },
      {
        $setWindowFields: {
          sortBy: { _id: 1 },
          output: {
            baselineUsd: { $avg: "$spendUsd", window: { documents: [-6, -1] } },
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
              { $gte: ["$spendUsd", activeRule.thresholdUsd] },
              { $gte: ["$spendUsd", { $multiply: ["$baselineUsd", activeRule.multiplier] }] },
            ],
          },
        },
      },
    ]).toArray();

    const providerBreakdown = await db.collection("api_logs").aggregate([
      { $match: { timestamp: { $gte: since } } },
      { $group: { _id: "$meta.provider", spendUsd: { $sum: "$costUsd" }, calls: { $sum: 1 } } },
      { $sort: { spendUsd: -1 } },
      { $project: { _id: 0, provider: "$_id", spendUsd: { $round: ["$spendUsd", 2] }, calls: 1 } },
    ]).toArray();

    const topEndpoints = await db.collection("api_logs").aggregate([
      { $match: { timestamp: { $gte: since } } },
      { $group: { _id: { provider: "$meta.provider", endpoint: "$meta.endpoint" }, spendUsd: { $sum: "$costUsd" }, calls: { $sum: 1 }, avgLatencyMs: { $avg: "$latencyMs" } } },
      { $sort: { spendUsd: -1 } },
      { $limit: 8 },
      { $project: { _id: 0, provider: "$_id.provider", endpoint: "$_id.endpoint", spendUsd: { $round: ["$spendUsd", 2] }, calls: 1, avgLatencyMs: { $round: ["$avgLatencyMs", 0] } } },
    ]).toArray();

    const totalSpend = Number(timeline.reduce((acc, row) => acc + row.spendUsd, 0).toFixed(2));
    const totalCalls = timeline.reduce((acc, row) => acc + row.calls, 0);
    const openAnomalies = await db.collection("anomalies").countDocuments({ status: "OPEN" });
    const projectedMonthlyBurn = Number(((totalSpend / hours) * 24 * 30).toFixed(2));

    res.json({
      kpis: { totalSpend, projectedMonthlyBurn, openAnomalies, totalCalls, topEndpoint: topEndpoints[0]?.endpoint || "N/A" },
      activeRule,
      timeline,
      providerBreakdown,
      topEndpoints,
    });
  } catch (err) {
    console.error("overview error:", err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/v1/providers
router.get("/providers", async (req, res) => {
  try {
    const db = await connectDB();
    const list = await db.collection("api_logs").distinct("meta.provider");
    res.json(list.filter(Boolean).sort());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/v1/tenants
router.get("/tenants", async (req, res) => {
  try {
    const db = await connectDB();
    const list = await db.collection("api_logs").distinct("meta.tenantId");
    res.json(list.filter(Boolean).sort());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/v1/logs (supports provider & tenant filters + Time-Series explainStats)
router.get("/logs", async (req, res) => {
  try {
    const db = await connectDB();
    const { provider, tenantId, endpoint, limit = 50 } = req.query;
    const filter = {};
    if (provider && provider !== "ALL") filter["meta.provider"] = provider;
    if (tenantId && tenantId !== "ALL") filter["meta.tenantId"] = tenantId;
    if (endpoint) filter["meta.endpoint"] = endpoint;

    const maxDocs = Math.min(Number(limit), 200);
    const [logs, explain] = await Promise.all([
      db.collection("api_logs").find(filter).sort({ timestamp: -1 }).limit(maxDocs).toArray(),
      db.collection("api_logs").find(filter).sort({ timestamp: -1 }).limit(maxDocs).explain("executionStats"),
    ]);

    const cursorExplain = explain.stages?.[0]?.$cursor || explain;
    const stats = cursorExplain.executionStats || explain.executionStats || {};
    const winPlan = cursorExplain.queryPlanner?.winningPlan || {};

    function findStage(node) {
      if (!node) return null;
      if (node.stage === "IXSCAN") return "IXSCAN";
      if (node.inputStage) return findStage(node.inputStage);
      if (node.inputStages) return node.inputStages.map(findStage).find(Boolean);
      if (node.queryPlan) return findStage(node.queryPlan);
      return node.stage || null;
    }

    res.json({
      logs,
      explainStats: {
        executionTimeMillis: stats.executionTimeMillis ?? 0,
        totalDocsExamined: stats.totalDocsExamined ?? 0,
        nReturned: logs.length,
        stage: findStage(winPlan) || "COLLSCAN",
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/v1/ingest (Cost + Quota + 429 Rate-Limit detection + Webhook)
router.post("/ingest", async (req, res) => {
  try {
    const db = await connectDB();
    const { provider, endpoint, tenantId = "default_app", costUsd, latencyMs = 200, statusCode = 200 } = req.body;
    if (!provider || !endpoint || isNaN(Number(costUsd))) {
      return res.status(400).json({ error: "provider, endpoint, and numeric costUsd are required" });
    }

    const numericCost = Number(costUsd);
    const numericStatus = Number(statusCode) || 200;
    const doc = {
      timestamp: new Date(),
      meta: { provider: String(provider).trim(), endpoint: String(endpoint).trim(), tenantId: String(tenantId).trim() },
      costUsd: numericCost,
      latencyMs: Number(latencyMs) || 200,
      statusCode: numericStatus,
    };

    await db.collection("api_logs").insertOne(doc);

    const rule = await getActiveThreshold(db, doc.meta.provider);
    let triggeredAnomaly = null;

    if (numericStatus === 429) {
      triggeredAnomaly = {
        provider: doc.meta.provider,
        endpoint: doc.meta.endpoint,
        severity: "CRITICAL",
        status: "OPEN",
        multiplier: 1,
        actualSpendUsd: numericCost,
        baselineSpendUsd: rule.thresholdUsd,
        message: `Rate limit (HTTP 429) hit on ${doc.meta.provider} ${doc.meta.endpoint}`,
        detectedAt: new Date(),
      };
    } else if (rule.maxCallsPerDay && rule.maxCallsPerDay > 0) {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const todayCalls = await db.collection("api_logs").countDocuments({
        "meta.provider": doc.meta.provider,
        timestamp: { $gte: startOfDay },
      });
      if (todayCalls >= rule.maxCallsPerDay) {
        triggeredAnomaly = {
          provider: doc.meta.provider,
          endpoint: doc.meta.endpoint,
          severity: "WARNING",
          status: "OPEN",
          multiplier: Number((todayCalls / rule.maxCallsPerDay).toFixed(1)),
          actualSpendUsd: numericCost,
          baselineSpendUsd: rule.thresholdUsd,
          message: `Daily quota (${todayCalls}/${rule.maxCallsPerDay} calls) exceeded on ${doc.meta.provider}`,
          detectedAt: new Date(),
        };
      }
    } else if (numericCost >= rule.thresholdUsd) {
      triggeredAnomaly = {
        provider: doc.meta.provider,
        endpoint: doc.meta.endpoint,
        severity: numericCost >= rule.thresholdUsd * 2 ? "CRITICAL" : "WARNING",
        status: "OPEN",
        multiplier: Number((numericCost / Math.max(rule.thresholdUsd, 0.1)).toFixed(1)),
        actualSpendUsd: numericCost,
        baselineSpendUsd: rule.thresholdUsd,
        message: `Threshold exceeded on ${doc.meta.provider} ${doc.meta.endpoint} (rule: ${rule.name})`,
        detectedAt: new Date(),
      };
    }

    if (triggeredAnomaly) {
      await db.collection("anomalies").insertOne(triggeredAnomaly);
      if (triggeredAnomaly.severity === "CRITICAL") sendWebhookAlert(db, triggeredAnomaly);
    }

    res.status(201).json({ ok: true, doc, triggeredAnomaly });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/v1/simulate-spike
router.post("/simulate-spike", async (req, res) => {
  try {
    const db = await connectDB();
    const { provider = "OpenAI", endpoint = "/api/v1/chat", type = "SPIKE" } = req.body;
    const tenants = ["tenant_alpha", "buildcrop-store", "prod_app"];
    const now = Date.now();
    const count = type === "SPIKE" ? 30 : 8;
    const costMin = type === "SPIKE" ? 0.16 : 0.02;
    const costMax = type === "SPIKE" ? 0.28 : 0.05;

    const batch = Array.from({ length: count }, (_, i) => ({
      timestamp: new Date(now - i * 1500),
      meta: { provider, endpoint, tenantId: tenants[i % tenants.length] },
      costUsd: Number((costMin + Math.random() * (costMax - costMin)).toFixed(4)),
      latencyMs: Math.floor(600 + Math.random() * 900),
      statusCode: type === "SPIKE" && Math.random() < 0.25 ? 429 : 200,
    }));

    await db.collection("api_logs").insertMany(batch);
    const totalInjected = Number(batch.reduce((s, x) => s + x.costUsd, 0).toFixed(2));
    const rule = await getActiveThreshold(db, provider);

    let createdAnomaly = null;
    if (type === "SPIKE" && totalInjected >= rule.thresholdUsd) {
      createdAnomaly = {
        provider,
        endpoint,
        severity: "CRITICAL",
        status: "OPEN",
        multiplier: Number((totalInjected / Math.max(rule.thresholdUsd, 0.1)).toFixed(1)),
        actualSpendUsd: totalInjected,
        baselineSpendUsd: rule.thresholdUsd,
        message: `Spike detected on ${provider} ${endpoint} (rule: ${rule.name})`,
        detectedAt: new Date(),
      };
      await db.collection("anomalies").insertOne(createdAnomaly);
      sendWebhookAlert(db, createdAnomaly);
    }

    res.status(201).json({ ok: true, injectedLogs: batch.length, totalInjectedUsd: totalInjected, anomaly: createdAnomaly, evaluatedRule: rule });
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
    const anomalies = await db.collection("anomalies").find(filter).sort({ detectedAt: -1 }).toArray();
    res.json(anomalies);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/v1/anomalies/:id (Uses MongoDB Multi-Document ACID Transaction)
router.patch("/anomalies/:id", async (req, res) => {
  const db = await connectDB();
  const { status } = req.body;
  if (!["OPEN", "ACKNOWLEDGED", "RESOLVED"].includes(status)) {
    return res.status(400).json({ error: "Invalid status" });
  }

  const client = db.client;
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const anomalyId = new ObjectId(req.params.id);
      const upd = await db.collection("anomalies").updateOne(
        { _id: anomalyId },
        { $set: { status, updatedAt: new Date() } },
        { session }
      );
      if (upd.matchedCount === 0) throw new Error("Anomaly not found");

      await db.collection("audit_logs").insertOne(
        {
          action: "ANOMALY_STATUS_CHANGE",
          anomalyId,
          newStatus: status,
          timestamp: new Date(),
        },
        { session }
      );
    });
    res.json({ ok: true, id: req.params.id, status, transactional: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    await session.endSession();
  }
});

// GET /api/v1/alert-rules
router.get("/alert-rules", async (req, res) => {
  try {
    const db = await connectDB();
    const rules = await db.collection("alert_rules").find({}).sort({ createdAt: -1 }).toArray();
    res.json(rules);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/v1/alert-rules
router.post("/alert-rules", async (req, res) => {
  try {
    const db = await connectDB();
    const { name, provider, thresholdUsd, multiplier, maxCallsPerDay } = req.body;
    const rule = {
      name: String(name).trim(),
      provider,
      thresholdUsd: Number(thresholdUsd),
      multiplier: Number(multiplier),
      maxCallsPerDay: maxCallsPerDay ? Number(maxCallsPerDay) : null,
      enabled: true,
      createdAt: new Date(),
    };
    const result = await db.collection("alert_rules").insertOne(rule);
    res.status(201).json({ ...rule, _id: result.insertedId });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PATCH /api/v1/alert-rules/:id
router.patch("/alert-rules/:id", async (req, res) => {
  try {
    const db = await connectDB();
    const updates = {};
    if (req.body.name !== undefined) updates.name = String(req.body.name).trim();
    if (req.body.provider !== undefined) updates.provider = req.body.provider;
    if (req.body.thresholdUsd !== undefined) updates.thresholdUsd = Number(req.body.thresholdUsd);
    if (req.body.multiplier !== undefined) updates.multiplier = Number(req.body.multiplier);
    if (req.body.maxCallsPerDay !== undefined) updates.maxCallsPerDay = req.body.maxCallsPerDay ? Number(req.body.maxCallsPerDay) : null;
    if (req.body.enabled !== undefined) updates.enabled = Boolean(req.body.enabled);

    await db.collection("alert_rules").updateOne({ _id: new ObjectId(req.params.id) }, { $set: updates });
    const updated = await db.collection("alert_rules").findOne({ _id: new ObjectId(req.params.id) });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/v1/alert-rules/:id
router.delete("/alert-rules/:id", async (req, res) => {
  try {
    const db = await connectDB();
    await db.collection("alert_rules").deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ ok: true, deletedId: req.params.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
