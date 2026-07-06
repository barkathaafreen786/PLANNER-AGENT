import { useState, useEffect, useRef, useMemo } from "react";
import { CreateMLCEngine } from "@mlc-ai/web-llm";

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, "0");
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => toDateStr(new Date());
const WEEKDAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function labelForDate(dateStr) {
  if (!dateStr) return "Unscheduled";
  const t = todayStr();
  const d = new Date(dateStr + "T00:00:00");
  const today = new Date(t + "T00:00:00");
  const diff = Math.round((d - today) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
function fmtTime(t) {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${pad(m)} ${ampm}`;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

const TYPES = ["task", "event", "meeting", "study", "project", "deadline"];
const STORAGE_KEY = "planner:items";

// We use Phi-3.5-mini for an excellent size/quality trade-off
const MODEL_ID = "Phi-3.5-mini-instruct-q4f16_1-MLC";
let globalEngine = null;

// ---------- styles ----------
const css = `
  .pl-root { background:#fff; color:#000; min-height:100vh; font-family:'Helvetica Neue',Helvetica,Arial,sans-serif; -webkit-font-smoothing:antialiased; }
  .pl-wrap { max-width:720px; margin:0 auto; padding:32px 20px 80px; }
  .pl-mono { font-family:ui-monospace,'SF Mono','Cascadia Mono','IBM Plex Mono',Menlo,monospace; }
  .pl-header { display:flex; justify-content:space-between; align-items:baseline; border-bottom:2px solid #000; padding-bottom:14px; }
  .pl-title { font-size:22px; font-weight:700; letter-spacing:-0.02em; margin:0; }
  .pl-date { font-size:12px; color:#666; }
  .pl-agent { margin-top:24px; border:2px solid #000; }
  .pl-agent-head { display:flex; align-items:center; justify-content: space-between; padding:8px 12px; border-bottom:1px solid #000; background:#000; color:#fff; font-size:11px; letter-spacing:0.12em; text-transform:uppercase; }
  .pl-agent-head-left { display:flex; align-items:center; gap:8px; }
  .pl-agent-dot { width:7px; height:7px; background:#fff; border-radius:50%; animation:pl-blink 1.4s step-end infinite; }
  @keyframes pl-blink { 50% { opacity:0.2; } }
  @media (prefers-reduced-motion: reduce) { .pl-agent-dot { animation:none; } }
  .pl-agent-body { display:flex; align-items:flex-start; }
  .pl-agent-body textarea { flex:1; border:0; outline:none; resize:none; padding:14px; font-size:15px; font-family:inherit; line-height:1.45; min-height:56px; background:transparent; color:#000; }
  .pl-agent-body textarea::placeholder { color:#999; }
  .pl-run { border:0; border-left:1px solid #000; background:#fff; color:#000; font-size:12px; letter-spacing:0.1em; text-transform:uppercase; padding:0 20px; cursor:pointer; align-self:stretch; font-weight:600; }
  .pl-run:hover:not(:disabled) { background:#000; color:#fff; }
  .pl-run:disabled { color:#aaa; cursor:default; }
  .pl-mic { border:0; border-left:1px solid #000; background:#fff; color:#000; padding:0 16px; cursor:pointer; align-self:stretch; font-size:16px; }
  .pl-mic:hover { background:#000; color:#fff; }
  .pl-mic.live { background:#000; color:#fff; animation:pl-blink 1s step-end infinite; }
  .pl-mic:focus-visible { outline:2px solid #000; outline-offset:-2px; }
  .pl-progress-container { padding: 10px 14px; border-bottom: 1px solid #000; background: #fafafa; }
  .pl-progress-text { font-size: 11px; color: #333; margin-bottom: 6px; font-family: ui-monospace, monospace; }
  .pl-progress-bar { width: 100%; height: 6px; background: #eee; border: 1px solid #000; }
  .pl-progress-fill { height: 100%; background: #000; transition: width 0.1s linear; }
  .pl-exports { margin-top:36px; border-top:2px solid #000; padding-top:14px; display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  .pl-exports-label { font-size:11px; letter-spacing:0.12em; text-transform:uppercase; font-weight:700; margin-right:6px; }
  .pl-exp { border:1px solid #000; background:#fff; color:#000; font-size:11px; letter-spacing:0.08em; text-transform:uppercase; padding:6px 12px; cursor:pointer; }
  .pl-exp:hover { background:#000; color:#fff; }
  .pl-exp:focus-visible { outline:2px solid #000; outline-offset:2px; }
  .pl-run:focus-visible, .pl-agent-body textarea:focus-visible { outline:2px solid #000; outline-offset:-2px; }
  .pl-answer { border:1px solid #000; border-top:0; padding:12px 14px; font-size:14px; line-height:1.5; background:#f5f5f5; white-space:pre-wrap; }
  .pl-status { font-size:12px; color:#666; padding:10px 14px; border:1px solid #000; border-top:0; }
  .pl-tabs { display:flex; gap:0; margin-top:28px; border:1px solid #000; }
  .pl-tab { flex:1; background:#fff; border:0; padding:9px 0; font-size:12px; letter-spacing:0.08em; text-transform:uppercase; cursor:pointer; color:#000; border-right:1px solid #000; font-weight:500; }
  .pl-tab:last-child { border-right:0; }
  .pl-tab.on { background:#000; color:#fff; }
  .pl-tab:focus-visible { outline:2px solid #000; outline-offset:2px; }
  .pl-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:12px; }
  .pl-chip { border:1px solid #000; background:#fff; color:#000; font-size:11px; letter-spacing:0.08em; text-transform:uppercase; padding:4px 10px; cursor:pointer; }
  .pl-chip.on { background:#000; color:#fff; }
  .pl-group { margin-top:28px; }
  .pl-group-label { font-size:12px; letter-spacing:0.14em; text-transform:uppercase; font-weight:700; border-bottom:1px solid #000; padding-bottom:6px; display:flex; justify-content:space-between; }
  .pl-group-count { color:#666; font-weight:400; }
  .pl-item { display:flex; align-items:flex-start; gap:12px; padding:12px 2px; border-bottom:1px solid #ddd; }
  .pl-check { width:18px; height:18px; border:1.5px solid #000; background:#fff; cursor:pointer; flex:none; margin-top:2px; padding:0; display:flex; align-items:center; justify-content:center; font-size:12px; line-height:1; color:#fff; }
  .pl-check.done { background:#000; }
  .pl-check:focus-visible { outline:2px solid #000; outline-offset:2px; }
  .pl-item-main { flex:1; min-width:0; }
  .pl-item-title { font-size:15px; line-height:1.35; word-break:break-word; }
  .pl-item-title.done { text-decoration:line-through; color:#999; }
  .pl-item-meta { display:flex; flex-wrap:wrap; gap:8px; margin-top:5px; align-items:center; }
  .pl-tag { font-size:10px; letter-spacing:0.1em; text-transform:uppercase; border:1px solid #000; padding:1px 6px; }
  .pl-tag.hi { background:#000; color:#fff; }
  .pl-meta-txt { font-size:11px; color:#666; }
  .pl-notes { font-size:12px; color:#666; margin-top:4px; line-height:1.4; }
  .pl-del { border:0; background:none; color:#999; font-size:16px; cursor:pointer; padding:2px 6px; line-height:1; flex:none; }
  .pl-del:hover { color:#000; }
  .pl-del:focus-visible { outline:2px solid #000; }
  .pl-empty { margin-top:40px; text-align:center; color:#666; font-size:14px; line-height:1.6; padding:32px; border:1px dashed #aaa; }
  .pl-addlink { margin-top:24px; background:none; border:0; color:#000; font-size:12px; letter-spacing:0.08em; text-transform:uppercase; cursor:pointer; text-decoration:underline; padding:0; }
  .pl-form { margin-top:14px; border:1px solid #000; padding:16px; display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .pl-form input, .pl-form select { border:1px solid #000; padding:8px 10px; font-size:14px; font-family:inherit; background:#fff; color:#000; width:100%; box-sizing:border-box; }
  .pl-form input:focus-visible, .pl-form select:focus-visible { outline:2px solid #000; outline-offset:-1px; }
  .pl-form .full { grid-column:1 / -1; }
  .pl-save { grid-column:1 / -1; background:#000; color:#fff; border:0; padding:10px; font-size:12px; letter-spacing:0.1em; text-transform:uppercase; cursor:pointer; font-weight:600; }
  .pl-field-label { font-size:10px; letter-spacing:0.12em; text-transform:uppercase; color:#666; margin-bottom:4px; }
  .pl-flash { background:#f5f5f5; }
  @media (max-width:520px) { .pl-form { grid-template-columns:1fr; } .pl-tab { font-size:10px; } }
`;

// ---------- agent ----------
async function runAgentLocal(text, items, engine) {
  const now = new Date();
  const context = items
    .filter((i) => !i.done)
    .slice(0, 80)
    .map(({ id, title, type, date, time, priority }) => ({ id, title, type, date, time, priority }));

  const prompt = `You are the scheduling agent inside a personal management app.
Today is ${todayStr()} (${WEEKDAYS[now.getDay()]}). Current local time: ${pad(now.getHours())}:${pad(now.getMinutes())}.

The user's current pending items (JSON): ${JSON.stringify(context)}

User message: "${text.replace(/"/g, '\\"')}"

Decide what the user wants and respond with EXACTLY ONE of these JSON shapes:

1. Adding things to manage (tasks, meetings, events, study sessions, projects, deadlines) — extract EVERY distinct item mentioned:
{"action":"add","items":[{"title":"...","type":"task|event|meeting|study|project|deadline","date":"YYYY-MM-DD or null","time":"HH:MM 24h or null","endTime":"HH:MM 24h or null","priority":"high|normal|low","notes":"string or null"}]}
Resolve relative dates ("tomorrow","next Friday","by end of week") to real dates. If the user gives a time slot or range ("3 to 4pm","from 10:30 till noon","for 2 hours"), set both time and endTime. If no date is given, use null. Titles should be short and clear.

2. Asking a question about their schedule/tasks (e.g. "what's on today", "am I free Friday", "what's overdue"):
{"action":"answer","text":"a brief, direct plain-text answer based on the items above"}

3. Completing or removing existing items (match by meaning against the items above, use their exact ids):
{"action":"update","updates":[{"id":"...","done":true} or {"id":"...","delete":true}]}

Respond with ONLY the JSON object. Do not wrap in markdown or backticks. No explanation.`;

  const messages = [
    { role: "system", content: "You are a helpful assistant that outputs only valid JSON according to the prompt schema. Do not output anything else." },
    { role: "user", content: prompt }
  ];

  const reply = await engine.chat.completions.create({
    messages,
    temperature: 0.1,
  });
  
  const raw = reply.choices[0].message.content || "";
  let clean = raw.trim();
  // Simple extraction of JSON if the model still outputs markdown
  if (clean.includes("```json")) {
    clean = clean.split("```json")[1].split("```")[0].trim();
  } else if (clean.includes("```")) {
    clean = clean.split("```")[1].split("```")[0].trim();
  }
  return JSON.parse(clean);
}

// ---------- app ----------
export default function Planner() {
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null); // {kind:'ok'|'err'|'answer', text}
  const [view, setView] = useState("today");
  const [typeFilter, setTypeFilter] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ title: "", type: "task", date: "", time: "", endTime: "", priority: "normal", notes: "" });
  const [flashIds, setFlashIds] = useState([]);
  const saveTimer = useRef(null);
  const [listening, setListening] = useState(false);
  const recogRef = useRef(null);
  const voiceModeRef = useRef(false);

  // WebLLM Loading State
  const [modelProgress, setModelProgress] = useState(null); // { text, progress }
  const [engineReady, setEngineReady] = useState(false);

  // ---- voice: speech-to-text ----
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const speak = (text) => {
    try {
      if (!window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05;
      window.speechSynthesis.speak(u);
    } catch (e) { /* speech output unavailable */ }
  };
  const toggleMic = () => {
    if (!SR) {
      setStatus({ kind: "err", text: "Voice input isn't supported in this browser. Chrome or Edge work best." });
      return;
    }
    if (listening) {
      recogRef.current && recogRef.current.stop();
      return;
    }
    const rec = new SR();
    recogRef.current = rec;
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      setInput(finalText + interim);
    };
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) {
        voiceModeRef.current = true;
        setInput(finalText.trim());
        setTimeout(() => runRef.current && runRef.current(finalText.trim()), 100);
      }
    };
    rec.onerror = (e) => {
      setListening(false);
      const msg = e.error === "not-allowed"
        ? "Microphone access was blocked. Allow the mic permission and try again."
        : "Voice input failed. Try again or type instead.";
      setStatus({ kind: "err", text: msg });
    };
    setListening(true);
    setStatus(null);
    rec.start();
  };
  const runRef = useRef(null);

  // ---- downloads ----
  const download = (filename, content, mime) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const exportJSON = () => download(`daybook-backup-${todayStr()}.json`, JSON.stringify(items, null, 2), "application/json");
  const exportCSV = () => {
    const esc = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
    const rows = [["title", "type", "date", "time", "priority", "notes", "done"].join(",")]
      .concat(items.map((i) => [i.title, i.type, i.date, i.time, i.priority, i.notes, i.done].map(esc).join(",")));
    download(`daybook-${todayStr()}.csv`, rows.join("\n"), "text/csv");
  };
  const exportICS = () => {
    const dated = items.filter((i) => i.date && !i.done);
    if (!dated.length) { setStatus({ kind: "err", text: "No dated items to export to calendar." }); return; }
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Daybook//EN"];
    for (const i of dated) {
      const d = i.date.replace(/-/g, "");
      lines.push("BEGIN:VEVENT", `UID:${i.id}@daybook`);
      if (i.time) {
        const t0 = i.time.replace(":", "") + "00";
        let end;
        if (i.endTime) {
          end = i.endTime.replace(":", "") + "00";
        } else {
          const [h, m] = i.time.split(":").map(Number);
          end = `${pad(Math.min(h + 1, 23))}${pad(m)}00`;
        }
        lines.push(`DTSTART:${d}T${t0}`, `DTEND:${d}T${end}`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${d}`);
      }
      lines.push(`SUMMARY:${i.title.replace(/[,;]/g, " ")} (${i.type})`);
      if (i.notes) lines.push(`DESCRIPTION:${i.notes.replace(/[\n,;]/g, " ")}`);
      lines.push("END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    download(`daybook-${todayStr()}.ics`, lines.join("\r\n"), "text/calendar");
  };
  const importJSON = () => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".json,application/json";
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(r.result);
          if (!Array.isArray(data)) throw new Error("bad format");
          setItems((prev) => {
            const have = new Set(prev.map((i) => i.id));
            return [...prev, ...data.filter((i) => i && i.title && !have.has(i.id))];
          });
          setStatus({ kind: "ok", text: "Backup imported." });
        } catch (e) {
          setStatus({ kind: "err", text: "That file isn't a valid Daybook backup." });
        }
      };
      r.readAsText(f);
    };
    inp.click();
  };

  // load
  useEffect(() => {
    (async () => {
      try {
        const res = localStorage.getItem(STORAGE_KEY);
        if (res) setItems(JSON.parse(res));
      } catch (e) {
        /* no saved data yet */
      }
      setLoaded(true);
    })();
  }, []);

  // save (debounced)
  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      } catch (e) {
        console.error("Save failed", e);
      }
    }, 400);
    return () => clearTimeout(saveTimer.current);
  }, [items, loaded]);

  const addItems = (newOnes) => {
    const stamped = newOnes.map((it) => ({
      id: uid(),
      title: it.title || "Untitled",
      type: TYPES.includes(it.type) ? it.type : "task",
      date: it.date || null,
      time: it.time || null,
      endTime: it.endTime || null,
      priority: ["high", "normal", "low"].includes(it.priority) ? it.priority : "normal",
      notes: it.notes || null,
      done: false,
      createdAt: Date.now(),
    }));
    setItems((prev) => [...prev, ...stamped]);
    setFlashIds(stamped.map((s) => s.id));
    setTimeout(() => setFlashIds([]), 2500);
    return stamped;
  };

  const initEngine = async () => {
    if (globalEngine) return globalEngine;
    setModelProgress({ text: "Initializing Local LLM...", progress: 0 });
    try {
      const engine = await CreateMLCEngine(MODEL_ID, {
        initProgressCallback: (progress) => {
          setModelProgress({
            text: progress.text,
            progress: Math.round(progress.progress * 100)
          });
        }
      });
      globalEngine = engine;
      setEngineReady(true);
      setModelProgress(null);
      return engine;
    } catch (e) {
      console.error(e);
      setStatus({ kind: "err", text: "Failed to load local AI model. Ensure your browser supports WebGPU." });
      setModelProgress(null);
      return null;
    }
  };

  const handleAgent = async (overrideText) => {
    const text = (typeof overrideText === "string" ? overrideText : input).trim();
    if (!text || busy) return;
    const spoken = voiceModeRef.current;
    voiceModeRef.current = false;
    setBusy(true);
    setStatus(null);
    
    try {
      const engine = await initEngine();
      if (!engine) {
        setBusy(false);
        return;
      }
      
      const result = await runAgentLocal(text, items, engine);
      
      if (result.action === "add" && Array.isArray(result.items) && result.items.length) {
        const added = addItems(result.items);
        const msg = `Added ${added.length} item${added.length > 1 ? "s" : ""}: ${added.map((a) => a.title).join(" · ")}`;
        setStatus({ kind: "ok", text: msg });
        if (spoken) speak(`Added ${added.length} item${added.length > 1 ? "s" : ""}. ${added.map((a) => a.title).join(". ")}`);
        setInput("");
      } else if (result.action === "answer" && result.text) {
        setStatus({ kind: "answer", text: result.text });
        if (spoken) speak(result.text);
      } else if (result.action === "update" && Array.isArray(result.updates)) {
        let completed = 0, removed = 0;
        setItems((prev) => {
          let next = [...prev];
          for (const u of result.updates) {
            if (u.delete) { next = next.filter((i) => i.id !== u.id); removed++; }
            else if (u.done !== undefined) { next = next.map((i) => (i.id === u.id ? { ...i, done: !!u.done } : i)); completed++; }
          }
          return next;
        });
        const msg = `Updated — ${completed ? completed + " completed" : ""}${completed && removed ? ", " : ""}${removed ? removed + " removed" : ""}.`;
        setStatus({ kind: "ok", text: msg });
        if (spoken) speak("Done. " + msg);
        setInput("");
      } else {
        setStatus({ kind: "err", text: "Couldn't work out what to do with that. Try rephrasing." });
        if (spoken) speak("Sorry, I couldn't work that out. Try rephrasing.");
      }
    } catch (e) {
      console.error(e);
      setStatus({ kind: "err", text: "Something went wrong locally running the agent." });
    }
    setBusy(false);
  };
  runRef.current = handleAgent;

  const toggleDone = (id) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, done: !i.done } : i)));
  const remove = (id) => setItems((prev) => prev.filter((i) => i.id !== id));

  const saveManual = () => {
    if (!form.title.trim()) return;
    addItems([{ ...form, title: form.title.trim(), date: form.date || null, time: form.time || null, endTime: form.endTime || null, notes: form.notes.trim() || null }]);
    setForm({ title: "", type: "task", date: "", time: "", endTime: "", priority: "normal", notes: "" });
    setShowForm(false);
  };

  // filtering + grouping
  const visible = useMemo(() => {
    const t = todayStr();
    let list = items;
    if (view === "today") list = list.filter((i) => !i.done && (i.date === t || (i.date && i.date < t)));
    else if (view === "upcoming") list = list.filter((i) => !i.done && (!i.date || i.date >= t));
    else if (view === "done") list = list.filter((i) => i.done);
    if (typeFilter) list = list.filter((i) => i.type === typeFilter);
    return list;
  }, [items, view, typeFilter]);

  const groups = useMemo(() => {
    const map = new Map();
    const sorted = [...visible].sort((a, b) => {
      const da = a.date || "9999-99-99", db = b.date || "9999-99-99";
      if (da !== db) return da < db ? -1 : 1;
      const ta = a.time || "99:99", tb = b.time || "99:99";
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.createdAt - b.createdAt;
    });
    for (const it of sorted) {
      const key = it.date || "none";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(it);
    }
    return [...map.entries()];
  }, [visible]);

  const now = new Date();
  const t = todayStr();
  const overdue = (i) => !i.done && i.date && i.date < t;

  return (
    <div className="pl-root">
      <style>{css}</style>
      <div className="pl-wrap">
        <div className="pl-header">
          <h1 className="pl-title">Daybook (Offline PWA)</h1>
          <span className="pl-date pl-mono">{WEEKDAYS[now.getDay()]} · {MONTHS[now.getMonth()]} {now.getDate()}, {now.getFullYear()}</span>
        </div>

        {/* agent bar */}
        <div className="pl-agent">
          <div className="pl-agent-head pl-mono">
            <div className="pl-agent-head-left">
              <span className="pl-agent-dot" />
              Agent {engineReady ? "(Ready)" : "(Offline Local)"}
            </div>
            {engineReady && <div style={{color: '#9f9', fontSize: 9}}>WebGPU Active</div>}
          </div>
          
          {modelProgress && (
            <div className="pl-progress-container">
              <div className="pl-progress-text">{modelProgress.text}</div>
              <div className="pl-progress-bar">
                <div className="pl-progress-fill" style={{width: `${modelProgress.progress}%`}} />
              </div>
            </div>
          )}

          <div className="pl-agent-body">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleAgent(); } }}
              placeholder='Tell me anything — "meeting with Arvind tomorrow 3pm", "finish grading by Friday", "what&apos;s on today?"'
              rows={2}
              aria-label="Agent input"
            />
            <button className={`pl-mic${listening ? " live" : ""}`} onClick={toggleMic} aria-label={listening ? "Stop listening" : "Speak to the agent"} title="Voice input">
              {listening ? "●" : "🎙"}
            </button>
            <button className="pl-run" onClick={() => handleAgent()} disabled={busy || !input.trim()}>
              {busy ? "..." : "Run"}
            </button>
          </div>
        </div>
        
        {busy && !modelProgress && <div className="pl-status pl-mono">Running local inference…</div>}
        {!busy && status && (
          status.kind === "answer"
            ? <div className="pl-answer">{status.text}</div>
            : <div className="pl-status pl-mono">{status.kind === "err" ? "✕ " : "✓ "}{status.text}</div>
        )}

        {/* views */}
        <div className="pl-tabs" role="tablist">
          {[["today", "Today"], ["upcoming", "Upcoming"], ["all", "All"], ["done", "Done"]].map(([k, label]) => (
            <button key={k} role="tab" aria-selected={view === k} className={`pl-tab${view === k ? " on" : ""}`} onClick={() => setView(k)}>{label}</button>
          ))}
        </div>
        <div className="pl-chips">
          {TYPES.map((ty) => (
            <button key={ty} className={`pl-chip pl-mono${typeFilter === ty ? " on" : ""}`} onClick={() => setTypeFilter(typeFilter === ty ? null : ty)}>{ty}</button>
          ))}
        </div>

        {/* list */}
        {!loaded ? (
          <div className="pl-empty">Loading…</div>
        ) : groups.length === 0 ? (
          <div className="pl-empty">
            Nothing here.<br />Type what you need to do in the agent bar above — it will schedule everything for you.
          </div>
        ) : (
          groups.map(([dateKey, list]) => (
            <div className="pl-group" key={dateKey}>
              <div className="pl-group-label">
                <span>{labelForDate(dateKey === "none" ? null : dateKey)}</span>
                <span className="pl-group-count pl-mono">{list.length}</span>
              </div>
              {list.map((it) => (
                <div className={`pl-item${flashIds.includes(it.id) ? " pl-flash" : ""}`} key={it.id}>
                  <button className={`pl-check${it.done ? " done" : ""}`} onClick={() => toggleDone(it.id)} aria-label={it.done ? "Mark not done" : "Mark done"}>
                    {it.done ? "✓" : ""}
                  </button>
                  <div className="pl-item-main">
                    <div className={`pl-item-title${it.done ? " done" : ""}`}>{it.title}</div>
                    <div className="pl-item-meta">
                      <span className={`pl-tag pl-mono${it.priority === "high" ? " hi" : ""}`}>{it.type}</span>
                      {it.priority === "high" && <span className="pl-tag pl-mono hi">high</span>}
                      {it.time && <span className="pl-meta-txt pl-mono">{fmtTime(it.time)}{it.endTime ? ` – ${fmtTime(it.endTime)}` : ""}</span>}
                      {overdue(it) && <span className="pl-meta-txt pl-mono" style={{ fontWeight: 700, color: "#000" }}>OVERDUE</span>}
                    </div>
                    {it.notes && <div className="pl-notes">{it.notes}</div>}
                  </div>
                  <button className="pl-del" onClick={() => remove(it.id)} aria-label="Delete item">×</button>
                </div>
              ))}
            </div>
          ))
        )}

        {/* manual add */}
        <button className="pl-addlink" onClick={() => setShowForm((s) => !s)}>{showForm ? "− Close manual add" : "+ Add manually"}</button>
        {showForm && (
          <div className="pl-form">
            <input className="full" placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-label="Title" />
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} aria-label="Type">
              {TYPES.map((ty) => <option key={ty} value={ty}>{ty}</option>)}
            </select>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} aria-label="Priority">
              <option value="high">high priority</option>
              <option value="normal">normal priority</option>
              <option value="low">low priority</option>
            </select>
            <div>
              <div className="pl-field-label pl-mono">Date</div>
              <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date" />
            </div>
            <div>
              <div className="pl-field-label pl-mono">Time slot</div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} aria-label="Start time" />
                <span className="pl-mono" style={{ fontSize: 12 }}>–</span>
                <input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} aria-label="End time" />
              </div>
            </div>
            <input className="full" placeholder="Notes (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} aria-label="Notes" />
            <button className="pl-save" onClick={saveManual}>Save item</button>
          </div>
        )}

        {/* downloads */}
        <div className="pl-exports">
          <span className="pl-exports-label">Downloads</span>
          <button className="pl-exp pl-mono" onClick={exportICS}>Calendar (.ics)</button>
          <button className="pl-exp pl-mono" onClick={exportCSV}>Spreadsheet (.csv)</button>
          <button className="pl-exp pl-mono" onClick={exportJSON}>Backup (.json)</button>
          <button className="pl-exp pl-mono" onClick={importJSON}>Import backup</button>
        </div>
      </div>
    </div>
  );
}
