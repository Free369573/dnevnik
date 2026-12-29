import crypto from "crypto";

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

// соответствие счёт → покупатель храним в Supabase (таблица invoices)
async function sbUpsertInvoice(id, data) {
  const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/invoices", {
    method: "POST",
    headers: {
      apikey: process.env.SUPABASE_KEY,
      Authorization: "Bearer " + process.env.SUPABASE_KEY,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates"
    },
    body: JSON.stringify([{ id: id, data: data }])
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error("Supabase " + r.status + ": " + t.slice(0, 200));
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only" });

  const p = (req.body && req.body.product) || "dnevnik";
  const product = p === "ezhe" ? "ezhe" : (p === "ds" ? "ds" : (p === "qu" ? "qu" : "dnevnik"));

  // для ds и qu подпись initData проверяем токеном их ботов
  const botToken = product === "ds" ? (process.env.DS_BOT_TOKEN || process.env.BOT_TOKEN)
    : product === "qu" ? (process.env.VYHOD_BOT_TOKEN || process.env.BOT_TOKEN)
    : process.env.BOT_TOKEN;
  const openHint = product === "ds" ? "Открой игру внутри Telegram"
    : product === "qu" ? "Открой квест внутри Telegram"
    : "Открой дневник внутри Telegram";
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
    const isGift = !!(req.body && req.body.gift);
    const CURS = ['RUB','EUR','USD'];
    const currency = CURS.includes(req.body && req.body.currency) ? req.body.currency : 'RUB';
    const AMOUNTS = {
      RUB: product === "ezhe"
        ? Number(process.env.LAVA_EJ_AMOUNT || 255)
        : product === "ds"
        ? Number(process.env.LAVA_DS_AMOUNT || 199)
        : product === "qu"
        ? Number(process.env.LAVA_QU_AMOUNT || 199)
        : Number(process.env.LAVA_AMOUNT || 490),
      EUR: product === "ezhe"
        ? Number(process.env.LAVA_EJ_AMOUNT_EUR || process.env.LAVA_AMOUNT_EUR || 5.54)
        : product === "ds"
        ? Number(process.env.LAVA_DS_AMOUNT_EUR || 5)
        : product === "qu"
        ? Number(process.env.LAVA_QU_AMOUNT_EUR || 5)
        : Number(process.env.LAVA_AMOUNT_EUR || 5.54),
      USD: product === "ezhe"
        ? Number(process.env.LAVA_EJ_AMOUNT_USD || process.env.LAVA_AMOUNT_USD || 5.93)
        : product === "ds"
        ? Number(process.env.LAVA_DS_AMOUNT_USD || 5)
        : product === "qu"
        ? Number(process.env.LAVA_QU_AMOUNT_USD || 5)
        : Number(process.env.LAVA_AMOUNT_USD || 5.93)
    };
    const METHODS = {
      RUB: { card: "SMART_GLOCAL", sbp: "PAY2ME" },
      EUR: { card: "UNLIMINT", paypal: "PAYPAL" },
      USD: { card: "UNLIMINT", paypal: "PAYPAL" }
    };
    const m = (req.body && req.body.method) || "card";
    const provider = METHODS[currency][m] || METHODS[currency].card;
    const payMethod = provider === "PAY2ME" ? "SBP" : undefined;

    const offerId = product === "ds"
      ? (isGift ? process.env.LAVA_DS_GIFT_OFFER_ID : process.env.LAVA_DS_OFFER_ID)
      : product === "ezhe"
      ? (process.env.LAVA_EJ_OFFER_ID || process.env.LAVA_OFFER_ID)
      : product === "qu"
      ? (isGift ? (process.env.LAVA_QU_GIFT_OFFER_ID || process.env.LAVA_QU_OFFER_ID) : process.env.LAVA_QU_OFFER_ID)
      : process.env.LAVA_OFFER_ID;

    const amount = AMOUNTS[currency];
    const base = product === "ds"
      ? (process.env.URL_DS || "https://razryv-scenariy.vercel.app")
      : product === "qu"
      ? (process.env.URL_QU || "https://vyhod-quest.vercel.app")
      : (process.env.URL || "https://dnevnik-swart.vercel.app");

    const body = {
      email: tgId + "@dnevnik.bot",
      offerId: offerId,
      currency: currency,
      amount: amount,
      paymentProvider: provider,
      successful_return_url: base + "/?paid=1",
      failure_return_url: base + "/?paid=0",
      cancel_return_url: base + "/?paid=0"
    };
    if (payMethod) body.paymentMethod = payMethod;

    const r = await fetch("https://gate.lava.top/api/v3/invoice", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "X-Api-Key": process.env.LAVA_API_KEY
      },
      body: JSON.stringify(body)
    });
    const j = await r.json();
    const url = j.paymentUrl || j.url || (j.invoice && j.invoice.paymentUrl);
    const invId = String(j.id || j.invoiceId || (j.invoice && j.invoice.id) || j.contractId || "");
    if (!r.ok || !url || !invId) {
      console.log("LAVA create error:", r.status, JSON.stringify(j));
      return res.status(200).json({ ok: false, error: "Lava не создала счёт (" + r.status + ")" });
    }
    try {
      await sbUpsertInvoice(invId, { id: tgId, name: name, gift: isGift, product: product });
    } catch (e) {
      console.log("invoice map save error:", e.message);
    }
    return res.status(200).json({ ok: true, url: url });
  } catch (e) {
    return res.status(200).json({ ok: false, error: "Сеть недоступна: " + e.message });
  }
}
