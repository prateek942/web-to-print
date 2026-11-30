-- =============================================================================
-- supabase/seed.sql
-- Idempotent seed script for Web-to-Print platform
--
-- Seeds:
--   1. Users & Profiles:
--      - Admin User:    admin@webtoprint.local    (password: AdminPass123!)
--      - Customer User: customer@webtoprint.local (password: CustomerPass123!)
--   2. Products (1 product per division = 6 products total):
--      - labels_stickers:     die-cut-vinyl-stickers
--      - race_event_numbers:  tyvek-marathon-race-bib
--      - mtb_boards:          enduro-mtb-number-board
--      - stamps:              self-inking-rubber-stamp
--      - trophies:            laser-engraved-acrylic-trophy
--      - laser_cut:           custom-laser-cut-acrylic-sign
--   3. Sample Design, Order, Proof Version, and Production Output
--
-- How to run:
--   - Local Supabase CLI: `supabase db reset` (automatically runs migrations + seed.sql)
--   - Or manually via psql: `psql "$DATABASE_URL" -f supabase/seed.sql`
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. SEED AUTH USERS & PROFILES (IDEMPOTENT)
-- =============================================================================
-- Fixed deterministic UUIDs for seeded users
-- Admin UUID:    00000000-0000-0000-0000-000000000001
-- Customer UUID: 00000000-0000-0000-0000-000000000002

INSERT INTO auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    email_change,
    email_change_token_new,
    recovery_token
)
VALUES
    (
        '00000000-0000-0000-0000-000000000000',
        '00000000-0000-0000-0000-000000000001',
        'authenticated',
        'authenticated',
        'admin@webtoprint.local',
        crypt('AdminPass123!', gen_salt('bf')),
        NOW(),
        '{"provider": "email", "providers": ["email"]}'::jsonb,
        '{"full_name": "Platform Admin", "role": "admin"}'::jsonb,
        NOW(),
        NOW(),
        '',
        '',
        '',
        ''
    ),
    (
        '00000000-0000-0000-0000-000000000000',
        '00000000-0000-0000-0000-000000000002',
        'authenticated',
        'authenticated',
        'customer@webtoprint.local',
        crypt('CustomerPass123!', gen_salt('bf')),
        NOW(),
        '{"provider": "email", "providers": ["email"]}'::jsonb,
        '{"full_name": "Alex Mercer", "role": "customer"}'::jsonb,
        NOW(),
        NOW(),
        '',
        '',
        '',
        ''
    )
ON CONFLICT (id) DO UPDATE
SET
    email = EXCLUDED.email,
    encrypted_password = EXCLUDED.encrypted_password,
    email_confirmed_at = COALESCE(auth.users.email_confirmed_at, NOW()),
    raw_app_meta_data = EXCLUDED.raw_app_meta_data,
    raw_user_meta_data = EXCLUDED.raw_user_meta_data,
    updated_at = NOW();

-- Ensure auth.identities exist for local email sign-in
INSERT INTO auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
)
VALUES
    (
        '00000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000001',
        '{"sub": "00000000-0000-0000-0000-000000000001", "email": "admin@webtoprint.local"}'::jsonb,
        'email',
        NOW(),
        NOW(),
        NOW()
    ),
    (
        '00000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000002',
        '{"sub": "00000000-0000-0000-0000-000000000002", "email": "customer@webtoprint.local"}'::jsonb,
        'email',
        NOW(),
        NOW(),
        NOW()
    )
ON CONFLICT (id) DO UPDATE
SET
    identity_data = EXCLUDED.identity_data,
    updated_at = NOW();

-- Ensure public.profiles rows match expected roles
INSERT INTO public.profiles (id, email, full_name, role)
VALUES
    (
        '00000000-0000-0000-0000-000000000001',
        'admin@webtoprint.local',
        'Platform Admin',
        'admin'
    ),
    (
        '00000000-0000-0000-0000-000000000002',
        'customer@webtoprint.local',
        'Alex Mercer',
        'customer'
    )
ON CONFLICT (id) DO UPDATE
SET
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    updated_at = NOW();

