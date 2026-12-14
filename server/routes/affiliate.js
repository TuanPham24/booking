// API cho cộng tác viên (CTV) giới thiệu khách.
import { json, bad, notFound, readBody, str } from '../lib/http.js';
import { guard } from '../lib/auth.js';
import { uid, ensureWorkspace } from '../lib/db.js';
import {
  AFF_COLS, ensureCode, findByCode, defaultRate, setDefaultRate, clampRate, normalizeCode,
} from '../lib/affiliate.js';

function maskName(name) {
  const clean = str(name, 120);
  if (!clean) return 'CTV V-HUB';
  const parts = clean.split(/\s+/);
  return (parts[0] || 'CTV') + ' ***';
}

function publicAffiliate(row, fallbackRate) {
  const rate = Number(row && row.commission_rate);
  const active = Number(row && row.affiliate_active) === 1 && !!(row && row.affiliate_code);
  return {
    active: active ? 1 : 0,
    code: active ? String(row.affiliate_code) : '',
    rate: Number.isFinite(rate) && rate > 0 ? rate : fallbackRate,
  };
}

/* ---------------- công khai: kiểm tra mã giới thiệu ---------------- */

export async function publicRef(request, env, code) {
  await ensureWorkspace(env);
  if (!normalizeCode(code)) return notFound('Mã giới thiệu không hợp lệ');
  const row = await findByCode(env, code);
  if (!row) return notFound('Mã giới thiệu không tồn tại');
  const rate = Number(row.commission_rate) > 0 ? Number(row.commission_rate) : await defaultRate(env);
  return json({ ok: true, code: row.affiliate_code, name: maskName(row.name), rate });
}

/* ---------------- CTV: hồ sơ của chính mình ---------------- */

export async function me(request, env) {
  await ensureWorkspace(env);
  const g = await guard(env, request);
  if (g.res) return g.res;

  const db = env.DB;
  const rate = await defaultRate(env);
  const row = await db.prepare(`SELECT ${AFF_COLS} FROM app_users WHERE id=?`).bind(g.user.id).first();
  const affiliate = publicAffiliate(row, rate);
  if (!affiliate.active) {
    return json({
      affiliate,
      defaultRate: rate,
      stats: { referrals: 0, bookings: 0, commission_pending: 0, commission_approved: 0, commission_total: 0 },
      referrals: [],
      bookings: [],
    });
  }

  const [statsRes, bookingsRes, referralsRes] = await db.batch([
    db.prepare(
      `SELECT (SELECT COUNT(*) FROM app_users r WHERE r.referred_by=?) AS referrals,
              COUNT(*) AS bookings,
              COALESCE(SUM(CASE WHEN b.status='pending' THEN b.commission END),0) AS commission_pending,
              COALESCE(SUM(CASE WHEN b.status IN ('confirmed','shooting','done') THEN b.commission END),0) AS commission_approved,
              COALESCE(SUM(b.commission),0) AS commission_total
         FROM bookings b
        WHERE b.affiliate_id=? AND b.user_id=? AND b.status<>'cancelled'`
    ).bind(g.user.id, g.user.id, uid(env)),
    db.prepare(
      `SELECT b.id, b.booking_date, b.start_min, b.end_min, b.status, b.total_price, b.commission,
              b.affiliate_rate, b.contact_name, b.contact_email, b.package_name, b.price_basis,
              s.name AS studio_name
         FROM bookings b LEFT JOIN studios s ON s.id = b.studio_id
        WHERE b.affiliate_id=? AND b.user_id=?
        ORDER BY b.created_at DESC LIMIT 40`
    ).bind(g.user.id, uid(env)),
    db.prepare(
      `SELECT u.id, u.name, u.email, u.created_at, u.referred_at,
              (SELECT COUNT(*) FROM bookings b WHERE b.booker_id = u.id) AS bookings
         FROM app_users u WHERE u.referred_by=?
        ORDER BY u.created_at DESC LIMIT 30`
    ).bind(g.user.id),
  ]);

  const s = (statsRes.results && statsRes.results[0]) || {};
  return json({
    affiliate,
    defaultRate: rate,
    stats: {
      referrals: Number(s.referrals || 0),
      bookings: Number(s.bookings || 0),
      commission_pending: Number(s.commission_pending || 0),
      commission_approved: Number(s.commission_approved || 0),
      commission_total: Number(s.commission_total || 0),
    },
    referrals: referralsRes.results || [],
    bookings: bookingsRes.results || [],
  });
}

