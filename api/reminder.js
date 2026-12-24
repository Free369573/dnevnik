import { list, get, put } from "@vercel/blob";

const MSK = 3 * 60 * 60 * 1000;

async function readPaid() {
  try {
    const { blobs } = await list({ prefix: "paid.json" });
    if (!blobs.length) return [];
    const r = await fetch(blobs[0].url, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
    return JSON.parse(await r.text());
  } catch (e) { console.log("PAID read error:", e.message); return []; }
}

async function sendMsg(token, chatId, text, url) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: text,
      reply_markup: url ? { inline_keyboard: [[{ text: "📖 Мой дневник", web_app: { url } }]] } : undefined
    })
  });
}

export default async function handler(req, res) {
  const token = process.env.BOT_TOKEN;
  if (!token) { console.log("REMINDER: нет BOT_TOKEN"); return res.status(200).end(); }

  const now = new Date(Date.now() + MSK); // время по Москве
  const hour = now.getUTCHours();
  const todayKey = now.toISOString().slice(0, 10);
  console.log(`REMINDER tick: час ${hour}, дата ${todayKey}`);

  const paid = await readPaid();
  const paidMap = {};
  paid.forEach(p => { paidMap[p.id] = p; });

  // --- ежедневные напоминания ---
  let blobs = [];
  try {
    ({ blobs } = await list({ prefix: "sub/" }));
  } catch (e) {
    console.log("REMINDER list error:", e.message);
  }
  console.log(`REMINDER записей в хранилище: ${blobs.length}`);

  for (const b of blobs) {
    try {
      const result = await get(b.pathname, { access: "private" });
      let text;
      const cands = [result && result.response, result && result.blob, result];
      for (const c of cands) {
        if (c && typeof c.text === "function") { text = await c.text(); break; }
      }
      if (text === undefined) {
        const u = (result && (result.downloadUrl || result.url)) || b.url;
        const r3 = await fetch(u, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
        text = await r3.text();
      }
      const s = JSON.parse(text);
      console.log(`REMINDER запись: ${b.pathname} -> час ${s.hour}, id=${s.id}, name=${s.name}`);
      const days = typeof s.days === "string" ? s.days : "1234567";
      let wd = now.getUTCDay(); if (wd === 0) wd = 7;
      if (days.indexOf(String(wd)) < 0) {
      console.log(`REMINDER: у ${s.name} сегодня тихий день (${wd}) — пропускаем`);
      continue;
      }
      const h = Number(s.hour);
      const rec = paidMap[s.id];

      // подписка истекла — не напоминаем
      if (rec && rec.until && rec.until < todayKey) {
        console.log(`REMINDER: у ${s.name} подписка истекла (${rec.until}) — пропускаем`);
        continue;
      }

      if (h <= hour && s.lastSent !== todayKey) {
        const part = hour < 11 ? "Доброе утро" : hour < 17 ? "Добрый день" : "Добрый вечер";
        const url = process.env.URL || "";
        await sendMsg(token, s.id, `${part}, ${s.name}! ✨ Пора за дневник самопрограммирования — там, где фокус, там и результат.`, url);
        console.log(`REMINDER отправка: id=${s.id}`);

        s.lastSent = todayKey;
        await put(b.pathname, JSON.stringify(s), { access: "private", allowOverwrite: true });
      }
    } catch (e) {
      console.log("REMINDER ошибка чтения/отправки:", b.pathname, e.message);
    }
  }

  // --- уведомления об истечении подписки ---
  const url = process.env.URL || "";
  let paidChanged = false;
  for (const p of paid) {
    if (!p.until) continue;
    const daysLeft = Math.round((new Date(p.until + "T00:00:00Z") - new Date(todayKey + "T00:00:00Z")) / 86400000);
    if (daysLeft < 0) continue; // уже истекла — доступ закрыт, напоминать не о чем

    let msg = null;
    if (daysLeft === 14 && !p.warned14) {
      msg = `${p.name}, 🔔 напоминаю: доступ к дневнику действует до ${p.until} (осталось 14 дней). Можно продлить на витрине дневника.`;
      p.warned14 = true; paidChanged = true;
    } else if (daysLeft === 3 && !p.warned3) {
      msg = `${p.name}, ⏳ осталось 3 дня — доступ к дневнику закончится ${p.until}. Продлить можно на витрине дневника.`;
      p.warned3 = true; paidChanged = true;
    } else if (daysLeft === 0 && !p.warned0) {
      msg = `${p.name}, 🌙 сегодня последний день доступа к дневнику. Чтобы практика не прервалась — продлить можно на витрине дневника.`;
      p.warned0 = true; paidChanged = true;
    }
    if (msg) {
      try { await sendMsg(token, p.id, msg, url); console.log(`PAID notify: id=${p.id}, дней=${daysLeft}`); }
      catch (e) { console.log("PAID notify error:", e.message); }
    }
  }
  if (paidChanged) {
    try { await put("paid.json", JSON.stringify(paid), { access: "private", allowOverwrite: true }); }
    catch (e) { console.log("PAID save error:", e.message); }
  }

  return res.status(200).end();
}
