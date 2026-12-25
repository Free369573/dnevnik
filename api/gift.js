import crypto from "crypto";

function checkInitData(initData) {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    params.delete("hash");
    const dc = [...params.entries()].sort().map(p => p[0] + "=" + p[1]).join("\n");
    const sk = crypto.createHmac("sha256", "WebAppData").update(process.env.BOT_TOKEN).digest();
    return crypto.createHmac("sha256", sk).update(dc).digest("hex") === hash;
  } catch (e) { return false; }
}

// --- Supabase (коды подарков и список оплат теперь живут здесь) ---
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_KEY;

function sbHeaders(extra = {}) {
  return { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json", ...extra };
}

async function sbGetGift(code) {
  const r = await fetch(SB_URL + "/rest/v1/gifts?code=eq." + encodeURIComponent(code) + "&select=*", { headers: sbHeaders() });
  const j = await r.json();
  return Array.isArray(j) && j.length ? j[0].data : null;
}

async function sbGetPaid() {
  const r = await fetch(SB_URL + "/rest/v1/paid?select=*", { headers: sbHeaders() });
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}

async function sbUpsert(table, rows) {
  const r = await fetch(SB_URL + "/rest/v1/" + table, {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates" }),
    body: JSON.stringify(rows)
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error("Supabase " + table + " " + r.status + ": " + t.slice(0, 200));
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  try {
    const initData = (req.body && req.body.initData) || "";
    if (!checkInitData(initData)) return res.status(200).json({ ok: false, error: "Открой дневник внутри Telegram" });
    let user = {};
    try { user = JSON.parse(new URLSearchParams(initData).get("user") || "{}"); } catch (e) {}
    const tgId = user.id;
    if (!tgId) return res.status(200).json({ ok: false, error: "Не удалось определить пользователя" });

    const code = String((req.body && req.body.code) || "").trim().toUpperCase();
    if (!code) return res.status(200).json({ ok: false, error: "Введите код подарка" });

    const gift = await sbGetGift(code);
    if (!gift) return res.status(200).json({ ok: false, error: "Код не найден — проверь написание" });
    if (gift.activated) return res.status(200).json({ ok: false, error: "Этот код уже активирован" });

    const isEzhe = gift.product === "ezhe";

    // 12 месяцев от месяца активации: хвост месяца + 12 полных месяцев
    const MSK = 3 * 60 * 60 * 1000;
    const d = new Date(Date.now() + MSK);
    const until = new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

    const paid = await sbGetPaid();
    const existing = paid.find(p => p.id === tgId);
    const rec = existing || { id: tgId, name: user.first_name || "клиентка" };
    rec.name = user.first_name || rec.name || "клиентка";
    if (isEzhe) {
      rec.untilEz = (!existing || !existing.untilEz || existing.untilEz < until) ? until : existing.untilEz;
    } else {
      rec.until = (!existing || !existing.until || existing.until < until) ? until : existing.until;
      rec.warned14 = false; rec.warned3 = false; rec.warned0 = false;
    }
    if (!existing) paid.push(rec);
    await sbUpsert("paid", [rec]);

    gift.activated = true;
    gift.tgId = tgId;
    gift.tgName = rec.name;
    gift.activatedAt = new Date().toISOString();
    await sbUpsert("gifts", [{ code: code, data: gift }]);

    return res.status(200).json({ ok: true, until: until });
  } catch (e) {
    return res.status(200).json({ ok: false, error: "Не получилось: " + e.message });
  }
}
