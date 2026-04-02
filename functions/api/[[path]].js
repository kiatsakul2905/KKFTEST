/**
 * KKF Order System - Cloudflare Pages Functions
 * API backend connecting to Neon PostgreSQL
 *
 * Environment Variables (set in Cloudflare dashboard or .dev.vars):
 * DATABASE_URL = postgresql://user:pass@ep-xxx.neon.tech/kkfdatabase?sslmode=require
 */

import { Pool } from '@neondatabase/serverless';

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Serve static files from /public — handled by Cloudflare Pages
  // This function handles /api/* routes only

  if (!path.startsWith('/api')) {
    return new Response('Not found', { status: 404 });
  }

  if (!env.DATABASE_URL) {
    return new Response(JSON.stringify({ error: 'DATABASE_URL not set in environment' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }

  const pool = new Pool({ connectionString: env.DATABASE_URL });
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json',
  };

  if (method === 'OPTIONS') {
    return new Response(null, { headers: { ...cors, 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE', 'Access-Control-Allow-Headers': 'Content-Type' } });
  }

  // --- diagnostic endpoint for DB content check ---
  if (method === 'GET' && path === '/api/test-db') {
    try {
      const { rows } = await pool.query('SELECT COUNT(*)::int AS n_orders FROM h_order');
      return json({ ok: true, orders: rows[0].n_orders }, cors);
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: e.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  }

  try {
    // ===== CUSTOMERS =====
    // GET /api/customers/:id
    if (method === 'GET' && path.match(/^\/api\/customers\/(.+)$/)) {
      const cusId = decodeURIComponent(path.split('/')[3]).trim();
      const { rows } = await pool.query(
        'SELECT cus_id, cus_name FROM cus_name WHERE TRIM(cus_id) = $1', [cusId]
      );
      return json(rows[0] || {}, cors);
    }

    // ===== GOODS =====
    // GET /api/goods/:id
    if (method === 'GET' && path.match(/^\/api\/goods\/(.+)$/)) {
      const goodsId = decodeURIComponent(path.split('/')[3]);
      const { rows } = await pool.query(
        'SELECT goods_id, goods_name, cost_unit FROM goods_name WHERE goods_id = $1', [goodsId]
      );
      return json(rows[0] || {}, cors);
    }

    // ===== ORDERS LIST =====
    // GET /api/orders
    if (method === 'GET' && path === '/api/orders') {
      const { rows } = await pool.query(`
        SELECT h.cus_id, c.cus_name, h.order_no,
          COUNT(d.goods_id) AS cnt,
          COALESCE(SUM(d.amount), 0) AS amount
        FROM h_order h
        LEFT JOIN cus_name c ON h.cus_id = c.cus_id
        LEFT JOIN d_order d ON h.order_no = d.order_no
        GROUP BY h.cus_id, c.cus_name, h.order_no
        ORDER BY h.order_no DESC
      `);
      return json(rows, cors);
    }

    // POST /api/orders  (create header)
    if (method === 'POST' && path === '/api/orders') {
      const body = await request.json();
      const { cus_id, order_date } = body;
      const { rows } = await pool.query(
        'INSERT INTO h_order (cus_id, order_date) VALUES ($1, $2) RETURNING order_no',
        [cus_id, order_date]
      );
      return json({ order_no: rows[0].order_no }, cors);
    }

    // DELETE /api/orders/:order_no
    if (method === 'DELETE' && path.match(/^\/api\/orders\/\d+$/)) {
      const orderNo = parseInt(path.split('/')[3]);
      await pool.query('DELETE FROM d_order WHERE order_no = $1', [orderNo]);
      await pool.query('DELETE FROM h_order WHERE order_no = $1', [orderNo]);
      return json({ success: true }, cors);
    }

    // GET /api/orders/:order_no/header
    if (method === 'GET' && path.match(/^\/api\/orders\/\d+\/header$/)) {
      const orderNo = parseInt(path.split('/')[3]);
      const { rows } = await pool.query(`
        SELECT h.order_no, h.cus_id, c.cus_name, h.order_date
        FROM h_order h
        LEFT JOIN cus_name c ON h.cus_id = c.cus_id
        WHERE h.order_no = $1
      `, [orderNo]);
      return json(rows[0] || {}, cors);
    }

    // ===== ORDER DETAILS =====
    // GET /api/orders/:order_no/details
    if (method === 'GET' && path.match(/^\/api\/orders\/\d+\/details$/)) {
      const orderNo = parseInt(path.split('/')[3]);
      const { rows } = await pool.query(`
        SELECT d.*, g.goods_name
        FROM d_order d
        LEFT JOIN goods_name g ON d.goods_id = g.goods_id
        WHERE d.order_no = $1
        ORDER BY d.goods_id
      `, [orderNo]);
      return json(rows, cors);
    }

    // GET /api/orders/:order_no/details/:goods_id
    if (method === 'GET' && path.match(/^\/api\/orders\/\d+\/details\/.+$/)) {
      const parts = path.split('/');
      const orderNo = parseInt(parts[3]);
      const goodsId = decodeURIComponent(parts[5]);
      const { rows } = await pool.query(`
        SELECT d.*, g.goods_name
        FROM d_order d
        LEFT JOIN goods_name g ON d.goods_id = g.goods_id
        WHERE d.order_no = $1 AND d.goods_id = $2
      `, [orderNo, goodsId]);
      return json(rows[0] || {}, cors);
    }

    // POST /api/orders/:order_no/details  (add detail row)
    if (method === 'POST' && path.match(/^\/api\/orders\/\d+\/details$/)) {
      const orderNo = parseInt(path.split('/')[3]);
      const b = await request.json();
      await pool.query(`
        INSERT INTO d_order (order_no, goods_id, ord_date, fin_date, amount, cost_uni, tot_prc)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `, [orderNo, b.goods_id, b.ord_date, b.fin_date || null, b.amount, b.cost_uni, b.tot_prc]);
      return json({ success: true }, cors);
    }

    // PUT /api/orders/:order_no/details/:goods_id  (update detail)
    if (method === 'PUT' && path.match(/^\/api\/orders\/\d+\/details\/.+$/)) {
      const parts = path.split('/');
      const orderNo = parseInt(parts[3]);
      const goodsId = decodeURIComponent(parts[5]);
      const b = await request.json();
      await pool.query(`
        UPDATE d_order SET ord_date=$1, fin_date=$2, amount=$3, cost_uni=$4, tot_prc=$5
        WHERE order_no=$6 AND goods_id=$7
      `, [b.ord_date, b.fin_date || null, b.amount, b.cost_uni, b.tot_prc, orderNo, goodsId]);
      return json({ success: true }, cors);
    }

    // DELETE /api/orders/:order_no/details/:goods_id
    if (method === 'DELETE' && path.match(/^\/api\/orders\/\d+\/details\/.+$/)) {
      const parts = path.split('/');
      const orderNo = parseInt(parts[3]);
      const goodsId = decodeURIComponent(parts[5]);
      await pool.query('DELETE FROM d_order WHERE order_no=$1 AND goods_id=$2', [orderNo, goodsId]);
      return json({ success: true }, cors);
    }

    // ===== REPORT: PENDING DELIVERY =====
    if (method === 'GET' && path === '/api/report/pending') {
      const d1 = url.searchParams.get('date_from');
      const d2 = url.searchParams.get('date_to');
      const { rows } = await pool.query(`
        SELECT h.order_no, h.cus_id, h.order_date,
          c.cus_name, d.goods_id, g.goods_name,
          d.ord_date, d.fin_date, d.amount,
          d.cost_uni, d.tot_prc
        FROM h_order h
        JOIN d_order d ON h.order_no = d.order_no
        LEFT JOIN cus_name c ON h.cus_id = c.cus_id
        LEFT JOIN goods_name g ON d.goods_id = g.goods_id
        WHERE d.ord_date >= $1 AND d.ord_date <= $2 AND d.fin_date IS NULL
        ORDER BY h.cus_id, h.order_no, d.goods_id
      `, [d1, d2]);
      return json(rows, cors);
    }

    // ===== PROCESS: MOVE TO M_ORDER (Refactored with Transactions) =====
    if (method === 'POST' && path === '/api/process/morder') {
      const body = await request.json();
      const { date_from, date_to } = body;

      try {
        await pool.query('BEGIN');

        // 1. Insert into m_order
        const insertResult = await pool.query(`
          INSERT INTO m_order (cus_id, goods_id, doc_date, ord_date, fin_date, sys_date, amount, cost_tot)
          SELECT h.cus_id, d.goods_id, h.order_date AS doc_date, d.ord_date, d.fin_date, NOW() AS sys_date, d.amount, d.tot_prc AS cost_tot
          FROM h_order h
          JOIN d_order d ON h.order_no = d.order_no
          WHERE d.fin_date >= $1 AND d.fin_date <= $2
          ON CONFLICT DO NOTHING
        `, [date_from, date_to]);

        const rowsMoved = insertResult.rowCount;

        if (rowsMoved === 0) {
          await pool.query('ROLLBACK');
          return json({ success: true, rows_moved: 0, deleted_detail: 0, deleted_header: 0 }, cors);
        }

        // 2. Delete from d_order
        const deleteDetailResult = await pool.query(`
          DELETE FROM d_order 
          WHERE fin_date >= $1 AND fin_date <= $2
        `, [date_from, date_to]);

        // 3. Delete empty headers from h_order
        const deleteHeaderResult = await pool.query(`
          DELETE FROM h_order h
          WHERE NOT EXISTS (
            SELECT 1 FROM d_order d WHERE d.order_no = h.order_no
          )
        `);

        await pool.query('COMMIT');

        return json({ 
          success: true, 
          rows_moved: rowsMoved, 
          deleted_detail: deleteDetailResult.rowCount, 
          deleted_header: deleteHeaderResult.rowCount 
        }, cors);

      } catch (error) {
        await pool.query('ROLLBACK');
        throw error;
      }
    }
    // ===== GOODS (CRUD) =====
    // GET /api/goods - ดึงรายการสินค้าทั้งหมด
    if (method === 'GET' && path === '/api/goods') {
      const { rows } = await pool.query('SELECT goods_id, goods_name, cost_unit FROM goods_name ORDER BY goods_id');
      return json(rows, cors);
    }

    // POST /api/goods - เพิ่มสินค้าใหม่
    if (method === 'POST' && path === '/api/goods') {
      const b = await request.json();
      await pool.query(
        'INSERT INTO goods_name (goods_id, goods_name, cost_unit) VALUES ($1, $2, $3)',
        [b.goods_id, b.goods_name, b.cost_unit]
      );
      return json({ success: true }, cors);
    }

    // PUT /api/goods/:id - แก้ไขข้อมูลสินค้า
    if (method === 'PUT' && path.match(/^\/api\/goods\/(.+)$/)) {
      const goodsId = decodeURIComponent(path.split('/')[3]);
      const b = await request.json();
      await pool.query(
        'UPDATE goods_name SET goods_name = $1, cost_unit = $2 WHERE goods_id = $3',
        [b.goods_name, b.cost_unit, goodsId]
      );
      return json({ success: true }, cors);
    }

    // DELETE /api/goods/:id - ลบสินค้า
    if (method === 'DELETE' && path.match(/^\/api\/goods\/(.+)$/)) {
      const goodsId = decodeURIComponent(path.split('/')[3]);
      await pool.query('DELETE FROM goods_name WHERE goods_id = $1', [goodsId]);
      return json({ success: true }, cors);
    }
    // ===== DASHBOARD STATS =====
    // GET /api/dashboard-stats - ดึงสถิติหน้าแรก
    if (method === 'GET' && path === '/api/dashboard-stats') {
      try {
        // ยิงคำสั่งนับจำนวนพร้อมกัน 4 ตารางเพื่อความรวดเร็ว
        const [cusRes, goodsRes, orderRes, pendingRes] = await Promise.all([
          pool.query('SELECT COUNT(*) FROM cus_name'),
          pool.query('SELECT COUNT(*) FROM goods_name'),
          pool.query('SELECT COUNT(*) FROM h_order'),
          pool.query('SELECT COUNT(*) FROM d_order WHERE fin_date IS NULL')
        ]);

        return json({
          customers: parseInt(cusRes.rows[0].count),
          goods: parseInt(goodsRes.rows[0].count),
          orders: parseInt(orderRes.rows[0].count),
          pending: parseInt(pendingRes.rows[0].count)
        }, cors);
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }

    return new Response('Not found', { status: 404 });

  } catch(err) {
    console.error(err);
    return json({ error: err.message }, { ...cors, status: 500 });
  } finally {
    await pool.end();
  }
}

function json(data, headers = {}) {
  return new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json', ...headers }
  });
}