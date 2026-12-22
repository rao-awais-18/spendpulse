# SpendPulse — FinOps & Cloud API Cost Anomaly Detector

A real-time FinOps and observability SaaS platform for tracking third-party API spend, daily quota limits, HTTP `429` rate-limit spikes, and cost anomalies—powered by **MongoDB Atlas Time-Series collections**, **`$setWindowFields`** rolling baselines, **JWT authentication**, and **Discord/Slack webhooks**.

## Live Deployment
* **Frontend (Vercel):** [https://spendpulse-awais.vercel.app/](https://spendpulse-awais.vercel.app/)
* **Backend API (Render):** [https://spendpulse-backend.onrender.com](https://spendpulse-backend.onrender.com)
* **Health Check:** [https://spendpulse-backend.onrender.com/api/health](https://spendpulse-backend.onrender.com/api/health)
* **Repository:** [https://github.com/rao-awais-18/spendpulse](https://github.com/rao-awais-18/spendpulse)

## Tech Stack
* **Frontend:** React (Vite), Tailwind CSS v4, Recharts, Lucide Icons, Axios
* **Backend:** Node.js, Express, Native MongoDB Driver, JWT (`jsonwebtoken`), `bcryptjs`
* **Database:** MongoDB Atlas (Time-Series, TTL Indexes, Window Functions, Schema Validation)

## Key Features
* **Real-Time Spend & Baseline Analytics:** Hourly spend vs. rolling baseline area charts and provider breakdown donuts using MongoDB `$setWindowFields`.
* **Dynamic Alert, Quota & 429 Rules (Full CRUD):** Create, edit, toggle, and delete rules with custom providers (`OpenAI`, `AWS`, `Stripe`, `Twilio`, `Brevo`, etc.), minimum spend thresholds, multipliers, daily call quotas (`maxCallsPerDay`), and automatic `HTTP 429` anomaly detection.
* **JWT Auth & Personal API Keys:** User registration and login issuing unique `sp_...` API keys with a copy-ready Node.js `fetch` integration snippet.
* **Discord & Slack Webhooks:** Dispatches instant JSON alert notifications whenever a `CRITICAL` anomaly or rate-limit hit occurs.
* **Live Query Diagnostics & Logs:** Displays live nested Time-Series `.explain("executionStats")` metrics (`stage`, `executionTimeMillis`, `totalDocsExamined`, `nReturned`), tenant/provider filters, 10s live auto-refresh, and one-click CSV export.
* **Multi-Currency & Audio Feedback:** Live conversion across `USD`, `EUR`, `PKR`, `INR`, and `GBP` with toggleable Web Audio alert sounds.

## MongoDB Advanced Engineering
* **Time-Series Collection (`api_logs`):** Optimized storage and time-bucketed queries for high-frequency API telemetry.
* **30-Day TTL Auto-Retention:** Automatically expires old log documents to keep storage bounded.
* **`$setWindowFields` Pipeline:** Computes moving 6-hour spend baselines directly inside MongoDB aggregations.
* **`$jsonSchema` Validation:** Enforces strict document rules on `alert_rules` (supporting dynamic providers and optional `maxCallsPerDay`).
* **ESR Compound Indexes:** Tuned query performance on `anomalies` and live `explain("executionStats")` parsing from `stages[0].$cursor`.

## Local Setup

### 1. Clone the repository
```bash
git clone https://github.com/rao-awais-18/spendpulse.git
cd spendpulse
```

### 2. Backend (`server/`)
```bash
cd server
npm install
```
Create a `.env` file inside `server/`:
```env
PORT=5000
MONGODB_URI=your_mongodb_atlas_connection_string
JWT_SECRET=your_strong_secret_key
```
Run the backend:
```bash
npm run dev
```

### 3. Frontend (`client/`)
```bash
cd ../client
npm install
```
Create a `.env` file inside `client/`:
```env
VITE_API_URL=http://localhost:5000/api/v1
```
Run the frontend:
```bash
npm run dev
```

## API Overview
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Register user & generate `sp_...` API key |
| `POST` | `/api/v1/auth/login` | Authenticate user & return JWT |
| `GET` | `/api/v1/auth/me` | Fetch current authenticated user |
| `PATCH` | `/api/v1/auth/webhook` | Save Discord/Slack webhook URL |
| `GET` | `/api/v1/analytics/overview` | KPIs, hourly spend vs. baseline & breakdown |
| `GET` | `/api/v1/logs` | Filtered logs (`provider`, `tenantId`) + `explainStats` |
| `POST` | `/api/v1/ingest` | Log custom API call & evaluate cost/quota/`429` rules |
| `POST` | `/api/v1/simulate-spike` | Inject simulated spike or routine traffic |
| `GET/PATCH` | `/api/v1/anomalies` | List anomalies & update status |
| `CRUD` | `/api/v1/alert-rules` | Manage dynamic threshold & quota rules |

## Author
**Rao Awais**
* GitHub: [@rao-awais-18](https://github.com/rao-awais-18)
* Portfolio: [rao-awais-18.github.io/portfolio-website](https://rao-awais-18.github.io/portfolio-website/)
* LinkedIn: [linkedin.com/in/ali-awais-cs](https://linkedin.com/in/ali-awais-cs)
