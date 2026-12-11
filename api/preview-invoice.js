// POST /api/preview-invoice  { invoiceId, offset? }  → application/pdf
// Requires a signed-in member. Builds the PDF from the saved invoice.
const { route } = require("./_lib/http");
const { requireMember } = require("./_lib/auth");
const fb = require("./_lib/firebaseAdmin");
const { previewInvoice } = require("./_lib/invoices");

const makeHandler = (deps = {}) => route(async (req, res, body) => {
  const db = deps.db || fb.db();
  const member = await requireMember(req, { auth: deps.auth || fb.auth(), db });
  const pdf = await previewInvoice({ db, bucket: deps.bucket || fb.bucket(), companyId: member.companyId, invoiceId: body.invoiceId, offset: body.offset });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Length", pdf.length);
  res.setHeader("Cache-Control", "no-store");
  res.status(200).send(pdf);
});

module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
