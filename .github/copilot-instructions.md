# Tohfa Luxe: rebuild off Shopify, on Firebase

## How to work with me
- Reply in Hinglish, short and practical.
- One small task at a time. Show a short plan and wait for my OK before writing code.
- Never deploy, and never touch a real Firebase project. Use emulators (`demo-tohfa`).
- Never commit secrets or service account keys.
- Explain security code (rules, auth, checkout, payments) line by line. Flag risks.

## Project
Single-seller store (UAE, AED, English). Storefront + admin panel. Shopify stays live until launch.

## Stack
- Monorepo (npm workspaces): apps/storefront (Next.js, TS, Tailwind), apps/admin (React, Vite, TS, shadcn/ui), functions (Cloud Functions, TS), packages/shared (types)
- Firebase Auth, Firestore, Cloud Storage, Cloud Functions, Emulator Suite
- Node 24, Java 25

## Hard rules
- Money is stored as integer fils (AED 85 = 8500). Never use floats.
- Price, totals and stock are calculated only in Cloud Functions.
- Orders are created and updated only by Cloud Functions.
- Stock changes use Firestore transactions.
- Security rules deny by default.
- Public can read only products with status "active". Public queries must filter on status == "active".
- Collections and pages: public read, staff write.
- Customers read only their own orders.
- Roles are custom claims: claim `role` = admin | staff | customer. The client can never set it.
- Keep Shopify URLs: /collections/{handle}, /products/{handle}, /pages/{handle}, /blogs/..., /policies/...

## Data model
- products: title, handle, status (active/draft/archived), productType, tags, priceFils, compareAtFils, images, description, isPersonalizable, seo, createdAt, collectionHandles[]
- collections/{handle}: title, description, image, seo, kind (manual/smart/parent), children[], rules
- menus, pages, posts, redirects
- locations, inventory/{productId_locationId}
- orders (source: online/draft/pos, items with personalization, paymentStatus, fulfillmentStatus, timeline), draftOrders
- customers (marketing consent + timestamp), discounts, shippingRates, settings, emailTemplates, abandonedCarts, counters

## Current part: 1 (Setup)
Folder structure, shared types, rules + emulator tests, admin login with roles. Nothing else.
Payment gateway comes last.
