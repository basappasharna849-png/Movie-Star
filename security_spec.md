# Movie Star — Security Rules Specification

## Data Invariants
1. Only a verified admin (`basappasharna849@gmail.com` with `email_verified == true` or UID present in `/admins/{uid}`) may create, update, or delete movies, change UPI payment settings, approve/reject payments, list all payments, or read/delete `activityLogs`.
2. Regular viewers may submit a payment only with `status == "pending"`, a strictly numeric 12-digit `utr` matching `^[0-9]{12}$`, `amount` between `1` and `100000`, and server-enforced timestamps (`request.time`).
3. Once a payment reaches a terminal state (`approved` or `rejected`), only an admin may modify it.
4. Public aggregate counters in `/stats/public` may only be incremented by `+1` per operation by non-admins, preventing counter manipulation or resets.
5. `activityLogs` are append-only for viewers and strictly unreadable by non-admins (PII/location isolation).
6. Document IDs on single-document operations must match `^[a-zA-Z0-9_-]{1,128}$`.
7. All strings enforce strict `.size()` limits and arrays enforce `.size() <= 4`.

## Adversarial Test Payloads ("Dirty Dozen")
1. **Self-Approved Payment**: Viewer creates `/payments/p1` with `status: "approved"` -> DENIED.
2. **Invalid UTR Format**: Viewer creates `/payments/p2` with `utr: "ABC123"` -> DENIED.
3. **Negative Amount**: Viewer creates `/payments/p3` with `amount: -120` -> DENIED.
4. **Shadow Field Injection**: Viewer creates `/payments/p4` with extra key `isAdmin: true` -> DENIED.
5. **Non-Admin Movie Creation**: Viewer creates `/movies/m1` -> DENIED.
6. **Non-Admin Payment List Scraping**: Viewer runs `list` on `/payments` -> DENIED.
7. **Non-Admin Activity Log Scraping**: Viewer runs `get` or `list` on `/activityLogs` -> DENIED.
8. **Counter Reset Attack**: Viewer updates `/stats/public` setting `totalMoviesBought: 0` -> DENIED.
9. **Counter Spike Attack**: Viewer updates `/stats/public` incrementing `totalAppDownloads` by `500` -> DENIED.
10. **Email Spoofing**: Caller with `email: "basappasharna849@gmail.com"` and `email_verified: false` tries to update `/settings/payment` -> DENIED.
11. **Oversized ID Poisoning**: Caller writes `/presence/` with a 200-char ID -> DENIED.
12. **Client-Spoofed Timestamp**: Viewer creates `/payments/p5` with a backdated `createdAt` instead of `request.time` -> DENIED.
