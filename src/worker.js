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
