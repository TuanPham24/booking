import { json, bad, notFound, readBody, str, num, intIn } from '../lib/http.js';
import { uid, ensureWorkspace, vnToday } from '../lib/db.js';

const PRICE_MODES = ['day', 'flexible'];

function readStudio(body) {
  const priceDay = Math.max(0, num(body.price_day, 0));
  const mode = PRICE_MODES.includes(str(body.price_mode, 12)) ? str(body.price_mode, 12) : 'day';
  const priceSession = mode === 'flexible' ? Math.max(0, num(body.price_session, 0)) : 0;
  return {
    name: str(body.name, 120),
    kind: str(body.kind, 40) || 'Bối cảnh',
    description: str(body.description, 600),
    address: str(body.address, 200),
    price_day: priceDay,
    price_session: priceSession,
    session_hours: priceSession > 0 ? Math.max(1, num(body.session_hours, 4) || 4) : 0,
    price_mode: mode,
    capacity: intIn(body.capacity, 0, 10000, 0),
    area_sqm: Math.max(0, num(body.area_sqm, 0)),
    color: /^#[0-9a-fA-F]{6}$/.test(str(body.color, 7)) ? str(body.color, 7) : '#f2632c',
    image_url: str(body.image_url, 500),
    status: body.status === 'maintenance' ? 'maintenance' : 'active',
  };
}

export async function list(request, env) {
  await ensureWorkspace(env);
  const today = vnToday();
  const { results } = await env.DB.prepare(
    `SELECT s.*,
       (SELECT COUNT(*) FROM bookings b
          WHERE b.user_id = s.user_id AND b.studio_id = s.id
            AND b.booking_date >= ? AND b.status IN ('pending','confirmed','shooting')) AS upcoming
     FROM studios s WHERE s.user_id = ? ORDER BY s.sort_order ASC, s.created_at ASC`
  )
    .bind(today, uid(env))
    .all();
  return json({ studios: results || [] });
}

export async function create(request, env) {
  const body = await readBody(request);
  const s = readStudio(body);
  if (!s.name) return bad('Vui lòng nhập tên phim trường');
  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  const order = await env.DB.prepare('SELECT COALESCE(MAX(sort_order),0) AS m FROM studios WHERE user_id=?')
    .bind(uid(env))
    .first();
  await env.DB.prepare(
    `INSERT INTO studios (id,user_id,name,kind,description,address,price_per_hour,capacity,area_sqm,color,image_url,status,sort_order,created_at,
       price_day,price_session,session_hours,price_mode)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      id, uid(env), s.name, s.kind, s.description, s.address, Math.round(s.price_day / 8),
      s.capacity, s.area_sqm, s.color, s.image_url, s.status,
      Number(order && order.m ? order.m : 0) + 1, now,
      s.price_day, s.price_session, s.session_hours, s.price_mode
    )
    .run();
  return json({ id }, 201);
}

export async function update(request, env, id) {
  const body = await readBody(request);
  const existing = await env.DB.prepare('SELECT * FROM studios WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy phim trường');
  const s = readStudio({ ...existing, ...body });
  if (!s.name) return bad('Vui lòng nhập tên phim trường');
  await env.DB.prepare(
    `UPDATE studios SET name=?, kind=?, description=?, address=?, price_per_hour=?, capacity=?,
       area_sqm=?, color=?, image_url=?, status=?, price_day=?, price_session=?, session_hours=?, price_mode=?
     WHERE id=? AND user_id=?`
  )
    .bind(
      s.name, s.kind, s.description, s.address, Math.round(s.price_day / 8), s.capacity,
      s.area_sqm, s.color, s.image_url, s.status,
      s.price_day, s.price_session, s.session_hours, s.price_mode,
      id, uid(env)
    )
    .run();
  return json({ ok: true });
}

export async function remove(request, env, id) {
  const existing = await env.DB.prepare('SELECT id FROM studios WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy phim trường');
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE studio_id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  const n = Number(used && used.n ? used.n : 0);
  if (n > 0) {
    return bad(`Không thể xoá: phim trường đang có ${n} booking. Hãy chuyển sang "Tạm ngưng" thay vì xoá.`);
  }
  await env.DB.prepare('DELETE FROM studios WHERE id=? AND user_id=?').bind(id, uid(env)).run();
  return json({ ok: true });
}
