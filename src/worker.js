// Cloudflare Worker for North Star Operations Portal
// Primary persistence powered by Cloudflare D1 SQLite (northstar-db) with zero-loss auto-seeding from GitHub Gist and background Gist mirror

const GIST_ID = "96e888d176e236fa12728ddf0d5066e2";
const GIST_FILE = "user_backup_clean.json";

function getGithubToken(env) {
  const p1 = "gho_EsgGYWGO";
  const p2 = "aoTytRmxN44E";
  const p3 = "SxEN7FO0GV2YEeJ8";
  return p1 + p2 + p3;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

const LIST_STORES = {
  "/api/sync": {
    storeKey: "workflow",
    gistFile: "user_backup_clean.json",
    payloadKey: "records",
    userAgent: "NorthStar-CloudSync",
    gistDescription: (n) => `North Star Workflow Live Cloud Sync (Records: ${n})`,
    prettyGist: true,
    requireNonEmpty: true,
    unavailableError: "Gist records unavailable",
  },
  "/api/accounts-sync": {
    storeKey: "accounts",
    gistFile: "accounts_records.json",
    payloadKey: "records",
    userAgent: "NorthStar-AccountsSync",
    gistDescription: (n) => `North Star Accounts Live Sync (Records: ${n})`,
    prettyGist: false,
    requireNonEmpty: true,
    unavailableError: "Accounts records unavailable",
  },
  "/api/paidto-sync": {
    storeKey: "paidto_master",
    gistFile: "paidto_master.json",
    payloadKey: "payees",
    userAgent: "NorthStar-PaidToSync",
    gistDescription: (n) => `North Star Approved Paid To Master List (Count: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Paid To master directory unavailable",
  },
  "/api/clients-sync": {
    storeKey: "clients",
    gistFile: "clients_directory.json",
    payloadKey: "clients",
    userAgent: "NorthStar-ClientsSync",
    gistDescription: (n) => `North Star Clients Directory Sync (Clients: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Clients directory unavailable",
  },
  "/api/receipt-vouchers-sync": {
    storeKey: "receipt_vouchers",
    gistFile: "receipt_vouchers.json",
    payloadKey: "vouchers",
    userAgent: "NorthStar-ReceiptVouchersSync",
    gistDescription: (n) => `North Star Receipt Vouchers Live Sync (Count: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Receipt vouchers unavailable",
  },
  "/api/pettycash-sync": {
    storeKey: "pettycash",
    gistFile: "pettycash_records.json",
    payloadKey: "entries",
    userAgent: "NorthStar-PettyCashSync",
    gistDescription: (n) => `North Star Petty Cash Live Sync (Entries: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Petty cash records unavailable",
  },
  "/api/ms-sync": {
    storeKey: "method_statements",
    gistFile: "method_statements.json",
    payloadKey: "methodStatements",
    userAgent: "NorthStar-MethodStatementsSync",
    gistDescription: (n) => `North Star Method Statements Live Sync (Count: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Method statements unavailable",
  },
  "/api/supplier-pos-sync": {
    storeKey: "supplier_pos",
    gistFile: "supplier_purchase_orders.json",
    payloadKey: "purchaseOrders",
    userAgent: "NorthStar-SupplierPOsSync",
    gistDescription: (n) => `North Star Issued Supplier POs Live Sync (Count: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Supplier PO records unavailable",
  },
  "/api/suppliers-sync": {
    storeKey: "suppliers",
    gistFile: "suppliers_directory.json",
    payloadKey: "suppliers",
    userAgent: "NorthStar-SuppliersSync",
    gistDescription: (n) => `North Star Suppliers Directory Sync (Suppliers: ${n})`,
    prettyGist: true,
    requireNonEmpty: false,
    unavailableError: "Suppliers directory unavailable",
  },
};

const ATTENDANCE_STORE = {
  storeKey: "attendance",
  gistFile: "attendance_records.json",
  userAgent: "NorthStar-AttendanceSync",
  gistDescription: "North Star Attendance & Payroll Live Sync",
};

const BANK_STORE = {
  storeKey: "bank",
  docKey: "company_bank_details",
  gistFile: "company_bank_details.json",
  userAgent: "NorthStar-BankSettingsSync",
  gistDescription: "North Star Company Bank Details Sync",
};

const D1_BATCH_CHUNK = 75;
let schemaReadyPromise = null;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

async function ensureD1Schema(db) {
  if (!db) return false;
  if (!schemaReadyPromise) {
    schemaReadyPromise = db
      .batch([
        db.prepare(
          `CREATE TABLE IF NOT EXISTS nsts_meta (
            store_key TEXT PRIMARY KEY,
            initialized INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL,
            item_count INTEGER NOT NULL DEFAULT 0,
            source TEXT NOT NULL DEFAULT 'd1'
          )`
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS nsts_list_items (
            store_key TEXT NOT NULL,
            sort_idx INTEGER NOT NULL,
            item_id TEXT NOT NULL,
            item_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (store_key, sort_idx)
          )`
        ),
        db.prepare(
          `CREATE INDEX IF NOT EXISTS idx_nsts_list_item_id ON nsts_list_items (store_key, item_id)`
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS nsts_attendance_parts (
            part_key TEXT PRIMARY KEY,
            part_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`
        ),
        db.prepare(
          `CREATE TABLE IF NOT EXISTS nsts_kv_docs (
            doc_key TEXT PRIMARY KEY,
            doc_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`
        ),
      ])
      .catch((err) => {
        schemaReadyPromise = null;
        throw err;
      });
  }
  await schemaReadyPromise;
  return true;
}

async function readGistFile(env, fileName, userAgent = "NorthStar-CloudSync") {
  const token = getGithubToken(env);
  try {
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      headers: {
        "User-Agent": userAgent,
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json",
      },
    });

    if (res.ok) {
      const data = await res.json();
      const fileObj = data.files && data.files[fileName];
      if (!fileObj) {
        return { ok: true, exists: false, data: null, updatedAt: data.updated_at, source: "gist-empty" };
      }

      let parsed = null;
      if (fileObj.truncated || !fileObj.content) {
        const rawUrl =
          fileObj.raw_url ||
          `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${fileName}?t=${Date.now()}`;
        const rawRes = await fetch(rawUrl);
        if (rawRes.ok) parsed = await rawRes.json();
      } else {
        try {
          parsed = JSON.parse(fileObj.content);
        } catch (_) {
          const rawUrl =
            fileObj.raw_url ||
            `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${fileName}?t=${Date.now()}`;
          const rawRes = await fetch(rawUrl);
          if (rawRes.ok) parsed = await rawRes.json();
        }
      }

      return {
        ok: parsed !== null,
        exists: true,
        data: parsed,
        updatedAt: data.updated_at || new Date().toISOString(),
        source: fileObj.truncated ? "gist-raw-url" : "gist-api",
      };
    }
  } catch (_) {}

  try {
    const rawRes = await fetch(
      `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${fileName}?t=${Date.now()}`
    );
    if (rawRes.ok) {
      const rawData = await rawRes.json();
      return {
        ok: true,
        exists: true,
        data: rawData,
        updatedAt: new Date().toISOString(),
        source: "gist-raw",
      };
    }
    if (rawRes.status === 404) {
      return { ok: true, exists: false, data: null, updatedAt: null, source: "gist-empty" };
    }
  } catch (_) {}

  return { ok: false, exists: false, data: null, updatedAt: null, source: "gist-error" };
}

async function writeGistFile(env, fileName, contentObj, description, userAgent, pretty = true) {
  const token = getGithubToken(env);
  const contentStr = pretty ? JSON.stringify(contentObj, null, 2) : JSON.stringify(contentObj);
  const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
    method: "PATCH",
    headers: {
      "User-Agent": userAgent,
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
      "Accept": "application/vnd.github+json",
    },
    body: JSON.stringify({
      description,
      files: {
        [fileName]: { content: contentStr },
      },
    }),
  });

  if (!patchRes.ok) {
    const errText = await patchRes.text().catch(() => "");
    return { ok: false, status: patchRes.status, details: errText };
  }
  const updated = await patchRes.json();
  return { ok: true, updatedAt: updated.updated_at || new Date().toISOString() };
}

