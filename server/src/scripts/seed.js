import { connectDB, closeDB } from "../config/db.js";

const ENDPOINTS = [
  { provider: "OpenAI", endpoint: "/api/v1/chat", baseCost: 0.045, baseLatency: 820 },
  { provider: "OpenAI", endpoint: "/api/v1/embeddings", baseCost: 0.008, baseLatency: 210 },
  { provider: "AWS", endpoint: "/s3/upload", baseCost: 0.015, baseLatency: 140 },
  { provider: "Stripe", endpoint: "/v1/charges", baseCost: 0.025, baseLatency: 310 },
  { provider: "Twilio", endpoint: "/sms/send-otp", baseCost: 0.032, baseLatency: 450 },
];

const TENANTS = ["tenant_alpha", "tenant_beta", "tenant_gamma"];

function rand(min, max) {
  return min + Math.random() * (max - min);
}

async function seed() {
  const db = await connectDB();

  await db.collection("api_logs").deleteMany({});
  await db.collection("alert_rules").deleteMany({});
  await db.collection("anomalies").deleteMany({});

  await db.collection("alert_rules").insertMany([
    {
      name: "OpenAI Hourly Spike Guard",
      provider: "OpenAI",
      thresholdUsd: 1.5,
      multiplier: 2.5,
      enabled: true,
      createdAt: new Date(),
    },
    {
      name: "Global Budget Burn Guard",
      provider: "ALL",
      thresholdUsd: 3.0,
      multiplier: 3.0,
      enabled: true,
      createdAt: new Date(),
    },
  ]);

  const now = Date.now();
  const logs = [];

  for (let h = 167; h >= 0; h--) {
    const hourStart = now - h * 3600 * 1000;
    const isOpenAISpike = h === 18 || h === 2;
    const isTwilioSpike = h === 42;

    for (const ep of ENDPOINTS) {
      let callsPerHour = Math.floor(rand(4, 10));
      let costFactor = rand(0.75, 1.3);

      if (isOpenAISpike && ep.provider === "OpenAI" && ep.endpoint === "/api/v1/chat") {
        callsPerHour = 28;
        costFactor = rand(3.5, 5.0);
      }
      if (isTwilioSpike && ep.provider === "Twilio") {
        callsPerHour = 24;
        costFactor = rand(2.8, 3.8);
      }

      for (let i = 0; i < callsPerHour; i++) {
        const ts = new Date(hourStart + Math.floor(rand(0, 3599)) * 1000);
        const statusCode = Math.random() < 0.04 ? 429 : 200;

        logs.push({
          timestamp: ts,
          meta: {
            provider: ep.provider,
            endpoint: ep.endpoint,
            tenantId: TENANTS[Math.floor(Math.random() * TENANTS.length)],
          },
          costUsd: Number((ep.baseCost * costFactor).toFixed(4)),
          latencyMs: Math.floor(ep.baseLatency * rand(0.8, 1.6)),
          statusCode,
        });
      }
    }
  }

  await db.collection("api_logs").insertMany(logs);
  console.log(`Inserted ${logs.length} time-series API logs`);

  await db.collection("anomalies").insertMany([
    {
      provider: "OpenAI",
      endpoint: "/api/v1/chat",
      severity: "CRITICAL",
      status: "OPEN",
      multiplier: 4.3,
      actualSpendUsd: 5.42,
      baselineSpendUsd: 1.26,
      message: "Runaway token loop detected on /api/v1/chat (4.3x baseline)",
      detectedAt: new Date(now - 2 * 3600 * 1000),
    },
    {
      provider: "OpenAI",
      endpoint: "/api/v1/chat",
      severity: "CRITICAL",
      status: "ACKNOWLEDGED",
      multiplier: 3.9,
      actualSpendUsd: 4.88,
      baselineSpendUsd: 1.25,
      message: "Spike detected on /api/v1/chat during peak traffic",
      detectedAt: new Date(now - 18 * 3600 * 1000),
    },
    {
      provider: "Twilio",
      endpoint: "/sms/send-otp",
      severity: "WARNING",
      status: "RESOLVED",
      multiplier: 3.1,
      actualSpendUsd: 2.64,
      baselineSpendUsd: 0.85,
      message: "Unusual OTP retry burst from tenant_gamma",
      detectedAt: new Date(now - 42 * 3600 * 1000),
    },
  ]);

  console.log("Seed completed successfully!");
  await closeDB();
}

seed().catch((err) => {
  console.error("seed failed:", err);
  process.exit(1);
});