-- =============================================================================
-- 2. SEED PRODUCTS (6 DIVISIONS, IDEMPOTENT ON SLUG)
-- =============================================================================
INSERT INTO public.products (
    id,
    slug,
    division,
    name,
    description,
    base_unit_price,
    min_width_mm,
    max_width_mm,
    min_height_mm,
    max_height_mm,
    bleed_mm,
    dpi,
    materials,
    orientations,
    volume_discounts,
    tax_rate_bps,
    printable_zone
)
VALUES
    -- 1. labels_stickers
    (
        '10000000-0000-0000-0000-000000000001',
        'die-cut-vinyl-stickers',
        'labels_stickers',
        'Die-Cut Weatherproof Vinyl Stickers',
        'Custom contour-cut outdoor-grade vinyl stickers with UV laminate protection.',
        1.2500,
        20.00,
        300.00,
        20.00,
        300.00,
        3.00,
        300,
        '[
            {"id": "gloss_vinyl", "name": "Gloss White Vinyl", "price_multiplier": 1.0},
            {"id": "matte_vinyl", "name": "Matte White Vinyl", "price_multiplier": 1.05},
            {"id": "holographic_vinyl", "name": "Holographic Vinyl", "price_multiplier": 1.35},
            {"id": "clear_poly", "name": "Clear Polypropylene", "price_multiplier": 1.15}
        ]'::jsonb,
        '["portrait", "landscape", "square"]'::jsonb,
        '[
            {"min_qty": 1, "max_qty": 49, "discount_pct": 0},
            {"min_qty": 50, "max_qty": 199, "discount_pct": 15},
            {"min_qty": 200, "max_qty": 999, "discount_pct": 30},
            {"min_qty": 1000, "max_qty": null, "discount_pct": 45}
        ]'::jsonb,
        1500,
        '{"safe_margin_mm": 2.5, "corner_radius_mm": 2.0, "allow_full_bleed": true}'::jsonb
    ),

    -- 2. race_event_numbers
    (
        '10000000-0000-0000-0000-000000000002',
        'tyvek-marathon-race-bib',
        'race_event_numbers',
        'Tyvek Marathon & Trail Race Bibs',
        'Tear-resistant, waterproof DuPont Tyvek race numbers with 4 corner eyelets and variable runner numbering.',
        0.9500,
        150.00,
        240.00,
        120.00,
        200.00,
        3.00,
        300,
        '[
            {"id": "tyvek_55gsm", "name": "DuPont Tyvek 55gsm", "price_multiplier": 1.0},
            {"id": "tyvek_75gsm_pro", "name": "DuPont Tyvek 75gsm Heavy Duty", "price_multiplier": 1.2}
        ]'::jsonb,
        '["landscape", "portrait"]'::jsonb,
        '[
            {"min_qty": 1, "max_qty": 99, "discount_pct": 0},
            {"min_qty": 100, "max_qty": 499, "discount_pct": 20},
            {"min_qty": 500, "max_qty": 1999, "discount_pct": 35},
            {"min_qty": 2000, "max_qty": null, "discount_pct": 50}
        ]'::jsonb,
        1500,
        '{"safe_margin_mm": 8.0, "hole_punch_diameter_mm": 4.5, "hole_offset_mm": 10.0, "allow_full_bleed": true}'::jsonb
    ),

    -- 3. mtb_boards
    (
        '10000000-0000-0000-0000-000000000003',
        'enduro-mtb-number-board',
        'mtb_boards',
        'Enduro & Downhill MTB Handlebar Number Board',
        'High-flex polypropylene handlebar race plate with zip-tie slots and mud-resistant gloss laminate.',
        4.5000,
        160.00,
        220.00,
        140.00,
        200.00,
        3.00,
        300,
        '[
            {"id": "flex_pp_500mic", "name": "500 Micron Flex Polypropylene", "price_multiplier": 1.0},
            {"id": "flex_pp_800mic", "name": "800 Micron Pro Enduro Shield", "price_multiplier": 1.3}
        ]'::jsonb,
        '["landscape"]'::jsonb,
        '[
            {"min_qty": 1, "max_qty": 49, "discount_pct": 0},
            {"min_qty": 50, "max_qty": 199, "discount_pct": 18},
            {"min_qty": 200, "max_qty": null, "discount_pct": 32}
        ]'::jsonb,
        1500,
        '{"safe_margin_mm": 10.0, "cable_tie_slots": 4, "die_line_preset": "enduro_standard_v2", "allow_full_bleed": true}'::jsonb
    ),

    -- 4. stamps
    (
        '10000000-0000-0000-0000-000000000004',
        'self-inking-rubber-stamp',
        'stamps',
        'Precision Laser-Engraved Self-Inking Stamp',
        'Commercial-grade self-inking stamp housing with high-definition laser-engraved natural rubber die.',
        24.0000,
        15.00,
        75.00,
        15.00,
        45.00,
        0.00,
        600,
        '[
            {"id": "trodat_black", "name": "Self-Inking Housing (Black Ink)", "price_multiplier": 1.0},
            {"id": "trodat_blue", "name": "Self-Inking Housing (Blue Ink)", "price_multiplier": 1.0},
            {"id": "trodat_red", "name": "Self-Inking Housing (Red Ink)", "price_multiplier": 1.05}
        ]'::jsonb,
        '["landscape", "square"]'::jsonb,
        '[
            {"min_qty": 1, "max_qty": 4, "discount_pct": 0},
            {"min_qty": 5, "max_qty": 19, "discount_pct": 10},
            {"min_qty": 20, "max_qty": null, "discount_pct": 25}
        ]'::jsonb,
        1500,
        '{"safe_margin_mm": 1.5, "monochrome_only": true, "min_stroke_mm": 0.25, "allow_full_bleed": false}'::jsonb
    ),

    -- 5. trophies
    (
        '10000000-0000-0000-0000-000000000005',
        'laser-engraved-acrylic-trophy',
        'trophies',
        'Custom Cast Acrylic Award Trophy with UV Print',
        'Freestanding 10mm optical-grade cast acrylic trophy with rotary laser engraving and full-color UV print accents.',
        38.5000,
        80.00,
        250.00,
        120.00,
        350.00,
        2.00,
        300,
        '[
            {"id": "clear_acrylic_10mm", "name": "10mm Optical Clear Cast Acrylic", "price_multiplier": 1.0},
            {"id": "frosted_acrylic_10mm", "name": "10mm Frosted Ice Cast Acrylic", "price_multiplier": 1.15},
            {"id": "black_gold_acrylic_12mm", "name": "12mm Obsidian Black + Gold Laminate", "price_multiplier": 1.35}
        ]'::jsonb,
        '["portrait"]'::jsonb,
        '[
            {"min_qty": 1, "max_qty": 9, "discount_pct": 0},
            {"min_qty": 10, "max_qty": 49, "discount_pct": 15},
            {"min_qty": 50, "max_qty": null, "discount_pct": 28}
        ]'::jsonb,
        1500,
        '{"safe_margin_mm": 6.0, "base_slot_height_mm": 15.0, "supports_engraving_layer": true, "allow_full_bleed": false}'::jsonb
    ),

    -- 6. laser_cut
    (
        '10000000-0000-0000-0000-000000000006',
        'custom-laser-cut-acrylic-sign',
        'laser_cut',
        'Precision CO2 Laser-Cut Architectural & Event Signage',
        'Custom vector contour laser-cut acrylic and birch plywood panels with optional standoff mounting holes.',
        19.7500,
        50.00,
        600.00,
        50.00,
        600.00,
        2.00,
        300,
        '[
            {"id": "cast_acrylic_3mm", "name": "3mm Cast Acrylic", "price_multiplier": 1.0},
            {"id": "cast_acrylic_6mm", "name": "6mm Cast Acrylic", "price_multiplier": 1.45},
            {"id": "baltic_birch_4mm", "name": "4mm Laser-Grade Baltic Birch Plywood", "price_multiplier": 1.1}
        ]'::jsonb,
        '["landscape", "portrait", "square"]'::jsonb,
        '[
            {"min_qty": 1, "max_qty": 9, "discount_pct": 0},
            {"min_qty": 10, "max_qty": 49, "discount_pct": 12},
            {"min_qty": 50, "max_qty": null, "discount_pct": 25}
        ]'::jsonb,
        1500,
        '{"safe_margin_mm": 5.0, "kerf_compensation_mm": 0.15, "min_bridge_width_mm": 2.0, "allow_full_bleed": false}'::jsonb
    )
