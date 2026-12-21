import { connectDB, closeDB } from "../config/db.js";

async function initDb() {
  const db = await connectDB();
  const existing = (await db.listCollections().toArray()).map((c) => c.name);

  if (!existing.includes("api_logs")) {
    await db.createCollection("api_logs", {
      timeseries: {
        timeField: "timestamp",
        metaField: "meta",
        granularity: "minutes",
      },
      expireAfterSeconds: 60 * 60 * 24 * 30,
    });
    console.log("Created Time-Series collection: api_logs (30d TTL)");
  } else {
    console.log("Collection api_logs already exists");
  }

  await db.collection("api_logs").createIndex(
    { "meta.provider": 1, "meta.endpoint": 1, timestamp: -1 },
    { name: "idx_provider_endpoint_time" }
  );

  if (!existing.includes("alert_rules")) {
    await db.createCollection("alert_rules", {
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["name", "provider", "thresholdUsd", "multiplier", "enabled", "createdAt"],
          properties: {
            name: { bsonType: "string", minLength: 3 },
            provider: {
              enum: ["OpenAI", "AWS", "Stripe", "Twilio", "ALL"],
              description: "Must be a supported cloud/API provider",
            },
            thresholdUsd: {
              bsonType: ["double", "int"],
              minimum: 0.1,
            },
            multiplier: {
              bsonType: ["double", "int"],
              minimum: 1.5,
              maximum: 20,
            },
            enabled: { bsonType: "bool" },
            createdAt: { bsonType: "date" },
          },
        },
      },
      validationAction: "error",
    });
    console.log("Created $jsonSchema validated collection: alert_rules");
  } else {
    console.log("Collection alert_rules already exists");
  }

  if (!existing.includes("anomalies")) {
    await db.createCollection("anomalies");
    console.log("Created collection: anomalies");
  }

  await db.collection("anomalies").createIndex(
    { status: 1, severity: 1, detectedAt: -1 },
    { name: "idx_esr_status_severity_time" }
  );

  console.log("All indexes & validations applied successfully!");
  await closeDB();
}

initDb().catch((err) => {
  console.error("initDb failed:", err);
  process.exit(1);
});