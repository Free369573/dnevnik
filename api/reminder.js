import { list, get } from "@vercel/blob";

// Рассылает напоминания тем, чей час и минута совпали с текущим временем по Москве.
export default async function handler(req, res) {
  const token = process.env.BOT_TOKEN;
  if (!token) { console.log("REMINDER: нет BOT_TOKEN"); return res.status(200).end(); }

  const now = new Date(Date.now() + 3 * 60 * 60 * 1000); // время по Москве
  const hour = now.getUTCHours();
  const minute = now.getUTCMinutes();
  console.log(`REMINDER tick: ${hour}:${minute}`);

  let blobs = [];
  try {
    ({ blobs } = await list({ prefix: "sub/" }));
  } catch (e) {
    console.log("REMINDER list error:", e.message);
    return res.status(200).end();
  }
  console.log(`REMINDER записей в хранилище: ${blobs.length}`);

  for (const b of blobs) {
    try {
      // Читаем запись: пробуем все возможные форматы ответа библиотеки
      const result = await get(b.pathname, { access: "private" });
      let text;
      const cands = [result && result.response, result && result.blob, result];
      for (const c of cands) {
        if (c && typeof c.text === "function") { text = await c.text(); break; }
      }
      if (text === undefined) {
        // Последний вариант: прямая загрузка по ссылке с токеном хранилища
        const u = (result && (result.downloadUrl || result.url)) || b.url;
        const r3 = await fetch(u, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
        text = await r3.text();
      }
      const s = JSON.parse(text);
      console.log(`REMINDER запись: ${b.pathname} -> время ${s.hour}:${s.minute}, id=${s.id}, name=${s.name}`);

      const h = Number(s.hour);
      const m = Number(s.minute);

      if (h === hour && m === minute) {
        const part = hour < 11 ? "Доброе утро" : hour < 17 ? "Добрый день" : "Добрый вечер";
        const url = process.env.URL || "";
        const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: s.id,
            text: `${part}, ${s.name}! ✨ Пора за дневник самопрограммирования — там, где фокус, там и результат.`,
            reply_markup: url ? { inline_keyboard: [[{ text: "📖 Открыть дневник", web_app: { url } }]] } : undefined
          })
        });
        console.log(`REMINDER отправка: ${r.status} ${await r.text()}`);
      }
    } catch (e) {
      console.log("REMINDER ошибка чтения/отправки:", b.pathname, e.message);
    }
  }
  return res.status(200).end();
}
