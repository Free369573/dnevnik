import crypto from "crypto";
import { get } from "@vercel/blob";

function checkInitData(initData) {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    params.delete("hash");
    const dc = [...params.entries()].sort().map(p => p[0] + "=" + p[1]).join("\n");
    const sk = crypto.createHmac("sha256", "WebAppData").update(process.env.BOT_TOKEN).digest();
    return crypto.createHmac("sha256", sk).update(dc).digest("hex") === hash;
  } catch (e) { return false; }
}

async function readBlobText(pathname) {
  try {
    const r = await get(pathname, { access: "private" });
    let text;
    const cands = [r && r.response, r && r.blob, r];
    for (const c of cands) { if (c && typeof c.text === "function") { text = await c.text(); break; } }
    if (text === undefined) {
      const u = (r && (r.downloadUrl || r.url)) || "";
      if (u) {
        const r3 = await fetch(u, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
        text = await r3.text();
      }
    }
    return text || null;
  } catch (e) { return null; }
}

export default async function handler(req, res) {
  try {
    const initData = (req.body && req.body.initData) || "";
    if (!checkInitData(initData)) return res.status(200).json({ ok: false });
    let user = {};
    try { user = JSON.parse(new URLSearchParams(initData).get("user") || "{}"); } catch (e) {}
    if (!user.id) return res.status(200).json({ ok: false });

    const t = await readBlobText("paid.json");
    let paid = [];
    try { paid = t ? JSON.parse(t) : []; } catch (e) {}
    const rec = paid.find(p => p.id === user.id);
    if (rec && rec.until) return res.status(200).json({ ok: true, until: rec.until });
    return res.status(200).json({ ok: false });
  } catch (e) {
    return res.status(200).json({ ok: false });
  }
}
