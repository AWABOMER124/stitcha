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

The next release is 1.1.0 (2), package shop.wassla.business. Use the existing upload certificate 88b05c993d2d3d338182f621c6ffc6fe40c239d845a78d1af65697b2628a9ce2. Never rerun the first-upload key bootstrap. Preserve the encrypted signing backup and verify package, version, certificate and final compiled manifest before uploading.

The internal build can now produce an explicitly unsigned owner-signing candidate. This step receives no signing secrets and asserts that the candidate has no signature block. Normal Play builds still require signing configuration. The candidate is not uploadable or a release: final signing takes place on the owner's host with the existing key, followed by JAR verification, certificate/package/version checks and comparison of all payload entries before and after signing. No new upload key is created or substituted, and no private key is transferred to the build runner.

## Typeface provenance

Alexandria is bundled from the Google Fonts repository with its SIL Open Font License in assets/fonts/OFL-Alexandria.txt. It is loaded from the app bundle rather than fetched at runtime.
