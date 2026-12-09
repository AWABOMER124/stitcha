# Merchant workspace refresh — 4 December 2026

Status: implementation and verification in progress. No production deployment or replacement Play release has been made by this change yet.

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

The next release is 1.1.0 (3), package shop.wassla.business. Build 2 was uploaded as an unpublished draft and is superseded after review; it must not be rolled out. Use the existing upload certificate 88b05c993d2d3d338182f621c6ffc6fe40c239d845a78d1af65697b2628a9ce2. Never rerun the first-upload key bootstrap. Preserve the encrypted signing backup and verify package, version, certificate and final compiled manifest before uploading.

The internal build can now produce an explicitly unsigned owner-signing candidate. This step receives no signing secrets and asserts that the candidate has no signature block. Normal Play builds still require signing configuration. The candidate is not uploadable or a release: final signing takes place on the owner's host with the existing key, followed by JAR verification, certificate/package/version checks and comparison of all payload entries before and after signing. No new upload key is created or substituted, and no private key is transferred to the build runner.

## Typeface provenance

Alexandria is bundled from the Google Fonts repository with its SIL Open Font License in assets/fonts/OFL-Alexandria.txt. It is loaded from the app bundle rather than fetched at runtime.

## Verification update — 9 December 2026

Source 899d65e passed CI run 47423414826 (652 unit tests, 109 database integration tests, two optional provider skips) and Android run 47423414364 (19 business tests, analysis, native APK and release AAB compilation). Isolated mobile-sized visual acceptance covered Arabic/English, light/dark mode, persistent preferences, dashboard, navigation, inactive product creation, inventory adjustment, storefront saving and finance viewing. These checks used synthetic data only.

The 1.1.0 (2) candidate was signed on the owner host with the existing upload certificate. JAR signature verification, compiled manifest and native library audits passed; every application payload entry matched the unsigned CI candidate. Signed AAB SHA-256: 828bd77ded079645286780d0b4e843a6efef397e89257bd14dfa29748025b53c. Private signing material was not persisted unencrypted or sent to CI. The AAB has been uploaded to a Play internal release draft; rollout still waits for backend deployment.

Production fixes from ff42b43 were merged into the workspace branch without changing Android source. The combined CI passed Flutter but stopped at the production dependency audit: unzipper <=0.12.3 was affected by GHSA-2756-j7rr-9464. Pin its patched 0.12.4 release through an override, preserving ExcelJS, and verify an Arabic/numeric XLSX round trip in addition to the existing export tests. Full combined CI must pass before merging and deploying.

Physical-device gallery selection, carrier PDF printing and performance acceptance remain to be repeated on the installed update; browser and build checks do not substitute for those checks. This record does not claim public Play approval or completion of all advanced website functions.

Review found that clearing an existing optional comparison price or customer email omitted the field and silently preserved the old value. The editor now sends explicit null for a cleared value on update; update schemas accept null while omitted fields remain unchanged. Database regression coverage verifies both behaviors and widget coverage verifies both edit requests. Android build 3 supersedes the unpublished build 2 so that the reviewed fix is included in the signed artifact.
