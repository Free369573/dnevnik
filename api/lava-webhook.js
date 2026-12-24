const { get, put } = require("@vercel/blob");
const crypto = require("crypto");

const CHAT_ID = '8944883118';
const SECRET = 'lava-dnevnik-2026';
const MSK = 3 * 60 * 60 * 1000;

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

async function putJson(pathname, obj) {
  await put(pathname, JSON.stringify(obj), { access: "private", allowOverwrite: true });
}

async function notify(text) {
  try {
    await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: CHAT_ID, text: text })
    });
  } catch (e) {}
}

// хвост месяца оплаты + 12 полных месяцев, до последнего календарного дня
function endPlus12(fromTs) {
  const d = new Date(fromTs + MSK); // месяц считаем по Москве
  return new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}
function pretty(d) { return d.split("-").reverse().join("."); }

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });
  try {
    const key = req.headers["x-api-key"] || "";
    if (key !== SECRET) return res.status(401).json({ ok: false, error: "bad key" });

    const body = typeof req.body === "object" ? req.body : JSON.parse(req.body || "{}");
    const type = body.eventType || body.event_type || body.type || "unknown";

    if (type === "payment.success") {
      const invId = String(body.contractId || body.invoiceId || body.id || "");

      let map = null;
      const mapText = invId ? await readBlobText("inv/" + invId) : null;
      try { map = mapText ? JSON.parse(mapText) : null; } catch (e) {}

      if (!map) {
        // единственное сообщение Анне: деньги пришли, а автоматика не нашла счёт
        const buyer = (body.buyer && (body.buyer.email || body.buyer)) || body.buyer_email || body.email || "—";
        await notify("💰 Оплата прошла, но счёт не найден: " + invId + ", покупатель " + buyer + ". Открой доступ вручную ссылкой /api/paid");
        return res.status(200).json({ ok: true });
      }

      // --- подарок: доступ получательнице активируется кодом ---
      if (map.gift) {
        let code = map.giftCode;
        if (!code) {
          code = "GIFT-" + crypto.randomBytes(4).toString("hex").toUpperCase();
          await putJson("inv/" + invId, { id: map.id, name: map.name, gift: true, giftCode: code });
        }
        await putJson("gifts/" + code, {
          code: code, invoiceId: invId, buyerId: map.id, buyerName: map.name, activated: false
        });
        await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: map.id,
            text: map.name + ", подарок оплачен ✨\n\nКод для получательницы:\n" + code + "\n\nПередай его ей: она откроет дневник, вкладку «Витрина» и введёт код в блоке «Активировать подарок». Код одноразовый, 12 месяцев начнутся с месяца активации."
          })
        });
        return res.status(200).json({ ok: true });
      }

      // --- обычная покупка: открываем доступ ---
      const until = endPlus12(Date.now());
      const paid = await readPaid();
      const existing = paid.find(p => p.id === map.id);
      const rec = existing || { id: map.id, name: map.name };
      rec.name = map.name || rec.name || "клиентка";
      rec.until = until;
      rec.warned14 = false; rec.warned3 = false; rec.warned0 = false;
      rec.invoiceId = invId;
      if (!existing) paid.push(rec);
      await putJson("paid.json", paid);

      const url = process.env.URL || "";
      await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: map.id,
          text: map.name + ", доступ к дневнику открыт ✨ Подписка на 12 месяцев — до " + pretty(until) + ". Продолжай практику!",
          reply_markup: url ? { inline_keyboard: [[{ text: "📖 Мой дневник", web_app: { url } }]] } : undefined
        })
      });
    }
    // остальные события Lava (включая payment.failed) — молча
  } catch (e) {
    // даже при ошибке отвечаем 200 — чтобы Lava не считала доставку сломанной
  }
  return res.status(200).json({ ok: true });
};
