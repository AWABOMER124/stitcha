# Runtime log triage and session-expiry handling

## Invalid Server Action references

`The Server Reference ID did not match the expected format` with a one-character ID such as `x` or `y` means the request contains an invalid action reference. It is different from a correctly formatted action ID missing from the current deployment. Repeated malformed requests can be automated probes; without request attribution this is an inference, not proof of their source or of compromise.

The page proxy rejects malformed `POST` requests with a `next-action` header before tenant resolution. The response is HTTP 400 with `Cache-Control: no-store`. A structured `invalid_server_action_request` warning records only the status; no header value, cookie, payment link or request body is logged. Forty- and forty-two-character hexadecimal IDs continue to Next.js, which retains manifest lookup, origin checks and action authorization. GETs, native forms without this header and API/webhook routes keep their existing handling.

For a *valid* missing ID, compare the serving image, deployment ID and previous-release routing. Verify the embedded Server Actions key against the protected build key without displaying either. Do not replay a failed payment or order action automatically. Do not rotate keys as a response to a malformed ID.

## Page requests after session expiry

Layouts and child pages can render concurrently. A layout redirect does not prevent a child calling an authenticated service from throwing first. The affected admin overview and merchant sales pages use `withPageSession` at their initial authorization boundary: an `UnauthorizedError` redirects to `/login`. Permission failures and unexpected errors still propagate. API callers retain their existing 401 behavior; authorization is not weakened.

`JWTSessionError: no matching decryption secret` can mean an old/malformed cookie or inconsistent secrets across releases. Compare secret *equality* and presence internally across active and retained releases; never paste values into logs. The December 6 inspection found matching current runtime secrets and a single historical JWT error on a previous release, with none on the active release. That does not establish why the historical cookie failed. Preserve fail-closed authentication; do not invalidate every user's session or replace the secret without evidence.

`CredentialsSignin` means a sign-in attempt was rejected and is not by itself an application outage.

## PostgreSQL client concurrency

`Calling client.query() when the client is already executing a query` refers to overlapping operations on a single client. An interactive Prisma transaction uses a single database connection. Await its queries sequentially instead of using `Promise.all` on the transaction client. The changes cover quote creation, subscription plan switching, checkout retry selection and staff-limit validation. Their existing locks and transaction scope remain intact. Independent queries using the shared pool remain parallel.

Prisma also expands nested relation operations into concurrent adapter calls even when the outer application call is awaited. An isolated diagnostic confirmed overlapping reads of order items, status history, customers and other order relations. `TransactionSafePrismaPg` therefore orders transaction query, execute, commit, rollback and optional savepoint operations on a per-transaction queue. It preserves original errors, permits rollback after failure and leaves the shared pool and independent transactions parallel. This adapter uses the existing Prisma/pg versions, requires no schema change and does not suppress warnings.

The original warning was reproduced on the unmodified source using isolated database-backed checkout tests with `--trace-deprecation`. Compare the same integration cases after the change. Keep concurrent-submission, stock-deduction, payment idempotency, amount verification and manual-approval tests enabled.

## Process ownership and obsolete containers

Production web processes intentionally start without migrations or background billing. Reviewed migrations run separately; the private jobs container and `wasla-jobs.timer` own recurring work. A legacy web image that independently runs billing must not remain active alongside that scheduler.

Before retiring a container, verify both public domains use the current controller routes, confirm none of those routes target the legacy container/IP, preserve the managed Dokploy compose row, generated compose and environment overlay privately, and use a compare-and-swap update. Mark only the obsolete service with the `retired-legacy` profile, disable its router labels, retain `restart: no`, then stop that service. Verify both public health endpoints, the jobs timer and retained rollback containers. Do not use a project-wide compose shutdown or restore a database during this operation.

## References

- [Next.js Server Action deployment troubleshooting](https://nextjs.org/docs/messages/failed-to-find-server-action)
- [Auth.js JWTSessionError](https://authjs.dev/reference/core/errors#jwtsessionerror)
- [node-postgres client concurrency discussion](https://github.com/brianc/node-postgres/issues/3612)
- [cross-spawn Windows command escaping advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f): the mandatory release audit also required updating the locked transitive dependency from 7.1.0 to patched 7.1.2; no other lock entries changed.
