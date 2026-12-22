import { list } from "@vercel/blob";

// Вызывается внешним планировщиком (cron-job.org) каждый час.
export default async function handler(req, res) {
  const token = process.env.BOT_TOKEN;
  if (!token) return res.status(200).end();

  const hour = new Date(Date.now() + 3 * 60 * 60 * 1000).getUTCHours(); // время по Москве

  let blobs = [];
  try { ({ blobs } = await list({ prefix: "sub/" })); } catch { return res.status(200).end(); }

  for (const b of blobs) {
    let s = null;
    try { s = JSON.parse(await (await fetch(b.url)).text()); } catch { continue; }
    if (!s || s.hour !== hour) continue;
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
