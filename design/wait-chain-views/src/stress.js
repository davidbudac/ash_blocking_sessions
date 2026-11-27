// Deterministic synthetic "busy OLTP" blocking window for scale testing (dataset "stress").
// Peak ≈ 200 concurrent waiting sessions, ~70 root blockers over 15 minutes, chains up to
// depth 5, a lock-handoff convoy (waiters re-parent at every handoff), a 2-session cycle,
// RAC (2 instances), holders that ASH never sampled (no b* identity), and short noise blips.
// Field semantics follow sql/20_emit_html.sql; TIME_WAITED (tw) is set only on the last
// sample of each wait, as in real ASH. Exposed as window.ASH_STRESS() -> { meta, rows }.
window.ASH_STRESS = function () {
  'use strict';
  let seed = 0x5eed1234;
  const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = a => a[Math.floor(rnd() * a.length)];
  const shuffle = a => { const b = a.slice(); for (let k = b.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); const t = b[k]; b[k] = b[j]; b[j] = t; } return b; };  // engine-independent
  const N = 90, STEP = 10000, T0 = Date.UTC(2026, 4, 21, 8, 0, 0);
  const ts = i => new Date(T0 + i * STEP).toISOString().slice(0, 19);

  // ---- identities ----
  const USER = { WEB_API: 'APP_WEB', MOBILE_API: 'APP_MOB', CARD_AUTH: 'APP_CARD', BILLING: 'APP_BILL', ORDERS_API: 'APP_WEB',
    INGEST: 'APP_INGEST', DW_QUERY: 'APP_DW', REPORTING: 'APP_RPT', HR_UI: 'APP_HR', HR_BATCH: 'APP_HR', PRICING_SVC: 'APP_PRICE',
    NIGHTLY_BATCH: 'APP_BATCH', ETL_LOAD: 'APP_ETL', CRM_UI: 'APP_CRM', SUPPORT_TOOL: 'SUPPORT', ADMIN_CONSOLE: 'DBA_JOE',
    DDL_ADMIN: 'DEPLOY', PAYROLL_RUN: 'APP_PAY' };
  const SVC = { WEB_API: 'web_svc', MOBILE_API: 'mobile_svc', CARD_AUTH: 'card_svc', BILLING: 'billing_svc', ORDERS_API: 'orders_svc',
    INGEST: 'ingest_svc', DW_QUERY: 'dw_svc', REPORTING: 'dw_svc', HR_UI: 'hr_svc', HR_BATCH: 'hr_svc', PRICING_SVC: 'pricing_svc',
    NIGHTLY_BATCH: 'batch_svc', ETL_LOAD: 'batch_svc', CRM_UI: 'crm_svc', SUPPORT_TOOL: 'app_svc', ADMIN_CONSOLE: 'app_svc',
    DDL_ADMIN: 'SYS$USERS', PAYROLL_RUN: 'batch_svc' };
  const nextSid = { 1: 100, 2: 100 };
  function sess(module, action, inst) {
    inst = inst || 1; const sid = nextSid[inst]; nextSid[inst] += ri(1, 7);
    return { inst, sid, serial: ri(1000, 65000), module, action, user: USER[module] || 'APP', svc: SVC[module] || 'app_svc',
      client: module + '-' + ri(1, 40) };
  }
  const sqlText = {};
  const ALPH = '0123456789abcdfghjkmnpqrstuvwxyz';
  function sqlId(txt) {
    let h = 2166136261; for (let k = 0; k < txt.length; k++) h = Math.imul(h ^ txt.charCodeAt(k), 16777619);
    let id = '', x = h >>> 0;
    for (let k = 0; k < 13; k++) { id += ALPH[x % 32]; x = (Math.imul(x ^ (x >>> 13), 2654435761) >>> 0) ^ (k * 7919); x >>>= 0; }
    sqlText[id] = txt; return id;
  }
  const xid = () => [ri(1, 40), ri(1, 60), ri(1000, 60000)].map((v, n) => v.toString(16).toUpperCase().padStart(n < 2 ? 4 : 8, '0')).join('');

  // ---- emission ----
  // A wait = waiter session + [start,end] + blocker as function of sample + what is waited on.
  // holderAct(h, i) gives the holder's own ASH state at i: { st:'ON CPU'|'WAITING', ev, wc, op, obj, sql } or null (not sampled).
  const waits = [];
  const actOf = new Map();          // session -> function(i) -> activity | null
  const waitingOn = new Map();      // session -> [{start,end,ev,wc,blk}] (so a waiter that also blocks reports "WAITING")
  function wait(w, start, end, blk, o) {
    start = Math.max(0, start); end = Math.min(N - 1, end); if (end < start) return;
    const rec = Object.assign({ w, start, end, blk }, o); waits.push(rec);
    if (!waitingOn.has(w)) waitingOn.set(w, []); waitingOn.get(w).push(rec);
  }
  function holderState(h, i) {
    const ws = waitingOn.get(h);
    if (ws) for (const r of ws) if (i >= r.start && i <= r.end) return { st: 'WAITING', ev: r.ev, wc: r.wc, op: r.op, obj: r.obj, sql: r.sql };
    const f = actOf.get(h); return f ? f(i) : null;
  }
  const TXm6 = 1415053318, TXm4 = 1415053316, TMm3 = 1414332419, ULm6 = 1431044102;

  // 1. HOT_ACCT — payroll batch holds a hot APP.ACCOUNTS row, then goes idle (never sampled) until it commits.
  const R1 = sess('PAYROLL_RUN', 'POST_LEDGER'); const R1x = xid();
  const R1sql = sqlId('UPDATE app.accounts SET balance = balance - :amt WHERE acct_id = :id');
  actOf.set(R1, i => (i >= 24 && i <= 26) || i === 50 ? { st: 'ON CPU', op: 'UPDATE', obj: 'APP.ACCOUNTS', sql: R1sql } : null);
  const mixes = [['WEB_API', 'TRANSFER', .5], ['MOBILE_API', 'BALANCE_UPDATE', .2], ['CARD_AUTH', 'AUTHORIZE', .15], ['BILLING', 'APPLY_FEE', .1]];
  const odd = [['ADMIN_CONSOLE', 'FIX_BALANCE'], ['SUPPORT_TOOL', 'MANUAL_ADJUST'], ['CRM_UI', 'REFUND']];
  const acctSql = {};
  function mixPick() { let u = rnd(); for (const m of mixes) { if ((u -= m[2]) < 0) return m; } return pick(odd); }
  const hotRow = { obj: 'APP.ACCOUNTS', curFile: 21, curBlock: 80044, curRow: 3, p1: TXm6, p2: 655391, p3: 24011, bXid: R1x };
  let Wstar = null;
  for (let i = 25; i <= 68; i++) {
    const lam = i < 42 ? 1 + (i - 25) * 0.45 : 2.3;
    let n = Math.floor(lam + rnd()); if (i === 26) n = Math.max(n, 1);
    for (let k = 0; k < n; k++) {
      const m = mixPick(); const s = sess(m[0], m[1]);
      const key = m[0] + m[1]; acctSql[key] = acctSql[key] || sqlId('UPDATE app.accounts SET balance = balance + :amt WHERE acct_id = :id /* ' + m[0] + ' */');
      const abandon = rnd() < 0.28, end = abandon ? i + ri(3, 9) : 69;
      if (!Wstar && i === 26) { Wstar = s; wait(s, i, 69, R1, Object.assign({ ev: 'enq: TX - row lock contention', wc: 'Application', op: 'UPDATE', sql: acctSql[key], tw: 1 }, hotRow)); continue; }
      wait(s, i, Math.min(end, 69), R1, Object.assign({ ev: 'enq: TX - row lock contention', wc: 'Application', op: 'UPDATE', sql: acctSql[key] }, hotRow));
    }
  }
  // Cascade inside HOT_ACCT: W* (a TRANSFER waiter) already holds an APP.TRANSFERS row → 25 waiters; one of them holds TRANSFER_LOG → 6 more.
  const Wx = xid(); let Xstar = null; const trSql = sqlId('UPDATE app.transfers SET status = :s WHERE transfer_id = :id');
  for (let n = 0; n < 25; n++) {
    const s = sess('WEB_API', 'TRANSFER_STATUS'); const st = 30 + Math.floor(n * 1.2);
    wait(s, st, n === 0 ? 70 : 70 + (n % 2), Wstar, { ev: 'enq: TX - row lock contention', wc: 'Application', op: 'UPDATE', sql: trSql,
      obj: 'APP.TRANSFERS', curFile: 22, curBlock: 51007, curRow: 12, p1: TXm6, p2: 720915, p3: 9001, bXid: Wx });
    if (n === 0) Xstar = s;
  }
  const lgSql = sqlId('INSERT INTO app.transfer_log (transfer_id, note) VALUES (:1, :2)'); const Xx = xid();
  for (let n = 0; n < 6; n++) {
    const s = sess('REPORTING', 'TRANSFER_AUDIT');
    wait(s, 36 + n * 4, 71, Xstar, { ev: 'enq: TX - row lock contention', wc: 'Application', op: 'INSERT', sql: lgSql,
      obj: 'APP.TRANSFER_LOG', curFile: 23, curBlock: 61100, curRow: n, p1: TXm6, p2: 786455, p3: 311, bXid: Xx });
  }

  // 2. CONVOY — ID-counter row handed from session to session (FIFO); every waiter re-parents at each handoff.
  const pool = []; for (let n = 0; n < 40; n++) pool.push(sess('ORDERS_API', 'NEXT_ORDER_ID'));
  const ctrSql = sqlId('UPDATE app.id_counter SET last_id = last_id + 1 WHERE name = :n RETURNING last_id INTO :id');
  const holderAt = new Array(N).fill(null), queueAt = [];
  {
    const away = new Map(pool.map(s => [s, 12 + ri(0, 6)])); let holder = null, left = 0; let queue = [];
    for (let i = 12; i <= 80; i++) {
      for (const [s, back] of away) if (back <= i) { queue.push(s); away.delete(s); }
      if (!holder || left <= 0) { if (holder) away.set(holder, i + ri(1, 7)); holder = queue.shift() || null; left = ri(1, 2); }
      left--; holderAt[i] = holder; queueAt[i] = queue.slice();
    }
    // turn queue snapshots into waits (a wait = contiguous presence in the queue)
    const open = new Map();
    for (let i = 12; i <= 81; i++) {
      const q = i <= 80 ? new Set(queueAt[i]) : new Set();
      for (const [s, st] of open) if (!q.has(s)) { wait(s, st, i - 1, j => holderAt[j], { ev: 'enq: TX - row lock contention', wc: 'Application',
        op: 'UPDATE', sql: ctrSql, obj: 'APP.ID_COUNTER', curFile: 9, curBlock: 2201, curRow: 0, p1: TXm6, p2: 393230, p3: 7700 }); open.delete(s); }
      for (const s of q) if (!open.has(s)) open.set(s, i);
    }
    const hx = new Map(pool.map(s => [s, xid()]));
    pool.forEach(s => actOf.set(s, i => holderAt[i] === s ? (rnd() < 0.3 ? { st: 'WAITING', ev: 'log file sync', wc: 'Commit', op: 'UPDATE', obj: 'APP.ID_COUNTER', sql: ctrSql }
      : { st: 'ON CPU', op: 'UPDATE', obj: 'APP.ID_COUNTER', sql: ctrSql }) : null));
    waits.forEach(r => { if (r.obj === 'APP.ID_COUNTER') r.bXidFn = j => hx.get(holderAt[j]); });
  }

  // 3. DDL — package recompile during business hours: library cache lock/pin storm, mass release.
  const R3 = sess('DDL_ADMIN', 'ALTER_PACKAGE'); const ddlSql = sqlId('ALTER PACKAGE app.pkg_billing COMPILE');
  actOf.set(R3, i => i % 2 ? { st: 'WAITING', ev: 'db file sequential read', wc: 'User I/O', op: 'ALTER PACKAGE', obj: 'APP.PKG_BILLING', sql: ddlSql }
    : { st: 'ON CPU', op: 'ALTER PACKAGE', obj: 'APP.PKG_BILLING', sql: ddlSql });
  const ddlMods = [['BILLING', 'APPLY_FEE'], ['WEB_API', 'CHECKOUT'], ['CARD_AUTH', 'AUTHORIZE'], ['MOBILE_API', 'PAY']];
  for (let n = 0; n < 45; n++) {
    const m = ddlMods[n % 4]; const s = sess(m[0], m[1]); const pin = rnd() < 0.4;
    wait(s, 36 + Math.floor(n / 6), 45, R3, { ev: pin ? 'library cache pin' : 'library cache lock', wc: 'Concurrency', op: 'PL/SQL EXECUTE',
      sql: sqlId('BEGIN app.pkg_billing.' + m[1].toLowerCase() + '(:1); END;'), obj: 'APP.ORDERS', bObjOverride: 'APP.PKG_BILLING',
      p1: 1407374884 + n, p2: 1407376000 + n, p3: 3 });
  }

  // 4. TM — purge on a parent table with an unindexed FK.
  const R4 = sess('HR_BATCH', 'PURGE_DEPT'); const tmSql = sqlId('DELETE FROM app.dept WHERE closed = 1');
  actOf.set(R4, i => i < 58 ? { st: 'ON CPU', op: 'DELETE', obj: 'APP.DEPT', sql: tmSql } : null);
  for (let n = 0; n < 15; n++) {
    const s = sess('HR_UI', 'UPDATE_EMP');
    wait(s, 48 + Math.floor(n * 0.7), 60 + (n % 3), R4, { ev: 'enq: TM - contention', wc: 'Application', op: 'UPDATE',
      sql: sqlId('UPDATE app.emp SET dept_id = :1 WHERE emp_id = :2'), obj: 'APP.EMP', p1: TMm3, p2: 99231, p3: 0, bXid: xid() });
  }

  // 5. Buffer busy insert storm — hot right-hand index/heap blocks; holders change every sample.
  const ing = []; for (let n = 0; n < 14; n++) ing.push(sess('INGEST', 'WRITE_EVENT'));
  const insSql = sqlId('INSERT INTO app.events (id, ts, payload) VALUES (app.events_seq.nextval, :1, :2)');
  const ingHold = new Map();
  for (let i = 18; i <= 78; i++) {
    const shuffled = shuffle(ing); const nh = ri(1, 3); let p = nh;
    for (let h = 0; h < nh; h++) {
      const holder = shuffled[h]; ingHold.set(holder.sid + '@' + i, true); const nw = ri(2, 4);
      for (let k = 0; k < nw && p < shuffled.length; k++, p++) wait(shuffled[p], i, i, holder, { ev: 'buffer busy waits', wc: 'Concurrency',
        op: 'INSERT', sql: insSql, obj: 'APP.EVENTS', curFile: 33, curBlock: 9001 + h, p1: 33, p2: 9001 + h, p3: 1, twShort: true });
    }
  }
  ing.forEach(s => actOf.set(s, i => ingHold.get(s.sid + '@' + i) ? { st: 'ON CPU', op: 'INSERT', obj: 'APP.EVENTS', sql: insSql } : null));

  // 6. ITL — bulk update starves the block's ITL slots; holder idle between batches.
  const R6 = sess('ETL_LOAD', 'BULK_UPDATE'); actOf.set(R6, i => i % 5 === 0 ? { st: 'ON CPU', op: 'UPDATE', obj: 'APP.ORDERS' } : null);
  for (let n = 0; n < 5; n++) wait(sess('ETL_LOAD', 'UPDATE_FACT'), 6 + n, 28 + n, R6, { ev: 'enq: TX - allocate ITL entry', wc: 'Configuration',
    op: 'UPDATE', sql: sqlId('UPDATE app.orders SET etl_flag = :1 WHERE order_id = :2'), obj: 'APP.ORDERS', curFile: 12, curBlock: 45015, p1: TXm4, p2: 458755, p3: 4509, bXid: xid() });

  // 7. RAC — gc buffer busy on instance 2 (and one cross-instance holder on instance 1).
  const dwSql = sqlId('SELECT /*+ full(f) */ SUM(amount) FROM dw.fact_sales f WHERE sale_date >= :d');
  for (let r = 0; r < 3; r++) {
    const h = sess('DW_QUERY', 'SCAN_FACT', r === 2 ? 1 : 2);
    actOf.set(h, () => ({ st: 'WAITING', ev: 'db file scattered read', wc: 'User I/O', op: 'SELECT', obj: 'DW.FACT_SALES', sql: dwSql }));
    const st = 30 + r * 8, nW = 3 + r * 2;
    for (let n = 0; n < nW; n++) wait(sess(n % 2 ? 'REPORTING' : 'DW_QUERY', n % 2 ? 'READ_CUBE' : 'SCAN_FACT', 2), st + n, st + 18 + n, h,
      { ev: 'gc buffer busy acquire', wc: 'Cluster', op: 'SELECT', sql: dwSql, obj: 'DW.FACT_SALES', curFile: 41, curBlock: 7700 + r, p1: 41, p2: 7700 + r, p3: 1 });
  }

  // 8. Deep chain — nightly batch steps A→B→C→D→E, open at both window edges, each with its own leaf waiters.
  const steps = ['STEP_A', 'STEP_B', 'STEP_C', 'STEP_D', 'STEP_E'].map(a => sess('NIGHTLY_BATCH', a));
  actOf.set(steps[0], i => i % 3 === 0 ? { st: 'ON CPU', op: 'UPDATE', obj: 'APP.LEDGER' } : null);
  const nbSql = sqlId('UPDATE app.ledger SET closed = 1 WHERE period = :p');
  for (let d = 1; d < 5; d++) {
    wait(steps[d], 0, N - 1, steps[d - 1], { ev: 'enq: TX - row lock contention', wc: 'Application', op: 'UPDATE', sql: nbSql,
      obj: 'APP.LEDGER', curFile: 17, curBlock: 3300 + d, curRow: d, p1: TXm6, p2: 100000 + d, p3: 50 + d, bXid: xid() });
    const nl = d % 2 ? 2 : 1;
    for (let n = 0; n < nl; n++) wait(sess('NIGHTLY_BATCH', 'LEAF_' + d + n), ri(0, 20), N - 1, steps[d], { ev: 'enq: TX - row lock contention', wc: 'Application',
      op: 'UPDATE', sql: nbSql, obj: 'APP.LEDGER', curFile: 17, curBlock: 3400 + d, curRow: n, p1: TXm6, p2: 110000 + d, p3: 70 + n, bXid: xid() });
  }

  // 9. UL — DBMS_LOCK held by a sleeping cache refresher (never sampled).
  const R9 = sess('PRICING_SVC', 'REFRESH_CACHE'); actOf.set(R9, () => null);
  for (let n = 0; n < 20; n++) wait(sess('PRICING_SVC', 'GET_PRICE'), 54 + Math.floor(n / 2), 72, R9, { ev: 'enq: UL - contention', wc: 'Application',
    op: 'PL/SQL EXECUTE', sql: sqlId('BEGIN app.pricing.get_price(:1, :2); END;'), obj: 'APP.PRICE_LIST', p1: ULm6, p2: 1073741921, p3: 0 });

  // 10. Noise — short row-lock blips from many unrelated roots.
  const noiseMods = [['CRM_UI', 'EDIT_CUSTOMER'], ['WEB_API', 'CHECKOUT'], ['SUPPORT_TOOL', 'FIX_ORDER'], ['ADMIN_CONSOLE', 'BULK_EDIT'], ['ORDERS_API', 'UPDATE_ORDER'], ['MOBILE_API', 'PROFILE']];
  for (let b = 0; b < 48; b++) {
    const m = pick(noiseMods); const h = sess(m[0], m[1]); const st = ri(0, N - 4), len = ri(1, 3); const idle = rnd() < 0.5;
    const tbl = rnd() < 0.5 ? 'APP.CUSTOMERS' : 'APP.ORDERS'; const sq = sqlId('UPDATE ' + tbl.toLowerCase() + ' SET updated_at = SYSTIMESTAMP WHERE id = :1 /* ' + m[1] + ' */');
    actOf.set(h, () => idle ? null : { st: 'ON CPU', op: 'UPDATE', obj: tbl, sql: sq });
    const nw = ri(1, 3), row = { curFile: tbl === 'APP.CUSTOMERS' ? 14 : 12, curBlock: ri(40000, 90000), curRow: ri(0, 40) };
    for (let n = 0; n < nw; n++) { const wm = pick(noiseMods); wait(sess(wm[0], wm[1]), st, st + len - 1, h, Object.assign({ ev: 'enq: TX - row lock contention', wc: 'Application',
      op: 'UPDATE', sql: sq, obj: tbl, p1: TXm6, p2: ri(100000, 900000), p3: ri(100, 9000), bXid: xid() }, row)); }
  }

  // 11. Cycle — two transfers deadlocking, caught in one sample before ORA-00060 resolves it.
  const c1 = sess('WEB_API', 'TRANSFER'), c2 = sess('WEB_API', 'TRANSFER'); const cSql = acctSql.WEB_APITRANSFER || R1sql;
  wait(c1, 41, 41, c2, { ev: 'enq: TX - row lock contention', wc: 'Application', op: 'UPDATE', sql: cSql, obj: 'APP.ACCOUNTS', curFile: 21, curBlock: 80051, curRow: 5, p1: TXm6, p2: 1, p3: 1 });
  wait(c2, 41, 41, c1, { ev: 'enq: TX - row lock contention', wc: 'Application', op: 'UPDATE', sql: cSql, obj: 'APP.ACCOUNTS', curFile: 21, curBlock: 80051, curRow: 6, p1: TXm6, p2: 2, p3: 2 });

  // ---- rows ----
  const rows = [];
  for (const r of waits) {
    for (let i = r.start; i <= r.end; i++) {
      const b = typeof r.blk === 'function' ? r.blk(i) : r.blk; if (!b) continue;
      const w = r.w, last = i === r.end;
      const o = { t: ts(i), inst: w.inst, sid: w.sid, serial: w.serial, bInst: b.inst, bSid: b.sid, bSer: b.serial,
        ev: r.ev, wc: r.wc, module: w.module, action: w.action, user: w.user, svc: w.svc, client: w.client,
        obj: r.obj, sqlId: r.sql, sqlOp: r.op, sqlExec: ts(r.start) };
      if (last) o.tw = r.twShort ? ri(4000, 90000) : ((i - r.start + 1) * STEP - ri(0, 9000)) * 1000;
      ['curFile', 'curBlock', 'curRow', 'p1', 'p2', 'p3'].forEach(k => { if (r[k] != null) o[k] = r[k]; });
      const bx = r.bXidFn ? r.bXidFn(i) : r.bXid; if (bx) o.bXid = bx;
      const h = holderState(b, i);
      if (h) {                                   // holder sampled at i → enrichment present
        o.bState = h.st; if (h.ev) { o.bEv = h.ev; o.bWc = h.wc; }
        if (h.op) o.bSqlOp = h.op; if (h.obj) o.bObj = h.obj; if (h.sql) o.bSqlId = h.sql;
        o.bMod = b.module; o.bAct = b.action; o.bUser = b.user;
      }
      if (r.bObjOverride) o.bObj = r.bObjOverride;
      rows.push(o);
    }
  }
  rows.sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : a.inst - b.inst || a.sid - b.sid);
  const meta = { dbName: 'PRODDB', beginTime: ts(0), endTime: ts(N), sqlText, dataset: 'stress' };
  return { meta, rows };
};
