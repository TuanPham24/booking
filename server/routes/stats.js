import { json } from '../lib/http.js';
import { uid, vnToday, addDaysISO, monthBounds, epochFromISO, ensureWorkspace } from '../lib/db.js';

export async function getStats(request, env) {
  await ensureWorkspace(env);
  const u = uid(env);
  const today = vnToday();
  const cur = monthBounds(0);
  const prev = monthBounds(-1);
  const from = addDaysISO(today, -13);
  const curStartEpoch = epochFromISO(cur.start);
  const db = env.DB;

  const [
    curRow,
    prevRow,
    statusRows,
    paidRow,
    studioRows,
    upcomingRows,
    seriesRows,
    countsRow,
    newCustRow,
    pendingOut,
  ] = await db.batch([
    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(total_price),0) AS rev,
                COALESCE(SUM((end_min - start_min) / 60.0),0) AS hrs
           FROM bookings WHERE user_id=? AND booking_date BETWEEN ? AND ? AND status<>'cancelled'`
      )
      .bind(u, cur.start, cur.end),
    db
      .prepare(
        `SELECT COALESCE(SUM(total_price),0) AS rev FROM bookings
          WHERE user_id=? AND booking_date BETWEEN ? AND ? AND status<>'cancelled'`
      )
      .bind(u, prev.start, prev.end),
    db
      .prepare('SELECT status, COUNT(*) AS n FROM bookings WHERE user_id=? AND booking_date BETWEEN ? AND ? GROUP BY status')
      .bind(u, cur.start, cur.end),
    db.prepare('SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE user_id=? AND created_at>=?').bind(u, curStartEpoch),
    db
      .prepare(
        `SELECT s.id, s.name, s.color,
                COALESCE(SUM(b.total_price),0) AS rev, COUNT(b.id) AS n
           FROM studios s
           LEFT JOIN bookings b ON b.studio_id = s.id AND b.user_id = s.user_id
                AND b.status<>'cancelled' AND b.booking_date BETWEEN ? AND ?
          WHERE s.user_id=?
          GROUP BY s.id ORDER BY rev DESC, n DESC LIMIT 8`
      )
      .bind(cur.start, cur.end, u),
    db
      .prepare(
        `SELECT b.id, b.title, b.booking_date, b.start_min, b.end_min, b.status, b.total_price,
                s.name AS studio_name, s.color AS studio_color, c.name AS customer_name, c.phone AS customer_phone
           FROM bookings b
           LEFT JOIN studios s ON s.id = b.studio_id
           LEFT JOIN customers c ON c.id = b.customer_id
          WHERE b.user_id=? AND b.booking_date >= ? AND b.status IN ('pending','confirmed','shooting')
          ORDER BY b.booking_date ASC, b.start_min ASC LIMIT 6`
      )
      .bind(u, today),
    db
      .prepare(
        `SELECT booking_date AS d, COUNT(*) AS n, COALESCE(SUM(total_price),0) AS rev
           FROM bookings WHERE user_id=? AND booking_date BETWEEN ? AND ? AND status<>'cancelled'
          GROUP BY booking_date ORDER BY booking_date ASC`
      )
      .bind(u, from, today),
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM studios WHERE user_id=?) AS studios,
                (SELECT COUNT(*) FROM customers WHERE user_id=?) AS customers,
                (SELECT COUNT(*) FROM bookings WHERE user_id=?) AS bookings`
      )
      .bind(u, u, u),
    db.prepare('SELECT COUNT(*) AS n FROM customers WHERE user_id=? AND created_at>=?').bind(u, curStartEpoch),
    db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id=? AND status='pending'").bind(u),
  ]);

  const curData = curRow.results?.[0] || { n: 0, rev: 0, hrs: 0 };
  const prevData = prevRow.results?.[0] || { rev: 0 };
  const counts = countsRow.results?.[0] || { studios: 0, customers: 0, bookings: 0 };
  const statusCounts = { pending: 0, confirmed: 0, shooting: 0, done: 0, cancelled: 0 };
  for (const r of statusRows.results || []) {
    statusCounts[r.status] = Number(r.n) || 0;
  }

  const hours = Number(curData.hrs) || 0;
  const capacityHours = Math.max(1, (Number(counts.studios) || 0) * cur.days * 10);
  const revenue = Number(curData.rev) || 0;
  const prevRevenue = Number(prevData.rev) || 0;

  const seriesMap = new Map();
  for (const r of seriesRows.results || []) seriesMap.set(r.d, r);
  const series = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDaysISO(today, -i);
    const hit = seriesMap.get(d);
    series.push({
      date: d,
      revenue: hit ? Number(hit.rev) || 0 : 0,
      bookings: hit ? Number(hit.n) || 0 : 0,
    });
  }

  return json({
    month: {
      label: cur.label,
      start: cur.start,
      end: cur.end,
      days: cur.days,
      revenue,
      prevRevenue,
      growth: prevRevenue > 0 ? Math.round(((revenue - prevRevenue) / prevRevenue) * 100) : null,
      bookings: Number(curData.n) || 0,
      hours: Math.round(hours * 10) / 10,
      occupancy: Math.min(100, Math.round((hours / capacityHours) * 100)),
      paid: Number(paidRow.results?.[0]?.paid || 0),
      newCustomers: Number(newCustRow.results?.[0]?.n || 0),
      pending: Number(pendingOut.results?.[0]?.n || 0),
    },
    statusCounts,
    byStudio: (studioRows.results || []).map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      revenue: Number(r.rev) || 0,
      bookings: Number(r.n) || 0,
    })),
    upcoming: upcomingRows.results || [],
    series,
    totals: {
      studios: Number(counts.studios) || 0,
      customers: Number(counts.customers) || 0,
      bookings: Number(counts.bookings) || 0,
    },
  });
}
