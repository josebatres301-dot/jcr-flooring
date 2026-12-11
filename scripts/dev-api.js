// Local only: serves the /api functions on http://localhost:3001 against the
// emulators, with a fake mailer that saves each email to dev-mail/ instead of
// sending it. The React dev server forwards /api here (src/setupProxy.js).
const http = require("http");
const fs = require("fs");
const path = require("path");

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator only: set FIRESTORE_EMULATOR_HOST.");
process.env.GCLOUD_PROJECT ||= "demo-jcr";
process.env.FIREBASE_STORAGE_BUCKET ||= "demo-jcr.appspot.com";

const outDir = process.env.DEV_MAIL_DIR || path.join(__dirname, "..", "dev-mail");
fs.mkdirSync(outDir, { recursive: true });
const mailer = {
  async send(m) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const dir = path.join(outDir, `${stamp} ${m.subject}`.replace(/[\\/]/g, "-"));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "email.txt"), `From: ${m.fromName}\nTo: ${m.to}\nSubject: ${m.subject}\n\n${m.text}\n`);
    for (const a of m.attachments || []) fs.writeFileSync(path.join(dir, a.filename.replace(/[\\/]/g, "-")), a.content);
    console.log(`[dev-mail] "${m.subject}" to ${m.to} → ${dir}`);
  },
};

const routes = {
  "/api/send-invoice": require("../api/send-invoice").makeHandler({ mailer }),
  "/api/preview-invoice": require("../api/preview-invoice").makeHandler(),
};

http.createServer((req, res) => {
  const handler = routes[req.url.split("?")[0]];
  if (!handler) { res.writeHead(404); return res.end("not found"); }
  let raw = "";
  req.on("data", c => (raw += c));
  req.on("end", () => {
    req.body = raw;
    res.status = c => { res.statusCode = c; return res; };
    res.json = b => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(b)); };
    res.send = b => res.end(b);
    handler(req, res);
  });
}).listen(3001, () => console.log("dev api on http://localhost:3001"));
