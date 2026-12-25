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

async function sbUpsert(table, rows) {
  const r = await fetch(`${SB_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates" }),
    body: JSON.stringify(rows)
  });
  if (!r.ok) {
    const t = await r.text();
    console.log(`SB upsert ${table} ошибка ${r.status}: ${t}`);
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

  const paid = await sbGet("paid");
  const paidMap = {};
  paid.forEach(p => { paidMap[p.id] = p; });

  const subs = await sbGet("subs");
  console.log(`REMINDER подписок: ${subs.length}`);

  const url = process.env.URL || "";
  const changedSubs = [];

  for (const s of subs) {
    try {
      const days = typeof s.days === "string" ? s.days : "1234567";
      let wd = now.getUTCDay(); if (wd === 0) wd = 7;
      if (days.indexOf(String(wd)) < 0) continue;

      const h = Number(s.hour);
      const rec = paidMap[s.id];
      if (rec && rec.until && rec.until < todayKey) continue;

      if (h <= hour && s.last_sent !== todayKey) {
        const part = hour < 11 ? "Доброе утро" : hour < 17 ? "Добрый день" : "Добрый вечер";
        await sendMsg(token, s.id, `${part}, ${s.name}! ✨ Пора за дневник самопрограммирования — там, где фокус, там и результат.`, url);
        console.log(`REMINDER отправка: id=${s.id}`);
        s.last_sent = todayKey;
        changedSubs.push(s);
      }
    } catch (e) {
      console.log("REMINDER ошибка подписки:", s.id, e.message);
    }
  }

  if (changedSubs.length) {
    try { await sbUpsert("subs", changedSubs); }
    catch (e) { console.log("SUBS save error:", e.message); }
  }

  // --- уведомления об истечении подписки ---
  const changedPaid = [];
  for (const p of paid) {
    if (!p.until) continue;
    const daysLeft = Math.round((new Date(p.until + "T00:00:00Z") - new Date(todayKey + "T00:00:00Z")) / 86400000);
    if (daysLeft < 0) continue;

    let msg = null;
    if (daysLeft === 14 && !p.warned14) {
      msg = `${p.name}, 🔔 напоминаю: доступ к дневнику действует до ${p.until} (осталось 14 дней). Можно продлить на витрине дневника.`;
      p.warned14 = true; changedPaid.push(p);
    } else if (daysLeft === 3 && !p.warned3) {
      msg = `${p.name}, ⏳ осталось 3 дня — доступ к дневнику закончится ${p.until}. Продлить можно на витрине дневника.`;
      p.warned3 = true; changedPaid.push(p);
    } else if (daysLeft === 0 && !p.warned0) {
      msg = `${p.name}, 🌙 сегодня последний день доступа к дневнику. Чтобы практика не прервалась — продлить можно на витрине дневника.`;
      p.warned0 = true; changedPaid.push(p);
    }
    if (msg) {
      try { await sendMsg(token, p.id, msg, url); console.log(`PAID notify: id=${p.id}, дней=${daysLeft}`); }
      catch (e) { console.log("PAID notify error:", e.message); }
    }
  }
  if (changedPaid.length) {
    try { await sbUpsert("paid", changedPaid); }
    catch (e) { console.log("PAID save error:", e.message); }
  }

  return res.status(200).end();
}
