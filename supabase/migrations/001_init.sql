-- =============================================================================
-- 001_init.sql
-- Initial schema migration for the Web-to-Print platform
-- Supports 6 divisions: labels_stickers, race_event_numbers, mtb_boards,
-- stamps, trophies, laser_cut
-- =============================================================================

-- Enable UUID generation extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. ENUMS & CUSTOM TYPES
-- =============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
        CREATE TYPE public.user_role AS ENUM ('customer', 'admin');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'product_division') THEN
        CREATE TYPE public.product_division AS ENUM (
            'labels_stickers',
            'race_event_numbers',
            'mtb_boards',
            'stamps',
            'trophies',
            'laser_cut'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'order_status') THEN
        CREATE TYPE public.order_status AS ENUM (
            'QUOTE',
            'ORDER',
            'ARTWORK',
            'PROOF',
            'PRODUCTION',
            'COMPLETED'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'proof_status') THEN
        CREATE TYPE public.proof_status AS ENUM (
            'PENDING',
            'APPROVED',
            'CHANGES_REQUESTED'
        );
    END IF;
END $$;

-- =============================================================================
-- 2. UTILITY FUNCTIONS (updated_at trigger)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- =============================================================================
-- 3. TABLES
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 3.1 profiles
-- Linked 1:1 with auth.users
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT,
    role public.user_role NOT NULL DEFAULT 'customer',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- Prevent non-admin users from escalating their own role via UPDATE
CREATE OR REPLACE FUNCTION public.enforce_profile_role_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    caller_role public.user_role;
BEGIN
    -- Allow service_role or postgres superuser migrations/seeds
    IF current_setting('request.jwt.claim.role', true) = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN NEW;
    END IF;

    IF NEW.role IS DISTINCT FROM OLD.role THEN
        SELECT p.role INTO caller_role
        FROM public.profiles p
        WHERE p.id = auth.uid();

        IF caller_role IS DISTINCT FROM 'admin' THEN
            RAISE EXCEPTION 'Unauthorized: only admins can modify user roles';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_role_guard ON public.profiles;
CREATE TRIGGER trg_profiles_role_guard
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.enforce_profile_role_immutability();

-- Automatically provision profile row when a new auth.users entry is created
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    assigned_role public.user_role := 'customer';
BEGIN
    IF NEW.raw_user_meta_data ->> 'role' IN ('customer', 'admin') THEN
        assigned_role := (NEW.raw_user_meta_data ->> 'role')::public.user_role;
    END IF;

    INSERT INTO public.profiles (id, email, full_name, role)
    VALUES (
        NEW.id,
        COALESCE(NEW.email, ''),
        COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
        assigned_role
    )
    ON CONFLICT (id) DO UPDATE
    SET
        email = EXCLUDED.email,
        full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
        updated_at = NOW();

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 3.2 products
-- Catalog of configurable web-to-print products across 6 divisions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    division public.product_division NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    base_unit_price NUMERIC(12, 4) NOT NULL CHECK (base_unit_price >= 0),
    min_width_mm NUMERIC(10, 2) NOT NULL CHECK (min_width_mm > 0),
    max_width_mm NUMERIC(10, 2) NOT NULL CHECK (max_width_mm >= min_width_mm),
    min_height_mm NUMERIC(10, 2) NOT NULL CHECK (min_height_mm > 0),
    max_height_mm NUMERIC(10, 2) NOT NULL CHECK (max_height_mm >= min_height_mm),
    bleed_mm NUMERIC(6, 2) NOT NULL DEFAULT 3.00 CHECK (bleed_mm >= 0),
    dpi INTEGER NOT NULL DEFAULT 300 CHECK (dpi > 0),
    materials JSONB NOT NULL DEFAULT '[]'::jsonb,
    orientations JSONB NOT NULL DEFAULT '["portrait", "landscape"]'::jsonb,
    volume_discounts JSONB NOT NULL DEFAULT '[]'::jsonb,
    tax_rate_bps INTEGER NOT NULL DEFAULT 1500 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 10000),
    printable_zone JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_slug ON public.products(slug);
