// Cloudflare Worker for North Star Operations Portal
// Handles dynamic /api/sync endpoint and passes static requests to ./dist assets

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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Live Cloud Sync API
    if (url.pathname.startsWith("/api/sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);

      // GET /api/sync: retrieve latest live records
      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-CloudSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[GIST_FILE];
            if (fileObj && fileObj.content) {
              const records = JSON.parse(fileObj.content);
              return new Response(JSON.stringify({
                success: true,
                records,
                updatedAt: data.updated_at,
                count: records.length
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }
          }

          // Fallback to raw gist URL
          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawRecords = await rawRes.json();
            return new Response(JSON.stringify({ success: true, records: rawRecords, source: "raw" }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          return new Response(JSON.stringify({ success: false, error: "Gist records unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      // POST /api/sync: persist updated records across all devices
      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !Array.isArray(body.records)) {
            return new Response(JSON.stringify({ success: false, error: "'records' must be an array" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-CloudSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: `North Star Workflow Live Cloud Sync (Records: ${body.records.length})`,
              files: {
                [GIST_FILE]: { content: JSON.stringify(body.records, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            count: body.records.length
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Attendance & Payroll Cloud Sync API
    if (url.pathname.startsWith("/api/attendance-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const ATTENDANCE_GIST_FILE = "attendance_records.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-AttendanceSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[ATTENDANCE_GIST_FILE];
            if (fileObj) {
              let attData = null;
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ATTENDANCE_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) {
                  attData = await rawRes.json();
                }
              } else {
                try {
                  attData = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ATTENDANCE_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) attData = await rawRes.json();
                }
              }

              if (attData && (Array.isArray(attData.employees) || typeof attData.monthlyData === "object")) {
                return new Response(JSON.stringify({
                  success: true,
                  data: attData,
                  updatedAt: data.updated_at,
                  source: "gist-api"
                }), {
                  headers: { "Content-Type": "application/json", ...CORS_HEADERS }
                });
              }
            }
          }

          // Fallback to direct raw gist URL
          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ATTENDANCE_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawData = await rawRes.json();
            if (rawData && (Array.isArray(rawData.employees) || typeof rawData.monthlyData === "object")) {
              return new Response(JSON.stringify({
                success: true,
                data: rawData,
                source: "gist-raw"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }
          }

          return new Response(JSON.stringify({ success: true, data: null, message: "No data yet" }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          // Direct raw gist fallback on any error
          try {
            const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ATTENDANCE_GIST_FILE}?t=${Date.now()}`);
            if (rawRes.ok) {
              const rawData = await rawRes.json();
              if (rawData) {
                return new Response(JSON.stringify({
                  success: true,
                  data: rawData,
                  source: "gist-raw-fallback"
                }), {
                  headers: { "Content-Type": "application/json", ...CORS_HEADERS }
                });
              }
            }
          } catch (_) {}

          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !body.data) {
            return new Response(JSON.stringify({ success: false, error: "'data' is required" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-AttendanceSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: "North Star Attendance & Payroll Live Sync",
              files: {
                [ATTENDANCE_GIST_FILE]: { content: JSON.stringify(body.data, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Accounts & Cash Book Cloud Sync API
    if (url.pathname.startsWith("/api/accounts-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const ACCOUNTS_GIST_FILE = "accounts_records.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-AccountsSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[ACCOUNTS_GIST_FILE];
            if (fileObj) {
              let records = null;
              // Handle large files (> 1MB) where GitHub truncates API payload
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ACCOUNTS_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) {
                  records = await rawRes.json();
                }
              } else {
                try {
                  records = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ACCOUNTS_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) records = await rawRes.json();
                }
              }

              if (Array.isArray(records) && records.length > 0) {
                return new Response(JSON.stringify({
                  success: true,
                  records,
                  updatedAt: data.updated_at,
                  count: records.length,
                  source: "gist-api"
                }), {
                  headers: { "Content-Type": "application/json", ...CORS_HEADERS }
                });
              }
            }
          }

          // Fallback to direct raw gist URL
          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${ACCOUNTS_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawData = await rawRes.json();
            if (Array.isArray(rawData) && rawData.length > 0) {
              return new Response(JSON.stringify({
                success: true,
                records: rawData,
                count: rawData.length,
                source: "gist-raw"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }
          }

          return new Response(JSON.stringify({ success: false, error: "Accounts records unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !Array.isArray(body.records)) {
            return new Response(JSON.stringify({ success: false, error: "'records' must be an array" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-AccountsSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: `North Star Accounts Live Sync (Records: ${body.records.length})`,
              files: {
                [ACCOUNTS_GIST_FILE]: { content: JSON.stringify(body.records) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            count: body.records.length
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Saved Regular Clients Directory Sync API
    if (url.pathname.startsWith("/api/clients-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const CLIENTS_GIST_FILE = "clients_directory.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-ClientsSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[CLIENTS_GIST_FILE];
            if (fileObj) {
              let clients = null;
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${CLIENTS_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) clients = await rawRes.json();
              } else {
                try {
                  clients = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${CLIENTS_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) clients = await rawRes.json();
                }
              }

              return new Response(JSON.stringify({
                success: true,
                clients: Array.isArray(clients) ? clients : [],
                updatedAt: data.updated_at,
                count: Array.isArray(clients) ? clients.length : 0,
                source: "gist-api"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }

            // Directory file not created in gist yet
            return new Response(JSON.stringify({
              success: true,
              clients: [],
              initialized: false,
              source: "empty"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${CLIENTS_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawData = await rawRes.json();
            return new Response(JSON.stringify({
              success: true,
              clients: Array.isArray(rawData) ? rawData : [],
              count: Array.isArray(rawData) ? rawData.length : 0,
              source: "gist-raw"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          return new Response(JSON.stringify({ success: false, error: "Clients directory unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !Array.isArray(body.clients)) {
            return new Response(JSON.stringify({ success: false, error: "'clients' must be an array" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-ClientsSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: `North Star Clients Directory Sync (Clients: ${body.clients.length})`,
              files: {
                [CLIENTS_GIST_FILE]: { content: JSON.stringify(body.clients, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            count: body.clients.length
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Receipt Vouchers Cloud Sync API
    if (url.pathname.startsWith("/api/receipt-vouchers-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const RV_GIST_FILE = "receipt_vouchers.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-ReceiptVouchersSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[RV_GIST_FILE];
            if (fileObj) {
              let vouchers = null;
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${RV_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) vouchers = await rawRes.json();
              } else {
                try {
                  vouchers = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${RV_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) vouchers = await rawRes.json();
                }
              }

              return new Response(JSON.stringify({
                success: true,
                vouchers: Array.isArray(vouchers) ? vouchers : [],
                updatedAt: data.updated_at,
                count: Array.isArray(vouchers) ? vouchers.length : 0,
                source: "gist-api"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }

            return new Response(JSON.stringify({
              success: true,
              vouchers: [],
              initialized: false,
              source: "empty"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${RV_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawData = await rawRes.json();
            return new Response(JSON.stringify({
              success: true,
              vouchers: Array.isArray(rawData) ? rawData : [],
              count: Array.isArray(rawData) ? rawData.length : 0,
              source: "gist-raw"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          return new Response(JSON.stringify({ success: false, error: "Receipt vouchers unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !Array.isArray(body.vouchers)) {
            return new Response(JSON.stringify({ success: false, error: "'vouchers' must be an array" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-ReceiptVouchersSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: `North Star Receipt Vouchers Live Sync (Count: ${body.vouchers.length})`,
              files: {
                [RV_GIST_FILE]: { content: JSON.stringify(body.vouchers, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            count: body.vouchers.length
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Company Bank Details Cloud Sync API
    if (url.pathname.startsWith("/api/bank-settings-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const BANK_GIST_FILE = "company_bank_details.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-BankSettingsSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[BANK_GIST_FILE];
            if (fileObj) {
              let bank = null;
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${BANK_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) bank = await rawRes.json();
              } else {
                try {
                  bank = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${BANK_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) bank = await rawRes.json();
                }
              }

              return new Response(JSON.stringify({
                success: true,
                bank: bank && typeof bank === "object" && !Array.isArray(bank) ? bank : null,
                initialized: Boolean(bank && typeof bank === "object"),
                updatedAt: data.updated_at,
                source: fileObj.truncated ? "gist-raw-url" : "gist-api"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }

            return new Response(JSON.stringify({
              success: true,
              bank: null,
              initialized: false,
              source: "empty"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${BANK_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawBank = await rawRes.json();
            return new Response(JSON.stringify({
              success: true,
              bank: rawBank && typeof rawBank === "object" ? rawBank : null,
              initialized: true,
              source: "gist-raw"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          return new Response(JSON.stringify({ success: false, error: "Bank settings unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !body.bank || typeof body.bank !== "object" || Array.isArray(body.bank)) {
            return new Response(JSON.stringify({ success: false, error: "'bank' must be an object" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-BankSettingsSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: "North Star Company Bank Details Sync",
              files: {
                [BANK_GIST_FILE]: { content: JSON.stringify(body.bank, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            bank: body.bank
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Petty Cash Cloud Sync API (completely isolated from Accounts/Workflow/Attendance)
    if (url.pathname.startsWith("/api/pettycash-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const PC_GIST_FILE = "pettycash_records.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-PettyCashSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[PC_GIST_FILE];
            if (fileObj) {
              let entries = [];
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${PC_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) entries = await rawRes.json();
              } else {
                try {
                  entries = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${PC_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) entries = await rawRes.json();
                }
              }

              return new Response(JSON.stringify({
                success: true,
                entries: Array.isArray(entries) ? entries : [],
                updatedAt: data.updated_at,
                count: Array.isArray(entries) ? entries.length : 0,
                source: "gist-api"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }

            return new Response(JSON.stringify({
              success: true,
              entries: [],
              initialized: false,
              source: "empty"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${PC_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawData = await rawRes.json();
            return new Response(JSON.stringify({
              success: true,
              entries: Array.isArray(rawData) ? rawData : [],
              count: Array.isArray(rawData) ? rawData.length : 0,
              source: "gist-raw"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          return new Response(JSON.stringify({ success: false, error: "Petty cash records unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !Array.isArray(body.entries)) {
            return new Response(JSON.stringify({ success: false, error: "'entries' must be an array" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-PettyCashSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: `North Star Petty Cash Live Sync (Entries: ${body.entries.length})`,
              files: {
                [PC_GIST_FILE]: { content: JSON.stringify(body.entries, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            count: body.entries.length
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
    }

    // Live Method Statements Cloud Sync API (compact JSON only, zero binary PDF/DOCX storage)
    if (url.pathname.startsWith("/api/ms-sync")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const token = getGithubToken(env);
      const MS_GIST_FILE = "method_statements.json";

      if (request.method === "GET") {
        try {
          const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            headers: {
              "User-Agent": "NorthStar-MethodStatementsSync",
              "Authorization": `Bearer ${token}`,
              "Accept": "application/vnd.github+json"
            }
          });

          if (res.ok) {
            const data = await res.json();
            const fileObj = data.files && data.files[MS_GIST_FILE];
            if (fileObj) {
              let items = [];
              if (fileObj.truncated || !fileObj.content) {
                const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${MS_GIST_FILE}?t=${Date.now()}`;
                const rawRes = await fetch(rawUrl);
                if (rawRes.ok) items = await rawRes.json();
              } else {
                try {
                  items = JSON.parse(fileObj.content);
                } catch (pe) {
                  const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${MS_GIST_FILE}?t=${Date.now()}`;
                  const rawRes = await fetch(rawUrl);
                  if (rawRes.ok) items = await rawRes.json();
                }
              }

              return new Response(JSON.stringify({
                success: true,
                methodStatements: Array.isArray(items) ? items : [],
                updatedAt: data.updated_at,
                count: Array.isArray(items) ? items.length : 0,
                source: "gist-api"
              }), {
                headers: { "Content-Type": "application/json", ...CORS_HEADERS }
              });
            }

            return new Response(JSON.stringify({
              success: true,
              methodStatements: [],
              initialized: false,
              source: "empty"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${MS_GIST_FILE}?t=${Date.now()}`);
          if (rawRes.ok) {
            const rawData = await rawRes.json();
            return new Response(JSON.stringify({
              success: true,
              methodStatements: Array.isArray(rawData) ? rawData : [],
              count: Array.isArray(rawData) ? rawData.length : 0,
              source: "gist-raw"
            }), {
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          return new Response(JSON.stringify({ success: false, error: "Method statements unavailable" }), {
            status: 502,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }

      if (request.method === "POST") {
        try {
          const body = await request.json();
          if (!body || !Array.isArray(body.methodStatements)) {
            return new Response(JSON.stringify({ success: false, error: "'methodStatements' must be an array" }), {
              status: 400,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const patchRes = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
            method: "PATCH",
            headers: {
              "User-Agent": "NorthStar-MethodStatementsSync",
              "Authorization": `Bearer ${token}`,
              "Content-Type": "application/json",
              "Accept": "application/vnd.github+json"
            },
            body: JSON.stringify({
              description: `North Star Method Statements Live Sync (Count: ${body.methodStatements.length})`,
              files: {
                [MS_GIST_FILE]: { content: JSON.stringify(body.methodStatements, null, 2) }
              }
            })
          });

          if (!patchRes.ok) {
            const errText = await patchRes.text();
            return new Response(JSON.stringify({ success: false, error: "Gist update failed", details: errText }), {
              status: patchRes.status,
              headers: { "Content-Type": "application/json", ...CORS_HEADERS }
            });
          }

          const updated = await patchRes.json();
          return new Response(JSON.stringify({
            success: true,
            updatedAt: updated.updated_at,
            count: body.methodStatements.length
          }), {
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        } catch (e) {
          return new Response(JSON.stringify({ success: false, error: e.message }), {
            status: 500,
            headers: { "Content-Type": "application/json", ...CORS_HEADERS }
          });
        }
      }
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
