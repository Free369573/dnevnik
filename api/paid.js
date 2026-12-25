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
  await fetch(`${SB_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: sbHeaders({ Prefer: "resolution=merge-duplicates" }),
    body: JSON.stringify(rows)
  });
}

export default async function handler(req, res) {
  const now = new Date(Date.now() + 3 * 60 * 60 * 1000); // Москва
  const todayKey = now.toISOString().slice(0, 10);

  // Добавление / продление доступа — только с секретным токеном
  if (req.query.token === process.env.ADMIN_TOKEN && req.query.action === "add") {
    const id = Number(req.query.id);
    if (!id) { res.status(400).end("нужен id"); return; }
    const days = Number(req.query.days || 365);
    const name = req.query.name || "клиентка";
    const until = new Date(Date.now() + 3 * 60 * 60 * 1000 + days * 86400000).toISOString().slice(0, 10);
    try {
      // upsert сам заменяет старую запись того же id — продление = замена
      await sbUpsert("paid", [{ id, name, until, warned14: false, warned3: false, warned0: false }]);
      res.status(200).end(`Готово: ${name} (id ${id}) — доступ до ${until}`);
    } catch (e) { res.status(500).end("ошибка записи: " + e.message); }
    return;
  }

  // Дневнику отдаём только активные id — без имён и дат
  const paid = await sbGet("paid");
  res.status(200).json(paid.filter(p => p.until >= todayKey).map(p => p.id));
}