CREATE INDEX IF NOT EXISTS idx_products_division ON public.products(division);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
BEFORE UPDATE ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3.3 designs
-- Customer artwork configurations and canvas JSON states
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.designs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    canvas_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    uploaded_artwork_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_designs_user_id ON public.designs(user_id);
CREATE INDEX IF NOT EXISTS idx_designs_product_id ON public.designs(product_id);
CREATE INDEX IF NOT EXISTS idx_designs_created_at ON public.designs(created_at DESC);

DROP TRIGGER IF EXISTS trg_designs_updated_at ON public.designs;
CREATE TRIGGER trg_designs_updated_at
BEFORE UPDATE ON public.designs
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3.4 orders
-- Customer quotes and orders with pricing breakdown & Xero payload
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT NOT NULL UNIQUE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    design_id UUID REFERENCES public.designs(id) ON DELETE SET NULL,
    status public.order_status NOT NULL DEFAULT 'QUOTE',
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    pricing_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    xero_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    payment_status TEXT NOT NULL DEFAULT 'UNPAID',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_order_number ON public.orders(order_number);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_product_id ON public.orders(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_design_id ON public.orders(design_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
BEFORE UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3.5 proof_versions
-- Digital proof approval workflow per order
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.proof_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL CHECK (version_number >= 1),
    preview_url TEXT NOT NULL,
    status public.proof_status NOT NULL DEFAULT 'PENDING',
    change_notes TEXT,
    approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (order_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_proof_versions_order_id ON public.proof_versions(order_id);
CREATE INDEX IF NOT EXISTS idx_proof_versions_status ON public.proof_versions(status);

-- -----------------------------------------------------------------------------
-- 3.6 production_outputs
-- Print-ready files (PDF, PNG, CSV/ZIP batch files) generated for production
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.production_outputs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    output_dir_name TEXT NOT NULL,
    pdf_path TEXT NOT NULL,
    png_path TEXT NOT NULL,
    csv_zip_or_files JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_production_outputs_order_id ON public.production_outputs(order_id);
CREATE INDEX IF NOT EXISTS idx_production_outputs_is_unlocked ON public.production_outputs(is_unlocked);

-- =============================================================================
-- 4. ROW LEVEL SECURITY (RLS) HELPERS & POLICIES
-- =============================================================================

-- Security-definer helper to check if the current authenticated user is an admin
-- Avoids recursive RLS queries on public.profiles
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = auth.uid()
          AND role = 'admin'
    );
$$;

-- Enable RLS across all 6 tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proof_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_outputs ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 4.1 profiles policies
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
    ON public.profiles
    FOR SELECT
    TO authenticated
    USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_insert_own_or_admin"
    ON public.profiles
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (id = auth.uid() AND role = 'customer')
        OR public.is_admin()
    );

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin"
    ON public.profiles
    FOR UPDATE
    TO authenticated
    USING (id = auth.uid() OR public.is_admin())
    WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_delete_admin_only" ON public.profiles;
CREATE POLICY "profiles_delete_admin_only"
    ON public.profiles
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- 4.2 products policies
-- Publicly readable catalog; only admins can insert/update/delete products
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "products_select_all" ON public.products;
CREATE POLICY "products_select_all"
    ON public.products
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "products_insert_admin_only" ON public.products;
CREATE POLICY "products_insert_admin_only"
    ON public.products
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "products_update_admin_only" ON public.products;
CREATE POLICY "products_update_admin_only"
    ON public.products
    FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "products_delete_admin_only" ON public.products;
CREATE POLICY "products_delete_admin_only"
    ON public.products
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- 4.3 designs policies
-- Customers can only read/write their own designs; admins have full access
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "designs_select_own_or_admin" ON public.designs;
CREATE POLICY "designs_select_own_or_admin"
    ON public.designs
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "designs_insert_own_or_admin" ON public.designs;
CREATE POLICY "designs_insert_own_or_admin"
    ON public.designs
    FOR INSERT
    TO authenticated
    WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "designs_update_own_or_admin" ON public.designs;
CREATE POLICY "designs_update_own_or_admin"
    ON public.designs
    FOR UPDATE
    TO authenticated
    USING (user_id = auth.uid() OR public.is_admin())
    WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "designs_delete_own_or_admin" ON public.designs;
CREATE POLICY "designs_delete_own_or_admin"
    ON public.designs
    FOR DELETE
    TO authenticated
    USING (user_id = auth.uid() OR public.is_admin());

-- -----------------------------------------------------------------------------
-- 4.4 orders policies
-- Customers can only read/write their own orders; admins have full access
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "orders_select_own_or_admin" ON public.orders;
CREATE POLICY "orders_select_own_or_admin"
    ON public.orders
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "orders_insert_own_or_admin" ON public.orders;
CREATE POLICY "orders_insert_own_or_admin"
    ON public.orders
    FOR INSERT
    TO authenticated
    WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "orders_update_own_or_admin" ON public.orders;
CREATE POLICY "orders_update_own_or_admin"
    ON public.orders
    FOR UPDATE
    TO authenticated
    USING (user_id = auth.uid() OR public.is_admin())
    WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "orders_delete_admin_only" ON public.orders;
CREATE POLICY "orders_delete_admin_only"
    ON public.orders
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- 4.5 proof_versions policies
-- Customers can view proofs for their own orders and update status/change_notes
-- Admins can create, update, and delete all proof versions
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "proof_versions_select_own_or_admin" ON public.proof_versions;
CREATE POLICY "proof_versions_select_own_or_admin"
    ON public.proof_versions
    FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.orders o
            WHERE o.id = proof_versions.order_id
              AND o.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "proof_versions_insert_admin_only" ON public.proof_versions;
CREATE POLICY "proof_versions_insert_admin_only"
    ON public.proof_versions
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "proof_versions_update_own_or_admin" ON public.proof_versions;
CREATE POLICY "proof_versions_update_own_or_admin"
    ON public.proof_versions
    FOR UPDATE
    TO authenticated
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.orders o
            WHERE o.id = proof_versions.order_id
              AND o.user_id = auth.uid()
        )
    )
    WITH CHECK (
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.orders o
            WHERE o.id = proof_versions.order_id
              AND o.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "proof_versions_delete_admin_only" ON public.proof_versions;
CREATE POLICY "proof_versions_delete_admin_only"
    ON public.proof_versions
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- 4.6 production_outputs policies
-- Admins have full access; customers can only read unlocked outputs for their own orders
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "production_outputs_select_own_unlocked_or_admin" ON public.production_outputs;
CREATE POLICY "production_outputs_select_own_unlocked_or_admin"
    ON public.production_outputs
    FOR SELECT
    TO authenticated
    USING (
        public.is_admin()
        OR (
            is_unlocked = TRUE
            AND EXISTS (
                SELECT 1
                FROM public.orders o
                WHERE o.id = production_outputs.order_id
                  AND o.user_id = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS "production_outputs_insert_admin_only" ON public.production_outputs;
CREATE POLICY "production_outputs_insert_admin_only"
    ON public.production_outputs
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "production_outputs_update_admin_only" ON public.production_outputs;
CREATE POLICY "production_outputs_update_admin_only"
    ON public.production_outputs
    FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "production_outputs_delete_admin_only" ON public.production_outputs;
CREATE POLICY "production_outputs_delete_admin_only"
    ON public.production_outputs
    FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- =============================================================================
-- 5. TABLE & SCHEMA GRANTS (Required for Supabase PostgREST / anon & authenticated)
-- =============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT ON public.products TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.designs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.proof_versions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.production_outputs TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;
