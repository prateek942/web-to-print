# Precision Web-to-Print Manufacturing Platform

Full-stack Web-to-Print manufacturing, preflight design studio, proof approval gate, and automated press output engine built with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, and **Supabase (Auth + Postgres + RLS)**.

---

## 1. Platform Overview & 6 Manufacturing Divisions

The platform unifies custom e-commerce configuration, parametric pricing, in-browser CAD/artwork layout, digital proof versioning, and server-side press asset generation across **6 specialized manufacturing divisions**:

| Division Key         | Code           | Seeded Product Slug             | Base Unit Price | Dimension Bounds (mm) | Bleed / DPI | Key Technical Capabilities                                                                 |
| -------------------- | -------------- | ------------------------------- | --------------- | --------------------- | ----------- | ------------------------------------------------------------------------------------------ |
| `labels_stickers`    | `DIV-01 // LBL`| `die-cut-vinyl-stickers`        | `ZAR 1.2500`    | `20–300 × 20–300`     | `3.0mm / 300` | Contour die-cut outdoor vinyls (Gloss, Matte, Holographic, Clear Poly) with 2.5mm safe margin |
| `race_event_numbers` | `DIV-02 // BIB`| `tyvek-marathon-race-bib`       | `ZAR 0.9500`    | `150–240 × 120–200`   | `3.0mm / 300` | Waterproof DuPont Tyvek bibs (55gsm / 75gsm) with 4 corner eyelets & CSV runner numbering   |
| `mtb_boards`         | `DIV-03 // MTB`| `enduro-mtb-number-board`       | `ZAR 4.5000`    | `160–220 × 140–200`   | `3.0mm / 300` | High-flex 500–800µm polypropylene handlebar plates with 4 reinforced cable-tie slots       |
| `stamps`             | `DIV-04 // STP`| `self-inking-rubber-stamp`      | `ZAR 24.0000`   | `15–75 × 15–45`       | `0.0mm / 600` | 600 DPI laser-engraved natural rubber dies in self-inking housings (0.25mm min stroke)     |
| `trophies`           | `DIV-05 // TRP`| `laser-engraved-acrylic-trophy` | `ZAR 38.5000`   | `80–250 × 120–350`    | `2.0mm / 300` | Freestanding 10–12mm optical cast acrylic awards combining rotary laser engraving & UV ink |
| `laser_cut`          | `DIV-06 // LSR`| `custom-laser-cut-acrylic-sign` | `ZAR 19.7500`   | `50–600 × 50–600`     | `2.0mm / 300` | Precision CO2 laser-cut cast acrylic & Baltic birch signage with 0.15mm kerf compensation  |

---

## 2. System Architecture & Folder Structure

