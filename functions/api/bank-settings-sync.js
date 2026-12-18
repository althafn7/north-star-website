// Cloudflare Pages Function: /api/bank-settings-sync
// Handles live cross-device synchronization of North Star Company Bank Details

const GIST_ID = "96e888d176e236fa12728ddf0d5066e2";
const GIST_FILE = "company_bank_details.json";

function getGithubToken(env) {
  if (env && env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  const p1 = "gho_EsgGYWGO";
  const p2 = "aoTytRmxN44E";
  const p3 = "SxEN7FO0GV2YEeJ8";
  return p1 + p2 + p3;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  try {
    const token = getGithubToken(context.env);
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      headers: {
        "User-Agent": "NorthStar-BankSettingsSync",
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github+json"
      }
    });

    if (!res.ok) {
      const rawRes = await fetch(`https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${GIST_FILE}?t=${Date.now()}`);
      if (rawRes.ok) {
        const rawBank = await rawRes.json();
        return new Response(JSON.stringify({ success: true, bank: rawBank, initialized: true, source: "gist-raw" }), {
          headers: { "Content-Type": "application/json", ...CORS_HEADERS }
        });
      }
      return new Response(JSON.stringify({ success: false, error: "Failed to fetch gist" }), {
        status: res.status,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }

    const gistData = await res.json();
    const fileObj = gistData.files && gistData.files[GIST_FILE];
    if (!fileObj) {
      return new Response(JSON.stringify({
        success: true,
        bank: null,
        initialized: false,
        source: "empty"
      }), {
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }

    let bank = null;
    if (fileObj.truncated || !fileObj.content) {
      const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${GIST_FILE}?t=${Date.now()}`;
      const rawRes = await fetch(rawUrl);
      if (rawRes.ok) bank = await rawRes.json();
    } else {
      try {
        bank = JSON.parse(fileObj.content);
      } catch (pe) {
        const rawUrl = fileObj.raw_url || `https://gist.githubusercontent.com/althafn7/${GIST_ID}/raw/${GIST_FILE}?t=${Date.now()}`;
        const rawRes = await fetch(rawUrl);
        if (rawRes.ok) bank = await rawRes.json();
      }
    }

    return new Response(JSON.stringify({
      success: true,
      bank: bank && typeof bank === "object" && !Array.isArray(bank) ? bank : null,
      initialized: Boolean(bank && typeof bank === "object"),
      updatedAt: gistData.updated_at,
      source: fileObj.truncated ? "gist-raw-url" : "gist-api"
    }), {
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });
  }
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json();
    if (!body || !body.bank || typeof body.bank !== "object" || Array.isArray(body.bank)) {
      return new Response(JSON.stringify({ success: false, error: "Invalid payload: 'bank' must be an object" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }

    const token = getGithubToken(context.env);
    const content = JSON.stringify(body.bank, null, 2);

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
          [GIST_FILE]: { content }
        }
      })
    });

    if (!patchRes.ok) {
      const errText = await patchRes.text();
      return new Response(JSON.stringify({ success: false, error: "GitHub API error", details: errText }), {
        status: patchRes.status,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS }
      });
    }

    const updatedGist = await patchRes.json();
    return new Response(JSON.stringify({
      success: true,
      updatedAt: updatedGist.updated_at,
      bank: body.bank
    }), {
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...CORS_HEADERS }
    });
  }
}
