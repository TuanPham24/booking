import { json, bad, notFound, readBody, str, num, intIn } from '../lib/http.js';
import { uid, vnToday } from '../lib/db.js';
import { can } from '../lib/auth.js';
import { affiliateOf, commissionOf } from '../lib/affiliate.js';

const STATUSES = ['pending', 'confirmed', 'shooting', 'done', 'cancelled'];

const BOOKING_SELECT = `SELECT b.*, s.name AS studio_name, s.color AS studio_color, s.image_url AS studio_image,
    c.name AS customer_name, c.phone AS customer_phone, c.company AS customer_company,
    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id AND p.user_id = b.user_id), 0) AS paid
  FROM bookings b
  LEFT JOIN studios s ON s.id = b.studio_id
  LEFT JOIN customers c ON c.id = b.customer_id`;

function pad(n) {
  return String(n).padStart(2, '0');
}

function hhmm(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

function parseDate(value) {
  const s = str(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

/**
 * Giá thuê phim trường (booking không dùng gói dịch vụ):
 *  - chỉ theo ngày (price_mode = 'day'), hoặc
 *  - linh hoạt theo buổi / theo ngày (price_mode = 'flexible').
 * KHÔNG còn tính theo giờ.
 */
export function computeStudioPrice(studio, basis, discount = 0) {
  const flexible = studio.price_mode !== 'day' && Number(studio.price_session) > 0;
  const sessionBasis = basis === 'session' && flexible;
  const base = sessionBasis ? Number(studio.price_session) || 0 : Number(studio.price_day) || 0;
  const total = Math.max(0, Math.round((base - (Number(discount) || 0)) / 1000) * 1000);
  return { base, nightHours: 0, nightFee: 0, total, basis: sessionBasis ? 'session' : 'day' };
}

/**
 * Giá theo gói dịch vụ:
 *  - base = giá theo buổi hoặc theo ngày (tuỳ hình thức khách chọn)
 *  - phụ thu sau giờ đêm (mặc định 22h00): tính theo giờ, lẻ giờ làm tròn lên 1 giờ
 */
export function computePackagePrice(pkg, basis, startMin, endMin, discount = 0) {
  const sessionBasis = basis === 'session' && Number(pkg.price_session) > 0;
  const base = sessionBasis ? Number(pkg.price_session) || 0 : Number(pkg.price_day) || 0;
  const from = Number(pkg.night_from_min) || 1320;
  const feePerHour = Number(pkg.night_fee_per_hour) || 0;
  const nightHours = feePerHour > 0 && endMin > from ? Math.ceil((endMin - Math.max(startMin, from)) / 60) : 0;
  const nightFee = Math.round((nightHours * feePerHour) / 1000) * 1000;
  const total = Math.max(0, Math.round((base + nightFee - (Number(discount) || 0)) / 1000) * 1000);
  return { base, nightHours, nightFee, total, basis: sessionBasis ? 'session' : 'day' };
}

async function findConflict(env, { id, studioId, date, startMin, endMin }) {
  return env.DB.prepare(
    `SELECT id, title, start_min, end_min FROM bookings
     WHERE user_id=? AND studio_id=? AND booking_date=? AND status<>'cancelled' AND id<>?
       AND start_min < ? AND end_min > ? LIMIT 1`
  )
    .bind(uid(env), studioId, date, id || '', endMin, startMin)
    .first();
}

function conflictMessage(row) {
  return `Trùng giờ với booking "${row.title || 'Buổi quay'}" (${hhmm(row.start_min)}–${hhmm(row.end_min)}). Vui lòng chọn khung giờ khác.`;
}

async function resolveCustomer(env, body) {
  const customerId = str(body.customer_id, 60);
  if (customerId) {
    const row = await env.DB.prepare('SELECT id FROM customers WHERE id=? AND user_id=?')
      .bind(customerId, uid(env))
      .first();
    if (!row) return { error: 'Không tìm thấy khách hàng đã chọn' };
    return { id: customerId };
  }
  const name = str(body.customer_name || body.contact_name, 120);
  const phone = str(body.customer_phone || body.contact_phone, 40);
  const email = str(body.customer_email || body.contact_email, 160);
  if (!name && !phone && !email) return { id: null };
  let row = null;
  if (phone) {
    row = await env.DB.prepare('SELECT id FROM customers WHERE user_id=? AND phone=? LIMIT 1')
      .bind(uid(env), phone)
      .first();
  }
  if (!row && email) {
    row = await env.DB.prepare('SELECT id FROM customers WHERE user_id=? AND email=? LIMIT 1')
      .bind(uid(env), email)
      .first();
  }
  if (!row && name) {
    row = await env.DB.prepare('SELECT id FROM customers WHERE user_id=? AND name=? COLLATE NOCASE LIMIT 1')
      .bind(uid(env), name)
      .first();
  }
  if (row) return { id: row.id };
  if (!name) return { id: null };
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO customers (id,user_id,name,phone,email,company,notes,created_at) VALUES (?,?,?,?,?,?,?,?)'
  )
    .bind(
      id, uid(env), name, phone, email,
      str(body.customer_company || body.company, 160), '', Math.floor(Date.now() / 1000)
    )
    .run();
  return { id };
}

async function loadPackage(env, packageId) {
  if (!packageId) return null;
  return env.DB.prepare('SELECT * FROM packages WHERE id=?').bind(packageId).first();
}

/* ---------------- danh sách (nội bộ) ---------------- */

export async function list(request, env, url) {
  const p = url.searchParams;
  const status = str(p.get('status'), 20);
  const studioId = str(p.get('studio_id'), 60);
  const customerId = str(p.get('customer_id'), 60);
  const from = parseDate(p.get('from'));
  const to = parseDate(p.get('to'));
  const q = str(p.get('q'), 80);
  const page = Math.max(1, parseInt(p.get('page') || '1', 10) || 1);
  const pageSize = Math.min(200, Math.max(5, parseInt(p.get('pageSize') || '50', 10) || 50));

  const where = ['b.user_id = ?'];
  const params = [uid(env)];
  if (status && status !== 'all') {
    if (!STATUSES.includes(status)) return bad('Trạng thái không hợp lệ');
    where.push('b.status = ?');
    params.push(status);
  }
  if (studioId) {
    where.push('b.studio_id = ?');
    params.push(studioId);
  }
  if (customerId) {
    where.push('b.customer_id = ?');
    params.push(customerId);
  }
  if (from) {
    where.push('b.booking_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('b.booking_date <= ?');
    params.push(to);
  }
  if (q) {
    const like = '%' + q + '%';
    where.push('(b.title LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR s.name LIKE ? OR b.contact_email LIKE ? OR b.package_name LIKE ?)');
    params.push(like, like, like, like, like, like);
  }
  const whereSql = where.join(' AND ');

  const db = env.DB;
  const [rows, count, sums] = await db.batch([
    db.prepare(`${BOOKING_SELECT} WHERE ${whereSql} ORDER BY b.booking_date DESC, b.start_min DESC LIMIT ? OFFSET ?`)
      .bind(...params, pageSize, (page - 1) * pageSize),
    db.prepare(
      `SELECT COUNT(*) AS n FROM bookings b
         LEFT JOIN studios s ON s.id = b.studio_id
         LEFT JOIN customers c ON c.id = b.customer_id
        WHERE ${whereSql}`
    ).bind(...params),
    db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN b.total_price END),0) AS amount,
              COALESCE(SUM(CASE WHEN b.status <> 'cancelled' THEN
                COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.booking_id = b.id),0) END),0) AS paid
         FROM bookings b
         LEFT JOIN studios s ON s.id = b.studio_id
         LEFT JOIN customers c ON c.id = b.customer_id
        WHERE ${whereSql}`
    ).bind(...params),
  ]);

  const total = Number(count.results?.[0]?.n || 0);
  const summary = sums.results?.[0] || { amount: 0, paid: 0 };
  return json({
    bookings: rows.results || [],
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total,
    summary: { amount: Number(summary.amount || 0), paid: Number(summary.paid || 0) },
  });
}

/** Đơn của chính khách đang đăng nhập. */
export async function myBookings(request, env, user) {
  const { results } = await env.DB.prepare(
    `${BOOKING_SELECT} WHERE b.booker_id=? AND b.status<>'cancelled'
     ORDER BY b.booking_date DESC, b.start_min DESC LIMIT 60`
  )
    .bind(user.id)
    .all();
  const { results: cancelled } = await env.DB.prepare(
    `${BOOKING_SELECT} WHERE b.booker_id=? AND b.status='cancelled'
     ORDER BY b.booking_date DESC LIMIT 20`
  )
    .bind(user.id)
    .all();
  return json({ bookings: results || [], cancelled: cancelled || [], today: vnToday() });
}

export async function calendar(request, env, url) {
  const month = str(url.searchParams.get('month'), 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return bad('Tháng không hợp lệ');
  const { results } = await env.DB.prepare(
    `${BOOKING_SELECT} WHERE b.user_id=? AND b.booking_date LIKE ? AND b.status <> 'cancelled'
     ORDER BY b.booking_date ASC, b.start_min ASC LIMIT 400`
  )
    .bind(uid(env), month + '-%')
    .all();
  return json({ bookings: results || [], month });
}

export async function getOne(request, env, id) {
  const row = await env.DB.prepare(`${BOOKING_SELECT} WHERE b.id=? AND b.user_id=?`)
    .bind(id, uid(env))
    .first();
  if (!row) return notFound('Không tìm thấy booking');
  const { results } = await env.DB.prepare(
    'SELECT * FROM payments WHERE booking_id=? AND user_id=? ORDER BY created_at DESC'
  )
    .bind(id, uid(env))
    .all();
  return json({ booking: row, payments: results || [] });
}

/* ---------------- tạo booking ---------------- */

async function buildValues(env, body, opts = {}) {
  const studioId = str(body.studio_id, 60);
  const date = parseDate(body.booking_date);
  const startMin = intIn(body.start_min, 0, 1439, null);
  const endMin = intIn(body.end_min, 1, 1440, null);

  if (!studioId) return { error: 'Vui lòng chọn phim trường' };
  if (!date) return { error: 'Ngày quay không hợp lệ' };
  if (startMin == null || endMin == null) return { error: 'Giờ bắt đầu / kết thúc không hợp lệ' };
  if (endMin <= startMin) return { error: 'Giờ kết thúc phải sau giờ bắt đầu' };
  if (opts.guest && date < vnToday()) return { error: 'Ngày quay đã qua, vui lòng chọn ngày khác' };

  const studio = await env.DB.prepare('SELECT * FROM studios WHERE id=? AND user_id=?')
    .bind(studioId, uid(env))
    .first();
  if (!studio) return { error: 'Không tìm thấy phim trường' };
  if (opts.guest && studio.status !== 'active') return { error: 'Phim trường đang tạm ngưng nhận lịch' };

  const conflict = await findConflict(env, { id: opts.id, studioId, date, startMin, endMin });
  if (conflict) return { error: conflictMessage(conflict), status: 409 };

  const pkg = await loadPackage(env, str(body.package_id, 60));
  const discount = Math.max(0, num(body.discount, 0));

  let pricing;
  let rate;
  if (pkg) {
    pricing = computePackagePrice(pkg, str(body.price_basis, 10), startMin, endMin, discount);
    rate = pricing.base;
  } else {
    pricing = computeStudioPrice(studio, str(body.price_basis, 10), discount);
    rate = pricing.base;
  }

  return {
    studio,
    pkg,
    date,
    startMin,
    endMin,
    rate,
    discount,
    pricing,
    people: intIn(body.people, 0, 100000, 0),
    title: str(body.title, 160) || (pkg ? pkg.name : 'Buổi quay'),
    notes: str(body.notes, 1000),
  };
}

export async function create(request, env, user) {
  const body = await readBody(request);
  const values = await buildValues(env, body);
  if (values.error) return bad(values.error, values.status || 400);

  const cust = await resolveCustomer(env, body);
  if (cust.error) return bad(cust.error);

  const status = can(user, 'bookings.approve') && STATUSES.includes(str(body.status, 20)) ? str(body.status, 20) : 'pending';
  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  const pkg = values.pkg;
  const bookerId = str(body.booker_id, 60) || null;
  // CTV giới thiệu của người đặt (nếu có) — chốt tỷ lệ tại thời điểm đặt.
  const aff = await affiliateOf(env, bookerId);
  const commission = aff ? commissionOf(values.pricing.total, aff.rate) : 0;

  await env.DB.prepare(
    `INSERT INTO bookings (id,user_id,studio_id,customer_id,title,booking_date,start_min,end_min,people,rate,discount,total_price,status,notes,created_at,updated_at,
       booker_id,contact_name,contact_phone,contact_email,package_id,package_name,provider,price_basis,night_hours,night_fee,
       affiliate_id,affiliate_name,affiliate_rate,commission)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      id, uid(env), values.studio.id, cust.id, values.title, values.date, values.startMin, values.endMin,
      values.people, values.rate, values.discount, values.pricing.total, status, values.notes, now, now,
      bookerId,
      str(body.contact_name || body.customer_name, 120),
      str(body.contact_phone || body.customer_phone, 40),
      str(body.contact_email || body.customer_email, 160),
      pkg ? pkg.id : '',
      pkg ? pkg.name : '',
      pkg ? pkg.provider : '',
      values.pricing.basis,
      values.pricing.nightHours,
      values.pricing.nightFee,
      aff ? aff.id : '', aff ? aff.name : '', aff ? aff.rate : 0, commission
    )
    .run();

  const paidNow = Math.max(0, num(body.paid_now, 0));
  if (paidNow > 0) {
    await env.DB.prepare(
      'INSERT INTO payments (id,user_id,booking_id,amount,method,note,created_at) VALUES (?,?,?,?,?,?,?)'
    )
      .bind(crypto.randomUUID(), uid(env), id, paidNow, str(body.paid_method, 20) || 'cash', 'Đặt cọc', now)
      .run();
  }
  return json({ id, total_price: values.pricing.total, status }, 201);
}