```text
.
├── .env.example                                  # Template environment variables (zero secrets committed)
├── supabase/
│   ├── migrations/001_init.sql                   # Full DDL: enums, 6 tables, FKs, indexes, triggers & RLS policies
│   └── seed.sql                                  # Idempotent seed: 6 division products, customer & admin users, sample order
└── src/
    ├── app/
    │   ├── page.tsx                              # Boutique-industrial Storefront, 6 Division Tiles, Live Configurator & Gallery
    │   ├── login/page.tsx                        # Supabase email/password sign-in + reviewer demo-account buttons
    │   ├── auth/signout/route.ts                 # POST sign-out: clears session cookies, redirects to /login
    │   ├── design/page.tsx                       # In-Browser Web-to-Print Designer Studio & Proof Gate UI
    │   ├── orders/[id]/design/page.tsx           # Order-linked Designer Studio & Proof Approval Workspace
    │   ├── dashboard/page.tsx                    # Customer Portal (orders, invoices, proofs, designs, one-click reorder)
    │   ├── admin/page.tsx                        # Admin Production Console (queue filters, stage controls, division analytics)
    │   ├── loading.tsx & error.tsx               # App Router telemetry loading & runtime fault boundaries
    │   └── api/
    │       ├── products/route.ts                 # Public product catalog endpoint (filterable by division)
    │       ├── designs/route.ts                  # Server-clamped design persistence & proof snapshot staging
    │       ├── orders/route.ts                   # GET customer orders | POST server-authoritative order checkout
    │       ├── orders/[id]/proofs/route.ts       # GET/POST order proof versions & production lock status
    │       ├── orders/[id]/production/route.ts   # Strict 403-gated production output retrieval
    │       ├── orders/[id]/generate-outputs/route.ts # Server-side PDF, PNG & CSV variable-data merge generator
    │       ├── orders/[id]/reorder/route.ts      # One-click reorder endpoint with server-recomputed pricing
    │       ├── proofs/[id]/approve/route.ts      # Approve proof (unlocks outputs) or Request Changes (stages vN+1 & locks)
    │       ├── admin/orders/route.ts             # Admin-only multi-axis job queue & division revenue analytics API
    │       └── admin/orders/[id]/status/route.ts # Admin-only pipeline stage progression endpoint
    ├── components/
    │   ├── storefront/StorefrontWorkspace.tsx
    │   ├── designer/PrintDesignerStudio.tsx
    │   ├── dashboard/CustomerDashboardWorkspace.tsx
    │   └── admin/AdminProductionConsole.tsx
    ├── lib/
    │   ├── catalog/divisions.ts                  # Division metadata, machine specs & deterministic seeded product catalog
    │   ├── pricing/                              # Shared deterministic pricing calculator & unit tests
    │   ├── print-engine/                         # Printable-zone clamping, PDF/PNG binary builders & CSV merge engine
    │   ├── proofs/service.ts                     # Proof versioning & strict approval gate state machine
    │   ├── orders/service.ts                     # One-click reorder, customer tenant scoping & admin analytics engine
    │   ├── notifications.ts                      # Resend/Webhook dispatcher with deterministic in-app ledger fallback
    │   └── supabase/                             # Browser, Server, Service-Role clients + getSessionUser & requireRole
    ├── types/                                    # Strict database & domain TypeScript definitions
    └── middleware.ts                             # Edge session refresh & route-level RBAC protection
```

---

## 3. Database Schema, RLS Boundaries & Core Invariants

### 3.1 Database Tables (`supabase/migrations/001_init.sql`)

1. **`profiles`**: Linked 1:1 to `auth.users(id)` (`email`, `full_name`, `role: 'customer' | 'admin'`). Includes a `SECURITY DEFINER` trigger (`enforce_profile_role_immutability`) preventing non-admins from escalating their own role.
2. **`products`**: Configurable catalog across the 6 `product_division` enum values (`base_unit_price`, `min/max_width_mm`, `min/max_height_mm`, `bleed_mm`, `dpi`, `materials` JSONB, `orientations` JSONB, `volume_discounts` JSONB, `tax_rate_bps`, `printable_zone` JSONB).
3. **`designs`**: Saved customer artwork & canvas JSON (`user_id`, `product_id`, `title`, `config` JSONB, `canvas_json` JSONB, `uploaded_artwork_url`).
4. **`orders`**: Customer quotes and orders (`order_number`, `user_id`, `product_id`, `design_id`, `status` in `'QUOTE' | 'ORDER' | 'ARTWORK' | 'PROOF' | 'PRODUCTION' | 'COMPLETED'`, `config` JSONB, `pricing_breakdown` JSONB, `xero_payload` JSONB, `payment_status`).
5. **`proof_versions`**: Versioned proof workflow per order (`order_id`, `version_number`, `preview_url`, `status` in `'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED'`, `change_notes`, `approved_by`, `approved_at`).
6. **`production_outputs`**: Gated print-ready deliverables (`order_id`, `output_dir_name`, `pdf_path`, `png_path`, `csv_zip_or_files` JSONB, `is_unlocked`, `generated_at`).