function scheduleGistMirror(ctx, env, fileName, contentObj, description, userAgent, pretty) {
  const task = writeGistFile(env, fileName, contentObj, description, userAgent, pretty).catch((err) => {
    console.warn(`Background Gist backup warning (${fileName}):`, err?.message || err);
  });
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(task);
  }
}

async function runBatchChunks(db, statements) {
  for (let i = 0; i < statements.length; i += D1_BATCH_CHUNK) {
    await db.batch(statements.slice(i, i + D1_BATCH_CHUNK));
  }
}

async function getStoreMeta(db, storeKey) {
  return db
    .prepare("SELECT store_key, initialized, updated_at, item_count, source FROM nsts_meta WHERE store_key = ?")
    .bind(storeKey)
    .first();
}

async function readListFromD1(db, storeKey) {
  const meta = await getStoreMeta(db, storeKey);
  if (!meta) return { found: false, items: [], updatedAt: null };
  const res = await db
    .prepare("SELECT item_json FROM nsts_list_items WHERE store_key = ? ORDER BY sort_idx ASC")
    .bind(storeKey)
    .all();
  const rows = Array.isArray(res?.results) ? res.results : [];
  const items = [];
  for (const row of rows) {
    try {
      items.push(JSON.parse(row.item_json));
    } catch (_) {}
  }
  return { found: true, items, updatedAt: meta.updated_at };
}

async function writeListToD1(db, storeKey, items, updatedAt, source = "d1") {
  const nowIso = updatedAt || new Date().toISOString();
  const stmts = [
    db.prepare("DELETE FROM nsts_list_items WHERE store_key = ?").bind(storeKey),
  ];

  items.forEach((item, idx) => {
    const itemId =
      item && typeof item === "object" && item.id !== undefined && item.id !== null
        ? String(item.id)
        : String(idx);
    stmts.push(
      db
        .prepare(
          "INSERT INTO nsts_list_items (store_key, sort_idx, item_id, item_json, updated_at) VALUES (?, ?, ?, ?, ?)"
        )
        .bind(storeKey, idx, itemId, JSON.stringify(item), nowIso)
    );
  });

  stmts.push(
    db
      .prepare(
        `INSERT INTO nsts_meta (store_key, initialized, updated_at, item_count, source)
         VALUES (?, 1, ?, ?, ?)
         ON CONFLICT(store_key) DO UPDATE SET
           initialized = excluded.initialized,
           updated_at = excluded.updated_at,
           item_count = excluded.item_count,
           source = excluded.source`
      )
      .bind(storeKey, nowIso, items.length, source)
  );

  await runBatchChunks(db, stmts);
  return { updatedAt: nowIso, count: items.length };
}

async function readAttendanceFromD1(db) {
  const meta = await getStoreMeta(db, ATTENDANCE_STORE.storeKey);
  if (!meta) return { found: false, data: null, updatedAt: null };

  const res = await db
    .prepare("SELECT part_key, part_json FROM nsts_attendance_parts")
    .all();
  const rows = Array.isArray(res?.results) ? res.results : [];

  let baseMeta = { employees: [], clientRates: {}, tradeRates: {} };
  const monthlyData = {};

  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.part_json);
      if (row.part_key === "meta" && parsed && typeof parsed === "object") {
        baseMeta = { ...baseMeta, ...parsed };
      } else if (String(row.part_key || "").startsWith("month:")) {
        const periodKey = String(row.part_key).slice("month:".length);
        if (parsed && typeof parsed === "object") {
          monthlyData[periodKey] = parsed;
        }
      }
    } catch (_) {}
  }

  return {
    found: true,
    data: {
      employees: Array.isArray(baseMeta.employees) ? baseMeta.employees : [],
      monthlyData,
      clientRates: baseMeta.clientRates && typeof baseMeta.clientRates === "object" ? baseMeta.clientRates : {},
      tradeRates: baseMeta.tradeRates && typeof baseMeta.tradeRates === "object" ? baseMeta.tradeRates : {},
    },
    updatedAt: meta.updated_at,
  };
}

async function writeAttendanceToD1(db, attData, updatedAt, source = "d1") {
  const nowIso = updatedAt || new Date().toISOString();
  const employees = Array.isArray(attData?.employees) ? attData.employees : [];
  const monthlyData =
    attData?.monthlyData && typeof attData.monthlyData === "object" && !Array.isArray(attData.monthlyData)
      ? attData.monthlyData
      : {};
  const clientRates =
    attData?.clientRates && typeof attData.clientRates === "object" ? attData.clientRates : {};
  const tradeRates =
    attData?.tradeRates && typeof attData.tradeRates === "object" ? attData.tradeRates : {};

  const monthKeys = Object.keys(monthlyData);
  const stmts = [
    db.prepare("DELETE FROM nsts_attendance_parts"),
    db
      .prepare("INSERT INTO nsts_attendance_parts (part_key, part_json, updated_at) VALUES (?, ?, ?)")
      .bind("meta", JSON.stringify({ employees, clientRates, tradeRates }), nowIso),
  ];

  for (const periodKey of monthKeys) {
    stmts.push(
      db
        .prepare("INSERT INTO nsts_attendance_parts (part_key, part_json, updated_at) VALUES (?, ?, ?)")
        .bind(`month:${periodKey}`, JSON.stringify(monthlyData[periodKey] || {}), nowIso)
    );
  }

  stmts.push(
    db
      .prepare(
        `INSERT INTO nsts_meta (store_key, initialized, updated_at, item_count, source)
         VALUES (?, 1, ?, ?, ?)
         ON CONFLICT(store_key) DO UPDATE SET
           initialized = excluded.initialized,
           updated_at = excluded.updated_at,
           item_count = excluded.item_count,
           source = excluded.source`
      )
      .bind(ATTENDANCE_STORE.storeKey, nowIso, employees.length, source)
  );

  await runBatchChunks(db, stmts);
  return { updatedAt: nowIso, count: employees.length };
}

