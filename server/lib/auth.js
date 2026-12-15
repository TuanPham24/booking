// Xác thực + phân quyền của V-HUB (tài khoản riêng của app, không phụ thuộc Nexrall).
// Mật khẩu: PBKDF2-SHA256. Phiên: mã ngẫu nhiên 256 bit trong cookie HttpOnly dùng chung cho
// *.v-hub.vn; máy chủ lưu bảng app_sessions (chỉ lưu SHA-256 của mã) nên thu hồi được từng phiên.

const ITER = 100000;
const enc = new TextEncoder();

export const ROLES = {
  admin: { label: 'Quản trị viên', tone: 'red', rank: 5 },
  director: { label: 'Giám đốc vận hành', tone: 'purple', rank: 4 },
  manager: { label: 'Quản lý - giám sát', tone: 'blue', rank: 3 },
  staff: { label: 'Nhân viên', tone: 'green', rank: 2 },
  guest: { label: 'Khách', tone: 'gray', rank: 1 },
};

// Quyền hạn theo vai trò. 'guest' chỉ làm được việc của khách (đặt lịch, xem đơn của mình).
export const CAPS = {
  'bookings.view': ['admin', 'director', 'manager', 'staff'],
  'bookings.edit': ['admin', 'director', 'manager', 'staff'],
  'bookings.approve': ['admin', 'director', 'manager'],
  'studios.view': ['admin', 'director', 'manager', 'staff'],
  'studios.manage': ['admin', 'director'],
  'customers.view': ['admin', 'director', 'manager', 'staff'],
  'stats.view': ['admin', 'director', 'manager'],
  'users.manage': ['admin'],
};

export function can(user, cap) {
  return !!user && (CAPS[cap] || []).includes(user.role);
}

export function roleLabel(role) {
  return (ROLES[role] || ROLES.guest).label;
}

/* ---------- mật khẩu ---------- */