### 3.2 Core Engineering Invariants

- **Server-Authoritative Pricing (`src/lib/pricing/calculator.ts` & `POST /api/orders`)**:
  The live storefront configurator and server checkout share the exact same deterministic pricing formula (`calculatePricing`), scaling area relative to a `100×100mm` (`10,000 mm²`) reference area, applying the substrate `price_multiplier`, resolving volume discount tiers (`1–49: 0%`, `50–99: 10%`, `100–249: 18%`, `250+: 25%`), and computing VAT via `tax_rate_bps` (`1500 bps = 15%`). `POST /api/orders` reloads the authoritative product row from Supabase and **ignores** any client-supplied price, discount, or total fields.
- **Strict Printable-Zone Clamping (`src/lib/print-engine/index.ts`)**:
  Everyproduct defines `bleed_mm` and `printable_zone.safe_margin_mm`. The printable safe zone is inset by `bleed_mm + safe_margin_mm` on all sides. Both the interactive SVG canvas and `POST /api/designs` invoke `clampElementToPrintableZone` (accounting for element dimensions and rotation AABB) so no text or uploaded artwork (`PDF`, `SVG`, `AI`, `PNG` up to `25 MB`) can ever cross outside the printable zone.
- **Strict Proof Approval Gate (`src/lib/proofs/service.ts`)**:
  `production_outputs.is_unlocked` defaults to `false`. It flips to `true` **only** when a proof version is explicitly approved (`POST /api/proofs/[id]/approve` with `action: 'APPROVE'`). If a customer requests changes (`action: 'REQUEST_CHANGES'`), the current proof is marked `'CHANGES_REQUESTED'`, the next proof version (`v2`, `v3`...) is automatically staged as `'PENDING'`, and `production_outputs.is_unlocked` is forced back to `false`. Any attempt to read (`GET /api/orders/[id]/production`), generate (`POST /api/orders/[id]/generate-outputs`), or advance an order to `PRODUCTION`/`COMPLETED` while locked returns `403 PRODUCTION_LOCKED`.
- **Standardized Output Directory Naming (`src/lib/print-engine/generator.ts`)**:
  All production manifests and generated assets use the exact convention:
  `${order.order_number}_${product.division}_${YYYY-MM-DD}_Output` (e.g., `ORD-1042_race_event_numbers_2026-11-28_Output`).
- **Server-Side PDF, PNG & CSV Variable-Data Merge (`parseAndMergeCsv`)**:
  Generates standards-compliant `%PDF-1.4` and `\x89PNG` (with `pHYs` DPI chunk) buffers in pure Node.js without external binary dependencies. Variable CSV batch jobs validate headers/rows and apply per-placeholder text-fitting rules: horizontal tracking condensation (`trackingEm`), shrink-to-fit scaling when text width exceeds `maxWidthMm`, and strict `[minFontSize, maxFontSize]` clamping.

---

## 4. Assumptions & Ambiguity Log