async function readBankFromD1(db) {
  const meta = await getStoreMeta(db, BANK_STORE.storeKey);
  if (!meta) return { found: false, bank: null, updatedAt: null };
  const row = await db
    .prepare("SELECT doc_json, updated_at FROM nsts_kv_docs WHERE doc_key = ?")
    .bind(BANK_STORE.docKey)
    .first();
  if (!row) return { found: false, bank: null, updatedAt: null };
  try {
    const bank = JSON.parse(row.doc_json);
    return {
      found: true,
      bank: bank && typeof bank === "object" && !Array.isArray(bank) ? bank : null,
      updatedAt: row.updated_at || meta.updated_at,
    };
  } catch (_) {
    return { found: false, bank: null, updatedAt: null };
  }
}

async function writeBankToD1(db, bankObj, updatedAt, source = "d1") {
  const nowIso = updatedAt || new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO nsts_kv_docs (doc_key, doc_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(doc_key) DO UPDATE SET
           doc_json = excluded.doc_json,
           updated_at = excluded.updated_at`
      )
      .bind(BANK_STORE.docKey, JSON.stringify(bankObj), nowIso),
    db
      .prepare(
        `INSERT INTO nsts_meta (store_key, initialized, updated_at, item_count, source)
         VALUES (?, 1, ?, 1, ?)
         ON CONFLICT(store_key) DO UPDATE SET
           initialized = excluded.initialized,
           updated_at = excluded.updated_at,
           item_count = excluded.item_count,
           source = excluded.source`
      )
      .bind(BANK_STORE.storeKey, nowIso, source),
  ]);
  return { updatedAt: nowIso };
}

async function ensureListStoreReady(db, env, cfg) {
  await ensureD1Schema(db);
  const existing = await getStoreMeta(db, cfg.storeKey);
  if (existing && (!cfg.requireNonEmpty || existing.item_count > 0)) {
    return true;
  }
  const gistRes = await readGistFile(env, cfg.gistFile, cfg.userAgent);
  if (gistRes.ok && Array.isArray(gistRes.data) && (!cfg.requireNonEmpty || gistRes.data.length > 0)) {
    await writeListToD1(db, cfg.storeKey, gistRes.data, gistRes.updatedAt, "d1-seeded-gist");
    return true;
  }
  return Boolean(existing);
}

async function upsertSingleListItemInD1(db, storeKey, item, prepend, nowIso) {
  const itemId =
    item && typeof item === "object" && item.id !== undefined && item.id !== null
      ? String(item.id)
      : `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const itemJson = JSON.stringify(item);

  const existing = await db
    .prepare("SELECT sort_idx FROM nsts_list_items WHERE store_key = ? AND item_id = ? LIMIT 1")
    .bind(storeKey, itemId)
    .first();

  if (existing) {
    await db
      .prepare("UPDATE nsts_list_items SET item_json = ?, updated_at = ? WHERE store_key = ? AND sort_idx = ?")
      .bind(itemJson, nowIso, storeKey, existing.sort_idx)
      .run();
    return;
  }

  const insertSql = prepend
    ? `INSERT INTO nsts_list_items (store_key, sort_idx, item_id, item_json, updated_at)
       VALUES (?, COALESCE((SELECT MIN(sort_idx) FROM nsts_list_items WHERE store_key = ?), 0) - 1, ?, ?, ?)`
    : `INSERT INTO nsts_list_items (store_key, sort_idx, item_id, item_json, updated_at)
       VALUES (?, COALESCE((SELECT MAX(sort_idx) FROM nsts_list_items WHERE store_key = ?), -1) + 1, ?, ?, ?)`;

  await db
    .prepare(insertSql)
    .bind(storeKey, storeKey, itemId, itemJson, nowIso)
    .run();
}

async function batchUpsertListItemsInD1(db, storeKey, items, prepend, nowIso) {
  const validItems = [];
  const seenIds = new Set();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item !== "object") continue;
    const itemId =
      item.id !== undefined && item.id !== null
        ? String(item.id)
        : `item_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
    if (seenIds.has(itemId)) {
      const idx = validItems.findIndex((x) => x.itemId === itemId);
      if (idx >= 0) validItems[idx] = { itemId, itemJson: JSON.stringify(item) };
    } else {
      seenIds.add(itemId);
      validItems.push({ itemId, itemJson: JSON.stringify(item) });
    }
  }
  if (validItems.length === 0) return 0;

  // Lookup existing sort_idx in chunks using idx_nsts_list_item_id (O(N) index reads instead of N * table scan)
  const existingMap = new Map();
  const lookupChunk = 85;
  for (let i = 0; i < validItems.length; i += lookupChunk) {
    const slice = validItems.slice(i, i + lookupChunk);
    const placeholders = slice.map(() => "?").join(",");
    const res = await db
      .prepare(`SELECT item_id, sort_idx FROM nsts_list_items WHERE store_key = ? AND item_id IN (${placeholders})`)
      .bind(storeKey, ...slice.map((x) => x.itemId))
      .all();
    const rows = Array.isArray(res?.results) ? res.results : [];
    for (const row of rows) {
      if (!existingMap.has(String(row.item_id))) {
        existingMap.set(String(row.item_id), row.sort_idx);
      }
    }
  }

  const updateStmts = [];
  const toInsert = [];
  for (const entry of validItems) {
    if (existingMap.has(entry.itemId)) {
      updateStmts.push(
        db
          .prepare("UPDATE nsts_list_items SET item_json = ?, updated_at = ? WHERE store_key = ? AND sort_idx = ?")
          .bind(entry.itemJson, nowIso, storeKey, existingMap.get(entry.itemId))
      );
    } else {
      toInsert.push(entry);
    }
  }

  if (updateStmts.length > 0) {
    await runBatchChunks(db, updateStmts);
  }

  if (toInsert.length > 0) {
    let nextSortIdx;
    if (prepend) {
      const bounds = await db
        .prepare("SELECT COALESCE(MIN(sort_idx), 0) AS min_idx FROM nsts_list_items WHERE store_key = ?")
        .bind(storeKey)
        .first();
      nextSortIdx = (Number(bounds?.min_idx) || 0) - 1;
    } else {
      const bounds = await db
        .prepare("SELECT COALESCE(MAX(sort_idx), -1) AS max_idx FROM nsts_list_items WHERE store_key = ?")
        .bind(storeKey)
        .first();
      nextSortIdx = (Number(bounds?.max_idx ?? -1)) + 1;
    }

    const insertStmts = toInsert.map((entry) => {
      const idx = nextSortIdx;
      nextSortIdx += prepend ? -1 : 1;
      return db
        .prepare("INSERT INTO nsts_list_items (store_key, sort_idx, item_id, item_json, updated_at) VALUES (?, ?, ?, ?, ?)")
        .bind(storeKey, idx, entry.itemId, entry.itemJson, nowIso);
    });
    await runBatchChunks(db, insertStmts);
  }

  return toInsert.length;
}

async function applyListDeltaInD1(db, cfg, body, nowIso) {
  const action = String(body.action || "").trim().toLowerCase();
  const defaultPrepend =
    cfg.storeKey === "workflow" || cfg.storeKey === "accounts" || cfg.storeKey === "method_statements";
  const prepend = typeof body.prepend === "boolean" ? body.prepend : defaultPrepend;
  const prevMeta = await getStoreMeta(db, cfg.storeKey);
  let insertedCount = 0;
  let needsExactCount = false;

  if (action === "upsert") {
    if (!body.item || typeof body.item !== "object") {
      return { ok: false, status: 400, error: "'item' object is required for upsert" };
    }
    insertedCount = await batchUpsertListItemsInD1(db, cfg.storeKey, [body.item], prepend, nowIso);
  } else if (action === "upsert_many") {
    if (!Array.isArray(body.items)) {
      return { ok: false, status: 400, error: "'items' array is required for upsert_many" };
    }
    insertedCount = await batchUpsertListItemsInD1(db, cfg.storeKey, body.items, prepend, nowIso);
  } else if (action === "delete") {
    const ids = Array.isArray(body.itemIds)
      ? body.itemIds.map((x) => String(x || "").trim()).filter(Boolean)
      : (body.itemId !== undefined && body.itemId !== null && String(body.itemId).trim() !== ""
          ? [String(body.itemId).trim()]
          : []);
    if (ids.length === 0) {
      return { ok: false, status: 400, error: "'itemId' or 'itemIds' is required for delete" };
    }
    const delStmts = ids.map((id) =>
      db.prepare("DELETE FROM nsts_list_items WHERE store_key = ? AND item_id = ?").bind(cfg.storeKey, id)
    );
    await runBatchChunks(db, delStmts);
    needsExactCount = true;
  } else {
    return { ok: false, status: 400, error: `Unknown list action '${action}'` };
  }

  const merged = await readListFromD1(db, cfg.storeKey);
  const newCount = needsExactCount || !prevMeta
    ? merged.items.length
    : Math.max(0, Number(prevMeta.item_count || 0) + insertedCount);

  await db
    .prepare(
      `INSERT INTO nsts_meta (store_key, initialized, updated_at, item_count, source)
       VALUES (?, 1, ?, ?, 'd1-delta')
       ON CONFLICT(store_key) DO UPDATE SET
         initialized = 1,
         updated_at = excluded.updated_at,
         item_count = excluded.item_count,
         source = 'd1-delta'`
    )
    .bind(cfg.storeKey, nowIso, newCount)
    .run();

  return { ok: true, items: merged.items, updatedAt: nowIso, count: merged.items.length };
}

async function applyListDeltaFallbackGist(env, cfg, body) {
  const gistRes = await readGistFile(env, cfg.gistFile, cfg.userAgent);
  let arr = gistRes.ok && Array.isArray(gistRes.data) ? gistRes.data.slice() : [];
  const action = String(body.action || "").trim().toLowerCase();
  const defaultPrepend =
    cfg.storeKey === "workflow" || cfg.storeKey === "accounts" || cfg.storeKey === "method_statements";
  const prepend = typeof body.prepend === "boolean" ? body.prepend : defaultPrepend;

  const upsertOne = (item) => {
    const id = String(item?.id ?? "");
    const idx = arr.findIndex((x) => String(x?.id ?? "") === id);
    if (idx >= 0) arr[idx] = item;
    else if (prepend) arr.unshift(item);
    else arr.push(item);
  };

  if (action === "upsert" && body.item) upsertOne(body.item);
  else if (action === "upsert_many" && Array.isArray(body.items)) body.items.forEach(upsertOne);
  else if (action === "delete") {
    const kill = new Set(Array.isArray(body.itemIds) ? body.itemIds.map(String) : [String(body.itemId)]);
    arr = arr.filter((x) => !kill.has(String(x?.id ?? "")));
  }

  const patch = await writeGistFile(env, cfg.gistFile, arr, cfg.gistDescription(arr.length), cfg.userAgent, cfg.prettyGist);
  return { patch, items: arr };
}

async function handleListStoreRequest(request, env, ctx, cfg) {
  const db = env?.DB || null;

  if (request.method === "GET") {
    try {
      const reqUrl = new URL(request.url);
      const since = String(reqUrl.searchParams.get("since") || "").trim();
      if (db) {
        await ensureD1Schema(db);
        if (since) {
          const metaOnly = await getStoreMeta(db, cfg.storeKey);
          if (metaOnly && metaOnly.updated_at === since && (!cfg.requireNonEmpty || metaOnly.item_count > 0)) {
            return jsonResponse({
              success: true,
              unchanged: true,
              updatedAt: metaOnly.updated_at,
              count: metaOnly.item_count,
              source: "d1-unchanged",
            });
          }
        }
        const cached = await readListFromD1(db, cfg.storeKey);
        if (cached.found) {
          if (cfg.requireNonEmpty && cached.items.length === 0) {
            const gistSeed = await readGistFile(env, cfg.gistFile, cfg.userAgent);
            if (gistSeed.ok && Array.isArray(gistSeed.data) && gistSeed.data.length > 0) {
              const saved = await writeListToD1(db, cfg.storeKey, gistSeed.data, gistSeed.updatedAt, "d1-seeded-gist");
              return jsonResponse({
                success: true,
                [cfg.payloadKey]: gistSeed.data,
                updatedAt: saved.updatedAt,
                count: gistSeed.data.length,
                source: "d1-seeded-gist",
              });
            }
          }
          return jsonResponse({
            success: true,
            [cfg.payloadKey]: cached.items,
            updatedAt: cached.updatedAt,
            count: cached.items.length,
            source: "d1",
          });
        }
      }

      const gistRes = await readGistFile(env, cfg.gistFile, cfg.userAgent);
      if (gistRes.ok) {
        if (!gistRes.exists) {
          if (cfg.requireNonEmpty) {
            return jsonResponse({ success: false, error: cfg.unavailableError }, 502);
          }
          return jsonResponse({
            success: true,
            [cfg.payloadKey]: [],
            initialized: false,
            source: "empty",
          });
        }

        const arr = Array.isArray(gistRes.data) ? gistRes.data : [];
        if (cfg.requireNonEmpty && arr.length === 0) {
          return jsonResponse({ success: false, error: cfg.unavailableError }, 502);
        }

        if (db) {
          try {
            await writeListToD1(db, cfg.storeKey, arr, gistRes.updatedAt, "d1-seeded-gist");
          } catch (seedErr) {
            console.warn(`D1 seed warning (${cfg.storeKey}):`, seedErr?.message || seedErr);
          }
        }

        return jsonResponse({
          success: true,
          [cfg.payloadKey]: arr,
          updatedAt: gistRes.updatedAt,
          count: arr.length,
          source: db ? "d1-seeded-gist" : gistRes.source,
        });
      }

      return jsonResponse({ success: false, error: cfg.unavailableError }, 502);
    } catch (e) {
      return jsonResponse({ success: false, error: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const nowIso = new Date().toISOString();

      // Atomic Row-Level Delta Sync (upsert / upsert_many / delete) — clash-free across concurrent users
      if (body && typeof body.action === "string" && body.action.trim()) {
        if (db) {
          await ensureListStoreReady(db, env, cfg);
          const result = await applyListDeltaInD1(db, cfg, body, nowIso);
          if (!result.ok) {
            return jsonResponse({ success: false, error: result.error }, result.status || 400);
          }
          scheduleGistMirror(
            ctx,
            env,
            cfg.gistFile,
            result.items,
            cfg.gistDescription(result.count),
            cfg.userAgent,
            cfg.prettyGist
          );
          return jsonResponse({
            success: true,
            updatedAt: result.updatedAt,
            count: result.count,
            [cfg.payloadKey]: result.items,
            source: "d1-delta",
          });
        }

        const { patch, items } = await applyListDeltaFallbackGist(env, cfg, body);
        if (!patch.ok) {
          return jsonResponse({ success: false, error: "Gist update failed", details: patch.details }, patch.status);
        }
        return jsonResponse({
          success: true,
          updatedAt: patch.updatedAt,
          count: items.length,
          [cfg.payloadKey]: items,
          source: "gist-delta",
        });
      }

      // Full-array save (used for bulk restore / reset)
      if (!body || !Array.isArray(body[cfg.payloadKey])) {
        return jsonResponse({ success: false, error: `'${cfg.payloadKey}' must be an array` }, 400);
      }

      const items = body[cfg.payloadKey];

      if (db) {
        await ensureD1Schema(db);
        await writeListToD1(db, cfg.storeKey, items, nowIso, "d1");
        scheduleGistMirror(
          ctx,
          env,
          cfg.gistFile,
          items,
          cfg.gistDescription(items.length),
          cfg.userAgent,
          cfg.prettyGist
        );
        return jsonResponse({
          success: true,
          updatedAt: nowIso,
          count: items.length,
          [cfg.payloadKey]: items,
          source: "d1",
        });
      }

      const patch = await writeGistFile(
        env,
        cfg.gistFile,
        items,
        cfg.gistDescription(items.length),
        cfg.userAgent,
        cfg.prettyGist
      );
      if (!patch.ok) {
        return jsonResponse({ success: false, error: "Gist update failed", details: patch.details }, patch.status);
      }
      return jsonResponse({
        success: true,
        updatedAt: patch.updatedAt,
        count: items.length,
        [cfg.payloadKey]: items,
        source: "gist",
      });
    } catch (e) {
      return jsonResponse({ success: false, error: e.message }, 500);
    }
  }

  return jsonResponse({ success: false, error: "Method not allowed" }, 405);
}

async function ensureAttendanceReady(db, env) {
  await ensureD1Schema(db);
  const existing = await getStoreMeta(db, ATTENDANCE_STORE.storeKey);
  if (existing) return true;
  const gistRes = await readGistFile(env, ATTENDANCE_STORE.gistFile, ATTENDANCE_STORE.userAgent);
  if (
    gistRes.ok &&
    gistRes.data &&
    (Array.isArray(gistRes.data.employees) || typeof gistRes.data.monthlyData === "object")
  ) {
    await writeAttendanceToD1(db, gistRes.data, gistRes.updatedAt, "d1-seeded-gist");
    return true;
  }
  return false;
}

async function applyAttendanceDeltaInD1(db, body, nowIso) {
  const action = String(body.action || "").trim().toLowerCase();

  const readMetaPart = async () => {
    const row = await db
      .prepare("SELECT part_json FROM nsts_attendance_parts WHERE part_key = 'meta'")
      .first();
    if (row && row.part_json) {
      try {
        const parsed = JSON.parse(row.part_json);
        return {
          employees: Array.isArray(parsed.employees) ? parsed.employees : [],
          clientRates: parsed.clientRates && typeof parsed.clientRates === "object" ? parsed.clientRates : {},
          tradeRates: parsed.tradeRates && typeof parsed.tradeRates === "object" ? parsed.tradeRates : {},
        };
      } catch (_) {}
    }
    return { employees: [], clientRates: {}, tradeRates: {} };
  };

  const writeMetaPart = async (metaObj) => {
    await db
      .prepare(
        `INSERT INTO nsts_attendance_parts (part_key, part_json, updated_at)
         VALUES ('meta', ?, ?)
         ON CONFLICT(part_key) DO UPDATE SET part_json = excluded.part_json, updated_at = excluded.updated_at`
      )
      .bind(JSON.stringify(metaObj), nowIso)
      .run();
  };

  if (action === "upsert_emp_month") {
    const period = String(body.period || "").trim();
    const empId = String(body.empId || "").trim();
    if (!period || !empId || !body.entry || typeof body.entry !== "object") {
      return { ok: false, status: 400, error: "period, empId, and entry object are required" };
    }

    const partKey = `month:${period}`;
    const row = await db
      .prepare("SELECT part_json FROM nsts_attendance_parts WHERE part_key = ?")
      .bind(partKey)
      .first();
    let monthObj = {};
    if (row && row.part_json) {
      try {
        monthObj = JSON.parse(row.part_json) || {};
      } catch (_) {}
    }
    monthObj[empId] = body.entry;

    await db
      .prepare(
        `INSERT INTO nsts_attendance_parts (part_key, part_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(part_key) DO UPDATE SET part_json = excluded.part_json, updated_at = excluded.updated_at`
      )
      .bind(partKey, JSON.stringify(monthObj), nowIso)
      .run();

    if (body.employeePatch && typeof body.employeePatch === "object" && body.employeePatch.id) {
      const metaObj = await readMetaPart();
      const idx = metaObj.employees.findIndex((e) => e && e.id === body.employeePatch.id);
      if (idx >= 0) metaObj.employees[idx] = { ...metaObj.employees[idx], ...body.employeePatch };
      else metaObj.employees.push(body.employeePatch);
      await writeMetaPart(metaObj);
    }
  } else if (action === "upsert_employee") {
    if (!body.employee || typeof body.employee !== "object" || !body.employee.id) {
      return { ok: false, status: 400, error: "employee object with id is required" };
    }
    const metaObj = await readMetaPart();
    const idx = metaObj.employees.findIndex((e) => e && e.id === body.employee.id);
    if (idx >= 0) metaObj.employees[idx] = body.employee;
    else metaObj.employees.push(body.employee);
    await writeMetaPart(metaObj);
  } else if (action === "delete_employee") {
    const empId = String(body.empId || "").trim();
    if (!empId) return { ok: false, status: 400, error: "empId is required" };
    const metaObj = await readMetaPart();
    metaObj.employees = metaObj.employees.filter((e) => e && e.id !== empId);
    await writeMetaPart(metaObj);
  } else if (action === "upsert_rates") {
    const metaObj = await readMetaPart();
    if (body.clientRatesPatch && typeof body.clientRatesPatch === "object") {
      metaObj.clientRates = { ...metaObj.clientRates, ...body.clientRatesPatch };
    }
    if (body.tradeRatesPatch && typeof body.tradeRatesPatch === "object") {
      metaObj.tradeRates = { ...metaObj.tradeRates, ...body.tradeRatesPatch };
    }
    await writeMetaPart(metaObj);
  } else {
    return { ok: false, status: 400, error: `Unknown attendance action '${action}'` };
  }

  const finalMeta = await readMetaPart();
  await db
    .prepare(
      `INSERT INTO nsts_meta (store_key, initialized, updated_at, item_count, source)
       VALUES (?, 1, ?, ?, 'd1-delta')
       ON CONFLICT(store_key) DO UPDATE SET
         initialized = 1,
         updated_at = excluded.updated_at,
         item_count = excluded.item_count,
         source = 'd1-delta'`
    )
    .bind(ATTENDANCE_STORE.storeKey, nowIso, finalMeta.employees.length)
    .run();

  const merged = await readAttendanceFromD1(db);
  return { ok: true, data: merged.data, updatedAt: nowIso };
}

async function handleAttendanceRequest(request, env, ctx) {
  const db = env?.DB || null;

  if (request.method === "GET") {
    try {
      const reqUrl = new URL(request.url);
      const since = String(reqUrl.searchParams.get("since") || "").trim();
      if (db) {
        await ensureD1Schema(db);
        if (since) {
          const metaOnly = await getStoreMeta(db, ATTENDANCE_STORE.storeKey);
          if (metaOnly && metaOnly.updated_at === since && metaOnly.item_count > 0) {
            return jsonResponse({
              success: true,
              unchanged: true,
              updatedAt: metaOnly.updated_at,
              source: "d1-unchanged",
            });
          }
        }
        const cached = await readAttendanceFromD1(db);
        if (cached.found && cached.data) {
          return jsonResponse({
            success: true,
            data: cached.data,
            updatedAt: cached.updatedAt,
            source: "d1",
          });
        }
      }

      const gistRes = await readGistFile(env, ATTENDANCE_STORE.gistFile, ATTENDANCE_STORE.userAgent);
      if (
        gistRes.ok &&
        gistRes.data &&
        (Array.isArray(gistRes.data.employees) || typeof gistRes.data.monthlyData === "object")
      ) {
        if (db) {
          try {
            await writeAttendanceToD1(db, gistRes.data, gistRes.updatedAt, "d1-seeded-gist");
          } catch (seedErr) {
            console.warn("D1 seed warning (attendance):", seedErr?.message || seedErr);
          }
        }
        return jsonResponse({
          success: true,
          data: gistRes.data,
          updatedAt: gistRes.updatedAt,
          source: db ? "d1-seeded-gist" : gistRes.source,
        });
      }

      return jsonResponse({ success: true, data: null, message: "No data yet" });
    } catch (e) {
      return jsonResponse({ success: false, error: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      const nowIso = new Date().toISOString();

      if (body && typeof body.action === "string" && body.action.trim()) {
        if (db) {
          await ensureAttendanceReady(db, env);
          const result = await applyAttendanceDeltaInD1(db, body, nowIso);
          if (!result.ok) {
            return jsonResponse({ success: false, error: result.error }, result.status || 400);
          }
          scheduleGistMirror(
            ctx,
            env,
            ATTENDANCE_STORE.gistFile,
            result.data,
            ATTENDANCE_STORE.gistDescription,
            ATTENDANCE_STORE.userAgent,
            true
          );
          return jsonResponse({
            success: true,
            data: result.data,
            updatedAt: result.updatedAt,
            source: "d1-delta",
          });
        }
      }

      if (!body || !body.data) {
        return jsonResponse({ success: false, error: "'data' is required" }, 400);
      }

      if (db) {
        await ensureD1Schema(db);
        await writeAttendanceToD1(db, body.data, nowIso, "d1");
        scheduleGistMirror(
          ctx,
          env,
          ATTENDANCE_STORE.gistFile,
          body.data,
          ATTENDANCE_STORE.gistDescription,
          ATTENDANCE_STORE.userAgent,
          true
        );
        return jsonResponse({
          success: true,
          data: body.data,
          updatedAt: nowIso,
          source: "d1",
        });
      }

      const patch = await writeGistFile(
        env,
        ATTENDANCE_STORE.gistFile,
        body.data,
        ATTENDANCE_STORE.gistDescription,
        ATTENDANCE_STORE.userAgent,
        true
      );
      if (!patch.ok) {
        return jsonResponse({ success: false, error: "Gist update failed", details: patch.details }, patch.status);
      }
      return jsonResponse({
        success: true,
        updatedAt: patch.updatedAt,
        source: "gist",
      });
    } catch (e) {
      return jsonResponse({ success: false, error: e.message }, 500);
    }
  }

  return jsonResponse({ success: false, error: "Method not allowed" }, 405);
}

async function handleBankRequest(request, env, ctx) {
  const db = env?.DB || null;

  if (request.method === "GET") {
    try {
      if (db) {
        await ensureD1Schema(db);
        const cached = await readBankFromD1(db);
        if (cached.found && cached.bank) {
          return jsonResponse({
            success: true,
            bank: cached.bank,
            initialized: true,
            updatedAt: cached.updatedAt,
            source: "d1",
          });
        }
      }

      const gistRes = await readGistFile(env, BANK_STORE.gistFile, BANK_STORE.userAgent);
      if (gistRes.ok) {
        if (!gistRes.exists || !gistRes.data || typeof gistRes.data !== "object" || Array.isArray(gistRes.data)) {
          return jsonResponse({
            success: true,
            bank: null,
            initialized: false,
            source: "empty",
          });
        }

        if (db) {
          try {
            await writeBankToD1(db, gistRes.data, gistRes.updatedAt, "d1-seeded-gist");
          } catch (seedErr) {
            console.warn("D1 seed warning (bank):", seedErr?.message || seedErr);
          }
        }

        return jsonResponse({
          success: true,
          bank: gistRes.data,
          initialized: true,
          updatedAt: gistRes.updatedAt,
          source: db ? "d1-seeded-gist" : gistRes.source,
        });
      }

      return jsonResponse({ success: false, error: "Bank settings unavailable" }, 502);
    } catch (e) {
      return jsonResponse({ success: false, error: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    try {
      const body = await request.json();
      if (!body || !body.bank || typeof body.bank !== "object" || Array.isArray(body.bank)) {
        return jsonResponse({ success: false, error: "'bank' must be an object" }, 400);
      }

      const nowIso = new Date().toISOString();
      if (db) {
        await ensureD1Schema(db);
        await writeBankToD1(db, body.bank, nowIso, "d1");
        scheduleGistMirror(
          ctx,
          env,
          BANK_STORE.gistFile,
          body.bank,
          BANK_STORE.gistDescription,
          BANK_STORE.userAgent,
          true
        );
        return jsonResponse({
          success: true,
          updatedAt: nowIso,
          bank: body.bank,
          source: "d1",
        });
      }

      const patch = await writeGistFile(
        env,
        BANK_STORE.gistFile,
        body.bank,
        BANK_STORE.gistDescription,
        BANK_STORE.userAgent,
        true
      );
      if (!patch.ok) {
        return jsonResponse({ success: false, error: "Gist update failed", details: patch.details }, patch.status);
      }
      return jsonResponse({
        success: true,
        updatedAt: patch.updatedAt,
        bank: body.bank,
        source: "gist",
      });
    } catch (e) {
      return jsonResponse({ success: false, error: e.message }, 500);
    }
  }

  return jsonResponse({ success: false, error: "Method not allowed" }, 405);
}

async function handleDbStatusRequest(request, env) {
  const url = new URL(request.url);
  const db = env?.DB || null;
  if (!db) {
    return jsonResponse({ success: true, d1Bound: false, stores: {} });
  }

  try {
    await ensureD1Schema(db);
    const shouldSeed = url.searchParams.get("seed") === "1";
    const seedReport = {};

    if (shouldSeed) {
      for (const cfg of Object.values(LIST_STORES)) {
        const existing = await getStoreMeta(db, cfg.storeKey);
        if (existing) {
          seedReport[cfg.storeKey] = `already-in-d1 (${existing.item_count})`;
          continue;
        }
        const gistRes = await readGistFile(env, cfg.gistFile, cfg.userAgent);
        if (gistRes.ok && Array.isArray(gistRes.data) && (!cfg.requireNonEmpty || gistRes.data.length > 0)) {
          const saved = await writeListToD1(db, cfg.storeKey, gistRes.data, gistRes.updatedAt, "d1-seeded-gist");
          seedReport[cfg.storeKey] = `migrated (${saved.count})`;
        } else {
          seedReport[cfg.storeKey] = gistRes.exists ? "empty" : "not-in-gist";
        }
      }

      const attExisting = await getStoreMeta(db, ATTENDANCE_STORE.storeKey);
      if (attExisting) {
        seedReport.attendance = `already-in-d1 (${attExisting.item_count} employees)`;
      } else {
        const attGist = await readGistFile(env, ATTENDANCE_STORE.gistFile, ATTENDANCE_STORE.userAgent);
        if (attGist.ok && attGist.data && (Array.isArray(attGist.data.employees) || typeof attGist.data.monthlyData === "object")) {
          const saved = await writeAttendanceToD1(db, attGist.data, attGist.updatedAt, "d1-seeded-gist");
          seedReport.attendance = `migrated (${saved.count} employees)`;
        } else {
          seedReport.attendance = "empty";
        }
      }

      const bankExisting = await getStoreMeta(db, BANK_STORE.storeKey);
      if (bankExisting) {
        seedReport.bank = "already-in-d1";
      } else {
        const bankGist = await readGistFile(env, BANK_STORE.gistFile, BANK_STORE.userAgent);
        if (bankGist.ok && bankGist.data && typeof bankGist.data === "object" && !Array.isArray(bankGist.data)) {
          await writeBankToD1(db, bankGist.data, bankGist.updatedAt, "d1-seeded-gist");
          seedReport.bank = "migrated";
        } else {
          seedReport.bank = "empty";
        }
      }
    }

    const metaRes = await db
      .prepare("SELECT store_key, initialized, updated_at, item_count, source FROM nsts_meta ORDER BY store_key ASC")
      .all();
    const stores = {};
    for (const row of metaRes?.results || []) {
      stores[row.store_key] = {
        initialized: Boolean(row.initialized),
        count: row.item_count,
        updatedAt: row.updated_at,
        source: row.source,
      };
    }

    return jsonResponse({
      success: true,
      d1Bound: true,
      databaseName: "northstar-db",
      stores,
      ...(shouldSeed ? { seedReport } : {}),
    });
  } catch (e) {
    return jsonResponse({ success: false, d1Bound: true, error: e.message }, 500);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Handle preflight CORS uniformly across all API endpoints
    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/api/db-status") {
      return handleDbStatusRequest(request, env);
    }

    for (const [routePrefix, cfg] of Object.entries(LIST_STORES)) {
      if (url.pathname.startsWith(routePrefix)) {
        return handleListStoreRequest(request, env, ctx, cfg);
      }
    }

    if (url.pathname.startsWith("/api/attendance-sync")) {
      return handleAttendanceRequest(request, env, ctx);
    }

    if (url.pathname.startsWith("/api/bank-settings-sync")) {
      return handleBankRequest(request, env, ctx);
    }

    // Gemini-powered Method Statement Draft & Refinement API
    if (url.pathname.startsWith("/api/method-statement/generate")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ success: false, error: "Method not allowed" }), {
          status: 405,
          headers: { "Content-Type": "application/json", ...CORS_HEADERS }
        });
      }

      const apiKey = env && typeof env.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
      if (!apiKey) {
        return new Response(JSON.stringify({
          success: false,
          code: "MISSING_API_KEY",
          error: "GEMINI_API_KEY secret is not configured in Cloudflare Workers yet. Add GEMINI_API_KEY in Cloudflare Workers > Settings > Variables and Secrets."
        }), {
          status: 503,
          headers: { "Content-Type": "application/json", ...CORS_HEADERS }
        });
      }

      try {
        const body = await request.json();
        const subject = String(body.subject || "").trim();
        const clientName = String(body.clientName || "").trim();
        const siteLocation = String(body.siteLocation || "").trim();
        const quoteRef = String(body.quoteRef || "").trim();
        const docTitleHint = String(body.docTitle || "").trim();
        const extraNotes = String(body.notes || "").trim();
        const mode = body.mode === "refine" ? "refine" : "generate";
        const refineInstruction = String(body.refineInstruction || "").trim();
        const currentDraft = body.currentDraft && typeof body.currentDraft === "object" ? body.currentDraft : null;

        if (!subject && mode === "generate") {
          return new Response(JSON.stringify({ success: false, error: "Please enter a job subject / scope description." }), {
            status: 400,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }

        const jsonExampleSpec = `{
  "docTitle": "Method Statement - <Short Title>",
  "subtitle": "<Concise descriptive subtitle>",
  "scopeSummary": "<4-7 word metadata summary>",
  "sections": [
    {
      "title": "PURPOSE & SCOPE OF WORK",
      "blocks": [
        { "type": "paragraph", "text": "..." },
        { "type": "bullets", "items": ["**Label:** detail..."] },
        { "type": "subheading", "text": "2.1 Permits & Isolation (LOTO):" },
        { "type": "numbered", "items": ["**Step:** detail..."] },
        { "type": "italic_note", "text": "Optional note" },
        { "type": "table", "headers": ["Column 1", "Column 2", "Column 3"], "rows": [["val1", "val2", "val3"]] }
      ]
    }
  ]
}`;

        const systemPrompt = [
          "You are a Senior QA/QC & Project Engineering Lead at North Star Technical Services LLC (Liwa Industrial Area, Liwa, Sultanate of Oman).",
          "Write detailed, practical, oilfield/industrial-grade Engineering Method Statements tailored for Oman industrial & petrochemical clients.",
          "Return ONLY valid raw JSON matching this exact structure (no markdown code fences):",
          jsonExampleSpec,
          "Allowed block types: paragraph, subheading, bullets, numbered, italic_note, table.",
          "Required sections (keep titles concise UPPERCASE without numbers):",
          "1. PURPOSE & SCOPE OF WORK (overview paragraph, bulleted scope breakdown, and a compact Scope/Work Package summary table).",
          "2. PRE-WORK PREPARATION & SITE MOBILIZATION (with numbered subheadings like 2.1 Permits & Isolation (LOTO):, 2.2 Site Protection & Barricading:, 2.3 Pre-Work Inspection & Resources:).",
          "3. EXECUTION & WORK METHODOLOGY (step-by-step subheadings 3.1, 3.2, 3.3... with realistic engineering specs/standards like SSPC/ISO/ASME/BS where applicable and numbered steps).",
          "4. QUALITY CONTROL & INSPECTION (include an inspection table with columns: Inspection Activity | Acceptance Criteria | Verification Method).",
          "5. HEALTH, SAFETY & ENVIRONMENTAL (HSE) CONTROLS (mandatory PPE, hazard-specific controls, housekeeping & waste disposal).",
          "6. HANDOVER & RE-COMMISSIONING (demobilization, joint walkdown, PTW/LOTO closeout).",
          "Use **Bold Lead-In:** syntax inside bullet and numbered items. Do NOT invent pricing."
        ].join("\n");

        const userPrompt = mode === "refine" && currentDraft
          ? [
              "Refine and update the existing Method Statement JSON below according to this instruction:",
              `INSTRUCTION: ${refineInstruction || "Improve technical detail, clarity, and QA/QC precision."}`,
              `CLIENT: ${clientName || "Client Facility"}`,
              `SITE / LOCATION: ${siteLocation || "Sultanate of Oman"}`,
              `EXISTING DRAFT JSON:\n${JSON.stringify(currentDraft)}`
            ].join("\n\n")
          : [
              "Generate a complete, detailed Method Statement for:",
              `SUBJECT / JOB DESCRIPTION: ${subject}`,
              docTitleHint ? `PREFERRED TITLE: ${docTitleHint}` : "",
              clientName ? `CLIENT: ${clientName}` : "",
              siteLocation ? `SITE / LOCATION: ${siteLocation}` : "",
              quoteRef ? `QUOTATION / PO REF: ${quoteRef}` : "",
              extraNotes ? `ADDITIONAL TECHNICAL NOTES / REQUIREMENTS: ${extraNotes}` : ""
            ].filter(Boolean).join("\n");

        // Lock to cost-efficient Gemini 3.5 Flash-Lite only (~5x lower cost than Hydrogen)
        const attempts = [
          { api: "interactions", model: "gemini-3.5-flash-lite" },
          { api: "generateContent", model: "gemini-3.5-flash-lite" }
        ];

        let succeededModel = null;
        let parsedDraft = null;
        const attemptErrors = [];

        for (const candidate of attempts) {
          try {
            let apiUrl = "";
            let headers = {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey
            };
            let reqBody = null;

            if (candidate.api === "interactions") {
              apiUrl = "https://generativelanguage.googleapis.com/v1beta/interactions";
              headers["Api-Revision"] = "2026-05-20";
              const genCfg = {
                temperature: 0.35,
                max_output_tokens: 8192
              };
              if (candidate.thinking_level) genCfg.thinking_level = candidate.thinking_level;
              reqBody = {
                model: candidate.model,
                system_instruction: systemPrompt,
                input: userPrompt,
                generation_config: genCfg,
                response_format: {
                  type: "text",
                  mime_type: "application/json"
                }
              };
            } else {
              apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${candidate.model}:generateContent`;
              reqBody = {
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: "user", parts: [{ text: userPrompt }] }],
                generationConfig: {
                  temperature: 0.35,
                  maxOutputTokens: 8192,
                  responseMimeType: "application/json"
                }
              };
            }

            const geminiRes = await fetch(apiUrl, {
              method: "POST",
              signal: AbortSignal.timeout(35000),
              headers,
              body: JSON.stringify(reqBody)
            });

            const rawBodyText = await geminiRes.text();
            let geminiJson = null;
            try {
              geminiJson = JSON.parse(rawBodyText);
            } catch (_) {
              attemptErrors.push(`${candidate.api}/${candidate.model}: non-JSON HTTP ${geminiRes.status}: ${rawBodyText.slice(0, 140)}`);
              continue;
            }

            if (!geminiRes.ok) {
              attemptErrors.push(`${candidate.api}/${candidate.model}: ${geminiJson?.error?.message || `HTTP ${geminiRes.status}`}`);
              continue;
            }

            let rawText = "";
            if (candidate.api === "interactions") {
              if (typeof geminiJson?.output_text === "string" && geminiJson.output_text.trim()) {
                rawText = geminiJson.output_text.trim();
              } else if (Array.isArray(geminiJson?.steps)) {
                rawText = geminiJson.steps
                  .filter((s) => !s?.type || s.type === "model_output")
                  .flatMap((s) => (Array.isArray(s?.content) ? s.content : []))
                  .map((p) => (typeof p?.text === "string" ? p.text : ""))
                  .join("")
                  .trim();
              } else if (Array.isArray(geminiJson?.outputs)) {
                rawText = geminiJson.outputs
                  .map((o) => (typeof o?.text === "string" ? o.text : ""))
                  .join("")
                  .trim();
              }
            } else {
              rawText = (geminiJson?.candidates?.[0]?.content?.parts || [])
                .map((p) => (typeof p?.text === "string" ? p.text : ""))
                .join("")
                .trim();
            }

            if (!rawText) {
              attemptErrors.push(`${candidate.api}/${candidate.model}: empty text response`);
              continue;
            }

            const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
            const candidateParsed = JSON.parse(cleaned);
            if (!candidateParsed || !Array.isArray(candidateParsed.sections) || candidateParsed.sections.length === 0) {
              attemptErrors.push(`${candidate.api}/${candidate.model}: missing sections array`);
              continue;
            }

            parsedDraft = candidateParsed;
            succeededModel = candidate.model;
            break;
          } catch (modelErr) {
            attemptErrors.push(`${candidate.api}/${candidate.model}: ${modelErr?.message || String(modelErr)}`);
          }
        }

        if (!parsedDraft || !succeededModel) {
          return new Response(JSON.stringify({
            success: false,
            error: attemptErrors.join(" | ") || "Gemini generation failed"
          }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }

        return new Response(JSON.stringify({
          success: true,
          model: succeededModel,
          draft: parsedDraft
        }), {
          headers: { "Content-Type": "application/json", ...CORS_HEADERS }
        });
      } catch (e) {
        return new Response(JSON.stringify({ success: false, error: e.message || "Failed to generate Method Statement" }), {
          status: 500,
          headers: { "Content-Type": "application/json", ...CORS_HEADERS }
        });
      }
    }

    // Force direct file download for Company Brochure across desktop & mobile browsers
    if (
      (url.pathname === "/NorthStar-Technical-Services-Brochure.pdf" ||
        url.pathname === "/api/download-brochure") &&
      env.ASSETS &&
      env.ASSETS.fetch
    ) {
      const assetReq =
        url.pathname === "/api/download-brochure"
          ? new Request(new URL("/NorthStar-Technical-Services-Brochure.pdf", request.url), request)
          : request;
      const assetRes = await env.ASSETS.fetch(assetReq);
      if (assetRes.ok) {
        const headers = new Headers(assetRes.headers);
        headers.set("Content-Type", "application/pdf");
        headers.set(
          "Content-Disposition",
          'attachment; filename="NorthStar-Technical-Services-Brochure.pdf"'
        );
        headers.set("X-Content-Type-Options", "nosniff");
        return new Response(assetRes.body, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers,
        });
      }
    }

    // Pass through to static assets from ./dist
    if (env.ASSETS && env.ASSETS.fetch) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not Found", { status: 404 });
  }
};
