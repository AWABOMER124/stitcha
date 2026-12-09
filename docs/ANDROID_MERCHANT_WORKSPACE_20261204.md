# Merchant workspace refresh — 4 December 2026

Status (9 December 2026): backend deployed and verified in production; Android 1.1.0 (3) published to the existing Google Play internal track. Physical-device acceptance remains; this is not a public Play launch.

The Android app previously exposed a minimal overview, order list, negotiated sales and account page. This update adds a dashboard with a greeting, actual order metrics, recent orders and quick actions, a permission-aware drawer and order status filters. The interface bundles the open-source Alexandria font, persists Arabic/English and light/dark/system preferences locally, and retains the current session when appearance changes.

## Native functions

- Products: paginated search, create/edit name, description, price, compare-at price, SKU, category, visibility and featured status, multiple product image selection through the Android document picker and authenticated image upload. Existing plan limits apply.
- Categories: list, create and edit. The product form can open category creation when the store has none.
- Customers: merchant-wide authorized list, create and edit basic contact data and notes. Branch-restricted users cannot read the store-wide directory.
- Inventory: branch-scoped stock list and audited quantity adjustments; quantities cannot fall below reserved units. Adjustment requests use a stable request key and movement fingerprint: retries of the same request never apply the delta twice. Tracking and low-stock threshold changes also require inventory:update.
- Finance: authorized merchant-wide overview, transactions and settlements. Displayed estimates are explicitly distinguished from withdrawable balances. No transfer or payout actions are introduced.
- Storefront: opening status, delivery/pickup, minimum order, welcome text and primary/accent colors; profile name, description, phone and address. Existing theme content is preserved when colors change.
- Access: password recovery submits to the existing account recovery service and displays the same generic response regardless of account existence. Password reset completion follows the secure emailed website link.
- Existing negotiated-price offers, payment guards, carrier selection, shipment states and original carrier PDF printing remain in their existing native flows.

## Explicit website exceptions

Advanced shipping-company configuration, staff management, affiliate marketing and subscription changes remain marked website tools, with verified route paths and an explicit explanation before opening. They do not claim native parity. The app does not forward bearer credentials to the website or embed unrestricted web content. Full template editing, banking/KYC, domains, broad platform administration and other unported functions remain outside this native increment.

## Security and verification

New endpoints derive merchant/branch identity exclusively from the existing opaque business session and selected context. Body merchant IDs are not accepted. Foreign category/product/customer references are rejected, image bodies are bounded and normalized, and inventory mutations lock the matching row and create a movement record. Whole-store finance, customer and settings APIs reject branch-bound contexts. The empty custom-role behavior and platform/merchant separation remain enforced.

Tests cover workspace isolation, normal product creation/update, product capacity rules through the existing service, foreign IDs, reserved inventory and storefront preservation. Flutter tests cover preference persistence, direction/theme switching, generic recovery and native product submission, alongside existing sales and shipping tests. Final CI, browser visual checks, Android build/device checks and the next Play upload must be recorded before release.

The internal release is 1.1.0 (3), package shop.wassla.business. Build 2 was uploaded as an unpublished draft and removed from the release after review; it was not rolled out. The existing upload certificate is 88b05c993d2d3d338182f621c6ffc6fe40c239d845a78d1af65697b2628a9ce2. Never rerun the first-upload key bootstrap. Preserve the encrypted signing backup and verify package, version, certificate and final compiled manifest before uploading.

The internal build can now produce an explicitly unsigned owner-signing candidate. This step receives no signing secrets and asserts that the candidate has no signature block. Normal Play builds still require signing configuration. The candidate is not uploadable or a release: final signing takes place on the owner's host with the existing key, followed by JAR verification, certificate/package/version checks and comparison of all payload entries before and after signing. No new upload key is created or substituted, and no private key is transferred to the build runner.

## Typeface provenance

Alexandria is bundled from the Google Fonts repository with its SIL Open Font License in assets/fonts/OFL-Alexandria.txt. It is loaded from the app bundle rather than fetched at runtime.

## Verification update — 9 December 2026

Source 899d65e passed CI run 47423414826 (652 unit tests, 109 database integration tests, two optional provider skips) and Android run 47423414364 (19 business tests, analysis, native APK and release AAB compilation). Isolated mobile-sized visual acceptance covered Arabic/English, light/dark mode, persistent preferences, dashboard, navigation, inactive product creation, inventory adjustment, storefront saving and finance viewing. These checks used synthetic data only.

