const SB = {
  url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_KEY,
  h(extra = {}) { return { apikey: this.key, Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json', ...extra }; }
};

export async function sbGet(table) {
  const r = await fetch(`${SB.url}/rest/v1/${table}?select=*`, { headers: SB.h() });
  return r.json();
}
export async function sbUpsert(table, rows) {
  await fetch(`${SB.url}/rest/v1/${table}`, {
    method: 'POST',
    headers: SB.h({ 'Prefer': 'resolution=merge-duplicates' }),
    body: JSON.stringify(rows)
  });
}
export async function sbPatch(table, id, fields) {
  await fetch(`${SB.url}/rest/v1/${table}?id=eq.${id}`, {
    method: 'PATCH', headers: SB.h(), body: JSON.stringify(fields)
  });
}
