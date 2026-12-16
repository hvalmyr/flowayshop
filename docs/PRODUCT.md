# Product
Фловей (public Cyrillic brand) unifies shop, school and decor. Audience: customers buying fresh flowers for home/gifts, hobby florists; staff publishing 30–50 products in batches. Goal: independent mobile-first shop with photographs central, low-friction guest checkout and efficient operations. No marketplace, microservices, AI descriptions or real payments in Foundation.
## Source audit — 2026-12-16
- https://kursfloristiki.ru/ : contemporary practical floristry, supportive language, Moscow studio, Cyrillic identity; retain cross-link, don't import course prices.
- https://nebuket.shop/ : packs, sets, interior bouquets, kenzan kits (flowers only or complete kit); clean forms, favourites, promo and checkout; contact fields name/email/phone, optional Telegram, address, date, comment, gift secateur opt-out, card, consent. Public promo НЕБУКЕТ10 banner wording differs in scope (packs vs everything); do not activate without confirmation.
- https://nebuket.shop/catalog : catalog shell accessible; dynamically loaded SKU list not captured; authoritative export required.
- https://nebuket.shop/delivery : minimum 4000 RUB net of discounts excluding delivery (checkout); within MKAD 1000 RUB, outside 1000 + manager-agreed supplement; daily handling 09–19 Moscow, delivery 10–23; after 13 next day; outside business hours not before noon; times individually negotiated; recipient absent means paid repeat trip; transport box with water; pickup Novinsky 18B after online payment. Free secateur default opt-in with opt-out on current site; new UI must preserve choice; card message supported.
- https://nebuket.shop/contacts : public contact page, footer ООО МЭДЖИК ГАРДЕН, +7 (925) 104-22-77, nebuket.shop@yandex.ru. Verify current legal seller, contacts and consent text before launch.
## Unconfirmed
Payment provider/receipt scheme, promo validity, delivery boundary/time slots/capacity, refund terms, product units/source identifiers, decor link, legal texts, actual product export and image rights. Initial categories and launch visibility are owner-approved in PRODUCT_SCOPE_1_0; actual source assortment remains unverified. All business settings versioned/editable; never charge an unapproved out-of-MKAD quote.

## Owner-approved launch scope
See [PRODUCT_SCOPE_1_0.md](PRODUCT_SCOPE_1_0.md) for the 2026-12-16 product decisions, which supersede earlier assumptions about inventory, customer passwords and P1 release scope. Source audit above is historical evidence, not current requirements.