ON CONFLICT (slug) DO UPDATE
SET
    division = EXCLUDED.division,
    name = EXCLUDED.name,
    description = EXCLUDED.description,
    base_unit_price = EXCLUDED.base_unit_price,
    min_width_mm = EXCLUDED.min_width_mm,
    max_width_mm = EXCLUDED.max_width_mm,
    min_height_mm = EXCLUDED.min_height_mm,
    max_height_mm = EXCLUDED.max_height_mm,
    bleed_mm = EXCLUDED.bleed_mm,
    dpi = EXCLUDED.dpi,
    materials = EXCLUDED.materials,
    orientations = EXCLUDED.orientations,
    volume_discounts = EXCLUDED.volume_discounts,
    tax_rate_bps = EXCLUDED.tax_rate_bps,
    printable_zone = EXCLUDED.printable_zone,
    updated_at = NOW();

-- =============================================================================
-- 3. SEED SAMPLE DESIGN, ORDER, PROOF VERSION & PRODUCTION OUTPUT (IDEMPOTENT)
-- =============================================================================

INSERT INTO public.designs (
    id,
    user_id,
    product_id,
    title,
    config,
    canvas_json,
    uploaded_artwork_url
)
VALUES (
    '20000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000002',
    'Cape Peninsula Trail Marathon 2026 Bib',
    '{
        "width_mm": 210,
        "height_mm": 150,
        "material_id": "tyvek_75gsm_pro",
        "orientation": "landscape",
        "quantity": 250,
        "variable_data": {
            "enabled": true,
            "start_number": 1001,
            "end_number": 1250
        }
    }'::jsonb,
    '{
        "version": "6.0.0",
        "objects": [
            {"type": "rect", "left": 0, "top": 0, "width": 2480, "height": 1772, "fill": "#0f172a"},
            {"type": "text", "text": "CAPE TRAIL 2026", "fontFamily": "Inter", "fontSize": 120, "fill": "#38bdf8"},
            {"type": "text", "text": "{{RUNNER_NUMBER}}", "fontFamily": "Oswald", "fontSize": 420, "fill": "#ffffff"}
        ]
    }'::jsonb,
    'https://storage.webtoprint.local/artworks/cape-trail-2026-sponsor-logo.svg'
)
ON CONFLICT (id) DO UPDATE
SET
    title = EXCLUDED.title,
    config = EXCLUDED.config,
    canvas_json = EXCLUDED.canvas_json,
    uploaded_artwork_url = EXCLUDED.uploaded_artwork_url,
    updated_at = NOW();

