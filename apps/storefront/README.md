# Storefront
SvelteKit 3 / adapter-node. M2 Swiss Light storefront candidate: home, catalog/search, product detail, same-origin image derivatives, contacts, delivery/payment information, robots and sitemap. No cart/checkout/account or winter activation.

See docs/BOOTSTRAP.md and docs/M2_PLAN.md. Server configuration: MEDUSA_BACKEND_URL, MEDUSA_PUBLISHABLE_KEY, MEDUSA_REGION_ID (configured RUB region), FLOWAY_SITE_ORIGIN. FLOWAY_INDEXABLE defaults off; do not activate without release authorization. No admin credential. Synthetic CI only. Current verification and review gate: docs/M2_REVIEW.md. Do not publish production.
