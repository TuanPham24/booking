// Các endpoint công khai cho khách truy cập website (không cần đăng nhập).
import { json, notFound } from '../lib/http.js';
import { uid, ensureWorkspace, vnToday, addDaysISO } from '../lib/db.js';
import { PACKAGE_COLS, KINDS } from './packages.js';

const STUDIO_PUBLIC_COLS =
  'id,name,kind,description,address,capacity,area_sqm,color,image_url,status,sort_order,' +
  'price_day,price_session,session_hours,price_mode';

/** Trang chủ: danh mục phim trường + bảng giá dịch vụ. */
export async function listStudios(request, env) {
  await ensureWorkspace(env);
  const today = vnToday();
  const horizon = addDaysISO(today, 60);
  const db = env.DB;
  const [studioRows, pkgRows, busyRows] = await db.batch([
    db.prepare(
      `SELECT ${STUDIO_PUBLIC_COLS} FROM studios WHERE user_id=? AND status='active'
        ORDER BY sort_order ASC, created_at ASC LIMIT 60`
    ).bind(uid(env)),
    db.prepare(`SELECT ${PACKAGE_COLS} FROM packages WHERE active=1 ORDER BY sort_order ASC, created_at ASC LIMIT 100`),
    db.prepare(
      `SELECT studio_id, COUNT(*) AS n FROM bookings
        WHERE user_id=? AND status<>'cancelled' AND booking_date BETWEEN ? AND ?
        GROUP BY studio_id`
    ).bind(uid(env), today, horizon),
  ]);

  const busy = new Map((busyRows.results || []).map((r) => [r.studio_id, Number(r.n) || 0]));
  return json({
    studios: (studioRows.results || []).map((s) => ({ ...s, booked_slots: busy.get(s.id) || 0 })),
    packages: pkgRows.results || [],
    kinds: KINDS,
    today,
  });
}

/** Chi tiết phim trường: thông tin, gói dịch vụ, lịch đã có khách đặt. */
export async function studioDetail(request, env, id) {
  await ensureWorkspace(env);
  const studio = await env.DB.prepare(`SELECT ${STUDIO_PUBLIC_COLS} FROM studios WHERE id=? AND user_id=?`)
    .bind(id, uid(env))
    .first();
  if (!studio) return notFound('Không tìm thấy phim trường');

  const today = vnToday();
  const horizon = addDaysISO(today, 60);
  const [pkgRows, bookingRows] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ${PACKAGE_COLS} FROM packages WHERE active=1 ORDER BY sort_order ASC, created_at ASC LIMIT 100`
    ),
    env.DB.prepare(
      `SELECT booking_date, start_min, end_min, status FROM bookings
        WHERE user_id=? AND studio_id=? AND status<>'cancelled' AND booking_date BETWEEN ? AND ?
        ORDER BY booking_date ASC, start_min ASC LIMIT 300`
    ).bind(uid(env), id, today, horizon),
  ]);

  return json({
    studio,
    packages: pkgRows.results || [],
    bookings: bookingRows.results || [],
    kinds: KINDS,
    today,
    horizon,
  });
}