/** Đăng ký làm CTV — mọi tài khoản đã đăng nhập đều có thể tham gia. */
export async function join(request, env) {
  await ensureWorkspace(env);
  const g = await guard(env, request);
  if (g.res) return g.res;

  const row = await ensureCode(env, g.user.id);
  if (!row) return notFound('Không tìm thấy tài khoản');
  const rate = await defaultRate(env);
  return json({ ok: true, affiliate: publicAffiliate(row, rate) }, 201);
}

/* ---------------- quản trị: danh sách CTV & tỷ lệ ---------------- */

export async function listAll(request, env) {
  await ensureWorkspace(env);
  const g = await guard(env, request, 'stats.view');
  if (g.res) return g.res;

  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.affiliate_code, u.affiliate_active AS active,
            u.commission_rate AS rate, u.created_at,
            (SELECT COUNT(*) FROM app_users r WHERE r.referred_by = u.id) AS referrals,
            (SELECT COUNT(*) FROM bookings b WHERE b.affiliate_id = u.id AND b.status <> 'cancelled') AS bookings,
            (SELECT COALESCE(SUM(b.commission),0) FROM bookings b
              WHERE b.affiliate_id = u.id AND b.status IN ('confirmed','shooting','done')) AS approved,
            (SELECT COALESCE(SUM(b.commission),0) FROM bookings b
              WHERE b.affiliate_id = u.id AND b.status = 'pending') AS pending
       FROM app_users u
      WHERE u.affiliate_active = 1 AND u.affiliate_code <> ''
      ORDER BY approved DESC, referrals DESC, u.created_at ASC
      LIMIT 200`
  ).all();

  const rate = await defaultRate(env);
  return json({
    affiliates: (results || []).map((r) => ({
      id: r.id,
      name: r.name || '',
      email: r.email || '',
      code: r.affiliate_code || '',
      rate: Number(r.rate) || 0,
      referrals: Number(r.referrals || 0),
      bookings: Number(r.bookings || 0),
      approved: Number(r.approved || 0),
      pending: Number(r.pending || 0),
    })),
    defaultRate: rate,
  });
}

/** Admin chỉnh tỷ lệ hoa hồng của một CTV (hoặc bật/tắt). */
export async function updateOne(request, env, id) {
  const g = await guard(env, request, 'users.manage');
  if (g.res) return g.res;
  const body = await readBody(request);
  const row = await env.DB.prepare('SELECT id, affiliate_code, commission_rate FROM app_users WHERE id=?').bind(id).first();
  if (!row) return notFound('Không tìm thấy tài khoản');

  const sets = [];
  const params = [];
  if (body.rate !== undefined) {
    const rate = clampRate(body.rate);
    if (rate === null) return bad('Tỷ lệ hoa hồng phải từ 0 đến 100');
    sets.push('commission_rate=?');
    params.push(rate);
  }
  if (body.active !== undefined) {
    sets.push('affiliate_active=?');
    params.push(Number(body.active) ? 1 : 0);
  }
  if (!sets.length) return bad('Không có thay đổi nào');

  await env.DB.prepare(`UPDATE app_users SET ${sets.join(', ')} WHERE id=?`).bind(...params, id).run();
  return json({ ok: true });
}

/** Admin đổi tỷ lệ mặc định toàn app (áp dụng cho CTV mới / CTV chưa có tỷ lệ riêng). */
export async function updateDefaultRate(request, env) {
  const g = await guard(env, request, 'users.manage');
  if (g.res) return g.res;
  const body = await readBody(request);
  const rate = await setDefaultRate(env, body.rate);
  if (rate === null) return bad('Tỷ lệ hoa hồng phải từ 0 đến 100');
  return json({ ok: true, defaultRate: rate });
}
