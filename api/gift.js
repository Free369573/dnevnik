import crypto from "crypto";
import { get, put } from "@vercel/blob";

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

async function readBlobText(pathname) {
  try {
    const r = await get(pathname, { access: "private" });
    let text;
    const cands = [r && r.response, r && r.blob, r];
    for (const c of cands) { if (c && typeof c.text === "function") { text = await c.text(); break; } }
    if (text === undefined) {
      const u = (r && (r.downloadUrl || r.url)) || "";
      if (u) {
        const r3 = await fetch(u, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
        text = await r3.text();
      }
    }
    return text || null;
  } catch (e) { return null; }
}

async function readPaid() {
  const t = await readBlobText("paid.json");
  if (!t) return [];
  try { return JSON.parse(t); } catch (e) { return []; }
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

    let gift = null;
    const giftText = await readBlobText("gifts/" + code);
    try { gift = giftText ? JSON.parse(giftText) : null; } catch (e) {}
    if (!gift) return res.status(200).json({ ok: false, error: "Код не найден — проверь написание" });
    if (gift.activated) return res.status(200).json({ ok: false, error: "Этот код уже активирован" });

    // 12 месяцев от месяца активации: хвост месяца + 12 полных месяцев
    const MSK = 3 * 60 * 60 * 1000;
    const d = new Date(Date.now() + MSK);
    const until = new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

    const paid = await readPaid();
    const existing = paid.find(p => p.id === tgId);
    const rec = existing || { id: tgId, name: user.first_name || "клиентка" };
    rec.name = user.first_name || rec.name || "клиентка";
    rec.until = (!existing || !existing.until || existing.until < until) ? until : existing.until;
    rec.warned14 = false; rec.warned3 = false; rec.warned0 = false;
    if (!existing) paid.push(rec);
    await put("paid.json", JSON.stringify(paid), { access: "private", allowOverwrite: true });

    gift.activated = true;
    gift.tgId = tgId;
    gift.tgName = rec.name;
    gift.activatedAt = new Date().toISOString();
    await put("gifts/" + code, JSON.stringify(gift), { access: "private", allowOverwrite: true });

    return res.status(200).json({ ok: true, until: until });
  } catch (e) {
    return res.status(200).json({ ok: false, error: "Не получилось: " + e.message });
  }
}
