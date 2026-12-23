import { list, put } from "@vercel/blob";

export default async function handler(req, res) {
  const now = new Date(Date.now() + 3 * 60 * 60 * 1000); // Москва
  const todayKey = now.toISOString().slice(0, 10);

  let paid = [];
  try {
    const { blobs } = await list({ prefix: "paid.json" });
    if (blobs.length) {
      const r = await fetch(blobs[0].url, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
      paid = JSON.parse(await r.text());
    }
  } catch (e) { console.log("PAID read error:", e.message); }

  // Добавление / продление доступа — только с секретным токеном
  if (req.query.token === process.env.ADMIN_TOKEN && req.query.action === "add") {
    const id = Number(req.query.id);
    if (!id) { res.status(400).end("нужен id"); return; }
    const days = Number(req.query.days || 365);
    const name = req.query.name || "клиентка";
    const until = new Date(Date.now() + 3 * 60 * 60 * 1000 + days * 86400000).toISOString().slice(0, 10);
    paid = paid.filter(p => p.id !== id); // продление = замена записи
    paid.push({ id, name, until, warned14: false, warned3: false, warned0: false });
    try {
      await put("paid.json", JSON.stringify(paid), { access: "private", allowOverwrite: true });
      res.status(200).end(`Готово: ${name} (id ${id}) — доступ до ${until}`);
    } catch (e) { res.status(500).end("ошибка записи: " + e.message); }
    return;
  }

  // Дневнику отдаём только активные id — без имён и дат
  res.status(200).json(paid.filter(p => p.until >= todayKey).map(p => p.id));
}
