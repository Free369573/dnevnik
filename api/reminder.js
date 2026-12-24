import { get, list, put } from "@vercel/blob";

const MSK = 3 * 60 * 60 * 1000;

function authHeaders() {
  return { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` };
}

async function fetchText(ref) {
  let text;
  const cands = [ref && ref.response, ref && ref.blob, ref];
  for (const c of cands) {
    if (c && typeof c.text === "function") { text = await c.text(); break; }
  }
  if (text === undefined) {
    const u = ref && (ref.downloadUrl || ref.url);
    const r = await fetch(u, { headers: authHeaders() });
    text = await r.text();
  }
  return text;
}

async function readPaid() {
  try {
    const r = await get("paid.json", { access: "private" });
    const j = JSON.parse(await fetchText(r));
    return Array.isArray(j) ? j : [];
  } catch (e) { console.log("PAID read error:", e.message); return []; }
}

async function readSubs() {
  try {
    const r = await get("subs.json", { access: "private" });
    const j = JSON.parse(await fetchText(r));
    return Array.isArray(j && j.subs) ? j.subs : [];
  } catch (e) {
    // subs.json ещё нет — один раз собираем из старых записей sub/
    console.log("SUBS: subs.json нет — миграция из sub/");
    try {
      const { blobs } = await list({ prefix: "sub/" });
      const subs = [];
      for (const b of blobs) {
        try {
          const r2 = await fetch(b.url, { headers: authHeaders() });
          subs.push(JSON.parse(await r2.text()));
        } catch (e3) { console.log("SUBS миграция skip:", b.pathname, e3.message); }
      }
      if (subs.length) {
        try {
          await put("subs.json", JSON.stringify({ subs }), { access: "private", allowOverwrite: true });
          console.log(`SUBS: мигрировано ${subs.length} подписок`);
        } catch (e4) {}
      }
      return subs;
    } catch (e2) { console.log("SUBS migrate error:", e2.message); return []; }
  }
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

  const subs = await readSubs();
  console.log(`REMINDER подписок: ${subs.length}`);

  const url = process.env.URL || "";
  let subsChanged = false;

  for (const s of subs) {
    try {
      const days = typeof s.days === "string" ? s.days : "1234567";
      let wd = now.getUTCDay(); if (wd === 0) wd = 7;
      if (days.indexOf(String(wd)) < 0) continue;

      const h = Number(s.hour);
      const rec = paidMap[s.id];
      if (rec && rec.until && rec.until < todayKey) continue;

      if (h <= hour && s.lastSent !== todayKey) {
        const part = hour < 11 ? "Доброе утро" : hour < 17 ? "Добрый день" : "Добрый вечер";
        await sendMsg(token, s.id, `${part}, ${s.name}! ✨ Пора за дневник самопрограммирования — там, где фокус, там и результат.`, url);
        console.log(`REMINDER отправка: id=${s.id}`);
        s.lastSent = todayKey;
        subsChanged = true;
      }
    } catch (e) {
      console.log("REMINDER ошибка подписки:", s.id, e.message);
    }
  }

  if (subsChanged) {
    try { await put("subs.json", JSON.stringify({ subs }), { access: "private", allowOverwrite: true }); }
    catch (e) { console.log("SUBS save error:", e.message); }
  }

  // --- уведомления об истечении подписки ---
  let paidChanged = false;
  for (const p of paid) {
    if (!p.until) continue;
    const daysLeft = Math.round((new Date(p.until + "T00:00:00Z") - new Date(todayKey + "T00:00:00Z")) / 86400000);
    if (daysLeft < 0) continue;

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
