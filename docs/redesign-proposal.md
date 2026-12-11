# Redesign proposal (draft, waiting for direction pick)

Status: proposal only. Nothing in the live app, `main`, Firestore, Storage or
Vercel has been changed.

Mockups: https://claude.ai/artifact/T1U6FoStmC4QurRVMB23Er (private)

## 1. What I found reading the app

### Why invoices feel hard-coded
- A line can only be one of three hard types (`quantity`, `fixed`,
  `manual_price`), and the type decides which fields you may touch. A
  "custom item" is a separate code path with its own rules.
- The printed description comes from a template on the preset. It can't be
  typed for a saved item on one invoice, only for custom items.
- "Duplex" is a two-value switch (×2 or ×1). Per-side lines are a special
  `split` mode with fixed "Side A / Side B" slots, so a triplex, a fourplex or
  a line for one unit of a house-plus-ADU doesn't fit.
- Floor plans and the build screen are two different editors with different
  fields. Changing a plan row for one job needs "✎ Change", which copies it
  into a second list and greys out the original.
- There are two prices for the same item: the preset's own price
  (Settings › Manage Line Items) and a separate `prices/default` document
  (Settings › Default Prices), keyed by the item's name. Which one wins depends
  on where the line came from.
- Plans and invoices find their saved item by its display name, so renaming
  an item quietly disconnects it.
- Flooring words, units (SF/LF/job/hr), categories, the business name,
  address and email are hard-coded in App.js, the preview card and the PDF.

### Other problems seen in the code, beyond your list
- **Data-loss risk:** on startup, if the `builders` collection comes back
  empty, the app writes the original April seed data back into the database
  (`App.js` ~2793), including invoices with ids 1–12 marked active. The new
  app removes all seeding.
- **Your clients' names, emails, addresses and amounts are in the public
  repo** (the seed data at the top of App.js and in `JCRFlooringApp_Final.jsx`).
  The password is in both files and in the git history, so deleting it from
  the code doesn't hide it.
- Finance "Collected" for the year filters on the date invoiced, not the date
  paid. Home filters on the date paid, so the two screens disagree. The "By
  month" tab says "paid" but groups by invoice date.
- "Overdue" is fixed at 14 days.
- Marking paid moves the invoice to a different collection, so an invoice's
  history (sent, paid, resent, edited) isn't kept anywhere.
- Removing a worker deletes all of their payment records, which you need for
  1099s.
- Receipts are uploaded under a guessed invoice number before the number
  exists.
- The send function takes the "to" address, the PDF content and the receipt
  links from the browser, so anyone who finds the URL can send a JCR-branded
  PDF to any address from your Gmail.

## 2. Directions (see the mockups)

**Invoice builder**
- **A. One list (recommended).** The header holds the customer, job site,
  units and date. Below it is a list of lines and an add bar: type anything
  and it becomes a line, or pick a matching saved item or floor plan. Tap a
  line to edit any field, including the printed item and description, the
  units it applies to (every unit, one unit, or the whole job), and "save as
  a reusable item".
- **B. Edit on the invoice.** You edit the PDF itself, cell by cell. Very
  clear, but cramped on a phone.
- **C. Guided, one scroll.** Today's steps folded into one page with smart
  defaults. The smallest change, so it removes the least friction.

**Tracking**
- **1. Invoice inbox (recommended).** Drafts / Outstanding / Paid tabs,
  grouped by customer, with age flags and search. Select several and use
  **Record payment** once for one check. Your data shows builders paying 3–5
  invoices on the same day.
- **2. Customer ledger.** A statement page per customer: what they owe, what
  they've paid, how fast they pay, and activity over time.
- **3. Money in / out.** Finance and Workers merged: collected, paid out and
  owed per month. This is where bank transactions will land later.

My pick: A + 1, with 2 as the page you open from a customer and 3 replacing
Finance.

Taps for a standard duplex from a floor plan (address typing aside):
- Today: Invoice › builder › Use Floor Plan › plan › Add one-offs & review ›
  Generate › Send › confirm = **8**.
- Direction A: New › customer › plan › Preview & send › Send = **5**.
  Units are read from an address like "1409/11", and the date defaults to
  today.

## 3. Data model (new layout)

Everything lives under `companies/{companyId}/…`, and every document also
carries a `companyId` field.

