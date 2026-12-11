const { HttpError } = require("./http");

// Checks the caller's Firebase login and returns the company they belong to.
async function requireMember(req, { auth, db }) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in again.");
  let decoded;
  try {
    decoded = await auth.verifyIdToken(token);
  } catch {
    throw new HttpError(401, "Please sign in again.");
  }
  if (!decoded.email || !decoded.email_verified) throw new HttpError(403, "This account's email isn't verified.");
  const email = decoded.email.toLowerCase();
  const m = await db.doc(`memberships/${email}`).get();
  if (!m.exists || !m.data().companyId) throw new HttpError(403, "This account doesn't have access.");
  return { email, uid: decoded.uid, companyId: m.data().companyId };
}

module.exports = { requireMember };
