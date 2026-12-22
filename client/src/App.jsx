import { useEffect, useState, useCallback } from "react";
import {
  Activity, AlertTriangle, Database, Flame, Layers,
  RefreshCw, ShieldAlert, Zap, CheckCircle2, Clock, Plus,
  Volume2, VolumeX, Pencil, Trash2, Power, Send, X
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  Tooltip, CartesianGrid, PieChart, Pie, Cell
} from "recharts";
import { api } from "./lib/api";
import { sounds } from "./lib/sounds";

const COLORS = ["#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#a855f7", "#06b6d4"];

const CURRENCIES = {
  USD: { symbol: "$", rate: 1, label: "USD ($)" },
  EUR: { symbol: "€", rate: 0.92, label: "EUR (€)" },
  PKR: { symbol: "₨", rate: 278, label: "PKR (₨)" },
  INR: { symbol: "₹", rate: 84, label: "INR (₹)" },
  GBP: { symbol: "£", rate: 0.79, label: "GBP (£)" },
};

export default function App() {
  const [tab, setTab] = useState("overview");
  const [hours, setHours] = useState(48);
  const [currency, setCurrency] = useState("USD");
  const [overview, setOverview] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [logsData, setLogsData] = useState({ logs: [], explainStats: null });
  const [providers, setProviders] = useState(["OpenAI", "AWS", "Stripe", "Twilio"]);
  const [logProvider, setLogProvider] = useState("ALL");
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [soundOn, setSoundOn] = useState(true);

  const [editingRuleId, setEditingRuleId] = useState(null);
  const [ruleForm, setRuleForm] = useState({ name: "", provider: "OpenAI", thresholdUsd: 2.0, multiplier: 3.0 });
  const [ruleError, setRuleError] = useState("");
  const [ingestForm, setIngestForm] = useState({
    provider: "", endpoint: "", tenantId: "prod_app", costAmount: "0.25", latencyMs: "240", statusCode: "200",
  });

  const cur = CURRENCIES[currency];
  const fmtMoney = useCallback(
    (usdVal, decimals = 2) => {
      const converted = (Number(usdVal) || 0) * cur.rate;
      const d = currency === "PKR" || currency === "INR" ? (decimals === 4 ? 2 : 0) : decimals;
      return `${cur.symbol}${converted.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`;
    },
    [cur, currency]
  );

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, anRes, ruleRes, logRes, provRes] = await Promise.all([
        api.get(`/analytics/overview?hours=${hours}`),
        api.get("/anomalies"),
        api.get("/alert-rules"),
        api.get(`/logs?provider=${logProvider}&limit=50`),
        api.get("/providers"),
      ]);
      setOverview(ovRes.data);
      setAnomalies(anRes.data);
      setRules(ruleRes.data);
      setLogsData(logRes.data);
      if (Array.isArray(provRes.data) && provRes.data.length > 0) setProviders(provRes.data);
    } catch {
      showToast("Backend unreachable on localhost:5000", "error");
    } finally {
      setLoading(false);
    }
  }, [hours, logProvider]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const handleSimulate = async (type, provider = "OpenAI", endpoint = "/api/v1/chat") => {
    try {
      const res = await api.post("/simulate-spike", { type, provider, endpoint });
      if (soundOn) type === "SPIKE" ? sounds.spike() : sounds.success();
      showToast(
        type === "SPIKE" ? `Spike injected (+${fmtMoney(res.data.totalInjectedUsd)})` : `Routine traffic logged (+${fmtMoney(res.data.totalInjectedUsd)})`,
        type === "SPIKE" ? "warning" : "success"
      );
      await fetchAll();
    } catch { showToast("Simulation failed", "error"); }
  };

  const handleCustomIngest = async (e) => {
    e.preventDefault();
    try {
      const costUsd = Number(ingestForm.costAmount) / cur.rate;
      const res = await api.post("/ingest", {
        provider: ingestForm.provider,
        endpoint: ingestForm.endpoint,
        tenantId: ingestForm.tenantId,
        costUsd,
        latencyMs: Number(ingestForm.latencyMs),
        statusCode: Number(ingestForm.statusCode),
      });
      if (soundOn) res.data.triggeredAnomaly ? sounds.spike() : sounds.success();
      showToast(
        res.data.triggeredAnomaly ? `Logged & alert triggered on ${ingestForm.provider}` : `Logged ${ingestForm.provider} ${ingestForm.endpoint}`,
        res.data.triggeredAnomaly ? "warning" : "success"
      );
      setIngestForm({ provider: "", endpoint: "", tenantId: "prod_app", costAmount: "0.25", latencyMs: "240", statusCode: "200" });
      await fetchAll();
    } catch (err) { showToast(err.response?.data?.error || "Ingest failed", "error"); }
  };

  const handleAnomalyStatus = async (id, status) => {
    try {
      await api.patch(`/anomalies/${id}`, { status });
      if (soundOn) sounds.success();
      showToast(`Alert marked as ${status}`);
      fetchAll();
    } catch { showToast("Failed to update alert", "error"); }
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    setRuleError("");
    const payload = {
      name: ruleForm.name,
      provider: ruleForm.provider,
      thresholdUsd: Number(ruleForm.thresholdUsd) / cur.rate,
      multiplier: Number(ruleForm.multiplier),
    };
    try {
      if (editingRuleId) {
        await api.patch(`/alert-rules/${editingRuleId}`, payload);
        showToast("Alert rule updated");
      } else {
        await api.post("/alert-rules", payload);
        showToast("Alert rule added");
      }
      if (soundOn) sounds.success();
      setEditingRuleId(null);
      setRuleForm({ name: "", provider: "OpenAI", thresholdUsd: 2.0, multiplier: 3.0 });
      fetchAll();
    } catch (err) { setRuleError(err.response?.data?.error || "Validation error"); }
  };

  const handleEditRule = (r) => {
    setEditingRuleId(r._id);
    setRuleForm({ name: r.name, provider: r.provider, thresholdUsd: Number((r.thresholdUsd * cur.rate).toFixed(2)), multiplier: r.multiplier });
    setRuleError("");
  };

  const handleToggleRule = async (r) => {
    try {
      await api.patch(`/alert-rules/${r._id}`, { enabled: !r.enabled });
      if (soundOn) sounds.click();
      fetchAll();
    } catch { showToast("Failed to toggle rule", "error"); }
  };

  const handleDeleteRule = async (id) => {
    try {
      await api.delete(`/alert-rules/${id}`);
      if (soundOn) sounds.click();
      showToast("Alert rule deleted");
      if (editingRuleId === id) setEditingRuleId(null);
      fetchAll();
    } catch { showToast("Failed to delete rule", "error"); }
  };

  const formatHour = (iso) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:00`;
  };

  const convertedTimeline = (overview?.timeline || []).map((t) => ({
    ...t,
    spendVal: Number((t.spendUsd * cur.rate).toFixed(2)),
    baselineVal: Number((t.baselineUsd * cur.rate).toFixed(2)),
  }));
  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex">
      <aside className="w-60 border-r border-zinc-800 bg-[#09090b] p-5 flex flex-col justify-between shrink-0">
        <div>
          <div className="flex items-center gap-2.5 mb-8">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Flame className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h1 className="font-semibold tracking-tight text-white leading-none">SpendPulse</h1>
              <span className="text-[11px] text-zinc-500">FinOps Control</span>
            </div>
          </div>
          <nav className="space-y-1">
            {[
              { id: "overview", label: "Overview", icon: Activity },
              { id: "anomalies", label: "Anomalies", icon: AlertTriangle, badge: overview?.kpis?.openAnomalies || 0 },
              { id: "logs", label: "Logs", icon: Database },
              { id: "simulator", label: "Monitor & Rules", icon: Zap },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button key={item.id} onClick={() => { if (soundOn) sounds.click(); setTab(item.id); }} className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition cursor-pointer ${active ? "bg-zinc-800/90 text-white font-medium" : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900"}`}>
                  <span className="flex items-center gap-2.5"><Icon className="w-4 h-4" />{item.label}</span>
                  {item.badge > 0 && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">{item.badge}</span>}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="border-t border-zinc-800 pt-4 space-y-2">
          <button onClick={() => setSoundOn((prev) => !prev)} className="w-full flex items-center justify-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 rounded-lg py-1.5 text-xs font-medium transition cursor-pointer">
            {soundOn ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-500" />}
            {soundOn ? "Sound: On" : "Sound: Off"}
          </button>
          <button onClick={() => handleSimulate("SPIKE")} className="w-full flex items-center justify-center gap-2 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 rounded-lg py-2 text-xs font-medium transition cursor-pointer">
            <ShieldAlert className="w-3.5 h-3.5" /> Trigger Spike
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 lg:p-8 overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <h2 className="text-xl font-semibold text-white">
            {tab === "logs" ? "API Logs" : tab === "simulator" ? "Monitor & Rules" : tab === "anomalies" ? "Anomalies" : "Overview"}
          </h2>
          <div className="flex items-center gap-2">
            <select value={currency} onChange={(e) => { if (soundOn) sounds.click(); setCurrency(e.target.value); }} className="bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 rounded-lg px-3 py-2 cursor-pointer">
              {Object.entries(CURRENCIES).map(([code, c]) => <option key={code} value={code}>{c.label}</option>)}
            </select>
            {tab === "overview" && (
              <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className="bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 rounded-lg px-3 py-2 cursor-pointer">
                <option value={24}>24h</option><option value={48}>48h</option><option value={168}>7d</option>
              </select>
            )}
            <button onClick={fetchAll} className="flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-200 px-3 py-2 rounded-lg transition cursor-pointer">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </div>

        {toast && <div className={`mb-5 px-4 py-2.5 rounded-lg text-xs font-medium border ${toast.type === "error" ? "bg-red-500/15 border-red-500/30 text-red-300" : toast.type === "warning" ? "bg-amber-500/15 border-amber-500/30 text-amber-300" : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"}`}>{toast.msg}</div>}

        {tab === "overview" && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4"><p className="text-xs text-zinc-400">Spend ({hours}h)</p><p className="text-2xl font-bold text-white mt-1">{fmtMoney(overview.kpis.totalSpend)}</p><p className="text-[11px] text-zinc-500 mt-1">{overview.kpis.totalCalls.toLocaleString()} calls</p></div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4"><p className="text-xs text-zinc-400">Monthly Projection</p><p className="text-2xl font-bold text-amber-400 mt-1">{fmtMoney(overview.kpis.projectedMonthlyBurn)}</p><p className="text-[11px] text-zinc-500 mt-1">Active rule: {overview.activeRule?.multiplier || 2.2}x</p></div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4"><p className="text-xs text-zinc-400">Open Anomalies</p><p className={`text-2xl font-bold mt-1 ${overview.kpis.openAnomalies > 0 ? "text-red-400" : "text-emerald-400"}`}>{overview.kpis.openAnomalies}</p><p className="text-[11px] text-zinc-500 mt-1">Threshold: {fmtMoney(overview.activeRule?.thresholdUsd || 1.5)}</p></div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4"><p className="text-xs text-zinc-400">Top Endpoint</p><p className="text-lg font-semibold text-emerald-400 mt-1 truncate">{overview.kpis.topEndpoint}</p><p className="text-[11px] text-zinc-500 mt-1">Highest spend</p></div>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-white">Hourly Spend vs. Baseline ({currency})</h3>
                <div className="flex items-center gap-4 text-[11px]">
                  <span className="flex items-center gap-1.5 text-emerald-400"><span className="w-2 h-2 rounded-full bg-emerald-400" /> Actual</span>
                  <span className="flex items-center gap-1.5 text-zinc-400"><span className="w-2 h-2 rounded-full bg-zinc-500" /> Baseline</span>
                </div>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={convertedTimeline}>
                    <defs><linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#10b981" stopOpacity={0.35} /><stop offset="95%" stopColor="#10b981" stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="hour" tickFormatter={formatHour} tick={{ fill: "#71717a", fontSize: 11 }} minTickGap={30} />
                    <YAxis tickFormatter={(v) => `${cur.symbol}${v}`} tick={{ fill: "#71717a", fontSize: 11 }} width={58} />
                    <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} labelFormatter={formatHour} formatter={(val, name) => [`${cur.symbol}${val}`, name]} />
                    <Area type="monotone" dataKey="baselineVal" name="Baseline" stroke="#71717a" strokeDasharray="4 4" fill="transparent" strokeWidth={1.5} />
                    <Area type="monotone" dataKey="spendVal" name="Actual" stroke="#10b981" fill="url(#spendFill)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Provider Share</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={overview.providerBreakdown} dataKey="spendUsd" nameKey="provider" innerRadius={50} outerRadius={80} paddingAngle={3}>
                        {overview.providerBreakdown.map((_, idx) => <Cell key={idx} fill={COLORS[idx % COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={{ backgroundColor: "#18181b", border: "1px solid #27272a", borderRadius: 8, fontSize: 12 }} formatter={(val) => fmtMoney(val)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5 mt-2">
                  {overview.providerBreakdown.map((p, idx) => (
                    <div key={p.provider} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-zinc-300"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS[idx % COLORS.length] }} />{p.provider}</span>
                      <span className="font-mono text-zinc-200">{fmtMoney(p.spendUsd)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-2 bg-zinc-900/70 border border-zinc-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-4">Top Endpoints</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-zinc-400 border-b border-zinc-800"><tr><th className="py-2 pr-4">Provider</th><th className="py-2 pr-4">Endpoint</th><th className="py-2 pr-4 text-right">Calls</th><th className="py-2 pr-4 text-right">Latency</th><th className="py-2 text-right">Spend</th></tr></thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {overview.topEndpoints.map((ep, i) => (
                        <tr key={i} className="hover:bg-zinc-800/30"><td className="py-2.5 pr-4 font-medium text-zinc-200">{ep.provider}</td><td className="py-2.5 pr-4 font-mono text-emerald-400">{ep.endpoint}</td><td className="py-2.5 pr-4 text-right text-zinc-400">{ep.calls}</td><td className="py-2.5 pr-4 text-right text-zinc-400">{ep.avgLatencyMs} ms</td><td className="py-2.5 text-right font-mono font-semibold text-white">{fmtMoney(ep.spendUsd)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "anomalies" && (
          <div className="space-y-3">
            {anomalies.map((a) => (
              <div key={a._id} className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${a.severity === "CRITICAL" ? "bg-red-500/15 text-red-400 border-red-500/30" : "bg-amber-500/15 text-amber-400 border-amber-500/30"}`}>{a.severity}</span>
                    <span className="text-xs font-mono text-zinc-400">{a.provider} · {a.endpoint}</span>
                    <span className="text-xs font-semibold text-amber-400">{a.multiplier}x</span>
                  </div>
                  <p className="text-sm text-zinc-100">{a.message}</p>
                  <p className="text-[11px] text-zinc-500 flex items-center gap-1"><Clock className="w-3 h-3" /> {new Date(a.detectedAt).toLocaleString()} · {fmtMoney(a.actualSpendUsd)} vs {fmtMoney(a.baselineSpendUsd)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-2 py-1 rounded-md border ${a.status === "OPEN" ? "border-red-500/30 text-red-400 bg-red-500/10" : a.status === "ACKNOWLEDGED" ? "border-amber-500/30 text-amber-400 bg-amber-500/10" : "border-emerald-500/30 text-emerald-400 bg-emerald-500/10"}`}>{a.status}</span>
                  {a.status === "OPEN" && <button onClick={() => handleAnomalyStatus(a._id, "ACKNOWLEDGED")} className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white cursor-pointer">Acknowledge</button>}
                  {a.status !== "RESOLVED" && <button onClick={() => handleAnomalyStatus(a._id, "RESOLVED")} className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 cursor-pointer"><CheckCircle2 className="w-3.5 h-3.5" /> Resolve</button>}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "logs" && (
          <div className="space-y-4">
            {logsData.explainStats && (
              <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2"><Layers className="w-4 h-4 text-emerald-400" /><span className="text-xs font-semibold text-emerald-300">Query Execution Stats</span></div>
                <div className="flex flex-wrap gap-5 text-xs font-mono">
                  <div><span className="text-zinc-500">Stage: </span><span className="text-emerald-400 font-semibold">{logsData.explainStats.stage}</span></div>
                  <div><span className="text-zinc-500">Time: </span><span className="text-white font-semibold">{logsData.explainStats.executionTimeMillis} ms</span></div>
                  <div><span className="text-zinc-500">Examined: </span><span className="text-white">{logsData.explainStats.totalDocsExamined}</span></div>
                  <div><span className="text-zinc-500">Returned: </span><span className="text-white">{logsData.explainStats.nReturned}</span></div>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {["ALL", ...providers].map((p) => (
                <button key={p} onClick={() => setLogProvider(p)} className={`text-xs px-3 py-1.5 rounded-lg border transition cursor-pointer ${logProvider === p ? "bg-zinc-800 border-zinc-600 text-white" : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"}`}>{p}</button>
              ))}
            </div>
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-900 text-zinc-400 border-b border-zinc-800"><tr><th className="py-2.5 px-4">Time</th><th className="py-2.5 px-4">Provider</th><th className="py-2.5 px-4">Endpoint</th><th className="py-2.5 px-4">Tenant</th><th className="py-2.5 px-4 text-right">Latency</th><th className="py-2.5 px-4 text-right">Status</th><th className="py-2.5 px-4 text-right">Cost ({currency})</th></tr></thead>
                  <tbody className="divide-y divide-zinc-800/60 font-mono">
                    {logsData.logs.map((l, i) => (
                      <tr key={i} className="hover:bg-zinc-800/30"><td className="py-2 px-4 text-zinc-400">{new Date(l.timestamp).toLocaleString()}</td><td className="py-2 px-4 text-zinc-200">{l.meta?.provider}</td><td className="py-2 px-4 text-emerald-400">{l.meta?.endpoint}</td><td className="py-2 px-4 text-zinc-400">{l.meta?.tenantId}</td><td className="py-2 px-4 text-right text-zinc-300">{l.latencyMs}ms</td><td className={`py-2 px-4 text-right ${l.statusCode >= 400 ? "text-red-400" : "text-emerald-400"}`}>{l.statusCode}</td><td className="py-2 px-4 text-right text-white">{fmtMoney(l.costUsd, 4)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "simulator" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-6">
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-white">Log Custom API / Service</h3>
                <form onSubmit={handleCustomIngest} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Provider / Service</label>
                      <input type="text" placeholder="e.g. Brevo, OpenAI" value={ingestForm.provider} onChange={(e) => setIngestForm({ ...ingestForm, provider: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" required />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Endpoint Path</label>
                      <input type="text" placeholder="e.g. /v3/smtp/email" value={ingestForm.endpoint} onChange={(e) => setIngestForm({ ...ingestForm, endpoint: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" required />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Cost ({cur.symbol})</label>
                      <input type="number" step="0.01" placeholder="0.00" value={ingestForm.costAmount} onChange={(e) => setIngestForm({ ...ingestForm, costAmount: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" required />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Latency (ms)</label>
                      <input type="number" placeholder="240" value={ingestForm.latencyMs} onChange={(e) => setIngestForm({ ...ingestForm, latencyMs: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">HTTP Status</label>
                      <select value={ingestForm.statusCode} onChange={(e) => setIngestForm({ ...ingestForm, statusCode: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white">
                        <option value="200">200 OK</option><option value="429">429 Limit</option><option value="500">500 Error</option>
                      </select>
                    </div>
                  </div>
                  <button type="submit" className="w-full flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium py-2 rounded-lg transition cursor-pointer"><Send className="w-3.5 h-3.5" /> Ingest Log ({currency})</button>
                </form>
              </div>
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-white">Traffic Simulator</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button onClick={() => handleSimulate("SPIKE", "OpenAI", "/api/v1/chat")} className="bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 rounded-xl p-3 text-left transition cursor-pointer"><p className="text-xs font-semibold">OpenAI Spike</p><p className="text-[11px] text-red-400/80 mt-0.5">30 calls</p></button>
                  <button onClick={() => handleSimulate("SPIKE", "Twilio", "/sms/send-otp")} className="bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 rounded-xl p-3 text-left transition cursor-pointer"><p className="text-xs font-semibold">Twilio Flood</p><p className="text-[11px] text-amber-400/80 mt-0.5">30 calls</p></button>
                  <button onClick={() => handleSimulate("NORMAL", "AWS", "/s3/upload")} className="sm:col-span-2 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl py-2.5 text-center text-xs font-medium transition cursor-pointer">Inject Routine AWS Traffic</button>
                </div>
              </div>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Alert Rules</h3>
                {editingRuleId && <button onClick={() => { setEditingRuleId(null); setRuleForm({ name: "", provider: "OpenAI", thresholdUsd: 2.0, multiplier: 3.0 }); }} className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"><X className="w-3.5 h-3.5" /> Cancel</button>}
              </div>
              <form onSubmit={handleSaveRule} className="space-y-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">Rule Name</label>
                  <input type="text" placeholder="e.g. OpenAI Hourly Limit" value={ruleForm.name} onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white" required />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Provider</label>
                    <select value={ruleForm.provider} onChange={(e) => setRuleForm({ ...ruleForm, provider: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white"><option>OpenAI</option><option>AWS</option><option>Stripe</option><option>Twilio</option><option>ALL</option></select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Min Spend ({cur.symbol})</label>
                    <input type="number" step="0.1" placeholder="2.00" value={ruleForm.thresholdUsd} onChange={(e) => setRuleForm({ ...ruleForm, thresholdUsd: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Spike Multiplier (x)</label>
                    <input type="number" step="0.5" placeholder="3" value={ruleForm.multiplier} onChange={(e) => setRuleForm({ ...ruleForm, multiplier: e.target.value })} className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-xs text-white" />
                  </div>
                </div>
                {ruleError && <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/20 p-2 rounded-lg font-mono">{ruleError}</p>}
                <button type="submit" className="w-full flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium py-2 rounded-lg transition cursor-pointer"><Plus className="w-3.5 h-3.5" /> {editingRuleId ? "Update Rule" : "Add Rule"}</button>
              </form>
              <div className="space-y-2 pt-2 border-t border-zinc-800">
                {rules.map((r) => (
                  <div key={r._id} className={`flex items-center justify-between gap-2 text-xs bg-zinc-950/60 border rounded-lg px-3 py-2.5 ${r.enabled ? "border-zinc-800/80" : "border-zinc-800/40 opacity-55"}`}>
                    <div><p className="font-medium text-zinc-200">{r.name}</p><p className="text-[11px] text-zinc-500">{r.provider} · Min {fmtMoney(r.thresholdUsd)} · {r.multiplier}x</p></div>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => handleToggleRule(r)} title={r.enabled ? "Disable" : "Enable"} className={`p-1.5 rounded-md border cursor-pointer ${r.enabled ? "border-emerald-500/30 text-emerald-400 bg-emerald-500/10" : "border-zinc-700 text-zinc-400 bg-zinc-800"}`}><Power className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleEditRule(r)} title="Edit" className="p-1.5 rounded-md border border-zinc-700 text-zinc-300 hover:bg-zinc-800 cursor-pointer"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDeleteRule(r._id)} title="Delete" className="p-1.5 rounded-md border border-red-500/30 text-red-400 hover:bg-red-500/15 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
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