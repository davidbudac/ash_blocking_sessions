-- Query DBA_HIST_ACTIVE_SESS_HISTORY and PRINT the report JSON to stdout.
--
-- Fully read-only against the database: no DDL, no DML, no directory objects,
-- no server-side file access. The two JSON documents are emitted through
-- DBMS_OUTPUT between marker lines; run_report.sh captures stdout, extracts
-- them, and splices them into assets/template.html on the CLIENT side.
--
-- Output protocol (consumed by run_report.sh):
--   __META_JSON_BEGIN__ ... __META_JSON_END__   the meta JSON, in chunk lines
--   __DATA_JSON_BEGIN__ ... __DATA_JSON_END__   the data JSON, in chunk lines
-- Each chunk line is wrapped in '#' sentinels: #<up to 500 chars>#. SQL*Plus
-- strips trailing whitespace from output lines, so a chunk ending in a space
-- would silently lose it without the closing sentinel (this corrupted string
-- values in testing). The client strips the sentinels and concatenates chunks
-- WITHOUT newlines (a boundary can fall mid-token). The JSON generation
-- functions escape control characters, so the payload itself never contains a
-- literal newline — concatenation is safe. Anything outside the markers is
-- human-readable progress info.
--
-- Expects DEFINEs set by the driver:
--   begin_time  ISO 'YYYY-MM-DDTHH24:MI:SS' or 'AUTO' (= SYSTIMESTAMP - 2h)
--   end_time    ISO 'YYYY-MM-DDTHH24:MI:SS' or 'AUTO' (= SYSTIMESTAMP)
--
-- Always reports across every container in the connected CDB. AWR/ASH lives in
-- CDB$ROOT, so the report connects there (via the connect string) and reads all
-- containers at once; each emitted row still carries its own 'conId'. Blocking
-- chains never span containers, so a multi-PDB report shows cleanly separated
-- chains without any server-side container filter.

DECLARE
  c_fmt         CONSTANT VARCHAR2(40) := 'YYYY-MM-DD"T"HH24:MI:SS';
  -- 500 chars/line: stays under DBMS_OUTPUT's 32767-byte line cap and POSIX
  -- LINE_MAX (2048 bytes) even if every character were 4-byte UTF-8, so the
  -- client-side awk never sees an over-long record (matters on AIX).
  c_chunk       CONSTANT PLS_INTEGER := 500;

  l_begin_arg   VARCHAR2(40) := TRIM('&begin_time');
  l_end_arg     VARCHAR2(40) := TRIM('&end_time');
  l_begin       TIMESTAMP;
  l_end         TIMESTAMP;

  l_row_count   NUMBER;
  l_data        CLOB;
  l_meta        CLOB;

  -- SQL details (meta.sqlInfo) for the statements involved in blocking. Caps keep
  -- the report bounded; meta.sqlInfoLimits tells the client what was truncated.
  c_max_sql     CONSTANT PLS_INTEGER := 150;     -- statements, most involved first
  c_max_text    CONSTANT PLS_INTEGER := 65536;   -- characters of text per statement
  c_max_plans   CONSTANT PLS_INTEGER := 4;       -- plan hash values per statement
  c_max_lines   CONSTANT PLS_INTEGER := 300;     -- plan lines per plan
  l_dbid        NUMBER;
  l_snap_lo     NUMBER;
  l_snap_hi     NUMBER;
  l_snap_begin  TIMESTAMP;
  l_snap_end    TIMESTAMP;
  l_sql_ids     SYS.ODCIVARCHAR2LIST := SYS.ODCIVARCHAR2LIST();
  l_sql_count   PLS_INTEGER := 0;
  l_sql_info    CLOB;

  -- Print a CLOB as sentinel-wrapped chunk lines between BEGIN/END markers.
  -- The '#' sentinels protect leading/trailing whitespace in each chunk from
  -- SQL*Plus line trimming; the client strips them before joining.
  PROCEDURE print_clob(p_tag IN VARCHAR2, p_val IN CLOB) IS
    l_len PLS_INTEGER := NVL(DBMS_LOB.GETLENGTH(p_val), 0);
    l_pos PLS_INTEGER := 1;
  BEGIN
    DBMS_OUTPUT.PUT_LINE('__' || p_tag || '_BEGIN__');
    WHILE l_pos <= l_len LOOP
      DBMS_OUTPUT.PUT_LINE('#' || DBMS_LOB.SUBSTR(p_val, c_chunk, l_pos) || '#');
      l_pos := l_pos + c_chunk;
    END LOOP;
    DBMS_OUTPUT.PUT_LINE('__' || p_tag || '_END__');
  END print_clob;