/** Khách tự đặt lịch (bắt buộc đã đăng nhập) — luôn ở trạng thái chờ duyệt. */
export async function createGuest(request, env, user) {
  const body = await readBody(request);
  const values = await buildValues(env, body, { guest: true });
  if (values.error) return bad(values.error, values.status || 400);

  const contactName = str(body.contact_name, 120) || user.name || '';
  const contactPhone = str(body.contact_phone, 40) || user.phone || '';
  const contactEmail = user.email; // luôn dùng email đã đăng ký để gửi xác nhận
  if (!contactName) return bad('Vui lòng nhập tên người liên hệ');
  if (!contactPhone) return bad('Vui lòng nhập số điện thoại liên hệ');

  const cust = await resolveCustomer(env, {
    customer_name: contactName,
    customer_phone: contactPhone,
    customer_email: contactEmail,
    customer_company: user.company || '',
  });
  if (cust.error) return bad(cust.error);

  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();
  const pkg = values.pkg;
  // CTV đã giới thiệu khách này (ghi nhận lâu dài từ link affiliate).
  const aff = await affiliateOf(env, user.id);
  const commission = aff ? commissionOf(values.pricing.total, aff.rate) : 0;

  await env.DB.prepare(
    `INSERT INTO bookings (id,user_id,studio_id,customer_id,title,booking_date,start_min,end_min,people,rate,discount,total_price,status,notes,created_at,updated_at,
       booker_id,contact_name,contact_phone,contact_email,package_id,package_name,provider,price_basis,night_hours,night_fee,
       affiliate_id,affiliate_name,affiliate_rate,commission)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
    .bind(
      id, uid(env), values.studio.id, cust.id, values.title, values.date, values.startMin, values.endMin,
      values.people, values.rate, values.discount, values.pricing.total, 'pending', values.notes, now, now,
      user.id, contactName, contactPhone, contactEmail,
      pkg ? pkg.id : '', pkg ? pkg.name : '', pkg ? pkg.provider : '',
      values.pricing.basis, values.pricing.nightHours, values.pricing.nightFee,
      aff ? aff.id : '', aff ? aff.name : '', aff ? aff.rate : 0, commission
    )
    .run();

  return json({ id, total_price: values.pricing.total, status: 'pending' }, 201);
}

/* ---------------- cập nhật ---------------- */

export async function update(request, env, id, user) {
  const body = await readBody(request);
  const existing = await env.DB.prepare('SELECT * FROM bookings WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy booking');

  const values = await buildValues(
    env,
    {
      studio_id: body.studio_id || existing.studio_id,
      booking_date: body.booking_date || existing.booking_date,
      start_min: body.start_min !== undefined ? body.start_min : existing.start_min,
      end_min: body.end_min !== undefined ? body.end_min : existing.end_min,
      package_id: body.package_id !== undefined ? body.package_id : existing.package_id,
      price_basis: body.price_basis || existing.price_basis,
      rate: body.rate,
      discount: body.discount !== undefined ? body.discount : existing.discount,
      people: body.people !== undefined ? body.people : existing.people,
      title: body.title !== undefined ? body.title : existing.title,
      notes: body.notes !== undefined ? body.notes : existing.notes,
    },
    { id }
  );
  if (values.error) return bad(values.error, values.status || 400);

  const status = STATUSES.includes(str(body.status, 20)) ? str(body.status, 20) : existing.status;

  const cust = await resolveCustomer(env, {
    customer_id: body.customer_id !== undefined ? body.customer_id : existing.customer_id,
    customer_name: body.customer_name,
    customer_phone: body.customer_phone,
  });
  if (cust.error) return bad(cust.error);

  const pkg = values.pkg;
  // Giữ nguyên CTV đã chốt từ lúc đặt; chỉ tính lại hoa hồng khi tiền thay đổi.
  const commission = existing.affiliate_id
    ? commissionOf(values.pricing.total, existing.affiliate_rate)
    : 0;
  await env.DB.prepare(
    `UPDATE bookings SET studio_id=?, customer_id=?, title=?, booking_date=?, start_min=?, end_min=?,
       people=?, rate=?, discount=?, total_price=?, status=?, notes=?, updated_at=?,
       package_id=?, package_name=?, provider=?, price_basis=?, night_hours=?, night_fee=?, commission=?
     WHERE id=? AND user_id=?`
  )
    .bind(
      values.studio.id, cust.id, values.title, values.date, values.startMin, values.endMin,
      values.people, values.rate, values.discount, values.pricing.total, status, values.notes,
      Math.floor(Date.now() / 1000),
      pkg ? pkg.id : '', pkg ? pkg.name : '', pkg ? pkg.provider : '',
      values.pricing.basis, values.pricing.nightHours, values.pricing.nightFee, commission,
      id, uid(env)
    )
    .run();

  const wasConfirmed = existing.status === 'confirmed';
  if (status === 'confirmed' && !wasConfirmed) {
    const email = confirmationEmail({
      ...existing,
      total_price: values.pricing.total,
      studio_name: values.studio.name,
      package_name: pkg ? pkg.name : existing.package_name,
      contact_name: existing.contact_name || existing.customer_name,
    });
    return json({ ok: true, email });
  }
  return json({ ok: true });
}

/* ---------------- duyệt / đổi trạng thái ---------------- */

function emailHtml(b) {
  const code = String(b.id || '').slice(0, 8).toUpperCase();
  const p = String(b.booking_date || '').split('-');
  const dateLabel = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : b.booking_date;
  return (
    '<div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#070c1a;padding:28px;color:#edf1fa">' +
      '<div style="max-width:560px;margin:0 auto;background:#0f1830;border:1px solid #1f2c4a;border-radius:16px;padding:26px">' +
        '<div style="font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#f2632c;font-weight:700">V-HUB</div>' +
        '<h2 style="margin:10px 0 6px;font-size:20px;color:#fff">Booking của bạn đã được xác nhận</h2>' +
        `<p style="color:#94a2c2;font-size:14px;margin:0 0 18px">Xin chào ${esc(b.contact_name || b.customer_name || 'bạn')}, yêu cầu đặt lịch của bạn đã được V-HUB duyệt.</p>` +
        '<table style="width:100%;border-collapse:collapse;font-size:14px;color:#edf1fa">' +
          `<tr><td style="padding:8px 0;color:#94a2c2">Mã booking</td><td style="text-align:right;font-weight:700">#${code}</td></tr>` +
          `<tr><td style="padding:8px 0;color:#94a2c2">Phim trường</td><td style="text-align:right;font-weight:600">${esc(b.studio_name || '')}</td></tr>` +
          `<tr><td style="padding:8px 0;color:#94a2c2">Ngày quay</td><td style="text-align:right;font-weight:600">${esc(dateLabel)}</td></tr>` +
          `<tr><td style="padding:8px 0;color:#94a2c2">Khung giờ</td><td style="text-align:right;font-weight:600">${hhmm(b.start_min || 0)} – ${hhmm(b.end_min || 0)}</td></tr>` +
          `<tr><td style="padding:8px 0;color:#94a2c2">Gói dịch vụ</td><td style="text-align:right">${esc(b.package_name || 'Theo giờ')}</td></tr>` +
          `<tr><td style="padding:8px 0;color:#94a2c2">Tạm tính</td><td style="text-align:right;font-weight:700;color:#ff8a4c">${Math.round(Number(b.total_price) || 0).toLocaleString('vi-VN')}đ</td></tr>` +
        '</table>' +
        '<p style="color:#94a2c2;font-size:13px;margin:18px 0 0">Vui lòng có mặt trước giờ quay 30 phút. Mọi thay đổi, vui lòng phản hồi email này.</p>' +
        '<p style="color:#5b6b90;font-size:12px;margin:18px 0 0">V-HUB — Quản lý booking phim trường</p>' +
      '</div>' +
    '</div>'
  );
}

