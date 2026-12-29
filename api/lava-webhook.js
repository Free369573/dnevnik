const crypto = require("crypto");

const CHAT_ID = '8944883118';
const SECRET = 'lava-dnevnik-2026';
const MSK = 3 * 60 * 60 * 1000;

// --- Supabase ---
const SB_URL = process.env.SUPABASE_URL;
const SB_KEY = process.env.SUPABASE_KEY;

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
      if (invId) {
        const rows = await sbWhere("invoices", "id=eq." + encodeURIComponent(invId));
        map = rows.length ? rows[0].data : null;
      }

      if (!map) {
        // единственное сообщение Анне: деньги пришли, а автоматика не нашла счёт
        const buyer = (body.buyer && (body.buyer.email || body.buyer)) || body.buyer_email || body.email || "—";
        await notify("💰 Оплата прошла, но счёт не найден: " + invId + ", покупатель " + buyer + ". Открой доступ вручную ссылкой /api/paid");
        return res.status(200).json({ ok: true });
      }

      const product = map.product === "ezhe" ? "ezhe"
        : (map.product === "ds" ? "ds" : (map.product === "qu" ? "qu" : "dnevnik"));
      const pName = product === "ezhe" ? "ежедневник"
        : product === "ds" ? "игру «Разрыв денежных сценариев»"
        : product === "qu" ? "квест «Выход из денежной игры»"
        : "дневник";

      // сообщения о ds и qu шлёт бот соответствующего продукта
      const botToken = product === "ds" ? (process.env.DS_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN)
        : product === "qu" ? (process.env.VYHOD_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN)
        : process.env.TELEGRAM_BOT_TOKEN;

      // --- подарок: доступ получательнице активируется кодом ---
      if (map.gift) {
        let code = map.giftCode;
        if (!code) {
          code = "GIFT-" + crypto.randomBytes(4).toString("hex").toUpperCase();
          await sbUpsert("invoices", [{ id: invId, data: { id: map.id, name: map.name, gift: true, product: product, giftCode: code } }]);
        }
        await sbUpsert("gifts", [{ code: code, data: {
          code: code, invoiceId: invId, buyerId: map.id, buyerName: map.name, product: product, activated: false
        } }]);
        const giftText = product === "ds"
          ? map.name + ", подарок оплачен ✨\n\nКод для получательницы:\n" + code + "\n\nПередай его подруге: она откроет игру «Разрыв денежных сценариев», нажмёт «Начать игру» и введёт код в поле «Открыть по ключу». Код одноразовый, доступ откроется сразу после ввода."
          : product === "qu"
          ? map.name + ", подарок оплачен ✨\n\nКод для получательницы:\n" + code + "\n\nПередай его ей: она откроет квест «Выход из денежной игры», дойдёт до экрана «Ключ к выходу» и введёт код в блоке «Активировать подарок». Код одноразовый, доступ к квесту бессрочный."
          : map.name + ", подарок оплачен ✨\n\nКод для получательницы:\n" + code + "\n\nПередай его ей: она откроет " + pName + (product === "ezhe" ? " — на странице покупки будет блок «Активировать подарок»" : ", вкладку «Витрина», и введёт код в блоке «Активировать подарок»") + ". Код одноразовый, 12 месяцев начнутся с месяца активации.";
        const markup = product === "ds" && process.env.URL_DS
          ? { inline_keyboard: [[{ text: "▶️ Начать игру", web_app: { url: process.env.URL_DS } }]] }
          : product === "qu" && process.env.URL_QU
          ? { inline_keyboard: [[{ text: "🎁 Открыть квест", web_app: { url: process.env.URL_QU } }]] }
          : undefined;
        await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: map.id, text: giftText, reply_markup: markup })
        });
        return res.status(200).json({ ok: true });
      }

      // --- обычная покупка: открываем доступ нужному продукту ---
      const paid = await sbGet("paid");
      const existing = paid.find(p => p.id === map.id);
      const rec = existing || { id: map.id, name: map.name };
      rec.name = map.name || rec.name || "клиентка";
      if (product === "ezhe") {
        rec.untilEz = endPlus12(Date.now()); // подписка ежедневника живёт отдельно от дневника
      } else if (product === "ds") {
        rec.untilDs = endPlus12(Date.now()); // доступ к игре живёт отдельно от дневника и ежедневника
      } else if (product === "qu") {
        rec.qu = true; // квест бессрочный: отметка без даты
      } else {
        rec.until = endPlus12(Date.now());
        rec.warned14 = false; rec.warned3 = false; rec.warned0 = false;
      }
      rec.invoiceId = invId;
      await sbUpsert("paid", [rec]);

      const text = product === "ds"
        ? map.name + ", дело закрыто — дни 4–6 и финал открыты ✨ Улики ждут!"
        : product === "qu"
        ? map.name + ", ключ получен — уровни 4–6 и финал открыты ✨ Квест бессрочный: возвращайся раз в 3–4 недели — каждый проход снимает следующий слой старых убеждений."
        : map.name + ", доступ к " + pName + " открыт ✨ Подписка на 12 месяцев — до " + pretty(endPlus12(Date.now())) + ". Продолжай практику!";
      let markup;
      if (product === "ds" && process.env.URL_DS) {
        markup = { inline_keyboard: [[{ text: "▶️ Начать игру", web_app: { url: process.env.URL_DS } }]] };
      } else if (product === "qu" && process.env.URL_QU) {
        markup = { inline_keyboard: [[{ text: "▶️ Открыть квест", web_app: { url: process.env.URL_QU } }]] };
      } else {
        const url = process.env.URL || "";
        markup = url ? { inline_keyboard: [[{ text: product === "ezhe" ? "✨ Мой ежедневник" : "📖 Мой дневник", web_app: { url: product === "ezhe" ? url.replace(/\/+$/, "") + "/ezhednevnik.html" : url } }]] } : undefined;
      }
      await fetch("https://api.telegram.org/bot" + botToken + "/sendMessage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: map.id, text: text, reply_markup: markup })
      });
    }
    // остальные события Lava (включая payment.failed) — молча
  } catch (e) {
    // даже при ошибке отвечаем 200 — чтобы Lava не считала доставку сломанной
  }
  return res.status(200).json({ ok: true });
};