function bytesToB64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function b64ToBytes(value) {
  const bin = atob(String(value || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function hashPassword(password, saltB64) {
  const salt = saltB64 ? b64ToBytes(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, key, 256);
  return { hashB64: bytesToB64(new Uint8Array(bits)), saltB64: bytesToB64(salt) };
}

export async function verifyPassword(password, saltB64, hashB64) {
  if (!saltB64 || !hashB64) return false;
  const { hashB64: check } = await hashPassword(password, saltB64);
  return check === hashB64;
}

/* ---------- phiên đăng nhập (bảng app_sessions) ---------- */

export const SESSION_DAYS = 30;
const DAY = 24 * 60 * 60;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function base64url(bytes) {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Mã băm SHA-256 của mã phiên: cơ sở dữ liệu có bị lộ cũng không dùng được để đăng nhập. */
async function sessionKey(token) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Tạo phiên mới, trả mã phiên (chỉ nằm trong cookie của trình duyệt). */
export async function createSession(env, userId, request) {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Math.floor(Date.now() / 1000);
  const agent = String(request.headers.get('user-agent') || '').slice(0, 200);
  await env.DB.batch([
    // Dọn phiên hết hạn mỗi lần có người đăng nhập để bảng không phình.
    env.DB.prepare('DELETE FROM app_sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare(
      'INSERT INTO app_sessions (id,user_id,created_at,expires_at,last_seen_at,user_agent) VALUES (?,?,?,?,?,?)'
    ).bind(await sessionKey(token), userId, now, now + SESSION_DAYS * DAY, now, agent),
  ]);
  return token;
}

function requestToken(request) {
  // Không nhận token qua ?token= trên URL: URL dễ lọt vào log, lịch sử trình duyệt và header Referer.
  const token = bearer(request) || cookieToken(request);
  return TOKEN_RE.test(token) ? token : '';
}

/** Xoá phiên của yêu cầu này (đăng xuất). */
export async function revokeSession(env, request) {
  const token = requestToken(request);
  if (token) await env.DB.prepare('DELETE FROM app_sessions WHERE id=?').bind(await sessionKey(token)).run();
}

/** Xoá mọi phiên của một người dùng, trừ phiên của yêu cầu hiện tại nếu keepCurrent. */
export async function revokeUserSessions(env, userId, request, keepCurrent = false) {
  const token = keepCurrent ? requestToken(request) : '';
  if (token) {
    await env.DB.prepare('DELETE FROM app_sessions WHERE user_id=? AND id<>?').bind(userId, await sessionKey(token)).run();
  } else {
    await env.DB.prepare('DELETE FROM app_sessions WHERE user_id=?').bind(userId).run();
  }
}

export function bearer(request) {
  const header = request.headers.get('authorization') || '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

/* ---------- cookie phiên ---------- */

// Trên HTTPS dùng tiền tố __Secure- (trình duyệt chỉ nhận khi có Secure). HTTP chỉ có khi chạy thử cục bộ.
export const COOKIE_SECURE = '__Secure-vhub_session';
export const COOKIE_LOCAL = 'vhub_session';

function isHttps(request) {
  return new URL(request.url).protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
}

/**
 * Tên miền cookie: mặc định ".v-hub.vn" khi máy chủ chạy dưới v-hub.vn, để v-hub.vn và mọi website con
 * dùng chung một lần đăng nhập. Đặt APP_COOKIE_DOMAIN để đổi; tên miền khác thì cookie chỉ thuộc máy chủ này.
 */
function cookieDomain(request, env) {
  const host = new URL(request.url).hostname;
  const wanted = String(env.APP_COOKIE_DOMAIN || '.v-hub.vn').replace(/^\.?/, '.');
  return host === wanted.slice(1) || host.endsWith(wanted) ? wanted : '';
}

function cookieHeader(request, env, value, maxAge) {
  const secure = isHttps(request);
  const domain = cookieDomain(request, env);
  return [
    `${secure ? COOKIE_SECURE : COOKIE_LOCAL}=${value}`,
    'Path=/',
    domain ? `Domain=${domain}` : '',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    secure ? 'Secure' : '',
    'SameSite=Lax',
  ].filter(Boolean).join('; ');
}

export function sessionCookie(request, env, token) {
  return cookieHeader(request, env, token, SESSION_DAYS * 24 * 60 * 60);
}

export function clearSessionCookie(request, env) {
  return cookieHeader(request, env, '', 0);
}

export function cookieToken(request) {
  const raw = request.headers.get('cookie') || '';
  let local = '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (name === COOKIE_SECURE && value) return value;
    if (name === COOKIE_LOCAL && value) local = value;
  }
  return local;
}

/** Gắn Set-Cookie vào một Response có sẵn. */
export function withCookie(response, cookie) {
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', cookie);
  return new Response(response.body, { status: response.status, headers });
}

/* ---------- chặn yêu cầu giả mạo từ website khác (CSRF) ---------- */

const DEFAULT_ORIGINS = ['https://v-hub.vn', 'https://www.v-hub.vn'];

export function allowedOrigin(request, env, origin) {
  if (!origin) return false;
  if (origin === new URL(request.url).origin) return true;
  const extra = String(env.APP_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return DEFAULT_ORIGINS.includes(origin) || extra.includes(origin);
}

/**
 * Yêu cầu ghi (POST/PUT/PATCH/DELETE) đi kèm cookie phải đến từ trang được phép. Trình duyệt luôn gửi
 * header Origin với các yêu cầu này, nên thiếu Origin mà có cookie cũng bị chặn. Yêu cầu chỉ dùng
 * Bearer token (công cụ, ứng dụng khác) không mang cookie nên không bị ảnh hưởng.
 */
export function csrfBlocked(request, env) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false;
  const origin = request.headers.get('origin') || '';
  if (origin) return !allowedOrigin(request, env, origin);
  return !!cookieToken(request);
}

const USER_COLS =
  'id,email,name,phone,company,role,created_at,affiliate_code,affiliate_active,commission_rate,referred_by';

/** Người dùng hiện tại (null nếu chưa đăng nhập, phiên hết hạn hoặc đã bị thu hồi). */
export async function currentUser(env, request) {
  const token = requestToken(request);
  if (!token) return null;
  const key = await sessionKey(token);
  const now = Math.floor(Date.now() / 1000);
  const cols = USER_COLS.split(',').map((c) => 'u.' + c).join(',');
  const row = await env.DB.prepare(
    `SELECT ${cols}, s.last_seen_at AS _seen FROM app_sessions s JOIN app_users u ON u.id = s.user_id
      WHERE s.id=? AND s.expires_at > ?`
  ).bind(key, now).first();
  if (!row) return null;
  // Ghi lần dùng gần nhất tối đa mỗi giờ một lần (để xem phiên còn dùng hay không mà không ghi mỗi yêu cầu).
  if (Number(row._seen) < now - 3600) {
    await env.DB.prepare('UPDATE app_sessions SET last_seen_at=? WHERE id=?').bind(now, key).run().catch(() => null);
  }
  delete row._seen;
  return row;
}

/** Trả về { user } hoặc { res } — dùng trong router cho gọn. */
export async function guard(env, request, cap) {
  const user = await currentUser(env, request);
  if (!user) {
    return {
      res: new Response(JSON.stringify({ error: 'Vui lòng đăng nhập để tiếp tục', needAuth: true }), {
        status: 401,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }),
    };
  }
  if (cap && !can(user, cap)) {
    return {
      res: new Response(JSON.stringify({ error: 'Vai trò của bạn không có quyền thực hiện thao tác này' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }),
    };
  }
  return { user };
}
