import { list, get } from "@vercel/blob";

// Вызывается внешним планировщиком (cron-job.org) каждую минуту.
// Рассылает напоминания тем, чей выбранный час и минута совпали с текущим временем по Москве.
export default async function handler(req, res) {
  const token = process.env.BOT_TOKEN;
  if (!token) return res.status(200).end();

  const now = new Date(Date.now() + 3 * 60 * 60 * 1000); // время по Москве
  const hour = now.getUTCHours();
  const minute = now.getUTCMinutes();

  let blobs = [];
  try { ({ blobs } = await list({ prefix: "sub/" })); } catch { return res.status(200).end(); }

  for (const b of blobs) {
    let s = null;
    try {
      const result = await get(b.pathname, { access: "private", useCache: false });
      const file = result.blob || result;
      s = JSON.parse(await file.text());
    } catch { continue; }
    if (!s || s.hour !== hour || (s.minute ?? 0) !== minute) continue;
    const part = hour < 11 ? "Доброе утро" : hour < 17 ? "Добрый день" : "Добрый вечер";
    const url = process.env.URL || "";
    try {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: s.id,
          text: `${part}, ${s.name}! ✨ Пора за дневник самопрограммирования — там, где фокус, там и результат.`,
          reply_markup: url ? { inline_keyboard: [[{ text: "📖 Открыть дневник", web_app: { url } }]] } : undefined
        })
      });
    } catch {}
  }
  return res.status(200).end();
}