BEGIN
  IF l_begin_arg IS NULL OR UPPER(l_begin_arg) IN ('AUTO','') THEN
    l_begin := SYSTIMESTAMP - INTERVAL '2' HOUR;
  ELSE
    l_begin := TO_TIMESTAMP(l_begin_arg, c_fmt);
  END IF;

  IF l_end_arg IS NULL OR UPPER(l_end_arg) IN ('AUTO','') THEN
    l_end := SYSTIMESTAMP;
  ELSE
    l_end := TO_TIMESTAMP(l_end_arg, c_fmt);
  END IF;

  DBMS_OUTPUT.PUT_LINE('Window : ' || TO_CHAR(l_begin, c_fmt) || ' .. ' || TO_CHAR(l_end, c_fmt));
  DBMS_OUTPUT.PUT_LINE('Scope  : all containers');

  -- 1. Count first so we can warn / refuse on huge windows.
  SELECT COUNT(*)
    INTO l_row_count
    FROM dba_hist_active_sess_history
   WHERE sample_time BETWEEN l_begin AND l_end
     AND blocking_session IS NOT NULL
     AND blocking_session_status IN ('VALID', 'NOT IN WAIT', 'GLOBAL');

  DBMS_OUTPUT.PUT_LINE('Blocking samples found: ' || l_row_count);

  IF l_row_count > 100000 THEN
    RAISE_APPLICATION_ERROR(-20001,
      'Too many blocking samples (' || l_row_count ||
      '). Narrow the time range.');
  END IF;

  -- 2. Build data JSON. Left-join blocker's own sample row (when the blocker
  -- was itself active that sample) to enrich tooltips with what the blocker
  -- was doing. Compact JSON: ABSENT ON NULL skips empty fields.
  IF l_row_count = 0 THEN
    l_data := TO_CLOB('[]');
  ELSE
    WITH ash AS (
      -- Materialize the window's ASH rows into a temp segment first. Self-joining
      -- DBA_HIST_ACTIVE_SESS_HISTORY (a complex, non-mergeable UNION ALL view)
      -- directly with an ANSI outer join makes the optimizer need a ROWID for the
      -- non-key-preserved view and raises ORA-01445. Joining the materialized set
      -- to itself sidesteps that (and scans the big view only once). Keep ALL rows
      -- in the window here (not just blocked ones) so blocker rows are present for
      -- the b.* enrichment join below.
      SELECT /*+ MATERIALIZE */
             dbid, snap_id, sample_id, sample_time, instance_number,
             COUNT(*) OVER (PARTITION BY dbid, snap_id, sample_id, instance_number, session_id) AS sid_sample_rows,
             session_id, session_serial#, blocking_inst_id, blocking_session,
             blocking_session_serial#, blocking_session_status, event, wait_class,
             session_state, usecs_per_row, sql_id, module, action, program, machine, user_id, con_id,
             current_obj#,
             -- Root-cause pointers (all plain columns of the view; no extra cost).
             session_type, sql_opname, sql_exec_start, sql_plan_hash_value,
             top_level_sql_id, plsql_entry_object_id, plsql_entry_subprogram_id,
             xid, p1text, p1, p2text, p2, p3text, p3,
             current_file#, current_block#, current_row#,
             time_waited, client_id, service_hash, blocking_hangchain_info,
             in_parse, in_hard_parse, in_sql_execution, in_plsql_execution
        FROM dba_hist_active_sess_history
       WHERE sample_time BETWEEN l_begin AND l_end
    )
    SELECT JSON_ARRAYAGG(
             JSON_OBJECT(
               't'       VALUE TO_CHAR(w.sample_time, 'YYYY-MM-DD"T"HH24:MI:SS'),
               'inst'    VALUE w.instance_number,
               'sid'     VALUE w.session_id,
               'serial'  VALUE w.session_serial#,
               'bInst'   VALUE NVL(w.blocking_inst_id, w.instance_number),
               'bSid'    VALUE w.blocking_session,
               'bSer'    VALUE COALESCE(NULLIF(w.blocking_session_serial#, 0), b.session_serial#),
               'bStatus' VALUE w.blocking_session_status,
               'ev'      VALUE w.event,
               'wc'      VALUE w.wait_class,
               'obj'     VALUE CASE WHEN ow.owner IS NOT NULL
                                    THEN ow.owner || '.' || ow.object_name END,
               'sqlId'   VALUE w.sql_id,
               'module'  VALUE w.module,
               'action'  VALUE w.action,
               'prog'    VALUE w.program,
               'mach'    VALUE w.machine,
               'userId'  VALUE w.user_id,
               'user'    VALUE u_w.username,
               'conId'   VALUE w.con_id,
               'bObserved' VALUE CASE WHEN b.session_id IS NOT NULL THEN 1 END,
               'usecsPerRow' VALUE w.usecs_per_row,
               -- Historical ASH retains roughly one in ten in-memory samples, and
               -- DBA_HIST's USECS_PER_ROW already carries that retained interval
               -- (~10 s per row on 19c; V$ASH shows ~1 s). Do not scale it again.
               'sampleWeightMs' VALUE CASE WHEN w.usecs_per_row > 0 THEN w.usecs_per_row / 1000 END,
               'bEv'     VALUE b.event,
               'bSqlId'  VALUE b.sql_id,
               'bWc'     VALUE b.wait_class,
               'bState'  VALUE b.session_state,
               'bMod'    VALUE b.module,
               'bAct'    VALUE b.action,
               'bProg'   VALUE b.program,
               'bMach'   VALUE b.machine,
               'bUser'   VALUE u_b.username,
               -- Locators so the report can print a copy-paste SQL that
               -- reproduces this exact sample from DBA_HIST_ACTIVE_SESS_HISTORY.
               'snapId'  VALUE w.snap_id,
               'sampleId' VALUE w.sample_id,
               -- Waiter root-cause pointers.
               'sessType' VALUE w.session_type,
               'state'   VALUE w.session_state,
               'sqlOp'   VALUE w.sql_opname,
               'sqlExec' VALUE TO_CHAR(w.sql_exec_start, 'YYYY-MM-DD"T"HH24:MI:SS'),
               'phv'     VALUE NULLIF(w.sql_plan_hash_value, 0),
               'topSql'  VALUE CASE WHEN w.top_level_sql_id <> NVL(w.sql_id, '-') THEN w.top_level_sql_id END,
               'plsql'   VALUE CASE WHEN pw.owner IS NOT NULL THEN
                                 pw.owner || '.' || pw.object_name ||
                                 CASE WHEN pw.procedure_name IS NOT NULL THEN '.' || pw.procedure_name END END,
               'xid'     VALUE RAWTOHEX(w.xid),
               'p1t'     VALUE w.p1text, 'p1' VALUE w.p1,
               'p2t'     VALUE w.p2text, 'p2' VALUE w.p2,
               'p3t'     VALUE w.p3text, 'p3' VALUE w.p3,
               'dObj'    VALUE ow.data_object_id,
               'curFile' VALUE NULLIF(w.current_file#, 0),
               'curBlock' VALUE NULLIF(w.current_block#, 0),
               'curRow'  VALUE CASE WHEN w.current_block# > 0 THEN w.current_row# END,
               'tw'      VALUE NULLIF(w.time_waited, 0),
               'client'  VALUE w.client_id,
               'svc'     VALUE sv_w.service_name,
               'hang'    VALUE w.blocking_hangchain_info,
               'inPlsql' VALUE CASE WHEN w.in_plsql_execution = 'Y' THEN 1 END,
               'inParse' VALUE CASE WHEN w.in_parse = 'Y' OR w.in_hard_parse = 'Y' THEN 1 END,
               -- Blocker root-cause pointers (only when the blocker was sampled).
               'bSessType' VALUE b.session_type,
               'bSqlOp'  VALUE b.sql_opname,
               'bSqlExec' VALUE TO_CHAR(b.sql_exec_start, 'YYYY-MM-DD"T"HH24:MI:SS'),
               'bPhv'    VALUE NULLIF(b.sql_plan_hash_value, 0),
               'bTopSql' VALUE CASE WHEN b.top_level_sql_id <> NVL(b.sql_id, '-') THEN b.top_level_sql_id END,
               'bPlsql'  VALUE CASE WHEN pb.owner IS NOT NULL THEN
                                 pb.owner || '.' || pb.object_name ||
                                 CASE WHEN pb.procedure_name IS NOT NULL THEN '.' || pb.procedure_name END END,
               'bXid'    VALUE RAWTOHEX(b.xid),
               'bObj'    VALUE CASE WHEN ob.owner IS NOT NULL
                                    THEN ob.owner || '.' || ob.object_name END,
               'bP1t'    VALUE b.p1text, 'bP1' VALUE b.p1,
               'bP2t'    VALUE b.p2text, 'bP2' VALUE b.p2,
               'bP3t'    VALUE b.p3text, 'bP3' VALUE b.p3,
               'bClient' VALUE b.client_id,
               'bSvc'    VALUE sv_b.service_name,
               'bInPlsql' VALUE CASE WHEN b.in_plsql_execution = 'Y' THEN 1 END
               ABSENT ON NULL
             )
             ORDER BY w.sample_time, w.instance_number, w.session_id
             RETURNING CLOB
           )
      INTO l_data
      FROM ash w
      LEFT JOIN ash b
             ON b.dbid             = w.dbid
            AND b.snap_id          = w.snap_id
            AND b.sample_id        = w.sample_id
            AND b.instance_number  = NVL(w.blocking_inst_id, w.instance_number)
            AND b.session_id       = w.blocking_session
            AND (b.session_serial# = w.blocking_session_serial#
                 OR ((w.blocking_session_serial# IS NULL OR w.blocking_session_serial# = 0)
                     AND b.sid_sample_rows = 1))
      -- Container-aware lookups: DBA_USERS/DBA_OBJECTS in CDB$ROOT can't see
      -- PDB users/objects, so join the CDB_* views on (con_id, id) instead.
      LEFT JOIN cdb_users u_w ON u_w.con_id = w.con_id AND u_w.user_id = w.user_id
      LEFT JOIN cdb_users u_b ON u_b.con_id = b.con_id AND u_b.user_id = b.user_id
      -- The object the waiter was on (CURRENT_OBJ# is -1/0 when not applicable).
      LEFT JOIN cdb_objects ow ON ow.con_id = w.con_id AND ow.object_id = w.current_obj#
      LEFT JOIN cdb_objects ob ON ob.con_id = b.con_id AND ob.object_id = b.current_obj#
      -- Which stored procedure the session entered (PLSQL_ENTRY_*), resolved
      -- to OWNER.PACKAGE.PROCEDURE via CDB_PROCEDURES (container-aware).
      LEFT JOIN cdb_procedures pw ON pw.con_id = w.con_id AND pw.object_id = w.plsql_entry_object_id
                                 AND pw.subprogram_id = w.plsql_entry_subprogram_id
      LEFT JOIN cdb_procedures pb ON pb.con_id = b.con_id AND pb.object_id = b.plsql_entry_object_id
                                 AND pb.subprogram_id = b.plsql_entry_subprogram_id
      -- Service name (ASH only stores the hash).
      LEFT JOIN (SELECT dbid, service_name_hash, MIN(service_name) AS service_name
                   FROM dba_hist_service_name GROUP BY dbid, service_name_hash) sv_w
             ON sv_w.dbid = w.dbid AND sv_w.service_name_hash = w.service_hash
      LEFT JOIN (SELECT dbid, service_name_hash, MIN(service_name) AS service_name
                   FROM dba_hist_service_name GROUP BY dbid, service_name_hash) sv_b
             ON sv_b.dbid = b.dbid AND sv_b.service_name_hash = b.service_hash
     WHERE w.blocking_session IS NOT NULL
       AND w.blocking_session_status IN ('VALID', 'NOT IN WAIT', 'GLOBAL');
  END IF;

  -- 3. SQL details for the statements involved in blocking: what blocked sessions
  -- ran (sql_id and top-level sql_id) and what each blocker ran in the same sample.
  -- Full text from DBA_HIST_SQLTEXT, DBA_HIST_SQLSTAT deltas summed over the AWR
  -- snapshots that overlap the window (per plan hash value), and the plan lines
  -- from DBA_HIST_SQL_PLAN. AWR keeps only top SQL, so stats/plans may be absent.
  SELECT dbid INTO l_dbid FROM v$database;
  SELECT MIN(snap_id), MAX(snap_id), MIN(begin_interval_time), MAX(end_interval_time)
    INTO l_snap_lo, l_snap_hi, l_snap_begin, l_snap_end
    FROM dba_hist_snapshot
   WHERE dbid = l_dbid
     AND end_interval_time > l_begin
     AND begin_interval_time < l_end;

  IF l_row_count > 0 AND l_snap_lo IS NOT NULL THEN
    WITH win AS (
      SELECT /*+ MATERIALIZE */
             dbid, snap_id, sample_id, instance_number, session_id, session_serial#,
             sql_id, top_level_sql_id, blocking_inst_id, blocking_session,
             blocking_session_serial#, blocking_session_status
        FROM dba_hist_active_sess_history
       WHERE dbid = l_dbid
         AND snap_id BETWEEN l_snap_lo AND l_snap_hi
         AND sample_time BETWEEN l_begin AND l_end
    ), blocked AS (
      SELECT * FROM win
       WHERE blocking_session IS NOT NULL
         AND blocking_session_status IN ('VALID', 'NOT IN WAIT', 'GLOBAL')
    ), holder AS (
      SELECT a.sql_id, a.top_level_sql_id
        FROM win a
       WHERE EXISTS (SELECT 1 FROM blocked w
                      WHERE w.snap_id = a.snap_id AND w.sample_id = a.sample_id
                        AND NVL(w.blocking_inst_id, w.instance_number) = a.instance_number
                        AND w.blocking_session = a.session_id
                        AND (NVL(w.blocking_session_serial#, 0) = 0
                             OR w.blocking_session_serial# = a.session_serial#))
    ), ids AS (
      SELECT sql_id AS id FROM blocked
      UNION ALL SELECT top_level_sql_id FROM blocked
      UNION ALL SELECT sql_id FROM holder
      UNION ALL SELECT top_level_sql_id FROM holder
    )
    SELECT id BULK COLLECT INTO l_sql_ids
      FROM (SELECT id FROM ids WHERE id IS NOT NULL GROUP BY id ORDER BY COUNT(*) DESC, id)
     WHERE ROWNUM <= c_max_sql;
  END IF;

  l_sql_count := l_sql_ids.COUNT;
  IF l_sql_count > 0 THEN
    WITH ids AS (
      SELECT column_value AS id FROM TABLE(l_sql_ids)
    ), ashp AS (
      -- ASH samples per plan hash value for every session in the window.
      SELECT /*+ MATERIALIZE */ a.sql_id AS id, NVL(a.sql_plan_hash_value, 0) AS phv, COUNT(*) AS n
        FROM dba_hist_active_sess_history a
       WHERE a.dbid = l_dbid
         AND a.snap_id BETWEEN l_snap_lo AND l_snap_hi
         AND a.sample_time BETWEEN l_begin AND l_end
         AND a.sql_id IN (SELECT id FROM ids)
       GROUP BY a.sql_id, NVL(a.sql_plan_hash_value, 0)
    ), stat AS (
      SELECT /*+ MATERIALIZE */ s.sql_id AS id, s.plan_hash_value AS phv,
             SUM(s.executions_delta) AS execs, SUM(s.elapsed_time_delta) AS ela,
             SUM(s.cpu_time_delta) AS cpu, SUM(s.iowait_delta) AS iow,
             SUM(s.apwait_delta) AS apw, SUM(s.ccwait_delta) AS ccw, SUM(s.clwait_delta) AS clw,
             SUM(s.buffer_gets_delta) AS gets, SUM(s.disk_reads_delta) AS reads,
             SUM(s.rows_processed_delta) AS rws, SUM(s.parse_calls_delta) AS parses,
             MAX(s.parsing_schema_name) AS schema_name, MAX(s.module) AS module,
             MAX(s.optimizer_cost) AS cost, COUNT(DISTINCT s.snap_id) AS snaps
        FROM dba_hist_sqlstat s
       WHERE s.dbid = l_dbid
         AND s.snap_id BETWEEN l_snap_lo AND l_snap_hi
         AND s.sql_id IN (SELECT id FROM ids)
       GROUP BY s.sql_id, s.plan_hash_value
    ), phvs AS (
      SELECT id, phv, n,
             ROW_NUMBER() OVER (PARTITION BY id ORDER BY n DESC, has_stat DESC, phv) AS rn
        FROM (SELECT NVL(a.id, s.id) AS id, NVL(a.phv, s.phv) AS phv, NVL(a.n, 0) AS n,
                     NVL2(s.id, 1, 0) AS has_stat
                FROM ashp a FULL OUTER JOIN stat s ON s.id = a.id AND s.phv = a.phv)
    )
    SELECT JSON_OBJECTAGG(KEY i.id VALUE JSON_OBJECT(
             'text'    VALUE (SELECT SUBSTR(t.sql_text, 1, c_max_text) FROM dba_hist_sqltext t
                               WHERE t.dbid = l_dbid AND t.sql_id = i.id AND ROWNUM = 1),
             'textLen' VALUE (SELECT DBMS_LOB.GETLENGTH(t.sql_text) FROM dba_hist_sqltext t
                               WHERE t.dbid = l_dbid AND t.sql_id = i.id AND ROWNUM = 1),
             'cmd'     VALUE (SELECT c.command_name FROM dba_hist_sqltext t
                                JOIN v$sqlcommand c ON c.command_type = t.command_type
                               WHERE t.dbid = l_dbid AND t.sql_id = i.id AND ROWNUM = 1),
             'plans'   VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT(
                                 'phv'  VALUE p.phv,
                                 'ash'  VALUE p.n,
                                 'stat' VALUE (SELECT JSON_OBJECT(
                                                 'execs' VALUE s.execs, 'elaUs' VALUE s.ela, 'cpuUs' VALUE s.cpu,
                                                 'iowUs' VALUE s.iow, 'apwUs' VALUE s.apw, 'ccwUs' VALUE s.ccw,
                                                 'cluwUs' VALUE s.clw, 'gets' VALUE s.gets, 'reads' VALUE s.reads,
                                                 'rows' VALUE s.rws, 'parses' VALUE s.parses, 'snaps' VALUE s.snaps,
                                                 'schema' VALUE s.schema_name, 'module' VALUE s.module,
                                                 'cost' VALUE s.cost
                                                 ABSENT ON NULL)
                                                FROM stat s WHERE s.id = p.id AND s.phv = p.phv) FORMAT JSON,
                                 'lines' VALUE (SELECT JSON_ARRAYAGG(JSON_OBJECT(
                                                 'id' VALUE pl.id, 'pid' VALUE pl.parent_id, 'd' VALUE pl.depth,
                                                 'op' VALUE pl.operation, 'opt' VALUE pl.options,
                                                 'own' VALUE pl.object_owner, 'obj' VALUE pl.object_name,
                                                 'cost' VALUE pl.cost, 'card' VALUE pl.cardinality,
                                                 'bytes' VALUE pl.bytes, 'time' VALUE pl.time,
                                                 'ps' VALUE pl.partition_start, 'pe' VALUE pl.partition_stop,
                                                 'ap' VALUE SUBSTR(pl.access_predicates, 1, 1000),
                                                 'fp' VALUE SUBSTR(pl.filter_predicates, 1, 1000)
                                                 ABSENT ON NULL)
                                                 ORDER BY pl.id RETURNING CLOB)
                                                FROM dba_hist_sql_plan pl
                                               WHERE pl.dbid = l_dbid AND pl.sql_id = p.id
                                                 AND pl.plan_hash_value = p.phv AND pl.id < c_max_lines
                                                 AND pl.con_dbid = (SELECT MIN(x.con_dbid) FROM dba_hist_sql_plan x
                                                                     WHERE x.dbid = l_dbid AND x.sql_id = p.id
                                                                       AND x.plan_hash_value = p.phv)) FORMAT JSON,
                                 'linesTotal' VALUE (SELECT COUNT(*) FROM dba_hist_sql_plan pl
                                                      WHERE pl.dbid = l_dbid AND pl.sql_id = p.id
                                                        AND pl.plan_hash_value = p.phv
                                                        AND pl.con_dbid = (SELECT MIN(x.con_dbid) FROM dba_hist_sql_plan x
                                                                            WHERE x.dbid = l_dbid AND x.sql_id = p.id
                                                                              AND x.plan_hash_value = p.phv))
                                 ABSENT ON NULL RETURNING CLOB)
                                 ORDER BY p.n DESC, p.phv RETURNING CLOB)
                               FROM phvs p WHERE p.id = i.id AND p.rn <= c_max_plans) FORMAT JSON
             ABSENT ON NULL RETURNING CLOB)
           RETURNING CLOB)
      INTO l_sql_info
      FROM ids i;
  END IF;

  -- 4. Meta JSON.
  SELECT JSON_OBJECT(
           'dbName'      VALUE (SELECT name FROM v$database),
           'dbId'        VALUE (SELECT dbid FROM v$database),
           'beginTime'   VALUE TO_CHAR(l_begin, 'YYYY-MM-DD"T"HH24:MI:SS'),
           'endTime'     VALUE TO_CHAR(l_end,   'YYYY-MM-DD"T"HH24:MI:SS'),
           'generatedAt' VALUE TO_CHAR(SYSTIMESTAMP, 'YYYY-MM-DD"T"HH24:MI:SS'),
           'rowCount'    VALUE l_row_count,
           -- USECS_PER_ROW is available from 12.2 (also required by JSON SQL).
           -- In DBA_HIST it already reflects the retained ~10 s interval.
           'sampleCadenceMs' VALUE 10000,
           'sampleWeightFactor' VALUE 1,
           'sampleWeightSource' VALUE 'DBA_HIST USECS_PER_ROW (retained-sample interval)',
           -- Full SQL details for the statements involved in blocking (step 3).
           'sqlInfo'     VALUE l_sql_info FORMAT JSON,
           -- (PLS_INTEGER is not a JSON input type: TO_NUMBER makes them NUMBER.)
           'sqlInfoLimits' VALUE JSON_OBJECT('maxSql' VALUE TO_NUMBER(c_max_sql),
                                             'maxText' VALUE TO_NUMBER(c_max_text),
                                             'maxPlans' VALUE TO_NUMBER(c_max_plans),
                                             'maxLines' VALUE TO_NUMBER(c_max_lines),
                                             'sqlCount' VALUE TO_NUMBER(l_sql_count)),
           'awrSnaps'    VALUE CASE WHEN l_snap_lo IS NOT NULL THEN JSON_OBJECT(
                             'from'  VALUE l_snap_lo, 'to' VALUE l_snap_hi,
                             'begin' VALUE TO_CHAR(l_snap_begin, 'YYYY-MM-DD"T"HH24:MI:SS'),
                             'end'   VALUE TO_CHAR(l_snap_end,   'YYYY-MM-DD"T"HH24:MI:SS')) END,
           -- sql_id -> first 200 chars of the statement, for every SQL that ran
           -- in the window (superset of waiter + blocker SQL ids), so the report
           -- can show what the SQL was without a trip back to the DB.
           'sqlText'     VALUE (
             SELECT JSON_OBJECTAGG(x.sql_id VALUE x.txt RETURNING CLOB)
               FROM (
                 SELECT st.sql_id, MIN(DBMS_LOB.SUBSTR(st.sql_text, 200, 1)) AS txt
                   FROM dba_hist_sqltext st
                  WHERE (st.dbid, st.sql_id) IN (
                          SELECT dbid, sql_id
                            FROM dba_hist_active_sess_history
                           WHERE sample_time BETWEEN l_begin AND l_end
                             AND sql_id IS NOT NULL
                          UNION
                          SELECT dbid, top_level_sql_id
                            FROM dba_hist_active_sess_history
                           WHERE sample_time BETWEEN l_begin AND l_end
                             AND top_level_sql_id IS NOT NULL
                        )
                  GROUP BY st.sql_id
               ) x
           )
           ABSENT ON NULL
           RETURNING CLOB
         )
    INTO l_meta
    FROM dual;

  -- 5. Emit both documents; run_report.sh does the template splice client-side.
  print_clob('META_JSON', l_meta);
  print_clob('DATA_JSON', l_data);

  DBMS_OUTPUT.PUT_LINE('Emitted ' || l_row_count || ' samples, ' ||
                       ROUND((NVL(DBMS_LOB.GETLENGTH(l_data),0) +
                              NVL(DBMS_LOB.GETLENGTH(l_meta),0))/1024) || ' KB of JSON');
END;
/
