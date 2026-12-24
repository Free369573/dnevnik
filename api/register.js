import crypto from "node:crypto";
import { get, put } from "@vercel/blob";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

const json = (res, code, obj) => {
  for (const k in CORS) res.setHeader(k, CORS[k]);
  return res.status(code).json(obj);
};

function parseUser(initData, token) {
  if (!initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  params.delete("hash");
  const pairs = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const calc = crypto.createHmac("sha256", secret).update(pairs).digest("hex");
  if (calc !== hash) return null;
  try { return JSON.parse(params.get("user") || "null"); } catch { return null; }
}

async function sendMsg(token, chatId, text, botUrl) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      reply_markup: botUrl ? { inline_keyboard: [[{ text: "📖 Мой дневник", web_app: { url: botUrl } }]] } : undefined
    })
  });
}

async function readSubs() {
  try {
    const r = await get("subs.json", { access: "private" });
    let text;
    const cands = [r && r.response, r && r.blob, r];
    for (const c of cands) {
      if (c && typeof c.text === "function") { text = await c.text(); break; }
    }
    if (text === undefined) {
      const u = r && (r.downloadUrl || r.url);
      const res = await fetch(u, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
      text = await res.text();
    }
    const j = JSON.parse(text);
    return Array.isArray(j && j.subs) ? j.subs : [];
  } catch (e) { return []; }
}

async function saveSub(user, name, hour, minute, days) {
  const subs = await readSubs();
  const prev = subs.find(s => s.id === user.id);
  const entry = { id: user.id, name, hour, minute, days, ts: Date.now() };
  // если время не менялось — сохраняем метку последней отправки, чтобы не задвоить
  if (prev && prev.hour === hour && prev.minute === minute && prev.lastSent) entry.lastSent = prev.lastSent;
  const rest = subs.filter(s => s.id !== user.id);
  rest.push(entry);
  await put("subs.json", JSON.stringify({ subs: rest }), { access: "private", allowOverwrite: true });
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    for (const k in CORS) res.setHeader(k, CORS[k]);
    return res.status(204).end();
  }

  const token = process.env.BOT_TOKEN;
  if (!token) return json(res, 500, { ok: false, error: "BOT_TOKEN не задан" });

  let body = {};
  try { body = typeof req.body === "object" && req.body !== null ? req.body : JSON.parse(req.body || "{}"); } catch {}
  const user = parseUser(body.initData || "", token);
  if (!user) return json(res, 401, { ok: false, error: "Открой дневник внутри Telegram — так бот узнает, кому писать" });

  let me = null;
  try { me = (await (await fetch(`https://api.telegram.org/bot${token}/getMe`)).json()).result; } catch {}

  const name = user.first_name || "дорогая";
  const hour = Number(body.hour);
  const minute = body.minute === undefined || body.minute === "" ? 0 : Number(body.minute);
  const timeOk = hour >= 0 && hour < 24 && minute >= 0 && minute < 60 && Number.isInteger(minute);
  const days = typeof body.days === "string" ? body.days : "1234567";

  if (body.action === "start") {
    if (timeOk) {
      await saveSub(user, name, hour, minute, days);
    }
    await sendMsg(token, user.id,
      `Привет, ${name}! 💛 Напоминания о дневнике настраиваются в самом дневнике — выбери время, и я буду приходить.`);
    return json(res, 200, { ok: true, bot: me && me.username });
  }

  if (body.action === "check") {
    if (!timeOk) return json(res, 400, { ok: false, error: "Сначала выберите время напоминания" });
    await saveSub(user, name, hour, minute, days);
    const part = hour < 11 ? "Доброе утро" : hour < 17 ? "Добрый день" : "Добрый вечер";
    await sendMsg(token, user.id,
      `${part}, ${name}! ✨ Пора за дневник самопрограммирования — там, где фокус, там и результат.`,
      process.env.URL || "");
    return json(res, 200, { ok: true, bot: me && me.username });
  }

  return json(res, 400, { ok: false, error: "Неизвестное действие" });
}
