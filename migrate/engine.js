/* NorthTrace Migrate — Deterministic Browser SQL / .dacpac / .zip Engine
 * 100% client-side: no SQL schema, .dacpac, or metadata ever leaves the browser.
 */
(function (global) {
  'use strict';

  const TARGETS = {
    databricks: {
      id: 'databricks',
      label: 'Databricks (Delta Lake & PySpark)',
      short: 'Databricks',
      multiplier: 1.0,
      notes: {
        cursor: 'Rewrite row-by-row T-SQL cursor into set-based Spark SQL or PySpark DataFrame transforms.',
        dynamic_sql: 'Replace sp_executesql / EXEC() with parameterized PySpark or Databricks SQL widgets/procedures.',
        linked_server: 'Replace linked server / OPENQUERY with Lakehouse Federation, Auto Loader, or Lakeflow Connect.',
        xp_cmdshell: 'No lakehouse equivalent. Re-platform OS shell calls to Databricks Workflows / Python tasks + cloud storage.',
        clr: 'Rewrite SQLCLR .NET assemblies as Python/Scala UDFs or Unity Catalog Python UDFs.',
        merge: 'Maps cleanly to Delta Lake MERGE INTO (verify multi-match semantics).',
        temp_tables: 'Replace #temp tables with CTEs, temporary views, or DataFrame variables.',
        table_variables: 'Replace @table variables with CTEs or Spark DataFrames.',
        while_loop: 'Convert procedural WHILE loops into set-based SQL or PySpark orchestration.',
        goto: 'Restructure GOTO control flow into structured Python/SQL blocks.',
        explicit_transactions: 'Delta Lake is ACID per table; multi-table transactions require orchestration or idempotent patterns.',
        try_catch: 'Map TRY/CATCH blocks to Python try/except in Databricks notebooks or jobs.',
        identity_handling: 'Use Delta GENERATED ALWAYS/BY DEFAULT AS IDENTITY or deterministic surrogate keys.',
        xml_processing: 'Parse XML columns with Spark built-in from_xml / xpath functions.',
        raiserror_throw: 'Map RAISERROR / THROW to Python exceptions and job failure alerts.',
        hints: 'Remove SQL Server locking hints (NOLOCK, ROWLOCK, etc.)—Delta MVCC handles isolation.',
      },
    },
    fabric: {
      id: 'fabric',
      label: 'Microsoft Fabric (Warehouse & Lakehouse)',
      short: 'Microsoft Fabric',
      multiplier: 0.9,
      notes: {
        cursor: 'Fabric Warehouse has limited cursor support; rewrite as set-based T-SQL or Fabric Spark.',
        dynamic_sql: 'Audit sp_executesql usage against Fabric Warehouse T-SQL surface area and permissions.',
        linked_server: 'Replace linked servers with OneLake Shortcuts, Data Pipelines, or Mirroring.',
        xp_cmdshell: 'Unsupported in Fabric. Re-platform file/OS commands to Fabric Data Pipelines or Python Notebooks.',
        clr: 'Unsupported in Fabric Warehouse; rewrite SQLCLR logic in Fabric Spark Python/Scala notebooks.',
        merge: 'Supported in Fabric Warehouse / Delta Lake (validate target table constraints).',
        temp_tables: 'Verify #temp table scope in Fabric Warehouse or refactor into CTEs / staging tables.',
        table_variables: 'Refactor @table variables into CTEs or transient staging tables for optimal distributed execution.',
        while_loop: 'Prefer set-based T-SQL or Fabric Pipeline ForEach activities over procedural loops.',
        goto: 'Restructure GOTO branching into standard IF/ELSE or modular stored procedures.',
        explicit_transactions: 'Verify multi-statement transaction scope in Fabric Warehouse; design idempotent batches.',
        try_catch: 'Map TRY/CATCH to Fabric T-SQL error handling or Data Pipeline failure paths.',
        identity_handling: 'Use Fabric Warehouse identity alternatives (ROW_NUMBER / surrogate key generation).',
        xml_processing: 'Fabric Warehouse lacks native XML type; parse XML in Fabric Spark notebooks before loading.',
        raiserror_throw: 'Use THROW in Fabric Warehouse or raise errors in orchestrating pipelines.',
        hints: 'Drop SQL Server locking hints—Fabric Warehouse uses snapshot isolation on OneLake Delta.',
      },
    },
    snowflake: {
      id: 'snowflake',
      label: 'Snowflake (SQL & Snowpark)',
      short: 'Snowflake',
      multiplier: 0.95,
      notes: {
        cursor: 'Rewrite T-SQL cursors into set-based Snowflake SQL or Snowpark Python.',
        dynamic_sql: 'Convert sp_executesql to Snowflake Scripting EXECUTE IMMEDIATE with bind variables.',
        linked_server: 'Replace linked servers with Snowflake External Tables, Snowpipe, or ETL connectors.',
        xp_cmdshell: 'No cloud equivalent; replace with External Stages + Snowpark / orchestration tasks.',
        clr: 'Rewrite SQLCLR .NET assemblies as Snowflake Python/Java UDFs.',
        merge: 'Maps directly to Snowflake MERGE INTO.',
        temp_tables: 'Map #temp tables to Snowflake TEMPORARY TABLE or CTEs.',
        table_variables: 'Replace @table variables with CTEs or Snowflake Scripting RESULTSET.',
        while_loop: 'Convert procedural WHILE loops to set-based SQL or Snowflake Scripting loops.',
        goto: 'Refactor GOTO jumps into structured Snowflake Scripting blocks.',
        explicit_transactions: 'Snowflake supports multi-statement transactions; verify autocommit and isolation behavior.',
        try_catch: 'Map TRY/CATCH to Snowflake Scripting EXCEPTION blocks.',
        identity_handling: 'Map IDENTITY columns to Snowflake AUTOINCREMENT / SEQUENCE objects.',
        xml_processing: 'Load XML into VARIANT columns and query with PARSE_XML / XMLGET.',
        raiserror_throw: 'Map RAISERROR / THROW to Snowflake Scripting RAISE.',
        hints: 'Remove SQL Server locking hints (Snowflake uses MVCC).',
      },
    },
  };

  const NAME_PART = '(?:\\[[^\\]]+\\]|[A-Za-z_#@][\\w@$#]*)';
  const QUALIFIED = `${NAME_PART}(?:\\s*\\.\\s*${NAME_PART}){0,3}`;
  const CREATE_RE = new RegExp(
    `\\bCREATE\\s+(?:OR\\s+ALTER\\s+)?(TABLE|VIEW|PROC(?:EDURE)?|FUNCTION|TRIGGER)\\s+(${QUALIFIED})`,
    'gi'
  );
  const GO_RE = /^\s*GO\s*(?:\d+)?\s*$/gim;

  const RISK_RULES = [
    { name: 'cursor', re: /\bCURSOR\b/gi, weight: 8 },
    { name: 'dynamic_sql', re: /\bsp_executesql\b|\bEXEC(?:UTE)?\s*\(/gi, weight: 8 },
    { name: 'linked_server', re: new RegExp(`\\bOPENQUERY\\b|\\bOPENROWSET\\b|\\bOPENDATASOURCE\\b|${NAME_PART}\\.${NAME_PART}\\.${NAME_PART}\\.${NAME_PART}`, 'gi'), weight: 10 },
    { name: 'xp_cmdshell', re: /\bxp_cmdshell\b/gi, weight: 10 },
    { name: 'clr', re: /\bEXTERNAL\s+NAME\b|\bCREATE\s+ASSEMBLY\b/gi, weight: 10 },
    { name: 'merge', re: /\bMERGE\b(?=[\s\S]{0,400}\bUSING\b)/gi, weight: 3 },
    { name: 'temp_tables', re: /(?<![\w#])#{1,2}[A-Za-z_]\w*/gi, weight: 2 },
    { name: 'table_variables', re: /\bDECLARE\s+@\w+\s+TABLE\b/gi, weight: 2 },
    { name: 'while_loop', re: /\bWHILE\b/gi, weight: 4 },
    { name: 'goto', re: /\bGOTO\b/gi, weight: 5 },
    { name: 'explicit_transactions', re: /\bBEGIN\s+TRAN(?:SACTION)?\b/gi, weight: 3 },
    { name: 'try_catch', re: /\bBEGIN\s+TRY\b/gi, weight: 1 },
    { name: 'identity_handling', re: /\b(?:@@IDENTITY|SCOPE_IDENTITY|IDENTITY_INSERT)\b/gi, weight: 2 },
    { name: 'xml_processing', re: /\bFOR\s+XML\b|\bOPENXML\b|\.nodes\s*\(|\.value\s*\(/gi, weight: 4 },
    { name: 'raiserror_throw', re: /\bRAISERROR\b|\bTHROW\b/gi, weight: 1 },
    { name: 'hints', re: /\bWITH\s*\(\s*(?:NOLOCK|ROWLOCK|TABLOCK|UPDLOCK|HOLDLOCK)/gi, weight: 1 },
  ];

  const TYPE_RISKS = {
    hierarchyid: 'No native lakehouse equivalent; store as string path.',
    geography: 'Spatial type; store as WKT/WKB string or use a geospatial library.',
    geometry: 'Spatial type; store as WKT/WKB string or use a geospatial library.',
    sql_variant: 'Variant type; split into typed columns or store as JSON/string.',
    xml: 'Store as string/VARIANT; parse downstream.',
    image: 'Deprecated LOB; map to BINARY.',
    text: 'Deprecated LOB; map to STRING.',
    ntext: 'Deprecated LOB; map to STRING.',
    timestamp: 'SQL Server rowversion (not datetime); map to BINARY or drop.',
    rowversion: 'Rowversion concurrency token; map to BINARY or drop.',
  };
  const TYPE_RE = new RegExp(`\\b(${Object.keys(TYPE_RISKS).join('|')})\\b`, 'gi');

  const BASE_WEIGHT = { TABLE: 0, VIEW: 2, PROCEDURE: 3, FUNCTION: 3, TRIGGER: 6 };
  const HOURS = {
    TABLE: { Low: 0.5, Medium: 1.5, High: 4 },
    VIEW: { Low: 1, Medium: 3, High: 6 },
    PROCEDURE: { Low: 2, Medium: 6, High: 16 },
    FUNCTION: { Low: 2, Medium: 4, High: 10 },
    TRIGGER: { Low: 4, Medium: 8, High: 16 },
  };

  function decodeBuffer(buf) {
    const u8 = new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(u8.subarray(2));
    }
    if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(u8.subarray(2));
    }
    return new TextDecoder('utf-8').decode(u8).replace(/^\uFEFF/, '');
  }

  function stripComments(sql) {
    const out = [];
    let i = 0;
    const n = sql.length;
    while (i < n) {
      const c = sql[i];
      if (c === "'") {
        let j = i + 1;
        while (j < n) {
          if (sql[j] === "'" && j + 1 < n && sql[j + 1] === "'") j += 2;
          else if (sql[j] === "'") break;
          else j += 1;
        }
        out.push(sql.slice(i, j + 1));
        i = j + 1;
      } else if (sql.startsWith('--', i)) {
        const j = sql.indexOf('\n', i);
        i = j === -1 ? n : j;
      } else if (sql.startsWith('/*', i)) {
        let depth = 1;
        let j = i + 2;
        while (j < n && depth > 0) {
          if (sql.startsWith('/*', j)) { depth += 1; j += 2; }
          else if (sql.startsWith('*/', j)) { depth -= 1; j += 2; }
          else j += 1;
        }
        out.push(' ');
        i = j;
      } else {
        out.push(c);
        i += 1;
      }
    }
    return out.join('');
  }

  function normName(name) {
    const parts = name.split(/\s*\.\s*/).map(p => p.trim().replace(/^\[|\]$/g, ''));
    if (parts.length === 1) parts.unshift('dbo');
    return parts.join('.').toLowerCase();
  }

  function normType(kind) {
    const up = kind.toUpperCase();
    return up.startsWith('PROC') ? 'PROCEDURE' : up;
  }

  function tierFor(score) {
    if (score >= 15) return 'High';
    if (score >= 7) return 'Medium';
    return 'Low';
  }

  function extractObjects(sql, sourceFile = 'schema.sql') {
    const goPositions = [];
    GO_RE.lastIndex = 0;
    let gm;
    while ((gm = GO_RE.exec(sql)) !== null) goPositions.push(gm.index);
    const hasGo = goPositions.length > 0;

    const topLevel = [];
    CREATE_RE.lastIndex = 0;
    let m;
    while ((m = CREATE_RE.exec(sql)) !== null) {
      const start = m.index;
      const kind = normType(m[1]);
      const name = normName(m[2]);
      const shortName = name.split('.').pop();
      if (kind === 'TABLE' && shortName.startsWith('#')) continue;
      if (kind === 'TABLE' && /\bDECLARE\b/i.test(sql.slice(Math.max(0, start - 80), start))) continue;
      if (hasGo && topLevel.length) {
        let prevGo = -1;
        for (let k = goPositions.length - 1; k >= 0; k--) {
          if (goPositions[k] < start) { prevGo = goPositions[k]; break; }
        }
        const prev = topLevel[topLevel.length - 1];
        if (prev.start > prevGo && (prev.kind !== 'TABLE' || kind !== 'TABLE')) continue;
      }
      topLevel.push({ start, kind, name });
    }

    const objects = [];
    for (let idx = 0; idx < topLevel.length; idx++) {
      const cur = topLevel[idx];
      const nextObj = idx + 1 < topLevel.length ? topLevel[idx + 1].start : sql.length;
      let end = nextObj;
      if (hasGo) {
        const nextGo = goPositions.find(g => g > cur.start);
        if (nextGo !== undefined) end = Math.min(nextGo, nextObj);
      }
      objects.push({
        type: cur.kind,
        name: cur.name,
        body: sql.slice(cur.start, end).trim(),
        sourceFile,
      });
    }
    return objects;
  }

  /* Minimal zero-dependency ZIP / .dacpac reader using native browser DecompressionStream */
  async function unzipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const u8 = new Uint8Array(arrayBuffer);
    // Locate End of Central Directory (0x06054b50)
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd === -1) throw new Error('Invalid ZIP or .dacpac archive (missing central directory).');

    const totalEntries = view.getUint16(eocd + 10, true);
    const cdOffset = view.getUint32(eocd + 16, true);
    const entries = [];
    let ptr = cdOffset;
    const dec = new TextDecoder('utf-8');

    for (let e = 0; e < totalEntries; e++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);
      const name = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/')) continue;
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = u8.subarray(dataStart, dataStart + compSize);

      entries.push({
        name,
        method,
        async readBytes() {
          if (method === 0) return slice.slice().buffer;
          if (method === 8) {
            if (typeof DecompressionStream === 'undefined') {
              throw new Error('Browser DecompressionStream is required to unpack compressed ZIP/.dacpac files.');
            }
            const ds = new DecompressionStream('deflate-raw');
            const stream = new Blob([slice]).stream().pipeThrough(ds);
            return await new Response(stream).arrayBuffer();
          }
          throw new Error(`Unsupported ZIP compression method (${method}) in ${name}.`);
        },
      });
    }
    return entries;
  }

  /* Parse SQL Server .dacpac model.xml into standard NorthTrace object list */
  function parseDacpacModelXml(xmlText, sourceFile = 'model.xml') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) {
      throw new Error('Could not parse model.xml inside .dacpac archive.');
    }

    const TYPE_MAP = {
      SqlTable: 'TABLE',
      SqlView: 'VIEW',
      SqlProcedure: 'PROCEDURE',
      SqlScalarFunction: 'FUNCTION',
      SqlInlineTableValuedFunction: 'FUNCTION',
      SqlMultiStatementTableValuedFunction: 'FUNCTION',
      SqlDmlTrigger: 'TRIGGER',
    };

    const elements = Array.from(doc.getElementsByTagName('Element'));
    const objects = [];
    for (const el of elements) {
      const elType = el.getAttribute('Type');
      const kind = TYPE_MAP[elType];
      const rawName = el.getAttribute('Name');
      if (!kind || !rawName) continue;

      const name = normName(rawName);
      let body = '';
      if (kind === 'TABLE') {
        const cols = [];
        const colEls = Array.from(el.getElementsByTagName('Element')).filter(
          c => c.getAttribute('Type') === 'SqlSimpleColumn' || c.getAttribute('Type') === 'SqlComputedColumn'
        );
        for (const c of colEls) {
          const cname = (c.getAttribute('Name') || '').split('.').pop();
          const refs = Array.from(c.getElementsByTagName('References'));
          const typeRef = refs.find(r => r.getAttribute('ExternalSource') === 'BuiltIns' || r.getAttribute('Name'));
          const tname = typeRef ? (typeRef.getAttribute('Name') || '').replace(/[\[\]]/g, '') : 'sql_type';
          if (c.getAttribute('Type') === 'SqlComputedColumn') {
            cols.push(`    ${cname} AS (/* computed */)`);
          } else {
            cols.push(`    ${cname} ${tname}`);
          }
        }
        body = `CREATE TABLE ${rawName} (\n${cols.join(',\n')}\n);`;
      } else {
        const props = Array.from(el.children).filter(ch => ch.tagName === 'Property');
        const scriptProp = props.find(p =>
          ['BodyScript', 'QueryScript', 'Script'].includes(p.getAttribute('Name'))
        );
        const val = scriptProp ? scriptProp.textContent.trim() : '';
        body = val ? `CREATE ${kind} ${rawName} AS\n${val}` : `CREATE ${kind} ${rawName} -- (body omitted in model.xml)`;
      }
      objects.push({ type: kind, name, body, sourceFile });
    }
    return objects;
  }

  function analyze(objects, targetId = 'databricks') {
    const target = TARGETS[targetId] || TARGETS.databricks;
    const known = new Set(objects.map(o => o.name));
    const byShort = new Map();
    for (const name of known) {
      const short = name.split('.').pop();
      if (!byShort.has(short)) byShort.set(short, new Set());
      byShort.get(short).add(name);
    }

    return objects.map(o => {
      const cleanBody = stripComments(o.body);
      const flat = cleanBody.replace(/[\[\]]/g, '').toLowerCase().replace(/\s*\.\s*/g, '.');
      const lines = o.body.split('\n').length;

      const flags = {};
      let score = BASE_WEIGHT[o.type] ?? 2;
      if (o.type !== 'TABLE') {
        for (const rule of RISK_RULES) {
          rule.re.lastIndex = 0;
          const hits = (cleanBody.match(rule.re) || []).length;
          if (hits > 0) {
            flags[rule.name] = hits;
            score += rule.weight;
          }
        }
        score += Math.min(Math.floor(lines / 50), 10);
      }

      const typeFlags = {};
      if (o.type === 'TABLE') {
        TYPE_RE.lastIndex = 0;
        for (const match of cleanBody.match(TYPE_RE) || []) {
          const k = match.toLowerCase();
          typeFlags[k] = (typeFlags[k] || 0) + 1;
        }
        score += 3 * Object.keys(typeFlags).length;
        if (/\bAS\s*\(/i.test(cleanBody)) {
          typeFlags.computed_columns = 1;
          score += 1;
        }
      }

      const deps = new Set();
      if (o.type !== 'TABLE') {
        for (const name of known) {
          if (name === o.name) continue;
          const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (new RegExp(`(?<![\\w.])${esc}(?![\\w])`).test(flat)) {
            deps.add(name);
          } else {
            const dot = name.indexOf('.');
            const schema = name.slice(0, dot);
            const short = name.slice(dot + 1);
            const escShort = short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (schema === 'dbo' && byShort.get(short)?.size === 1 && new RegExp(`(?<![\\w.])${escShort}(?![\\w])`).test(flat)) {
              deps.add(name);
            }
          }
        }
      }

      const tier = tierFor(score);
      const baseHours = (HOURS[o.type] || HOURS.PROCEDURE)[tier];
      const estHours = Math.round(baseHours * target.multiplier * 10) / 10;

      return {
        type: o.type,
        name: o.name,
        sourceFile: o.sourceFile || 'schema.sql',
        lines,
        score,
        tier,
        risk_flags: flags,
        type_risks: typeFlags,
        depends_on: Array.from(deps).sort(),
        est_hours: estHours,
        body: o.body,
      };
    });
  }

  /* Dependency-aware 3-Wave Migration Planner */
  function planWaves(results) {
    const wave1 = [];
    const wave2 = [];
    const wave3 = [];
    for (const r of results) {
      const hasBlocker = Boolean(r.risk_flags.xp_cmdshell || r.risk_flags.clr || r.risk_flags.linked_server);
      if (r.type === 'TABLE' || (r.tier === 'Low' && r.depends_on.length <= 2 && !hasBlocker)) {
        wave1.push(r);
      } else if (r.tier === 'High' || hasBlocker || r.type === 'TRIGGER') {
        wave3.push(r);
      } else {
        wave2.push(r);
      }
    }
    const sumH = arr => Math.round(arr.reduce((s, x) => s + x.est_hours, 0) * 10) / 10;
    return [
      {
        wave: 1,
        title: 'Wave 1 · Foundation Tables & Low-Risk Views',
        goal: 'Land Bronze/Silver schema tables, resolve legacy LOB/spatial types, and migrate straightforward reporting views.',
        objects: wave1.sort((a, b) => a.type.localeCompare(b.type) || b.score - a.score),
        hours: sumH(wave1),
      },
      {
        wave: 2,
        title: 'Wave 2 · Core Business Logic & Medium Procedures',
        goal: 'Convert temp tables, MERGE statements, and procedural loops into set-based SQL / PySpark transformations.',
        objects: wave2.sort((a, b) => b.score - a.score),
        hours: sumH(wave2),
      },
      {
        wave: 3,
        title: 'Wave 3 · High-Risk Re-Platforming & Blockers',
        goal: 'Re-architect linked servers, xp_cmdshell, SQLCLR assemblies, dynamic SQL, cursors, and triggers with dedicated testing.',
        objects: wave3.sort((a, b) => b.score - a.score),
        hours: sumH(wave3),
      },
    ];
  }

  function summarize(source, results, targetId = 'databricks') {
    const target = TARGETS[targetId] || TARGETS.databricks;
    const objectCounts = {};
    const tierCounts = { Low: 0, Medium: 0, High: 0 };
    const flagCounts = {};
    const typeCounts = {};

    for (const r of results) {
      objectCounts[r.type] = (objectCounts[r.type] || 0) + 1;
      tierCounts[r.tier] = (tierCounts[r.tier] || 0) + 1;
      for (const f of Object.keys(r.risk_flags)) flagCounts[f] = (flagCounts[f] || 0) + 1;
      for (const t of Object.keys(r.type_risks)) typeCounts[t] = (typeCounts[t] || 0) + 1;
    }

    const totalHours = Math.round(results.reduce((s, r) => s + r.est_hours, 0) * 10) / 10;
    const codeObjs = results.filter(r => r.type !== 'TABLE');
    const high = codeObjs.filter(r => r.tier === 'High').sort((a, b) => b.score - a.score);
    const rawIdx = 100 * Math.min(1, codeObjs.reduce((s, r) => s + r.score, 0) / Math.max(codeObjs.length, 1) / 25);
    const complexity = Math.round(rawIdx);

    return {
      source,
      target: target.id,
      target_label: target.label,
      total_objects: results.length,
      object_counts: objectCounts,
      tier_counts: tierCounts,
      risk_flag_object_counts: flagCounts,
      risk_flag_notes: Object.fromEntries(Object.keys(flagCounts).map(f => [f, target.notes[f] || ''])),
      type_risk_table_counts: typeCounts,
      type_risk_notes: Object.fromEntries(Object.keys(typeCounts).map(t => [t, TYPE_RISKS[t] || 'Review computed column logic.'])),
      complexity_index_0_100: complexity,
      estimated_hours: totalHours,
      high_complexity_objects: high.map(r => r.name),
      waves: planWaves(results),
    };
  }

  function estimateSow(baseHours, { rate = 175, engineers = 2, hoursPerWeek = 32, contingencyPct = 20 } = {}) {
    const contingencyHours = Math.round(baseHours * (contingencyPct / 100) * 10) / 10;
    const totalHours = Math.round((baseHours + contingencyHours) * 10) / 10;
    const lowCost = Math.round(baseHours * rate);
    const targetCost = Math.round(totalHours * rate);
    const highCost = Math.round(totalHours * 1.15 * rate);
    const weeks = Math.max(1, Math.ceil(totalHours / Math.max(1, engineers * hoursPerWeek)));
    return { baseHours, contingencyHours, totalHours, lowCost, targetCost, highCost, weeks };
  }

  /* Realistic 15-object synthetic ERP schema for instant 1-click demo */
  const DEMO_SQL = `-- Synthetic Mid-Market ERP Schema (Demo — Zero Client Data)
CREATE TABLE dbo.Customer (
    CustomerID INT IDENTITY(1,1) PRIMARY KEY,
    CustomerName NVARCHAR(200) NOT NULL,
    Notes NTEXT NULL,
    Attributes XML NULL,
    LastModified TIMESTAMP
);
GO
CREATE TABLE dbo.Warehouse (
    WarehouseID INT PRIMARY KEY,
    WarehouseName VARCHAR(100),
    Location GEOGRAPHY NULL,
    OrgNode HIERARCHYID NULL
);
GO
CREATE TABLE dbo.Product (
    ProductID INT IDENTITY(1,1) PRIMARY KEY,
    SKU VARCHAR(40) NOT NULL,
    ProductName NVARCHAR(200) NOT NULL,
    StandardCost MONEY NOT NULL
);
GO
CREATE TABLE dbo.SalesOrder (
    OrderID INT IDENTITY(1,1) PRIMARY KEY,
    CustomerID INT NOT NULL REFERENCES dbo.Customer(CustomerID),
    WarehouseID INT NOT NULL REFERENCES dbo.Warehouse(WarehouseID),
    OrderDate DATETIME NOT NULL,
    Qty INT NOT NULL,
    UnitPrice MONEY NOT NULL,
    LineTotal AS (Qty * UnitPrice),
    ExtraData SQL_VARIANT NULL
);
GO
CREATE TABLE dbo.Invoice (
    InvoiceID INT IDENTITY(1,1) PRIMARY KEY,
    OrderID INT NOT NULL REFERENCES dbo.SalesOrder(OrderID),
    CurrencyCode CHAR(3) NOT NULL,
    NetAmount MONEY NOT NULL,
    PostedAt DATETIME NOT NULL
);
GO
CREATE TABLE dbo.AuditLog (
    AuditID INT IDENTITY(1,1) PRIMARY KEY,
    TableName SYSNAME,
    Action VARCHAR(10),
    ChangedAt DATETIME DEFAULT GETDATE()
);
GO
CREATE VIEW dbo.vOpenOrders AS
SELECT o.OrderID, c.CustomerName, o.OrderDate, o.LineTotal
FROM dbo.SalesOrder o WITH (NOLOCK)
JOIN dbo.Customer c WITH (NOLOCK) ON c.CustomerID = o.CustomerID
WHERE o.OrderDate >= DATEADD(DAY, -30, GETDATE());
GO
CREATE VIEW dbo.vMonthlyRevenue AS
SELECT FORMAT(i.PostedAt, 'yyyy-MM') AS PeriodKey, i.CurrencyCode, SUM(i.NetAmount) AS Revenue
FROM dbo.Invoice i WITH (NOLOCK)
GROUP BY FORMAT(i.PostedAt, 'yyyy-MM'), i.CurrencyCode;
GO
CREATE PROCEDURE dbo.usp_RebuildCustomerTotals
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @CustomerID INT, @Total MONEY;
    CREATE TABLE #Totals (CustomerID INT, Total MONEY);
    DECLARE cust_cursor CURSOR FOR SELECT CustomerID FROM dbo.Customer;
    OPEN cust_cursor;
    FETCH NEXT FROM cust_cursor INTO @CustomerID;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SELECT @Total = SUM(LineTotal) FROM dbo.SalesOrder WHERE CustomerID = @CustomerID;
        INSERT INTO #Totals VALUES (@CustomerID, @Total);
        FETCH NEXT FROM cust_cursor INTO @CustomerID;
    END
    CLOSE cust_cursor;
    DEALLOCATE cust_cursor;
    SELECT * FROM #Totals;
END
GO
CREATE PROCEDURE dbo.usp_DynamicReport
    @TableName SYSNAME,
    @WhereClause NVARCHAR(MAX)
AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);
    SET @sql = N'SELECT * FROM ' + QUOTENAME(@TableName) + N' WHERE ' + @WhereClause;
    EXEC sp_executesql @sql;
    EXEC('UPDATE dbo.AuditLog SET Action = ''READ'' WHERE TableName = ''' + @TableName + '''');
END
GO
CREATE PROCEDURE dbo.usp_SyncFromLegacyERP
AS
BEGIN
    BEGIN TRY
        BEGIN TRANSACTION;
        MERGE dbo.Customer AS target
        USING (SELECT CustNo, CustName FROM LEGACYSRV.ERPDB.dbo.CUSTMAST) AS src
            ON target.CustomerID = src.CustNo
        WHEN MATCHED THEN UPDATE SET CustomerName = src.CustName
        WHEN NOT MATCHED THEN INSERT (CustomerName) VALUES (src.CustName);
        INSERT INTO dbo.SalesOrder (CustomerID, WarehouseID, OrderDate, Qty, UnitPrice)
        SELECT * FROM OPENQUERY(LEGACYSRV, 'SELECT CustNo, WhseNo, OrdDate, Qty, Price FROM ORDHDR');
        EXEC xp_cmdshell 'bcp ERPDB.dbo.ORDHDR out D:\\exports\\orders.dat -T -c';
        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        RAISERROR('Legacy sync failed', 16, 1);
    END CATCH
END
GO
CREATE PROCEDURE dbo.usp_CloseMonthInvoices
AS
BEGIN
    DECLARE @Summary TABLE (CurrencyCode CHAR(3), Total MONEY);
    INSERT INTO @Summary SELECT CurrencyCode, SUM(NetAmount) FROM dbo.Invoice GROUP BY CurrencyCode;
    SELECT * FROM @Summary;
END
GO
CREATE FUNCTION dbo.fn_ParseAttributes (@xml XML)
RETURNS @result TABLE (AttrName NVARCHAR(100), AttrValue NVARCHAR(400))
AS
BEGIN
    INSERT INTO @result
    SELECT T.c.value('@name', 'NVARCHAR(100)'), T.c.value('.', 'NVARCHAR(400)')
    FROM @xml.nodes('/attrs/attr') AS T(c);
    RETURN;
END
GO
CREATE FUNCTION dbo.fn_RegexMatch (@input NVARCHAR(MAX), @pattern NVARCHAR(400))
RETURNS BIT
AS EXTERNAL NAME RegexAssembly.[Contoso.Sql.Regex].IsMatch;
GO
CREATE TRIGGER dbo.trg_SalesOrder_Audit ON dbo.SalesOrder
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;
    INSERT INTO dbo.AuditLog (TableName, Action)
    SELECT 'SalesOrder', CASE WHEN EXISTS (SELECT 1 FROM inserted) THEN 'WRITE' ELSE 'DELETE' END;
    IF (SELECT COUNT(*) FROM inserted) > 1000 GOTO TooMany;
    RETURN;
TooMany:
    RAISERROR('Bulk change blocked by trigger', 16, 1);
    ROLLBACK TRANSACTION;
END
GO`;

  global.NorthTraceMigrateEngine = {
    TARGETS,
    RISK_RULES,
    TYPE_RISKS,
    DEMO_SQL,
    decodeBuffer,
    stripComments,
    extractObjects,
    unzipEntries,
    parseDacpacModelXml,
    analyze,
    planWaves,
    summarize,
    estimateSow,
  };
})(typeof window !== 'undefined' ? window : globalThis);
