import crypto from "crypto";

const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_KEY;
const MSK = 3 * 60 * 60 * 1000;

function sbHeaders(extra = {}) {
  return { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json", ...extra };
}
async function sbGet(table) {
  const r = await fetch(`${SB_URL}/rest/v1/${table}?select=*`, { headers: sbHeaders() });
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}
async function sbWhere(table, query) {
  const r = await fetch(`${SB_URL}/rest/v1/${table}?${query}`, { headers: sbHeaders() });
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}
async function sbUpsert(table, rows) {
  await fetch(`${SB_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates" }),
    body: JSON.stringify(rows)
  });
}

function checkInitData(initData, botToken) {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    params.delete("hash");
    const dc = [...params.entries()].sort().map(p => p[0] + "=" + p[1]).join("\n");
    const sk = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
    return crypto.createHmac("sha256", sk).update(dc).digest("hex") === hash;
  } catch (e) { return false; }
}

function plus12() {
  const d = new Date(Date.now() + MSK);
  return new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}
function pretty(d) { return d.split("-").reverse().join("."); }

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  const product = (req.body && req.body.product) === "qu" ? "qu" : "ds";
  const botToken = product === "qu"
    ? (process.env.VYHOD_BOT_TOKEN || process.env.BOT_TOKEN)
    : (process.env.DS_BOT_TOKEN || process.env.BOT_TOKEN);
  const openHint = product === "qu" ? "Открой квест внутри Telegram — там активация подарка." : "Открой игру внутри Telegram";
  const initData = (req.body && req.body.initData) || "";
  if (!checkInitData(initData, botToken)) {
    return res.status(200).json({ ok: false, error: openHint });
  }
  let user = {};
  try { user = JSON.parse(new URLSearchParams(initData).get("user") || "{}"); } catch (e) {}
  const tgId = user.id;
  const name = user.first_name || "клиентка";
  if (!tgId) return res.status(200).json({ ok: false, error: "Не удалось определить пользователя" });

  try {
    const code = String((req.body && req.body.code) || "").trim().toUpperCase();
    if (!code) return res.status(200).json({ ok: false, error: "Введи код из подарка" });
    const rows = await sbWhere("gifts", "code=eq." + encodeURIComponent(code));
    if (!rows.length) return res.status(200).json({ ok: false, error: "Такой код не найден — проверь написание" });
    const g = rows[0].data || {};
    if (g.activated) return res.status(200).json({ ok: false, error: "Код уже использован" });

    const paid = await sbGet("paid");
    const existing = paid.find(p => p.id === tgId);
    const rec = existing || { id: tgId, name };
    rec.name = name;
    const resp = { ok: true };
    if (product === "qu") {
      rec.qu = true; // квест бессрочный: отметка без даты
      resp.until = "навсегда";
    } else {
      const until = plus12();
      rec.untilDs = until;
      resp.until = pretty(until);
    }
    await sbUpsert("paid", [rec]);
    await sbUpsert("gifts", [{ code: code, data: Object.assign({}, g, {
      activated: true, activatedBy: tgId, activatedName: name, product: product
    }) }]);

    return res.status(200).json(resp);
  } catch (e) {
    return res.status(200).json({ ok: false, error: "Сеть недоступна: " + e.message });
  }
}
