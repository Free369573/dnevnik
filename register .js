// api/register.js — сохраняет настройку напоминания и приветствует один раз
const BOT_TOKEN = process.env.BOT_TOKEN || '';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_KEY || '';

const GREETING = 'Привет, {NAME}! \u{1F49B} Напоминания о дневнике настраиваются в самом дневнике \u2014 выбери время, и я буду приходить.';

async function getRow(id) {
  const url = SUPABASE_URL + '/rest/v1/subs?id=eq.' + id + '&select=id,name,hour,minute,days,last_sent';
  const r = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY } });
  if (!r.ok) return null;
  const arr = await r.json();
  return Array.isArray(arr) && arr.length ? arr[0] : null;
}

async function saveRow(id, name, hour, minute, days) {
  const url = SUPABASE_URL + '/rest/v1/subs';
  const payload = { id: id, name: name, hour: hour, minute: minute, days: days };
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates'
    },
    body: JSON.stringify(payload)
  });
  return r.ok;
}

async function sendGreeting(chatId, name) {
  const text = GREETING.replace('{NAME}', name || 'друг');
  await fetch('https://api.telegram.org/bot' + BOT_TOKEN + '/sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: text })
  });
}

module.exports = async function(req, res) {
  try {
    const b = req.body || {};
    const id = Number(b.id);
    if (!id || !SUPABASE_URL || !SUPABASE_KEY || !BOT_TOKEN) {
      res.status(400).json({ ok: false, error: 'bad request' });
      return;
    }
    const existing = await getRow(id);
    const hour = Number(b.hour);
    const minute = Number(b.minute);
    const days = (b.days ? String(b.days) : (existing && existing.days) || '1234567');
    const saved = await saveRow(
      id,
      b.name || (existing && existing.name) || '',
      isNaN(hour) ? (existing ? existing.hour : null) : hour,
      isNaN(minute) ? (existing ? existing.minute : null) : minute,
      days
    );
    // приветствие — только когда время напоминания ещё не сохранено
    if (saved && !(existing && existing.hour !== null && existing.hour !== undefined)) {
      await sendGreeting(id, b.name || (existing && existing.name) || '');
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
};
