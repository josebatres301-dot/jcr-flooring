// Small helpers shared by the API functions.
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// The app calls these functions from its own domain, so browsers don't need
// CORS at all. Other origins are only allowed when listed in ALLOWED_ORIGINS.
function cors(req, res) {
  const origin = req.headers.origin;
  const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }
}

const readBody = req => (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {});

// Wraps a handler: CORS, POST only, JSON errors.
const route = fn => async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    await fn(req, res, readBody(req));
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("[api]", err);
    res.status(status).json({ error: status >= 500 && !err.status ? "Something went wrong on the server." : err.message });
  }
};

module.exports = { HttpError, route, readBody };
