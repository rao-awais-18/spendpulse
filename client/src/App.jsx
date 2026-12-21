import { useEffect, useState, useCallback } from "react";
import {
  Activity, AlertTriangle, Database, Flame, Layers,
  RefreshCw, ShieldAlert, Zap, CheckCircle2, Clock, Plus, Volume2, VolumeX
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  Tooltip, CartesianGrid, PieChart, Pie, Cell
} from "recharts";
import { api } from "./lib/api";
import { sounds } from "./lib/sounds";

const COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#a855f7"];

export default function App() {
  const [tab, setTab] = useState("overview");
  const [hours, setHours] = useState(48);
  const [overview, setOverview] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [logsData, setLogsData] = useState({ logs: [], explainStats: null });
  const [logProvider, setLogProvider] = useState("ALL");
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [soundOn, setSoundOn] = useState(true);

  // Rule form state
  const [ruleForm, setRuleForm] = useState({
    name: "",
    provider: "OpenAI",
    thresholdUsd: 2.0,
    multiplier: 3.0,
  });
  const [ruleError, setRuleError] = useState("");

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, anRes, ruleRes, logRes] = await Promise.all([
        api.get(`/analytics/overview?hours=${hours}`),
        api.get("/anomalies"),
        api.get("/alert-rules"),
        api.get(`/logs?provider=${logProvider}&limit=50`),
      ]);
      setOverview(ovRes.data);
      setAnomalies(anRes.data);
      setRules(ruleRes.data);
      setLogsData(logRes.data);
    } catch (err) {
      showToast("Failed to reach backend on localhost:5000", "error");
    } finally {
      setLoading(false);
    }
  }, [hours, logProvider]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleSimulate = async (type, provider = "OpenAI", endpoint = "/api/v1/chat") => {
    try {
      const res = await api.post("/simulate-spike", { type, provider, endpoint });
      if (soundOn) { type === "SPIKE" ? sounds.spike() : sounds.success(); }
      showToast(
        type === "SPIKE"
          ? `Spike injected! +$${res.data.totalInjectedUsd} across ${res.data.injectedLogs} logs`
          : `Normal traffic injected (+$${res.data.totalInjectedUsd})`,
        type === "SPIKE" ? "warning" : "success"
      );
      await fetchAll();
    } catch {
      showToast("Simulation failed", "error");
    }
  };

  const handleAnomalyStatus = async (id, status) => {
    try {
      await api.patch(`/anomalies/${id}`, { status });
      if (soundOn) sounds.success();
      showToast(`Alert marked as ${status}`);
      fetchAll();
    } catch {
      showToast("Failed to update alert", "error");
    }
  };

  const handleCreateRule = async (e) => {
    e.preventDefault();
    setRuleError("");
    try {
      await api.post("/alert-rules", ruleForm);
      if (soundOn) sounds.success();
      showToast("Alert rule created (passed $jsonSchema validation)");
      setRuleForm({ name: "", provider: "OpenAI", thresholdUsd: 2.0, multiplier: 3.0 });
      fetchAll();
    } catch (err) {
      setRuleError(err.response?.data?.error || "Validation error");
    }
  };

  const formatHour = (iso) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:00`;
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex">
      {/* Sidebar */}
      <aside className="w-60 border-r border-zinc-800 bg-[#09090b] p-5 flex flex-col justify-between shrink-0">
        <div>
          <div className="flex items-center gap-2.5 mb-8">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Flame className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h1 className="font-semibold tracking-tight text-white leading-none">SpendPulse</h1>
              <span className="text-[11px] text-zinc-500">FinOps Anomaly Engine</span>
            </div>
          </div>

          <nav className="space-y-1">
            {[
              { id: "overview", label: "Overview", icon: Activity },
              {
                id: "anomalies",
                label: "Anomalies",
                icon: AlertTriangle,
                badge: overview?.kpis?.openAnomalies || 0,
              },
              { id: "logs", label: "Logs & Explain", icon: Database },
              { id: "simulator", label: "Simulator & Rules", icon: Zap },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => { if (soundOn) sounds.click(); setTab(item.id); }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition ${
                    active
                      ? "bg-zinc-800/90 text-white font-medium"
                      : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {item.badge > 0 && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

                <div className="border-t border-zinc-800 pt-4 space-y-2">
          <button
            onClick={() => setSoundOn((prev) => !prev)}
            className="w-full flex items-center justify-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 rounded-lg py-1.5 text-xs font-medium transition cursor-pointer"
          >
            {soundOn ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-500" />}
            {soundOn ? "Sound Effects: On" : "Sound Effects: Off"}
          </button>
          <button
            onClick={() => handleSimulate("SPIKE")}
            className="w-full flex items-center justify-center gap-2 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 rounded-lg py-2 text-xs font-medium transition cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Trigger Live Spike
          </button>
          <p className="text-[11px] text-zinc-500 text-center">MongoDB Time-Series + $setWindowFields</p>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-6 lg:p-8 overflow-y-auto">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-xl font-semibold text-white capitalize">
              {tab === "logs" ? "Live Logs & Execution Stats" : tab === "simulator" ? "Traffic Simulator & Alert Rules" : tab}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Real-time cloud API spend monitoring backed by MongoDB Atlas
            </p>
          </div>
          <div className="flex items-center gap-2">
            {tab === "overview" && (
              <select
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
                className="bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 rounded-lg px-3 py-2"
              >
                <option value={24}>Last 24 hours</option>
                <option value={48}>Last 48 hours</option>
                <option value={168}>Last 7 days</option>
              </select>
            )}
            <button
              onClick={fetchAll}
              className="flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 px-3 py-2 rounded-lg transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Toast */}
        {toast && (
          <div
            className={`mb-5 px-4 py-2.5 rounded-lg text-xs font-medium border ${
              toast.type === "error"
                ? "bg-red-500/15 border-red-500/30 text-red-300"
                : toast.type === "warning"
                ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
            }`}
          >
            {toast.msg}
          </div>
        )}

        {/* OVERVIEW TAB */}
        {tab === "overview" && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4">
                <p className="text-xs text-zinc-400">Total Spend ({hours}h)</p>
                <p className="text-2xl font-bold text-white mt-1">${overview.kpis.totalSpend.toFixed(2)}</p>
                <p className="text-[11px] text-zinc-500 mt-1">{overview.kpis.totalCalls.toLocaleString()} API calls</p>
              </div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4">
                <p className="text-xs text-zinc-400">Projected Monthly Burn</p>
                <p className="text-2xl font-bold text-amber-400 mt-1">${overview.kpis.projectedMonthlyBurn.toLocaleString()}</p>
                <p className="text-[11px] text-zinc-500 mt-1">Linear run-rate estimate</p>
              </div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4">
                <p className="text-xs text-zinc-400">Open Anomalies</p>
                <p className={`text-2xl font-bold mt-1 ${overview.kpis.openAnomalies > 0 ? "text-red-400" : "text-emerald-400"}`}>
                  {overview.kpis.openAnomalies}
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">Active spike alerts</p>
              </div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4">
                <p className="text-xs text-zinc-400">Top Cost Driver</p>
                <p className="text-lg font-semibold text-emerald-400 mt-1 truncate">{overview.kpis.topEndpoint}</p>
                <p className="text-[11px] text-zinc-500 mt-1">Highest cumulative spend</p>
              </div>
            </div>

            {/* Hero Chart */}
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">Hourly Spend vs. Rolling Baseline</h3>
                  <p className="text-[11px] text-zinc-400">Computed in MongoDB via $setWindowFields (6-hour window)</p>
                </div>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="flex items-center gap-1.5 text-emerald-400"><span className="w-2 h-2 rounded-full bg-emerald-400" /> Actual Spend</span>
                  <span className="flex items-center gap-1.5 text-zinc-400"><span className="w-2 h-2 rounded-full bg-zinc-500" /> Rolling Baseline</span>
                </div>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={overview.timeline}>
                    <defs>
                      <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="hour" tickFormatter={formatHour} tick={{ fill: "#71717a", fontSize: 11 }} minTickGap={30} />
                    <YAxis tickFormatter={(v) => `$${v}`} tick={{ fill: "#71717a", fontSize: 11 }} width={48} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#18181b", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }}
                      labelFormatter={formatHour}
                    />
                    <Area type="monotone" dataKey="baselineUsd" name="Baseline ($)" stroke="#71717a" strokeDasharray="4 4" fill="transparent" strokeWidth={1.5} />
                    <Area type="monotone" dataKey="spendUsd" name="Actual ($)" stroke="#10b981" fill="url(#spendFill)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Bottom Split */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Provider Share</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={overview.providerBreakdown} dataKey="spendUsd" nameKey="provider" innerRadius={50} outerRadius={80} paddingAngle={3}>
                        {overview.providerBreakdown.map((_, idx) => (
                          <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5 mt-2">
                  {overview.providerBreakdown.map((p, idx) => (
                    <div key={p.provider} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-zinc-300">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS[idx % COLORS.length] }} />
                        {p.provider}
                      </span>
                      <span className="font-mono text-zinc-200">${p.spendUsd.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-2 bg-zinc-900/70 border border-zinc-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Top Cost-Driving Endpoints</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-zinc-400 border-b border-zinc-800">
                      <tr>
                        <th className="py-2 pr-4">Provider</th>
                        <th className="py-2 pr-4">Endpoint</th>
                        <th className="py-2 pr-4 text-right">Calls</th>
                        <th className="py-2 pr-4 text-right">Avg Latency</th>
                        <th className="py-2 text-right">Spend</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {overview.topEndpoints.map((ep, i) => (
                        <tr key={i} className="hover:bg-zinc-800/30">
                          <td className="py-2.5 pr-4 font-medium text-zinc-200">{ep.provider}</td>
                          <td className="py-2.5 pr-4 font-mono text-emerald-400">{ep.endpoint}</td>
                          <td className="py-2.5 pr-4 text-right text-zinc-400">{ep.calls}</td>
                          <td className="py-2.5 pr-4 text-right text-zinc-400">{ep.avgLatencyMs} ms</td>
                          <td className="py-2.5 text-right font-mono font-semibold text-white">${ep.spendUsd.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ANOMALIES TAB */}
        {tab === "anomalies" && (
          <div className="space-y-3">
            {anomalies.map((a) => (
              <div key={a._id} className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      a.severity === "CRITICAL"
                        ? "bg-red-500/15 text-red-400 border-red-500/30"
                        : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                    }`}>{a.severity}</span>
                    <span className="text-xs font-mono text-zinc-400">{a.provider} · {a.endpoint}</span>
                    <span className="text-xs font-semibold text-amber-400">{a.multiplier}x Baseline</span>
                  </div>
                  <p className="text-sm text-zinc-100">{a.message}</p>
                  <p className="text-[11px] text-zinc-500 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {new Date(a.detectedAt).toLocaleString()} · Actual ${a.actualSpendUsd} vs Baseline ${a.baselineSpendUsd}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-2 py-1 rounded-md border ${
                    a.status === "OPEN" ? "border-red-500/30 text-red-400 bg-red-500/10"
                    : a.status === "ACKNOWLEDGED" ? "border-amber-500/30 text-amber-400 bg-amber-500/10"
                    : "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                  }`}>{a.status}</span>
                  {a.status === "OPEN" && (
                    <button onClick={() => handleAnomalyStatus(a._id, "ACKNOWLEDGED")} className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white cursor-pointer">
                      Acknowledge
                    </button>
                  )}
                  {a.status !== "RESOLVED" && (
                    <button onClick={() => handleAnomalyStatus(a._id, "RESOLVED")} className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* LOGS & EXPLAIN TAB */}
        {tab === "logs" && (
          <div className="space-y-4">
            {logsData.explainStats && (
              <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <div>
                    <p className="text-xs font-semibold text-emerald-300">MongoDB .explain("executionStats") Live Proof</p>
                    <p className="text-[11px] text-zinc-400">Query planner metrics returned directly from Atlas</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-5 text-xs font-mono">
                  <div><span className="text-zinc-500">Stage: </span><span className="text-emerald-400 font-semibold">{logsData.explainStats.stage}</span></div>
                  <div><span className="text-zinc-500">Exec Time: </span><span className="text-white font-semibold">{logsData.explainStats.executionTimeMillis} ms</span></div>
                  <div><span className="text-zinc-500">Docs Examined: </span><span className="text-white">{logsData.explainStats.totalDocsExamined}</span></div>
                  <div><span className="text-zinc-500">Returned: </span><span className="text-white">{logsData.explainStats.nReturned}</span></div>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              {["ALL", "OpenAI", "AWS", "Stripe", "Twilio"].map((p) => (
                <button
                  key={p}
                  onClick={() => setLogProvider(p)}
                  className={`text-xs px-3 py-1.5 rounded-lg border transition cursor-pointer ${
                    logProvider === p
                      ? "bg-zinc-800 border-zinc-600 text-white"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800">
                    <tr>
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Provider</th>
                      <th className="py-2.5 px-4">Endpoint</th>
                      <th className="py-2.5 px-4">Tenant</th>
                      <th className="py-2.5 px-4 text-right">Latency</th>
                      <th className="py-2.5 px-4 text-right">Status</th>
                      <th className="py-2.5 px-4 text-right">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60 font-mono">
                    {logsData.logs.map((l, i) => (
                      <tr key={i} className="hover:bg-zinc-800/30">
                        <td className="py-2 px-4 text-zinc-400">{new Date(l.timestamp).toLocaleString()}</td>
                        <td className="py-2 px-4 text-zinc-200">{l.meta?.provider}</td>
                        <td className="py-2 px-4 text-emerald-400">{l.meta?.endpoint}</td>
                        <td className="py-2 px-4 text-zinc-400">{l.meta?.tenantId}</td>
                        <td className="py-2 px-4 text-right text-zinc-300">{l.latencyMs}ms</td>
                        <td className={`py-2 px-4 text-right ${l.statusCode >= 400 ? "text-red-400" : "text-emerald-400"}`}>{l.statusCode}</td>
                        <td className="py-2 px-4 text-right text-white">${l.costUsd?.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SIMULATOR & RULES TAB */}
        {tab === "simulator" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-white">Live Traffic Simulator (Viva Demo)</h3>
              <p className="text-xs text-zinc-400">
                Inject synthetic API log batches directly into the MongoDB Time-Series collection and watch the Overview chart & Alerts update instantly.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  onClick={() => handleSimulate("SPIKE", "OpenAI", "/api/v1/chat")}
                  className="bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 rounded-xl p-4 text-left transition cursor-pointer"
                >
                  <p className="text-xs font-semibold">OpenAI Token Loop Spike</p>
                  <p className="text-[11px] text-red-400/80 mt-1">30 high-cost calls + Critical alert</p>
                </button>
                <button
                  onClick={() => handleSimulate("SPIKE", "Twilio", "/sms/send-otp")}
                  className="bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 rounded-xl p-4 text-left transition cursor-pointer"
                >
                  <p className="text-xs font-semibold">Twilio OTP Flood</p>
                  <p className="text-[11px] text-amber-400/80 mt-1">30 SMS logs + Anomaly alert</p>
                </button>
                <button
                  onClick={() => handleSimulate("NORMAL", "AWS", "/s3/upload")}
                  className="sm:col-span-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl p-3 text-center text-xs font-medium transition cursor-pointer"
                >
                  Inject Normal AWS Traffic (8 routine logs)
                </button>
              </div>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-white">Alert Rules ($jsonSchema Validated)</h3>
              <form onSubmit={handleCreateRule} className="space-y-3">
                <input
                  type="text"
                  placeholder="Rule Name (min 3 chars)"
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
                  required
                />
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={ruleForm.provider}
                    onChange={(e) => setRuleForm({ ...ruleForm, provider: e.target.value })}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white"
                  >
                    <option>OpenAI</option>
                    <option>AWS</option>
                    <option>Stripe</option>
                    <option>Twilio</option>
                    <option>ALL</option>
                  </select>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="Threshold $"
                    value={ruleForm.thresholdUsd}
                    onChange={(e) => setRuleForm({ ...ruleForm, thresholdUsd: e.target.value })}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white"
                  />
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Multiplier"
                    value={ruleForm.multiplier}
                    onChange={(e) => setRuleForm({ ...ruleForm, multiplier: e.target.value })}
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white"
                  />
                </div>
                {ruleError && <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/20 p-2 rounded-lg font-mono">{ruleError}</p>}
                <button type="submit" className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium py-2 rounded-lg transition cursor-pointer">
                  <Plus className="w-3.5 h-3.5" /> Add Validated Rule
                </button>
              </form>

              <div className="space-y-2 pt-2 border-t border-zinc-800">
                {rules.map((r) => (
                  <div key={r._id} className="flex items-center justify-between text-xs bg-zinc-950/60 border border-zinc-800/80 rounded-lg px-3 py-2">
                    <div>
                      <p className="font-medium text-zinc-200">{r.name}</p>
                      <p className="text-[11px] text-zinc-500">{r.provider} · Min ${r.thresholdUsd} · {r.multiplier}x spike</p>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">Active</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}