The 1.1.0 (2) candidate was signed on the owner host with the existing upload certificate. JAR signature verification, compiled manifest and native library audits passed; every application payload entry matched the unsigned CI candidate. Signed AAB SHA-256: 828bd77ded079645286780d0b4e843a6efef397e89257bd14dfa29748025b53c. Private signing material was not persisted unencrypted or sent to CI. The AAB has been uploaded to a Play internal release draft; rollout still waits for backend deployment.

Production fixes from ff42b43 were merged into the workspace branch without changing Android source. The combined CI passed Flutter but stopped at the production dependency audit: unzipper <=0.12.3 was affected by GHSA-2756-j7rr-9464. Pin its patched 0.12.4 release through an override, preserving ExcelJS, and verify an Arabic/numeric XLSX round trip in addition to the existing export tests. Full combined CI must pass before merging and deploying.

Physical-device gallery selection, carrier PDF printing and performance acceptance remain to be repeated on the installed update; browser and build checks do not substitute for those checks. This record does not claim public Play approval or completion of all advanced website functions.

Review found that clearing an existing optional comparison price or customer email omitted the field and silently preserved the old value. The editor now sends explicit null for a cleared value on update; update schemas accept null while omitted fields remain unchanged. Database regression coverage verifies both behaviors and widget coverage verifies both edit requests. Android build 3 supersedes the unpublished build 2 so that the reviewed fix is included in the signed artifact.

## Completed release verification — 9 December 2026

- PR #62 was merged as 5144516a71ddba6a96086b26696dc3995bcfe7fe. Its Git tree 675d4050d6f41bf012eb0ad4ca4eb89beaa155d7 exactly matches tested branch source e6028a9840f232c6ef6a8c8b4b0b96b6014b0305.
- CI 48301995188 passed all jobs: Flutter, 671 unit tests, 110 database integration tests, backup controls and production container/cutover validation. Two optional provider tests remained skipped. Android run 48301983619 passed analysis, widget tests, native APK and release AAB compilation.
- Protected main release #20, run 48304115746, passed after owner approval. Artifact 16287898035 matched SHA-256 bee445307c7ab5f5c213ab80e54bac4775c008f33e1fa659c01c22c8e09e0166; its recipient, source, OCI/config identity and existing Server Actions encryption key were verified on the owner host.
- Deployed image: sha256:56f4398ac68e9c8f7dbc1902238cf1f72b684c87da34b2dbc7aeda464c9134c9. Active slot is workspace, release git-5144516a71ddba6a96086b26696dc3995bcfe7fe. Exact prior runtime image/release ff42b43 is preserved for rollback. Managed configuration and a validated private database snapshot were retained before activation. The existing 71 migrations were verified; no production migration or schema change was applied.
- Immutable-image acceptance passed on INTERNAL synthetic databases: startup/migration guards, private worker authentication, restart side-effect checks, browser sessions surviving restart, protected APIs, merchant and platform pages, scoped orders and shipment state, all new workspace reads, category/product/customer edits, explicit optional-field clearing, stock retry idempotency, storefront/profile writes, forged identity rejection, refresh and logout. No production test data writes, real charges or real shipments were made.
- Post-deployment checks passed on wassla-sd.shop and wasslak.perfect-team.cloud. Public APIs remain authenticated, absent browser sessions redirect correctly, malformed Server Actions are rejected, private jobs and their timer are healthy. Observed framework reference, unauthorized rendering, concurrent PostgreSQL query and JWT decryption error counts were zero in the checked runtime logs.
- Signed Android 1.1.0 (3) AAB SHA-256: 66cca6f7e6018cb95607555c3e2ad2cc9f0484c6256721713a5a5d5ab68c8125. The original upload certificate, complete JAR signature, package, version, SDK 24/36, manifest privacy settings, native 16KB alignment and unchanged application payload were verified. No new signing key was created, no plaintext key was persisted, and no private key was sent to CI.
- Google Play accepted build 3 and shows it available to internal testers, with one version code in the release. Build 2 is excluded. Existing tester access was retained. Internal opt-in: https://play.google.com/apps/internaltest/4701725524974256805 . Google Play review and public release are not complete.

Remaining acceptance is on an installed physical phone: product gallery selection/upload, original carrier PDF printing and performance during daily use. Advanced website exceptions listed above remain unchanged. Automated and browser checks do not guarantee the absence of all device-specific issues.
