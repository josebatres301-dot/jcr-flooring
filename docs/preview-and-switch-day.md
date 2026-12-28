# Preview, then switch day

Nothing here touches the live app or the live data until step 4, and step 4
happens only after you've tried the preview and said yes.

## 1. Make the repo private, then reconnect Claude to GitHub
- GitHub → repo → Settings → Danger zone → Change visibility → Private.
- Reconnect Claude's GitHub access (claude.ai → Settings → Connectors →
  GitHub) so this branch can be pushed.
- The old app password is still in the repo's history. Once the new
  sign-in is live it unlocks nothing, but it's one more reason to go private.

## 2. A test Firebase project (a copy, not the real one)
1. Firebase console → Add project, e.g. `jcr-staging`.
2. Turn on: Firestore, Storage, Authentication → Sign-in method → Google.
3. Authentication → Settings → Authorized domains: add the Vercel preview domain.
4. Copy the real data into it: in the real project's Google Cloud console,
   Firestore → Import/Export → export to a bucket; import that export into
   `jcr-staging`. (Export only reads; the real data isn't changed.)
5. Deploy the new security rules to **staging only**:
   `npx firebase-tools@14 deploy --only firestore:rules,storage --project jcr-staging`
6. Run the one-time copy on staging (dry run first, it writes nothing):
   ```
   GOOGLE_APPLICATION_CREDENTIALS=staging-key.json node scripts/migrate.js \
     --company jcr --owner you@gmail.com --profile scripts/profile.json
   ```
   Read the report: every customer must say OK (counts and totals equal to
   the cent). Then add `--write --confirm-project jcr-staging`.
   Copy `scripts/profile.example.json` to `scripts/profile.json` and fill in
   the business name, address and phone first.

## 3. The Vercel preview
Vercel builds a preview for every pushed branch. On the project, add these
environment variables for **Preview only**:

| Variable | Value |
|---|---|
| `REACT_APP_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID` | from the staging project's web app settings |
| `FIREBASE_SERVICE_ACCOUNT` | staging service-account JSON (or base64 of it) |
| `FIREBASE_STORAGE_BUCKET` | e.g. `jcr-staging.appspot.com` |
| `GMAIL_*` | the same mail settings as now; or point the test customers' emails at your own inbox |

Set these for **this branch only** (Preview → the branch name). Preview and
Production share the existing variables, so don't edit those: they're live.

**Google sign-in:** browsers block the sign-in redirect unless Firebase's
sign-in page is on the app's own domain. `vercel.json` takes care of the
forwarding. Each domain the app runs on also needs:
1. `REACT_APP_FIREBASE_AUTH_DOMAIN` set to the app's domain (no `https://`),
   not the `firebaseapp.com` one.
2. `https://<app domain>/__/auth/handler` added to the Google OAuth web
   client's Authorized redirect URIs.
3. The domain added under Authentication → Settings → Authorized domains.

Tip: on staging, change each customer's email to your own address before
sending test invoices, so nothing reaches a builder.

## 4. Switch day (only after you approve)
1. Stop using the old app for a moment.
2. Deploy the rules to the real project (this is what locks the database).
3. Run the copy on the real project: dry run, read the report, then
   `--write --confirm-project <real id>`. The old collections are left as
   they are, as the backup.
4. Set up Google sign-in for the live domain (the three items under "Google
   sign-in" in step 3), then merge the branch to `main`; Vercel deploys it.
5. Sign in with Google and check: invoices, customers, floor plans, items,
   addresses and totals match; the next number for each customer is right.

If anything looks off, the old data is untouched: put the old build back on
`main` (one revert) and nothing is lost. Note: once the rules are deployed
the old app can't read the database, so a rollback also means restoring the
old rules (keep a copy of them before step 2).

## Trying it locally with fake data
```
npm run local:emulators   # terminal 1
npm run local:seed        # once: fake data, copied with the real copy script
npm run local:api         # terminal 2: the server functions, mail saved to dev-mail/
npm run local:app         # terminal 3: open http://localhost:3000, "Test sign-in"
```
Tests: `npm test` (math, logic, copy) and `npm run test:rules` (security
rules, server functions, copy script, on the emulators).