/**
 * Nội dung email xác nhận. Worker KHÔNG tự gửi được (fetch tới chính host của mình
 * bị Cloudflare chặn - lỗi 1042), nên server trả nội dung này về cho trình duyệt
 * đang duyệt booking gọi /__nexrall/email (endpoint của nền tảng, chạy ngoài worker).
 */
function confirmationEmail(booking) {
  const to = str(booking.contact_email, 160);
  if (!to) return null;
  return {
    to,
    subject: '[V-HUB] Booking đã được xác nhận — ' + (booking.studio_name || 'phim trường'),
    html: emailHtml(booking),
  };
}

export async function setStatus(request, env, id, user) {
  const body = await readBody(request);
  const status = str(body.status, 20);
  if (!STATUSES.includes(status)) return bad('Trạng thái không hợp lệ');

  const existing = await env.DB.prepare(`${BOOKING_SELECT} WHERE b.id=? AND b.user_id=?`)
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy booking');

  if (status !== 'cancelled' && status !== existing.status) {
    const conflict = await findConflict(env, {
      id,
      studioId: existing.studio_id,
      date: existing.booking_date,
      startMin: existing.start_min,
      endMin: existing.end_min,
    });
    if (conflict) return bad(conflictMessage(conflict), 409);
  }

  const res = await env.DB.prepare('UPDATE bookings SET status=?, updated_at=? WHERE id=? AND user_id=?')
    .bind(status, Math.floor(Date.now() / 1000), id, uid(env))
    .run();
  if (!res.meta || !res.meta.changes) return notFound('Không tìm thấy booking');

  const email = status === 'confirmed' && existing.status !== 'confirmed' ? confirmationEmail(existing) : null;
  return json({ ok: true, status, email, approver: user ? user.name : '' });
}

