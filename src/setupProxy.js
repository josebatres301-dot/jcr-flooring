// Development only (npm start): forward /api to the local function server
// (scripts/dev-api.js). Not part of the production build.
const { createProxyMiddleware } = require("http-proxy-middleware");

module.exports = app => {
  app.use("/api", createProxyMiddleware({ target: "http://localhost:3001", changeOrigin: true, pathRewrite: p => (p.startsWith("/api") ? p : `/api${p}`) }));
};
