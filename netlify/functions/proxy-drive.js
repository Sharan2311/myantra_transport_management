// netlify/functions/proxy-drive.js
// Handles three actions:
//   { action: "list",     folderId }
//   { action: "grInbox",  folderId, page }   files inside the "DD MM YYYY GR" folders, with their folder path
//   { action: "download", fileId, fileName, mimeType }
//
// SETUP: Set GOOGLE_SERVICE_ACCOUNT_JSON env var in Netlify dashboard.
// Steps:
// 1. Google Cloud Console → IAM & Admin → Service Accounts → Create Service Account
// 2. Keys tab → Add Key → Create new key → JSON → download it
// 3. Netlify → Site → Environment variables → GOOGLE_SERVICE_ACCOUNT_JSON = (paste entire JSON content)
// 4. In Google Drive, right-click your M Yantra folder → Share → add the service account email → Viewer

const { google } = require("googleapis");

function getDriveClient() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON env var not set in Netlify.");
  const creds = JSON.parse(raw);
  const auth = new google.auth.GoogleAuth({
    credentials: creds,
    scopes: ["https://www.googleapis.com/auth/drive.readonly"],
  });
  return google.drive({ version: "v3", auth });
}

const FOLDER = "application/vnd.google-apps.folder";

// Every page of a listing. Drive answers at most one page at a time, and a cut-off list looks like missing files.
async function listAll(drive, q, fields, orderBy) {
  const out = [];
  let pageToken;
  do {
    const res = await drive.files.list({
      supportsAllDrives: true, includeItemsFromAllDrives: true,
      q, fields: `nextPageToken,${fields}`, pageSize: 1000,
      ...(orderBy ? { orderBy } : {}), ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(res.data.files || []));
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return out;
}

const childrenOf = (drive, id) => listAll(drive, `'${id}' in parents and trashed=false`, "files(id,name,mimeType,size)", "folder,name");

// Runs fn for every item, at most `limit` at a time. The first error stops everything and is thrown.
async function pool(items, fn, limit = 8) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

// Files of the "DD MM YYYY GR" folders, `page` by page (15 date folders each) so one call stays well inside Netlify's time limit.
// Folders are asked ONE at a time on purpose: for a folder opened through its link, Drive answered combined
// ("a in parents or b in parents") and type-filtered queries with an EMPTY list and no error.
const DATES_PER_PAGE = 15;
async function grInboxFiles(drive, rootId, page = 0) {
  const dates = (await childrenOf(drive, rootId))
    .filter(f => f.mimeType === FOLDER && /^\s*\d{1,2}[\s\/.-]+\d{1,2}[\s\/.-]+\d{4}\s+GR\s*$/i.test(f.name));
  const files = [];
  const take = (rows, path) => {
    rows.filter(f => f.mimeType !== FOLDER).forEach(f => files.push({ id: f.id, name: f.name, mimeType: f.mimeType, size: f.size, path }));
    return rows.filter(f => f.mimeType === FOLDER).map(f => ({ id: f.id, path: [...path, f.name] }));
  };
  const part = dates.slice(page * DATES_PER_PAGE, (page + 1) * DATES_PER_PAGE);
  const plants = (await pool(part, async d => take(await childrenOf(drive, d.id), [d.name]))).flat();
  await pool(plants, async p => take(await childrenOf(drive, p.id), p.path));
  return { files, folders: dates.length, pages: Math.ceil(dates.length / DATES_PER_PAGE) };
}
exports._test = { listAll, grInboxFiles };

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  let body;
  try { body = JSON.parse(event.body || "{}"); }
  catch { return { statusCode: 400, body: JSON.stringify({ error: "Invalid JSON" }) }; }

  try {
    const drive = getDriveClient();

    // LIST folder contents, or every file of the daily GR folders
    if (body.action === "list" || body.action === "grInbox") {
      const { folderId } = body;
      if (!/^[a-zA-Z0-9_-]{10,}$/.test(String(folderId || ""))) return { statusCode: 400, body: JSON.stringify({ error: "folderId required" }) };

      // Drive answers a listing of a folder this account cannot see with an EMPTY list (no error), which looks like
      // an empty folder. Look the folder up first so "not shared" is reported as such.
      let folderMeta;
      try {
        folderMeta = (await drive.files.get({ fileId: folderId, fields: "id,name,mimeType", supportsAllDrives: true })).data;
      } catch (e) {
        const who = (() => { try { return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON).client_email; } catch { return "the service account"; } })();
        return { statusCode: 200, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ error: `This folder is not shared with the app. In Google Drive, share it (Viewer) with ${who}.` }) };
      }
      if (folderMeta.mimeType === "application/vnd.google-apps.shortcut") {
        return { statusCode: 200, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ error: "This link is a shortcut, not a real folder. Open the original folder and copy its link." }) };
      }

      if (body.action === "grInbox") {
        return { statusCode: 200, headers: { "Content-Type": "application/json" },
          body: JSON.stringify(await grInboxFiles(drive, folderId, Math.max(0, parseInt(body.page, 10) || 0))) };
      }

      const items = (await listAll(drive, `'${folderId}' in parents and trashed=false`,
        "files(id,name,mimeType,size,modifiedTime)", "folder,name")).map(f => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        isFolder: f.mimeType === "application/vnd.google-apps.folder",
        size: f.size,
        modified: f.modifiedTime,
      }));

      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      };
    }

    // DOWNLOAD a file
    if (body.action === "download") {
      const { fileId, fileName, mimeType } = body;
      if (!fileId) return { statusCode: 400, body: JSON.stringify({ error: "fileId required" }) };

      const isGoogleDoc = mimeType && mimeType.startsWith("application/vnd.google-apps.");
      let buffer;
      let finalMime = mimeType || "application/octet-stream";

      if (isGoogleDoc) {
        const res = await drive.files.export(
          { fileId, mimeType: "application/pdf" },
          { responseType: "arraybuffer" }
        );
        buffer = Buffer.from(res.data);
        finalMime = "application/pdf";
      } else {
        const res = await drive.files.get(
          { fileId, alt: "media" },
          { responseType: "arraybuffer" }
        );
        buffer = Buffer.from(res.data);
      }

      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          base64: buffer.toString("base64"),
          mimeType: finalMime,
          filename: fileName || "drive-file",
        }),
      };
    }

    return { statusCode: 400, body: JSON.stringify({ error: "Unknown action: " + body.action }) };

  } catch (err) {
    console.error("proxy-drive error:", err.message);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message || "Drive API error" }),
    };
  }
};
