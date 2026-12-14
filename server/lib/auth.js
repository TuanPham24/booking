// Xác thực + phân quyền của V-HUB (tài khoản riêng của app, không phụ thuộc Nexrall).
// Mật khẩu: PBKDF2-SHA256. Phiên: token HMAC-SHA256 tự chứa (không cần bảng session).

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

/* ---------- khoá ký token ---------- */

let _secret = null;

async function sessionSecret(env) {
  if (env.APP_SESSION_SECRET) return env.APP_SESSION_SECRET;
  if (_secret) return _secret;
  const kv = env.SHARED_KV || env.KV;
  if (kv) {
    try {
      const hit = await kv.get('vhub_session_secret');
      if (hit) {
        _secret = hit;
        return hit;
      }
    } catch (_) {
      /* KV có thể không khả dụng */
    }
  }
  const fresh = bytesToB64(crypto.getRandomValues(new Uint8Array(32)));
  if (kv) {
    try {
      await kv.put('vhub_session_secret', fresh);
    } catch (_) {
      /* bỏ qua */
    }
  }
  _secret = fresh;
  return fresh;
}

async function hmac(value, env) {
  const secretValue = await sessionSecret(env);
  const key = await crypto.subtle.importKey('raw', enc.encode(secretValue), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(value));
  return bytesToB64(new Uint8Array(sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ---------- phiên đăng nhập ---------- */

export async function issueSession(userId, env) {
  const payload = JSON.stringify({ u: userId, e: Date.now() + 30 * 24 * 60 * 60 * 1000 });
  const body = bytesToB64(enc.encode(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return body + '.' + (await hmac(body, env));
}

export async function verifyToken(env, token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if ((await hmac(body, env)) !== sig) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(b64ToBytes(body.replace(/-/g, '+').replace(/_/g, '/'))));
    if (!json || !json.u || !json.e || Number(json.e) < Date.now()) return null;
    return json;
  } catch (_) {
    return null;
  }
}

export function bearer(request) {
  const header = request.headers.get('authorization') || '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}

const USER_COLS =
  'id,email,name,phone,company,role,created_at,affiliate_code,affiliate_active,commission_rate,referred_by';

/** Người dùng hiện tại (null nếu chưa đăng nhập / token sai). */
export async function currentUser(env, request) {
  const token = bearer(request) || new URL(request.url).searchParams.get('token') || '';
  if (!token) return null;
  const payload = await verifyToken(env, token);
  if (!payload) return null;
  const row = await env.DB.prepare(`SELECT ${USER_COLS} FROM app_users WHERE id=?`).bind(payload.u).first();
  return row || null;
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
