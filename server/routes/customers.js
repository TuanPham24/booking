import { json, bad, notFound, readBody, str } from '../lib/http.js';
import { uid } from '../lib/db.js';

function readCustomer(body) {
  return {
    name: str(body.name, 120),
    phone: str(body.phone, 40),
    email: str(body.email, 120),
    company: str(body.company, 160),
    notes: str(body.notes, 600),
  };
}

const LIST_SQL = `
  SELECT c.*,
    COUNT(b.id) AS bookings,
    COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN b.total_price END), 0) AS spend,
    MAX(CASE WHEN b.status <> 'cancelled' THEN b.booking_date END) AS last_date
  FROM customers c
  LEFT JOIN bookings b ON b.customer_id = c.id AND b.user_id = c.user_id
  WHERE c.user_id = ?`;

export async function list(request, env, url) {
  const q = str(url.searchParams.get('q'), 80);
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(url.searchParams.get('pageSize') || '50', 10) || 50));
  const params = [uid(env)];
  let where = '';
  if (q) {
    where = ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.company LIKE ?)';
    const like = '%' + q + '%';
    params.push(like, like, like, like);
  }
  const sql = LIST_SQL + where + ' GROUP BY c.id ORDER BY c.name COLLATE NOCASE ASC LIMIT ? OFFSET ?';
  const rows = await env.DB.prepare(sql)
    .bind(...params, pageSize, (page - 1) * pageSize)
    .all();
  const total = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM customers c WHERE c.user_id = ?' + (q ? ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ? OR c.company LIKE ?)' : '')
  )
    .bind(...params)
    .first();
  const totalN = Number(total && total.n ? total.n : 0);
  return json({
    customers: rows.results || [],
    page,
    pageSize,
    total: totalN,
    hasMore: page * pageSize < totalN,
  });
}

export async function create(request, env) {
  const body = await readBody(request);
  const c = readCustomer(body);
  if (!c.name) return bad('Vui lòng nhập tên khách hàng');
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO customers (id,user_id,name,phone,email,company,notes,created_at) VALUES (?,?,?,?,?,?,?,?)'
  )
    .bind(id, uid(env), c.name, c.phone, c.email, c.company, c.notes, Math.floor(Date.now() / 1000))
    .run();
  return json({ id }, 201);
}

export async function update(request, env, id) {
  const body = await readBody(request);
  const existing = await env.DB.prepare('SELECT * FROM customers WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy khách hàng');
  const c = readCustomer({ ...existing, ...body });
  if (!c.name) return bad('Vui lòng nhập tên khách hàng');
  await env.DB.prepare('UPDATE customers SET name=?, phone=?, email=?, company=?, notes=? WHERE id=? AND user_id=?')
    .bind(c.name, c.phone, c.email, c.company, c.notes, id, uid(env))
    .run();
  return json({ ok: true });
}

export async function remove(request, env, id) {
  const existing = await env.DB.prepare('SELECT id FROM customers WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy khách hàng');
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE customer_id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  const n = Number(used && used.n ? used.n : 0);
  if (n > 0) return bad(`Khách hàng đang có ${n} booking. Hãy xoá hoặc chuyển các booking đó trước.`);
  await env.DB.prepare('DELETE FROM customers WHERE id=? AND user_id=?').bind(id, uid(env)).run();
  return json({ ok: true });
}

export { readCustomer };