export async function remove(request, env, id) {
  const existing = await env.DB.prepare('SELECT id FROM bookings WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!existing) return notFound('Không tìm thấy booking');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM payments WHERE booking_id=? AND user_id=?').bind(id, uid(env)),
    env.DB.prepare('DELETE FROM bookings WHERE id=? AND user_id=?').bind(id, uid(env)),
  ]);
  return json({ ok: true });
}

export async function addPayment(request, env, id) {
  const body = await readBody(request);
  const booking = await env.DB.prepare('SELECT * FROM bookings WHERE id=? AND user_id=?')
    .bind(id, uid(env))
    .first();
  if (!booking) return notFound('Không tìm thấy booking');
  const amount = num(body.amount, 0);
  if (!(amount > 0)) return bad('Số tiền thu phải lớn hơn 0');
  await env.DB.prepare(
    'INSERT INTO payments (id,user_id,booking_id,amount,method,note,created_at) VALUES (?,?,?,?,?,?,?)'
  )
    .bind(
      crypto.randomUUID(), uid(env), id, amount,
      str(body.method, 20) || 'cash', str(body.note, 200), Math.floor(Date.now() / 1000)
    )
    .run();
  return json({ ok: true }, 201);
}

export async function removePayment(request, env, id) {
  const res = await env.DB.prepare('DELETE FROM payments WHERE id=? AND user_id=?').bind(id, uid(env)).run();
  if (!res.meta || !res.meta.changes) return notFound('Không tìm thấy phiếu thu');
  return json({ ok: true });
}

export { STATUSES, findConflict, conflictMessage, hhmm };