INSERT INTO public.orders (
    id,
    order_number,
    user_id,
    product_id,
    design_id,
    status,
    config,
    pricing_breakdown,
    xero_payload,
    payment_status
)
VALUES (
    '30000000-0000-0000-0000-000000000001',
    'WTP-2026-0001',
    '00000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000001',
    'PROOF',
    '{
        "width_mm": 210,
        "height_mm": 150,
        "material_id": "tyvek_75gsm_pro",
        "orientation": "landscape",
        "quantity": 250
    }'::jsonb,
    '{
        "currency": "ZAR",
        "quantity": 250,
        "base_unit_price": 0.95,
        "material_multiplier": 1.2,
        "area_multiplier": 1.05,
        "raw_unit_price": 1.197,
        "volume_discount_pct": 20,
        "discounted_unit_price": 0.9576,
        "subtotal": 239.40,
        "tax_rate_bps": 1500,
        "tax_amount": 35.91,
        "total": 275.31
    }'::jsonb,
    '{
        "Type": "ACCREC",
        "Contact": {"Name": "Alex Mercer", "EmailAddress": "customer@webtoprint.local"},
        "InvoiceNumber": "WTP-2026-0001",
        "Status": "AUTHORISED",
        "LineItems": [
            {
                "Description": "Tyvek Marathon & Trail Race Bibs (210x150mm, DuPont Tyvek 75gsm Heavy Duty)",
                "Quantity": 250,
                "UnitAmount": 0.9576,
                "AccountCode": "200",
                "TaxType": "OUTPUT"
            }
        ]
    }'::jsonb,
    'PAID'
)
ON CONFLICT (order_number) DO UPDATE
SET
    status = EXCLUDED.status,
    config = EXCLUDED.config,
    pricing_breakdown = EXCLUDED.pricing_breakdown,
    xero_payload = EXCLUDED.xero_payload,
    payment_status = EXCLUDED.payment_status,
    updated_at = NOW();

INSERT INTO public.proof_versions (
    id,
    order_id,
    version_number,
    preview_url,
    status,
    change_notes,
    approved_by,
    approved_at
)
VALUES (
    '40000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    1,
    'https://storage.webtoprint.local/proofs/WTP-2026-0001-v1-preview.png',
    'PENDING',
    'Initial digital proof generated with 3mm bleed and corner eyelet indicators.',
    NULL,
    NULL
)
ON CONFLICT (order_id, version_number) DO UPDATE
SET
    preview_url = EXCLUDED.preview_url,
    status = EXCLUDED.status,
    change_notes = EXCLUDED.change_notes;

INSERT INTO public.production_outputs (
    id,
    order_id,
    output_dir_name,
    pdf_path,
    png_path,
    csv_zip_or_files,
    is_unlocked
)
VALUES (
    '50000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000001',
    'WTP-2026-0001_race_event_numbers_20261128',
    '/production/WTP-2026-0001_race_event_numbers_20261128/press_ready_300dpi_cmyk.pdf',
    '/production/WTP-2026-0001_race_event_numbers_20261128/proof_composite_300dpi.png',
    '[
        {"type": "csv", "filename": "variable_data_1001_1250.csv", "path": "/production/WTP-2026-0001_race_event_numbers_20261128/variable_data_1001_1250.csv"},
        {"type": "zip", "filename": "batch_imposition_sheets.zip", "path": "/production/WTP-2026-0001_race_event_numbers_20261128/batch_imposition_sheets.zip"}
    ]'::jsonb,
    FALSE
)
ON CONFLICT (id) DO UPDATE
SET
    output_dir_name = EXCLUDED.output_dir_name,
    pdf_path = EXCLUDED.pdf_path,
    png_path = EXCLUDED.png_path,
    csv_zip_or_files = EXCLUDED.csv_zip_or_files,
    is_unlocked = EXCLUDED.is_unlocked;

COMMIT;
