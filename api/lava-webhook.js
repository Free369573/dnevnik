const CHAT_ID = '8944883118';
const BOT_TOKEN = '9241008866:AAGg5Ib9vrfbC3ZQ-C-qvkWQJhnoIXpK73E';
const SECRET = 'lava-dnevnik-2026';

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'POST only' });
  }
  try {
    const key = req.headers['x-api-key'] || '';
    if (key !== SECRET) {
      return res.status(401).json({ ok: false, error: 'bad key' });
    }
    const body = typeof req.body === 'object' ? req.body : JSON.parse(req.body || '{}');
    const type = body.type || body.event || 'unknown';
    const data = body.data || body.payload || {};
    const buyer = data.buyer_email || data.email || '—';
    const amount = data.amount || '—';
    const product = data.product_title || data.title || '—';
    const text = '💰 Событие Lava: ' + type + '\nТовар: ' + product +
      '\nСумма: ' + amount + '\nПокупатель: ' + buyer;
    await fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CHAT_ID, text: text })
    });
  } catch (e) {
    // даже при ошибке отвечаем 200 — чтобы Lava не считала доставку сломанной
  }
  return res.status(200).json({ ok: true });
};
