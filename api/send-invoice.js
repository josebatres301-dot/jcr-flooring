// POST /api/send-invoice  { invoiceIds: [...], message?, resend? }
// Requires a signed-in member. Sends only to the email on the customer's record.
const { route } = require("./_lib/http");
const { requireMember } = require("./_lib/auth");
const fb = require("./_lib/firebaseAdmin");
const { sendInvoices } = require("./_lib/invoices");
const { gmailMailer } = require("./_lib/mailer");

const makeHandler = (deps = {}) => route(async (req, res, body) => {
  const db = deps.db || fb.db();
  const member = await requireMember(req, { auth: deps.auth || fb.auth(), db });
  const result = await sendInvoices({
    db, bucket: deps.bucket || fb.bucket(), mailer: deps.mailer || (await gmailMailer()),
    companyId: member.companyId, invoiceIds: body.invoiceIds, message: body.message, resend: !!body.resend, by: member.email,
  });
  res.status(200).json({ ok: true, ...result });
});

module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
