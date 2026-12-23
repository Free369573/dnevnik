const { get, put } = require("@vercel/blob");

const CHAT_ID = '8944883118';
const SECRET = 'lava-dnevnik-2026';
const MSK = 3 * 60 * 60 * 1000;
const YEAR = 365 * 86400000;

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

async function notify(text) {
  try {
    await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, text: text })
    });
  } catch (e) {}
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  try {
    const key = req.headers["x-api-key"] || "";
    if (key !== SECRET) return res.status(401).json({ ok: false, error: "bad key" });

    const body = typeof req.body === "object" ? req.body : JSON.parse(req.body || "{}");
    const type = body.eventType || body.event_type || body.type || "unknown";

    // --- успешная оплата: открываем доступ автоматически ---
    if (type === "payment.success") {
      const invId = String(body.contractId || body.invoiceId || body.id || "");
      const amount = body.amount || "—";
      const buyer = (body.buyer && (body.buyer.email || body.buyer)) || body.buyer_email || body.email || "—";

      let map = null;
      const mapText = invId ? await readBlobText("inv/" + invId) : null;
      try { map = mapText ? JSON.parse(mapText) : null; } catch (e) {}

      if (!map) {
        await notify("💰 Оплата прошла, но счёт не найден: " + invId + ", покупатель " + buyer + ". Открой доступ вручную ссылкой /api/paid");
        return res.status(200).json({ ok: true });
      }

      const until = new Date(Date.now() + MSK + YEAR).toISOString().slice(0, 10);
      const paid = await readPaid();
      const existing = paid.find(p => p.id === map.id);
      const rec = existing || { id: map.id, name: map.name };
      rec.name = map.name || rec.name || "клиентка";
      rec.until = until;
      rec.warned14 = false; rec.warned3 = false; rec.warned0 = false;
      rec.invoiceId = invId;
      if (!existing) paid.push(rec);
      await put("paid.json", JSON.stringify(paid), { access: "private", allowOverwrite: true });

      const url = process.env.URL || "";
      await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: map.id,
          text: map.name + ", доступ к дневнику открыт ✨ Подписка на 12 месяцев — до " + until + ". Продолжай практику!",
          reply_markup: url ? { inline_keyboard: [[{ text: "📖 Мой дневник", web_app: { url } }]] } : undefined
        })
      });
      await notify("💰 Оплата: " + rec.name + " (id " + rec.id + "), " + amount + " — доступ до " + until);
    } else {
      // все остальные события — просто уведомление тебе
      const data = body.data || body.payload || {};
      const buyer = data.customer_email || data.buyer_email || body.buyer_email || body.email || "—";
      const amount = data.amount || body.amount || "—";
      const product = (data.product && data.product.product_name) || data.product_title || body.product_title || "—";
      await notify("🔔 Событие Lava: " + type + "\nТовар: " + product + "\nСумма: " + amount + "\nПокупатель: " + buyer);
    }
  } catch (e) {
    // даже при ошибке отвечаем 200 — чтобы Lava не считала доставку сломанной
  }
  return res.status(200).json({ ok: true });
};
