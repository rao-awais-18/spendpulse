# SpendPulse — FinOps & Cloud API Cost Anomaly Engine

A full-stack FinOps observability platform that ingests cloud and third-party API usage logs (OpenAI, AWS, Stripe, Twilio), computes rolling spend baselines directly inside MongoDB, detects cost spikes in real time, and exposes live query execution stats.

## Core Architecture

- Frontend: React (Vite), Tailwind CSS v4, Recharts, Lucide Icons, Axios
- Backend: Node.js, Express, Native MongoDB Driver
- Database: MongoDB Atlas (Time-Series Collections, TTL Indexes, $jsonSchema Validation, ESR Compound Indexes)

## MongoDB Advancements Implemented

| Feature | Collection | Purpose |
| :--- | :--- | :--- |
| Time-Series Collection | api_logs | High-frequency API call telemetry (timeField: timestamp, metaField: meta, granularity: minutes) |
| TTL Auto-Retention | api_logs | Automatically expires raw logs after 30 days (expireAfterSeconds: 2592000) |
| Window Functions ($setWindowFields) | api_logs | Computes 6-hour rolling spend baselines and flags spikes inside the aggregation pipeline |
| Schema Validation ($jsonSchema) | alert_rules | Enforces allowed providers, minimum positive thresholds, and spike multipliers at the DB level |
| ESR Compound Index | anomalies | { status: 1, severity: 1, detectedAt: -1 } for fast unread critical alert retrieval |
| Live Query Diagnostics | api_logs | Surfaces .explain("executionStats") directly in the UI |

## Key Features

- Overview Command Center: KPI summary, Spend vs. Rolling Baseline area chart, Provider Share donut chart, and Top Cost-Driving Endpoints table.
- Anomaly Alerts Feed: Filterable alert stream with 1-click Acknowledge and Resolve actions.
- Logs & Execution Stats Explorer: Provider-filtered telemetry table paired with a live .explain("executionStats") proof banner.
- Traffic Simulator & Alert Rules: Inject normal or spike bursts directly into Atlas and test $jsonSchema validation live.

## Local Setup

Backend:
  cd server
  npm install
  npm run db:init
  npm run db:seed
  npm run dev

Frontend:
  cd client
  npm install
  npm run dev

## Folder Structure

spendpulse/
  client/src/ (App.jsx, lib/api.js)
  server/src/ (server.js, config/db.js, routes/api.js, scripts/initDb.js, scripts/seed.js)