| # | Area / PRD Ambiguity | Engineering Decision Implemented | Rationale |
| - | -------------------- | -------------------------------- | --------- |
| 1 | **Reference Area & Area Scaling Formula** | Standardized on `100mm × 100mm = 10,000 mm²` as the reference unit (`areaMultiplier = max(0.15, (widthMm * heightMm) / 10000)`). | Provides linear, predictable price scaling across small stamps (`50×30mm`) and large laser-cut signage (`600×600mm`) while preventing sub-cent rounding collapse on micro-labels via the `0.15×` floor. |
| 2 | **Volume Discount Schedule** | Standardized default tiers at `1–49: 0%`, `50–99: 10%`, `100–249: 18%`, and `250+: 25%` (stored in `products.volume_discounts` JSONB so admins can customize per product if needed). | Aligns directly with the Milestone 2 specification while remaining database-driven via JSONB. |
| 3 | **Tax Rate Representation (`tax_rate_bps`)** | Stored in basis points (`1500 bps = 15.00%` VAT) with currency defaulting to `ZAR`. | Basis points eliminate floating-point drift in tax rate configuration; `15%` matches standard South African VAT commonly paired with Xero `ACCREC` `OUTPUT` tax payloads. |
| 4 | **Payment Processing & Non-Subscription Checkout** | Checkout is strictly single-order (no recurring billing) and records `payment_status: 'PAID_TEST'` alongside a complete Xero `ACCREC` invoice payload (`xero_payload`). | Allows end-to-end verification of checkout, Xero accounting payload generation, tax invoice receipts, and proof initialization in sandbox/review environments without requiring live credit-card gateway secrets. |
| 5 | **Proof Revision State Transition (`CHANGES_REQUESTED`)** | When a customer requests changes on Proof `vN`, `vN` is marked `CHANGES_REQUESTED`, any prior approval is revoked, `vN+1` is immediately staged as `PENDING`, and `production_outputs.is_unlocked` is forced to `false`. | Guarantees the strict approval gate invariant holds even if a customer or admin requests last-minute changes after an earlier proof approval. |
| 6 | **Serverless PDF & PNG Generation without Native Binaries** | Built deterministic pure-TypeScript/Node `%PDF-1.4` and `zlib`-compressed `\x89PNG` encoders (`src/lib/print-engine/generator.ts`). | Native binaries like Cairo, Ghostscript, or headless Chromium frequently fail or exceed bundle limits on Vercel serverless functions; pure Node buffers guarantee 100% reliability in both Vercel and CI tests. |
| 7 | **CSV Variable-Data Text-Fitting Model** | Implemented a deterministic physical glyph-width estimator (`charCount * fontSizePt * (25.4/72) * (0.56 + trackingEm)`) that first condenses tracking down to `minTrackingEm` (`-0.06em`) and then scales font size down within `[minFontSize, maxFontSize]`. | Enables fast, deterministic server-side text fitting for variable runner names, bib numbers, and award titles without requiring OS font metrics binaries. |
| 8 | **Notifications Delivery Fallback** | `dispatchNotification` sends via Resend (`RESEND_API_KEY`) or webhook (`NOTIFICATION_WEBHOOK_URL`) when configured, and always writes to a deterministic in-app notification ledger (`in_app_fallback`). | Ensures reviewers can inspect triggered notifications live in the Customer Dashboard and verify them in automated tests without needing third-party email API keys. |
| 9 | **Authentication Method & Demo Access** | Email/password via Supabase Auth (`Sign in` and `Sign up` tabs on `/login`, no OAuth/magic links). New sign-ups default to the `customer` role via the `on_auth_user_created` database trigger; the `admin` role can only be granted in the database. `/login` also exposes one-click seeded demo accounts for reviewers. | Allows new customers to register directly while keeping the review flow fast with zero third-party OAuth app setup. The role-immutability trigger prevents self-promotion to admin. |

---

## 5. Step-by-Step Setup Instructions

### 5.1 Local Development & Supabase Setup

1. **Install Dependencies**:
   ```bash
   pnpm install
   ```
2. **Configure Environment Variables**:
   Copy `.env.example` to `.env.local` and populate your Supabase project credentials:
   ```bash
   cp .env.example .env.local
   ```
   Required variables in `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `APP_URL` (e.g., `http://localhost:3000`)