| Collection | Holds | Replaces |
|---|---|---|
| `settings/profile` | business name, logo, address, email, phone, payment terms, invoice footer, unit and category lists | hard-coded text in App.js and the PDF |
| `customers` | name, bill-to, email(s), number prefix, color | `builders` |
| `counters/{customerId}` | `lastNumber`, only ever changed in a transaction | `builders.lastNum` |
| `items` | saved items: label, description template, unit, price, category, default "applies to" | `lineItemPresets` + `prices/default` |
| `templates` | floor plans: name, customerId, unit count, **full lines** (each with an optional `itemId`) | `floorPlans` (name-linked) |
| `invoices` | one doc per invoice whatever its status (`draft`/`sent`/`paid`/`void`), job site, units, ISO date, lines, totals in cents, receipts, `events` history | `invoices` + `paid` |
| `addresses` | saved job sites | `savedAddresses` |
| `people` | anyone you pay (workers, subs), archived rather than deleted | `workers` |
| `moneyOut` | payments to people | `payments` |
| `moneyIn` | payments received: amount, date, method, check number | (new; "mark paid" today) |
| `allocations` | links money in → invoices and money out → people/jobs | (new) |
| `transactions` | reserved for bank lines later; can be linked through `allocations` | (later) |
| `members/{uid}` | who may sign in and which company they belong to | the hard-coded password |

A **line** is `{label, description, descriptionIsAuto, qty, unit, unitPrice,
appliesTo: "each" | unitId | "job", itemId?, category?}`. Its amount is
`qty × unitPrice × (units it applies to)`, rounded to the cent. An invoice's
total is always the sum of its lines; nothing else can set it.

## 4. Known issues, designed out

| Issue | Fix |
|---|---|
| Two devices issue the same number | The number is assigned at send time in a Firestore transaction on `counters/{customer}`. Drafts have no number. |
| Email sent before the invoice is saved | Save first (status `sending`, number reserved). The server function loads the invoice from the database, sends it, then marks it `sent`. A failed send leaves a retryable invoice, never a lost one. |
| Leaving the screen clears the build | Drafts autosave to Firestore as you type and appear under Drafts on any device. |
| Amounts rounded to dollars, prices not | All money is stored as whole cents and every line rounds to the cent. Old invoices keep their stored amounts exactly. |
| Editing an amount doesn't change lines | There is no free "amount" field. Editing a sent invoice reopens it in the builder and records the change in its history. |
| Free-text date | A date picker, stored as `YYYY-MM-DD`. Old dates like `3/31/26` are converted during the copy. |
| Plans point at items by name | Plans store full lines plus an optional `itemId`. Renaming an item can't break anything. |

## 5. Security

- **Login:** Firebase Authentication (Google sign-in with your business Gmail
  recommended; email + password also works). Only accounts listed in
  `members` get in. The old password is deleted and should not be reused
  anywhere.
- **Database and Storage rules:** written in the repo
  (`firestore.rules`, `storage.rules`), tested with the Firebase emulator, and
  deployed only on switch day. Signed-in members can read and write only
  their own company's data. Everyone else is denied.
- **Server functions:** every request must carry a Firebase ID token that the
  function verifies (firebase-admin). `send-invoice` takes only invoice ids,
  loads them on the server, sends only to the email on that customer's
  record, and reads receipts from Storage itself. CORS is limited to the app's
  own domain.
- **Recommended:** make the GitHub repo private. Even with the code cleaned
  up, the history holds the old password and your clients' details.

## 6. Data copy (migration)

1. A one-time Node script (`scripts/migrate.js`, firebase-admin) **reads** the
   old top-level collections and **writes** the new `companies/jcr/…` layout.
   It never updates or deletes an old document, so the old data stays as the
   backup and the old app keeps working until switch day.
2. It can be run again safely: new ids are derived from old ids, so re-running
   it just before the switch picks up invoices created in the meantime.
3. Old invoices keep their printed lines and total exactly as stored, and the
   original document is kept inside each new invoice (`legacy`).
4. Counters start at the higher of the builder's `lastNum` and the highest
   number actually used for that prefix.
5. It prints a check report: for each customer, the number of invoices and
   the outstanding and paid totals, old vs new. These must match to the cent,
   or the script stops. It also lists invoices whose lines don't add up to
   their amount (left over from the "edit amount" bug) for you to review.
6. Tested first on a copy: a Firestore export loaded into the emulator, or a
   separate staging Firebase project, never the live database.

## 7. Build plan (after you pick)

1. A new branch from `main`. Split App.js into `src/features/*` (invoice
   builder, tracker, money, customers, settings), `src/lib/` (money, dates,
   numbering, line math) and `src/data/` (Firestore access). Each piece gets
   its own tests.
2. `src/invoiceMath.js` and its tests stay as they are. They become the
   reader for old invoices and floor plans during the copy, so old invoices
   keep totalling the same.
3. Security rules, auth, and server functions with tests (emulator).
4. Migration script plus a dry run on a copy, with the check report.
5. A Vercel preview deployment of the branch, pointed at the staging copy,
   for you to test. Nothing is merged to `main` until you approve.
