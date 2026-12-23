// Отвечает на /start и другие сообщения — приветствует новых пользователей
export default async function handler(req, res) {
  const token = process.env.BOT_TOKEN;
  if (!token) return res.status(200).end();

  try {
    const update = req.body || {};
    const msg = update.message;

    if (msg && msg.text && msg.chat) {
      const chatId = msg.chat.id;
      const name = msg.chat.first_name || "дорогая";

      if (/^\/start/.test(msg.text)) {
        const url = process.env.URL || "";
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `Привет, ${name}! 💛\n\nЭто твой дневник самопрограммирования — пространство, где фокус становится результатом.\n\nВнутри тебя ждут:\n✨ годовые и месячные цели,\n🌿 ежедневная практика,\n🔔 напоминания в удобный час.\n\nНажми «Открыть дневник» — и начнём прямо сейчас.`,
            reply_markup: url ? { inline_keyboard: [[{ text: "📖 Мой дневник", web_app: { url } }]] } : undefined
          })
        });
      }
    }
  } catch (e) {
    console.log("TELEGRAM error:", e.message);
  }
  return res.status(200).end();
}