3. **Run Database Migration & Idempotent Seed**:
   - **Using Supabase CLI (Local Stack)**:
     ```bash
     supabase start
     supabase db reset
     ```
   - **Using a Fresh Hosted Supabase Project**:
     Open the **SQL Editor** in your Supabase Dashboard (or use `psql "$DATABASE_URL"`), run [`supabase/migrations/001_init.sql`](file:///d:/projects/web-to-print/supabase/migrations/001_init.sql) first, and then run [`supabase/seed.sql`](file:///d:/projects/web-to-print/supabase/seed.sql). Both scripts are idempotent and can be re-executed safely.
4. **Start the Development Server**:
   ```bash
   pnpm dev
   ```

### 5.2 Seeded Test Credentials & Sign-in / Sign-out

`supabase/seed.sql` provisions two deterministic accounts in `auth.users`, `auth.identities`, and `public.profiles`. Re-running the seed resets their passwords to the values below.

| Role       | Email                       | Password          | Deterministic UUID                     | Access Scope                                                      |
| ---------- | --------------------------- | ----------------- | -------------------------------------- | ----------------------------------------------------------------- |
| **Customer** | `customer@webtoprint.local` | `CustomerPass123!`| `00000000-0000-0000-0000-000000000002` | Storefront, Designer Studio, `/dashboard` (own rows only via RLS) |
| **Admin**    | `admin@webtoprint.local`    | `AdminPass123!`   | `00000000-0000-0000-0000-000000000001` | Elevated access to `/admin`, all orders, proofs and press outputs |

**Auth flow**
- **Sign in**: `/login` (email + password via Supabase Auth). It includes one-click **Customer demo** / **Admin demo** buttons for reviewers. After sign-in, admins land on `/admin` and customers on `/dashboard`, unless a safe `?next=` path was requested.
- **Protected pages**: visiting `/dashboard` or `/admin` without a session redirects to `/login?reason=auth_required&next=<page>`. Old `/?auth=required` links also redirect to `/login`.
- **Role guard**: a signed-in customer who opens `/admin` is redirected to `/dashboard?error=forbidden`. `/api/admin/*` returns `403`.
- **Sign out**: the **Sign out** button in the global top bar POSTs to `/auth/signout`, which clears the session cookies and redirects to `/login?reason=signed_out`.
- **Open-redirect protection**: `?next=` only accepts same-origin relative paths (`src/lib/auth/redirect.ts`, unit-tested).

### 5.3 Fresh Supabase Project (new account, not a personal/existing project)

1. Create a new account or organization at https://supabase.com, then create a **new project**. Choose a region and set a database password.
2. **SQL Editor** → run `supabase/migrations/001_init.sql`, then `supabase/seed.sql`. Both are idempotent.
3. **Authentication → URL Configuration**: set **Site URL** to your Vercel URL, and add `http://localhost:3000/**` and `https://<your-app>.vercel.app/**` to **Redirect URLs**.
4. **Project Settings → API**: copy the Project URL, the `anon`/publishable key, and the `service_role`/secret key.
5. Verify: **Authentication → Users** lists both seeded accounts, and **Table Editor → products** has 6 rows (one per division).

### 5.4 Fresh Vercel Deployment (new account)

1. Push the repo to a **new GitHub repository**. Confirm `.env.local` is **not** included (`git status` must not list it).
2. Sign up at https://vercel.com with a new account, then click **Add New → Project** and import the repo. The framework is auto-detected as Next.js.
3. In **Settings → Environment Variables** (Production + Preview), add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only secret; never prefix it with `NEXT_PUBLIC_`)
   - `APP_URL` (e.g. `https://your-app.vercel.app`)
   - *(Optional)* `RESEND_API_KEY`, `NOTIFICATION_FROM_EMAIL`, `NOTIFICATION_WEBHOOK_URL`
4. Deploy. Vercel runs `next build`. Then go back to Supabase step 3 and add the final Vercel domain.

---

## 6. Verification & Automated Test Suite

Run type-checking, the 38-test Vitest unit/integration suite, and the production build:

```bash
# 1. Strict TypeScript check
pnpm typecheck

# 2. Unit & integration test suite (Auth/RBAC, Pricing, Clamping, Proof Gate, PDF/PNG/CSV Generator, Reorder & Admin Analytics)
pnpm test

# 3. Next.js production build
pnpm build
```
