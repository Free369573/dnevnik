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
        const photo = process.env.START_PHOTO || "";
        const ezUrl = url ? url.replace(/\/+$/, "") + "/ezhednevnik.html" : "";

        const caption = `Привет, ${name}! 💛

Здесь тебя ждут два пространства:
✨ Мой дневник — самопрограммирование: цели, практика, фокус.
🗓 Ежедневник — планировщик на 12 месяцев: календарь, задачи, заметки.

Выбирай нужное на кнопках ниже — и начнём прямо сейчас. ✦`;

        // Кнопки-приложения: дневник и ежедневник, каждая на своей строке.
        const keyboardRows = [];
        if (url) keyboardRows.push([{ text: "📖 Мой дневник", web_app: { url: url } }]);
        if (ezUrl) keyboardRows.push([{ text: "🗓 Ежедневник", web_app: { url: ezUrl } }]);
        const reply_markup = keyboardRows.length ? { inline_keyboard: keyboardRows } : undefined;

        // С фото: красивая встреча картинкой. Без фото — обычный текст (запасной путь).
        const apiUrl = photo
          ? `https://api.telegram.org/bot${token}/sendPhoto`
          : `https://api.telegram.org/bot${token}/sendMessage`;

        const payload = photo
          ? { chat_id: chatId, photo: photo, caption: caption, reply_markup: reply_markup }
          : { chat_id: chatId, text: caption, reply_markup: reply_markup };

        await fetch(apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
      }
    }
  } catch (e) {
    console.log("TELEGRAM error:", e.message);
  }
  return res.status(200).end();
}
