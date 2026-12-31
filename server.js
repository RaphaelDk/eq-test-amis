const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : path.join(__dirname, "data", "participants.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "";

// Official Baron-Cohen & Wheelwright (2004) scoring key
const FORWARD_IDS = new Set([1, 6, 19, 22, 25, 26, 35, 36, 37, 38, 41, 42, 43, 44, 52, 54, 55, 57, 58, 59, 60]);
const REVERSED_IDS = new Set([4, 8, 10, 11, 12, 14, 15, 18, 21, 27, 28, 29, 32, 34, 39, 46, 48, 49, 50]);
const SUBSCALES = {
  cognitive: [1, 19, 25, 26, 36, 41, 44, 52, 54, 55, 58],
  emotional: [6, 21, 22, 27, 29, 32, 42, 43, 48, 50, 59],
  social: [4, 8, 12, 14, 35, 57],
  other: [10, 11, 15, 18, 28, 34, 37, 38, 39, 46, 49, 60]
};

function scoreItem(itemId, val) {
  if (val !== 0 && val !== 1 && val !== 2 && val !== 3) return 0;
  if (FORWARD_IDS.has(itemId)) return val === 0 ? 2 : val === 1 ? 1 : 0;
  if (REVERSED_IDS.has(itemId)) return val === 3 ? 2 : val === 2 ? 1 : 0;
  return 0;
}

function computeScores(answers) {
  let total = 0;
  for (let i = 1; i <= 60; i++) {
    total += scoreItem(i, answers[i]);
  }
  const sub = {};
  for (const [k, ids] of Object.entries(SUBSCALES)) {
    sub[k] = ids.reduce((acc, id) => acc + scoreItem(id, answers[id]), 0);
  }
  const inversePct = Math.round(((80 - total) / 80) * 100);
  return { total, inversePct, sub };
}

function sanitizeAnswers(raw) {
  const clean = {};
  if (!raw || typeof raw !== "object") return clean;
  for (let i = 1; i <= 60; i++) {
    const v = raw[i] !== undefined ? raw[i] : raw[String(i)];
    if (v === 0 || v === 1 || v === 2 || v === 3 || v === "0" || v === "1" || v === "2" || v === "3") {
      clean[i] = Number(v);
    }
  }
  return clean;
}

function ensureDataFile() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]", "utf8");
}

function loadParticipants() {
  ensureDataFile();
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveParticipants(list) {
  ensureDataFile();
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), "utf8");
  fs.renameSync(tmp, DATA_FILE);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(body);
}

function readBody(req, limitBytes = 200_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", chunk => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function normalizeParticipant(input) {
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 32) : "";
  if (!name) throw new Error("Le prénom ou pseudo est requis.");
  const answers = sanitizeAnswers(input.answers);
  const scoredCount = [...FORWARD_IDS, ...REVERSED_IDS].filter(id => answers[id] !== undefined).length;
  if (scoredCount < 40) throw new Error("Toutes les 40 questions notées doivent être renseignées.");
  const scores = computeScores(answers);
  const id = typeof input.id === "string" && /^[a-zA-Z0-9_-]{3,40}$/.test(input.id)
    ? input.id
    : "p_" + crypto.randomBytes(6).toString("hex");
  return {
    id,
    name,
    group: ["f", "m", "ns"].includes(input.group) ? input.group : "ns",
    mode: input.mode === "40" ? "40" : "60",
    createdAt: typeof input.createdAt === "number" ? input.createdAt : Date.now(),
    answers,
    ...scores
  };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function isAuthorizedAdmin(req) {
  if (!ADMIN_TOKEN) return true;
  const auth = req.headers["x-admin-token"] || "";
  return auth === ADMIN_TOKEN;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = urlObj.pathname;

  // Health check
  if (pathname === "/api/health" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, mode: "shared-server", protectedDelete: Boolean(ADMIN_TOKEN) });
  }

  // List participants
  if (pathname === "/api/participants" && req.method === "GET") {
    return sendJson(res, 200, { participants: loadParticipants() });
  }

  // Submit a participant
  if (pathname === "/api/participants" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const p = normalizeParticipant(body);
      const list = loadParticipants();
      const idx = list.findIndex(x => x.id === p.id);
      if (idx >= 0) list[idx] = p;
      else list.push(p);
      saveParticipants(list);
      return sendJson(res, 201, { participant: p, count: list.length });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Bulk import participants
  if (pathname === "/api/participants/import" && req.method === "POST") {
    try {
      const body = await readBody(req, 500_000);
      const items = Array.isArray(body.participants) ? body.participants : [];
      const list = loadParticipants();
      let imported = 0;
      let errors = 0;
      for (const raw of items.slice(0, 100)) {
        try {
          const p = normalizeParticipant(raw);
          const idx = list.findIndex(x => x.id === p.id);
          if (idx >= 0) list[idx] = p;
          else list.push(p);
          imported++;
        } catch {
          errors++;
        }
      }
      if (imported > 0) saveParticipants(list);
      return sendJson(res, 200, { imported, errors, participants: list });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  // Delete a participant
  const delMatch = pathname.match(/^\/api\/participants\/([a-zA-Z0-9_-]{3,40})$/);
  if (delMatch && req.method === "DELETE") {
    if (!isAuthorizedAdmin(req)) {
      return sendJson(res, 403, { error: "Suppression réservée à l'administrateur." });
    }
    const id = delMatch[1];
    const list = loadParticipants();
    const next = list.filter(x => x.id !== id);
    if (next.length === list.length) return sendJson(res, 404, { error: "Participant introuvable." });
    saveParticipants(next);
    return sendJson(res, 200, { ok: true, count: next.length });
  }

  // Reset all participants
  if (pathname === "/api/participants" && req.method === "DELETE") {
    if (!isAuthorizedAdmin(req)) {
      return sendJson(res, 403, { error: "Réinitialisation réservée à l'administrateur." });
    }
    saveParticipants([]);
    return sendJson(res, 200, { ok: true, count: 0 });
  }

  // Static files
  if (req.method !== "GET" && req.method !== "HEAD") {
    return sendJson(res, 405, { error: "Méthode non autorisée." });
  }
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const resolved = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(resolved, (err, content) => {
    if (err) {
      // Fallback to index.html for unknown routes
      fs.readFile(path.join(PUBLIC_DIR, "index.html"), (err2, indexHtml) => {
        if (err2) {
          res.writeHead(404);
          return res.end("Not found");
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(indexHtml);
      });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(content);
  });
});

if (require.main === module) {
  ensureDataFile();
  server.listen(PORT, () => {
    console.log(`EQ Test server listening on http://0.0.0.0:${PORT}`);
  });
}

module.exports = { server, computeScores, normalizeParticipant };
