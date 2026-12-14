import { json, bad, notFound, readBody, str, num } from '../lib/http.js';
import { guard } from '../lib/auth.js';

export const KINDS = {
  tv: 'Quay phim truyền hình',
  cinema: 'Quay phim điện ảnh',
  studio: 'Studio / Gameshow / Livestream',
};

export const PACKAGE_COLS =
  'id,kind,name,provider,price_day,price_session,night_from_min,night_fee_per_hour,session_hours,description,active,sort_order,created_at';

function readPackage(body, existing) {
  const kind = KINDS[str(body.kind, 20)] ? str(body.kind, 20) : 'tv';
  const priceDay = Math.max(0, num(body.price_day, existing ? existing.price_day : 0));
  const priceSession = Math.max(0, num(body.price_session, existing ? existing.price_session : 0));
  const nightFrom = Math.round(Math.min(1440, Math.max(0, num(body.night_from_min, existing ? existing.night_from_min : 1320))));
  return {
    kind,
    name: str(body.name, 160) || (existing ? existing.name : ''),
    provider: str(body.provider, 120) || 'V-HUB',
    price_day: Math.round(priceDay / 1000) * 1000,
    price_session: Math.round(priceSession / 1000) * 1000,
    night_from_min: nightFrom,
    night_fee_per_hour: Math.max(0, Math.round(num(body.night_fee_per_hour, existing ? existing.night_fee_per_hour : 0) / 1000) * 1000),
    session_hours: Math.max(1, Math.min(24, num(body.session_hours, existing ? existing.session_hours : 4))),
    description: str(body.description, 500) || (existing ? existing.description : ''),
    active: body.active === undefined ? (existing ? existing.active : 1) : body.active ? 1 : 0,
  };
}

export async function list(request, env) {
  const g = await guard(env, request, 'studios.view');
  if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    `SELECT ${PACKAGE_COLS} FROM packages ORDER BY sort_order ASC, created_at ASC LIMIT 200`
  ).all();
  return json({ packages: results || [], kinds: KINDS });
}

export async function create(request, env) {
  const g = await guard(env, request, 'studios.manage');
  if (g.res) return g.res;
  const body = await readBody(request);
  const p = readPackage(body);
  if (!p.name) return bad('Vui lòng nhập tên gói dịch vụ');
  if (!p.price_day && !p.price_session) return bad('Cần ít nhất một mức giá (theo ngày hoặc theo buổi)');
  const order = await env.DB.prepare('SELECT COALESCE(MAX(sort_order),0) AS m FROM packages').first();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO packages (id,kind,name,provider,price_day,price_session,night_from_min,night_fee_per_hour,session_hours,description,active,sort_order,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      id, p.kind, p.name, p.provider, p.price_day, p.price_session, p.night_from_min,
      p.night_fee_per_hour, p.session_hours, p.description, p.active,
      Number(order && order.m ? order.m : 0) + 1, Math.floor(Date.now() / 1000)
    )
    .run();
  return json({ id }, 201);
}

export async function update(request, env, id) {
  const g = await guard(env, request, 'studios.manage');
  if (g.res) return g.res;
  const existing = await env.DB.prepare('SELECT * FROM packages WHERE id=?').bind(id).first();
  if (!existing) return notFound('Không tìm thấy gói dịch vụ');
  const p = readPackage(await readBody(request), existing);
  if (!p.name) return bad('Vui lòng nhập tên gói dịch vụ');
  await env.DB.prepare(
    `UPDATE packages SET kind=?, name=?, provider=?, price_day=?, price_session=?, night_from_min=?,
       night_fee_per_hour=?, session_hours=?, description=?, active=? WHERE id=?`
  )
    .bind(
      p.kind, p.name, p.provider, p.price_day, p.price_session, p.night_from_min,
      p.night_fee_per_hour, p.session_hours, p.description, p.active, id
    )
    .run();
  return json({ ok: true });
}

export async function remove(request, env, id) {
  const g = await guard(env, request, 'studios.manage');
  if (g.res) return g.res;
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE package_id=?').bind(id).first();
  const n = Number(used && used.n ? used.n : 0);
  if (n > 0) return bad(`Gói này đang được ${n} booking sử dụng. Hãy chuyển sang "Ngừng bán" thay vì xoá.`);
  const res = await env.DB.prepare('DELETE FROM packages WHERE id=?').bind(id).run();
  if (!res.meta || !res.meta.changes) return notFound('Không tìm thấy gói dịch vụ');
  return json({ ok: true });
}
