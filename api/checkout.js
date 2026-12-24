import crypto from "crypto";
import { put } from "@vercel/blob";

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

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });

  const initData = (req.body && req.body.initData) || "";
  if (!checkInitData(initData)) {
    return res.status(200).json({ ok: false, error: "Открой дневник внутри Telegram" });
  }
  let user = {};
  try { user = JSON.parse(new URLSearchParams(initData).get("user") || "{}"); } catch (e) {}
  const tgId = user.id;
  const name = user.first_name || "клиентка";
  if (!tgId) return res.status(200).json({ ok: false, error: "Не удалось определить пользователя" });

  try {
    const isGift = !!(req.body && req.body.gift);
    const CURS = ['RUB','EUR','USD'];
    const currency = CURS.includes(req.body && req.body.currency) ? req.body.currency : 'RUB';
    const AMOUNTS = {
   // выбор платёжного провайдера: в рублях карта или СБП, в евро/долларах карта или PayPal
    const METHODS = {
      RUB: { card: "SMART_GLOCAL", sbp: "PAY2ME" },
      EUR: { card: "UNLIMINT", paypal: "PAYPAL" },
      USD: { card: "UNLIMINT", paypal: "PAYPAL" }
    };
    const m = (req.body && req.body.method) || "card";
    const provider = METHODS[currency][m] || null;

      RUB: Number(process.env.LAVA_AMOUNT || 490),
      EUR: Number(process.env.LAVA_AMOUNT_EUR || 5.54),
      USD: Number(process.env.LAVA_AMOUNT_USD || 5.93)
    };
    const amount = AMOUNTS[currency];
    const r = await fetch("https://gate.lava.top/api/v3/invoice", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "X-Api-Key": process.env.LAVA_API_KEY
      },
      body: JSON.stringify({
        email: tgId + "@dnevnik.bot",
        offerId: process.env.LAVA_OFFER_ID,
        currency: currency,
        amount: amount,
        paymentProvider: provider,
        successful_return_url: (process.env.URL || "https://dnevnik-swart.vercel.app") + "/?paid=1"
      })
    });
    const j = await r.json();
    const url = j.paymentUrl || j.url || (j.invoice && j.invoice.paymentUrl);
    const invId = String(j.id || j.invoiceId || (j.invoice && j.invoice.id) || j.contractId || "");
    if (!r.ok || !url || !invId) {
      console.log("LAVA create error:", r.status, JSON.stringify(j));
      return res.status(200).json({ ok: false, error: "Lava не создала счёт (" + r.status + ")" });
    }
    // Запоминаем, чей это счёт и подарок ли он — вебхук потом разберётся
    try {
      await put("inv/" + invId, JSON.stringify({ id: tgId, name: name, gift: isGift }), { access: "private" });
    } catch (e) { console.log("map save error:", e.message); }
    return res.status(200).json({ ok: true, url: url });
  } catch (e) {
    return res.status(200).json({ ok: false, error: "Сеть недоступна: " + e.message });
  }
}
