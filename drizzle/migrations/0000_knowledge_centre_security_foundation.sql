CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  assigned_by uuid,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read their own role assignments"
  ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));
CREATE INDEX user_roles_user_id_idx ON public.user_roles (user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE TABLE public.medical_specialties (
  specialty_id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  sort_order smallint NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
GRANT SELECT ON public.medical_specialties TO authenticated;
GRANT ALL ON public.medical_specialties TO service_role;
ALTER TABLE public.medical_specialties ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in users can read medical specialties"
  ON public.medical_specialties FOR SELECT TO authenticated
  USING (true);
INSERT INTO public.medical_specialties (specialty_id, name, sort_order) VALUES
  ('general-medicine', 'General Medicine', 1),
  ('cardiology', 'Cardiology', 2),
  ('neurology', 'Neurology', 3),
  ('dermatology', 'Dermatology', 4),
  ('orthopaedics', 'Orthopaedics', 5),
  ('gynaecology', 'Gynaecology', 6),
  ('paediatrics', 'Paediatrics', 7),
  ('radiology', 'Radiology', 8),
  ('pharmacology', 'Pharmacology', 9),
  ('general-surgery', 'General Surgery', 10),
  ('ent', 'ENT', 11),
  ('dentistry', 'Dentistry', 12);

CREATE TABLE public.medical_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  publisher text NOT NULL DEFAULT '',
  source_url text,
  license_information text NOT NULL,
  specialty_id text REFERENCES public.medical_specialties(specialty_id) ON DELETE RESTRICT,
  provenance_notes text NOT NULL DEFAULT '',
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  created_by uuid NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.medical_sources TO service_role;
ALTER TABLE public.medical_sources ENABLE ROW LEVEL SECURITY;
CREATE INDEX medical_sources_specialty_id_idx ON public.medical_sources (specialty_id);
CREATE INDEX medical_sources_review_status_created_idx ON public.medical_sources (review_status, created_at DESC);

CREATE TABLE public.medical_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES public.medical_sources(id) ON DELETE RESTRICT,
  title text NOT NULL,
  document_type text NOT NULL CHECK (document_type IN ('clinical_guideline', 'research', 'drug_reference', 'verified_case')),
  author_publisher text NOT NULL DEFAULT '',
  specialty_id text NOT NULL REFERENCES public.medical_specialties(specialty_id) ON DELETE RESTRICT,
  publication_date date,
  source_url text,
  license_information text NOT NULL,
  review_due_date date,
  expires_at date,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.medical_documents TO service_role;
ALTER TABLE public.medical_documents ENABLE ROW LEVEL SECURITY;
CREATE INDEX medical_documents_source_id_idx ON public.medical_documents (source_id);
CREATE INDEX medical_documents_specialty_id_idx ON public.medical_documents (specialty_id);
CREATE INDEX medical_documents_type_created_idx ON public.medical_documents (document_type, created_at DESC);
CREATE INDEX medical_documents_created_at_idx ON public.medical_documents (created_at DESC);

CREATE TABLE public.medical_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE RESTRICT,
  version_label text NOT NULL,
  storage_path text NOT NULL UNIQUE,
  content_sha256 text CHECK (content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$'),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  uploaded_by uuid NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text NOT NULL DEFAULT '',
  UNIQUE (document_id, version_label)
);
GRANT ALL ON public.medical_document_versions TO service_role;
ALTER TABLE public.medical_document_versions ENABLE ROW LEVEL SECURITY;
CREATE INDEX medical_document_versions_document_uploaded_idx ON public.medical_document_versions (document_id, uploaded_at DESC);
CREATE INDEX medical_document_versions_review_status_idx ON public.medical_document_versions (review_status);

CREATE TABLE public.document_processing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.medical_document_versions(id) ON DELETE RESTRICT,
  job_type text NOT NULL CHECK (job_type IN ('extract_text', 'chunk', 'embed')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'complete', 'failed', 'cancelled')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version_id, job_type)
);
GRANT ALL ON public.document_processing_jobs TO service_role;
ALTER TABLE public.document_processing_jobs ENABLE ROW LEVEL SECURITY;
CREATE INDEX document_processing_jobs_status_created_idx ON public.document_processing_jobs (status, created_at DESC);
CREATE INDEX document_processing_jobs_version_id_idx ON public.document_processing_jobs (version_id);

CREATE TABLE public.knowledge_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.knowledge_audit_logs TO service_role;
ALTER TABLE public.knowledge_audit_logs ENABLE ROW LEVEL SECURITY;
CREATE INDEX knowledge_audit_logs_entity_idx ON public.knowledge_audit_logs (entity_type, entity_id);
CREATE INDEX knowledge_audit_logs_created_at_idx ON public.knowledge_audit_logs (created_at DESC);

CREATE POLICY "Administrators can read medical knowledge files"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'medical-knowledge'
    AND (select public.has_role((select auth.uid()), 'admin'))
  );
CREATE POLICY "Administrators can upload medical knowledge files"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'medical-knowledge'
    AND (select public.has_role((select auth.uid()), 'admin'))
  );