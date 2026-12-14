import { json, bad } from '../lib/http.js';
import { uid, vnToday, addDaysISO, ensureWorkspace } from '../lib/db.js';

const CUSTOMERS = [
  { name: 'Nguyễn Minh Anh', phone: '0903 221 448', company: 'Truyền thông Sen Vàng', email: 'minhanh@senvang.vn' },
  { name: 'Trần Quốc Huy', phone: '0918 774 205', company: 'Huy Film (freelance)', email: 'quochuy.film@gmail.com' },
  { name: 'Lê Thu Hà', phone: '0987 112 663', company: 'Agency Bông Sen', email: 'thuha@bongsen.vn' },
];

// studioIndex refers to the order of the workspace's seeded studios (sort_order).
const BOOKINGS = [
  { d: -6, s: 0, from: 480, to: 720, title: "MV ca khúc 'Sài Gòn mưa'", c: 0, status: 'confirmed', people: 18, pay: 1000000 },
  { d: -4, s: 2, from: 780, to: 1080, title: 'TVCF nước giải khát', c: 2, status: 'done', people: 32, pay: null },
  { d: -2, s: 3, from: 540, to: 720, title: 'Web drama tập 4', c: 1, status: 'done', people: 9, pay: null },
  { d: -1, s: 4, from: 900, to: 1140, title: 'Lookbook Thu Đông', c: 2, status: 'confirmed', people: 14, pay: 500000 },
  { d: 0, s: 1, from: 510, to: 690, title: "Talkshow 'Chuyện nghề'", c: 0, status: 'shooting', people: 22, pay: 800000 },
  { d: 1, s: 5, from: 840, to: 1020, title: "Short film 'Bóng đèn'", c: 1, status: 'confirmed', people: 7, pay: 0 },
  { d: 3, s: 0, from: 420, to: 660, title: 'Phim ngắn tốt nghiệp', c: 1, status: 'pending', people: 16, pay: 0 },
  { d: 5, s: 2, from: 540, to: 1020, title: 'Bộ ảnh thương hiệu', c: 2, status: 'pending', people: 25, pay: 0 },
];

export async function seedDemo(request, env) {
  await ensureWorkspace(env);
  const u = uid(env);

  const existing = await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE user_id=?').bind(u).first();
  if (Number(existing && existing.n ? existing.n : 0) > 0) {
    return bad('Workspace đã có dữ liệu. Hãy xoá booking cũ trước khi tạo dữ liệu mẫu.');
  }

  const { results: studios } = await env.DB.prepare(
    'SELECT id, price_day FROM studios WHERE user_id=? ORDER BY sort_order ASC LIMIT 6'
  )
    .bind(u)
    .all();
  if (!studios || studios.length === 0) return bad('Chưa có phim trường nào để tạo dữ liệu mẫu.');

  const now = Math.floor(Date.now() / 1000);
  const today = vnToday();

  const customerIds = CUSTOMERS.map(() => crypto.randomUUID());
  await env.DB.batch(
    CUSTOMERS.map((c, i) =>
      env.DB.prepare(
        'INSERT INTO customers (id,user_id,name,phone,email,company,notes,created_at) VALUES (?,?,?,?,?,?,?,?)'
      ).bind(customerIds[i], u, c.name, c.phone, c.email, c.company, '', now - (CUSTOMERS.length - i) * 86400 * 4)
    )
  );

  const bookingStmts = [];
  const paymentStmts = [];
  BOOKINGS.forEach((b) => {
    const studio = studios[b.s % studios.length];
    const rate = Number(studio.price_day) || 3000000;
    const total = rate;
    const id = crypto.randomUUID();
    bookingStmts.push(
      env.DB.prepare(
        `INSERT INTO bookings (id,user_id,studio_id,customer_id,title,booking_date,start_min,end_min,people,rate,discount,total_price,status,notes,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(
        id, u, studio.id, customerIds[b.c], b.title, addDaysISO(today, b.d), b.from, b.to,
        b.people, rate, 0, total, b.status, '', now, now
      )
    );
    const payAmount = b.pay === null ? total : b.pay;
    if (payAmount > 0) {
      paymentStmts.push(
        env.DB.prepare(
          'INSERT INTO payments (id,user_id,booking_id,amount,method,note,created_at) VALUES (?,?,?,?,?,?,?)'
        ).bind(crypto.randomUUID(), u, id, payAmount, 'transfer', b.pay === null ? 'Thanh toán đủ' : 'Đặt cọc', now)
      );
    }
  });

  await env.DB.batch(bookingStmts);
  if (paymentStmts.length) await env.DB.batch(paymentStmts);

  return json({ ok: true, bookings: bookingStmts.length, customers: customerIds.length });
}
