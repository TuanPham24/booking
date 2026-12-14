// Cộng tác viên (CTV) giới thiệu khách — mã giới thiệu, ghi nhận khách, hoa hồng.
//
// Quy tắc nghiệp vụ:
//  • Mỗi CTV có một mã giới thiệu (affiliate_code) và một tỷ lệ hoa hồng riêng
//    (commission_rate), mặc định lấy theo settings.affiliate_rate = 10%.
//  • Khách đăng ký / đăng nhập lần đầu qua link giới thiệu được gán referred_by = id CTV.
//    Gán MỘT LẦN và giữ lâu dài: đã có referred_by thì không đổi cho bất kỳ link nào khác.
//  • Mỗi booking của khách đó chốt sẵn affiliate_id + affiliate_rate + commission.
//    Hoa hồng được tính lại khi tiền booking thay đổi, nhưng tỷ lệ thì giữ nguyên.

import { str } from './http.js';

export const DEFAULT_RATE = 10;

// Bỏ các ký tự dễ nhầm (I, O, 0, 1) để mã đọc/nhập tay không sai.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeCode(value) {
  const code = str(value, 32).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length >= 4 && code.length <= 16 ? code : '';
}

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export function clampRate(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 10) / 10;
}

/** Tỷ lệ hoa hồng mặc định của app (admin chỉnh được, mặc định 10%). */
export async function defaultRate(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE id='affiliate_rate'").first();
  const rate = clampRate(row && row.value);
  return rate === null ? DEFAULT_RATE : rate;
}

export async function setDefaultRate(env, value) {
  const rate = clampRate(value);
  if (rate === null) return null;
  await env.DB.prepare(
    "INSERT INTO settings (id, value) VALUES ('affiliate_rate', ?) ON CONFLICT (id) DO UPDATE SET value=excluded.value"
  )
    .bind(String(rate))
    .run();
  return rate;
}

const AFF_COLS = 'id,name,email,affiliate_code,affiliate_active,commission_rate,referred_by,created_at';

export async function findByCode(env, rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  return env.DB.prepare(
    `SELECT ${AFF_COLS} FROM app_users WHERE affiliate_code=? AND affiliate_active=1`
  )
    .bind(code)
    .first();
}

/** Bật CTV cho một tài khoản (idempotent) — cấp mã nếu chưa có. */
export async function ensureCode(env, userId) {
  const row = await env.DB.prepare(`SELECT ${AFF_COLS} FROM app_users WHERE id=?`).bind(userId).first();
  if (!row) return null;
  if (Number(row.affiliate_active) === 1 && row.affiliate_code) return row;

  let code = normalizeCode(row.affiliate_code);
  if (!code) {
    for (let i = 0; i < 6 && !code; i++) {
      const candidate = randomCode();
      const clash = await env.DB.prepare('SELECT id FROM app_users WHERE affiliate_code=?').bind(candidate).first();
      if (!clash) code = candidate;
    }
    if (!code) throw new Error('Không tạo được mã giới thiệu, vui lòng thử lại');
  }
  const rate = Number(row.commission_rate) > 0 ? Number(row.commission_rate) : await defaultRate(env);
  await env.DB.prepare('UPDATE app_users SET affiliate_code=?, affiliate_active=1, commission_rate=? WHERE id=?')
    .bind(code, rate, userId)
    .run();
  return { ...row, affiliate_code: code, affiliate_active: 1, commission_rate: rate };
}

/**
 * Ghi nhận người giới thiệu cho khách — chỉ áp dụng khi khách CHƯA có người giới thiệu.
 * Trả về { affiliateId, code } nếu vừa ghi nhận, null nếu bỏ qua.
 */
export async function attachReferral(env, userId, rawCode) {
  const code = normalizeCode(rawCode);
  if (!code || !userId) return null;
  const affiliate = await findByCode(env, code);
  if (!affiliate || affiliate.id === userId) return null;
  const user = await env.DB.prepare('SELECT id, referred_by FROM app_users WHERE id=?').bind(userId).first();
  if (!user) return null;
  if (str(user.referred_by, 64)) return null; // đã ghi nhận lâu dài — không đổi người giới thiệu
  const res = await env.DB.prepare(
    `UPDATE app_users SET referred_by=?, referred_at=? WHERE id=? AND referred_by=''`
  )
    .bind(affiliate.id, Math.floor(Date.now() / 1000), userId)
    .run();
  if (!res.meta || !res.meta.changes) return null;
  return { affiliateId: affiliate.id, code: affiliate.affiliate_code };
}

/** Người giới thiệu của một khách (null nếu không có / CTV đã tắt). */
export async function affiliateOf(env, bookerId) {
  const id = str(bookerId, 64);
  if (!id) return null;
  const row = await env.DB.prepare(
    `SELECT a.id AS aff_id, a.name AS aff_name, a.commission_rate AS rate, a.affiliate_active AS active
       FROM app_users u JOIN app_users a ON a.id = u.referred_by
      WHERE u.id=?`
  )
    .bind(id)
    .first();
  if (!row || !row.aff_id || Number(row.active) !== 1) return null;
  return { id: row.aff_id, name: str(row.aff_name, 120), rate: Number(row.rate) || 0 };
}

/** Hoa hồng (làm tròn 1.000đ) của một booking. */
export function commissionOf(total, rate) {
  const t = Number(total) || 0;
  const r = Number(rate) || 0;
  if (!(t > 0) || !(r > 0)) return 0;
  return Math.round((t * r) / 100 / 1000) * 1000;
}

export { AFF_COLS };
