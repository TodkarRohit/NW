-- Engineering Notes Hub - Complete Idempotent Supabase Schema & RLS Setup
-- Run this in Supabase SQL Editor.
-- Design Rules:
--   1. Public (unauthenticated) users can SELECT/view/download academic resources & files.
--   2. Only backend (using SUPABASE_SERVICE_ROLE_KEY after Express JWT + requireAdmin) can write/edit/delete files & rows.
--   3. public.users is locked down: anon/authenticated roles cannot read password_hash, emails, or other users' rows.

-- ============================================================================
-- 1. USERS TABLE (Strictly server-only via service_role; zero anon/user access)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
    username text PRIMARY KEY,
    email text UNIQUE,
    full_name text,
    password_hash text NOT NULL,
    is_admin boolean NOT NULL DEFAULT false,
    login_count int NOT NULL DEFAULT 0,
    last_login_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

-- Drop any legacy permissive policies on public.users
DROP POLICY IF EXISTS "Public Read Users" ON public.users;
DROP POLICY IF EXISTS "Public Insert Users" ON public.users;
DROP POLICY IF EXISTS "Public Update Users" ON public.users;
DROP POLICY IF EXISTS "Public Delete Users" ON public.users;
DROP POLICY IF EXISTS "Users Read Own" ON public.users;
DROP POLICY IF EXISTS "Enable read access for all users" ON public.users;
DROP POLICY IF EXISTS "Enable insert for all users" ON public.users;
DROP POLICY IF EXISTS "Enable update for all users" ON public.users;

-- Revoke direct table privileges from anon and authenticated roles
-- (Express backend uses service_role which bypasses RLS)
REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;

-- Lock down legacy verify_user_credentials RPC if it exists so anon cannot call it directly
DO $$
BEGIN
    REVOKE ALL ON FUNCTION public.verify_user_credentials(text, text) FROM PUBLIC, anon, authenticated;
EXCEPTION
    WHEN undefined_function THEN NULL;
END $$;

-- ============================================================================
-- 2. ASSIGNMENTS TABLE (Public SELECT, Admin/Backend-only writes)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.assignments (
    id text PRIMARY KEY,
    subject_key text NOT NULL,
    chapter_id text NOT NULL,
    unit text,
    chapter_title text,
    num int,
    title text NOT NULL,
    question_file text NOT NULL,
    answer_file text,
    question_data_url text NOT NULL,
    answer_data_url text,
    question_preview text,
    answer_preview text,
    views int DEFAULT 0,
    downloads int DEFAULT 0,
    is_custom boolean DEFAULT true,
    comments jsonb DEFAULT '[]'::jsonb,
    created_at timestamptz DEFAULT now()
);

ALTER TABLE public.assignments ALTER COLUMN answer_file DROP NOT NULL;
ALTER TABLE public.assignments ALTER COLUMN answer_data_url DROP NOT NULL;

ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public Read Assignments" ON public.assignments;
DROP POLICY IF EXISTS "Admin Update Assignments" ON public.assignments;
DROP POLICY IF EXISTS "Public Update Assignments" ON public.assignments;
DROP POLICY IF EXISTS "Admin Insert Assignments" ON public.assignments;
DROP POLICY IF EXISTS "Public Insert Assignments" ON public.assignments;
DROP POLICY IF EXISTS "Admin Delete Assignments" ON public.assignments;
DROP POLICY IF EXISTS "Public Delete Assignments" ON public.assignments;

CREATE POLICY "Public Read Assignments"
ON public.assignments FOR SELECT
USING (true);

REVOKE INSERT, UPDATE, DELETE ON TABLE public.assignments FROM anon, authenticated;

-- ============================================================================
-- 3. SUBJECTS TABLE (Public SELECT, Admin/Backend-only writes)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.subjects (
    id text PRIMARY KEY,
    title text NOT NULL,
    semester text,
    branches jsonb DEFAULT '["ALL"]'::jsonb,
    resources jsonb DEFAULT '{}'::jsonb,
    custom_links jsonb DEFAULT '[]'::jsonb,
    chapters jsonb DEFAULT '[]'::jsonb,
    question_banks jsonb DEFAULT '[]'::jsonb,
    assignments jsonb DEFAULT '[]'::jsonb,
    created_at timestamptz DEFAULT now()
);

ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public Read Subjects" ON public.subjects;
DROP POLICY IF EXISTS "Public Insert Subjects" ON public.subjects;
DROP POLICY IF EXISTS "Public Update Subjects" ON public.subjects;
DROP POLICY IF EXISTS "Public Delete Subjects" ON public.subjects;
DROP POLICY IF EXISTS "Admin Insert Subjects" ON public.subjects;
DROP POLICY IF EXISTS "Admin Update Subjects" ON public.subjects;
DROP POLICY IF EXISTS "Admin Delete Subjects" ON public.subjects;

CREATE POLICY "Public Read Subjects"
ON public.subjects FOR SELECT
USING (true);

REVOKE INSERT, UPDATE, DELETE ON TABLE public.subjects FROM anon, authenticated;

-- ============================================================================
-- 4. STORAGE BUCKET: academic-files (Public SELECT, Backend/Admin-only writes)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('academic-files', 'academic-files', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Public Upload" ON storage.objects;
DROP POLICY IF EXISTS "Public Update" ON storage.objects;
DROP POLICY IF EXISTS "Public Delete" ON storage.objects;
DROP POLICY IF EXISTS "Allow public uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public deletes" ON storage.objects;

CREATE POLICY "Public Access"
ON storage.objects FOR SELECT
USING (bucket_id = 'academic-files');
