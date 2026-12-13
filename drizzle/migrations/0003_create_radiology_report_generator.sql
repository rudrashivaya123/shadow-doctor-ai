CREATE TABLE public.radiology_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  patient_id uuid REFERENCES public.patients(id) ON DELETE SET NULL,
  template_id text NOT NULL,
  modality text NOT NULL,
  body_part text NOT NULL,
  examination_type text NOT NULL,
  view_sequence text NOT NULL DEFAULT '',
  patient_age integer CHECK (patient_age BETWEEN 0 AND 120),
  patient_sex text NOT NULL DEFAULT '',
  clinical_indication text NOT NULL DEFAULT '',
  comparison text NOT NULL DEFAULT '',
  detail_level text NOT NULL DEFAULT 'concise' CHECK (detail_level IN ('concise', 'detailed')),
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'hi')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'uploading', 'processing', 'generated', 'approved', 'failed')),
  report_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_model text,
  generation_error text NOT NULL DEFAULT '',
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.radiology_reports TO authenticated;
GRANT ALL ON public.radiology_reports TO service_role;
ALTER TABLE public.radiology_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Doctors can view own radiology reports"
ON public.radiology_reports FOR SELECT TO authenticated
USING (user_id = (select auth.uid()));
CREATE POLICY "Doctors can create own radiology reports"
ON public.radiology_reports FOR INSERT TO authenticated
WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Doctors can update own radiology reports"
ON public.radiology_reports FOR UPDATE TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Doctors can delete own radiology reports"
ON public.radiology_reports FOR DELETE TO authenticated
USING (user_id = (select auth.uid()));
CREATE INDEX radiology_reports_user_created_idx ON public.radiology_reports (user_id, created_at DESC);
CREATE INDEX radiology_reports_patient_idx ON public.radiology_reports (patient_id);

CREATE TABLE public.radiology_report_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.radiology_reports(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  storage_path text NOT NULL,
  rendered_storage_path text,
  size_bytes bigint NOT NULL,
  upload_status text NOT NULL DEFAULT 'pending' CHECK (upload_status IN ('pending', 'ready', 'failed')),
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (storage_path)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.radiology_report_images TO authenticated;
GRANT ALL ON public.radiology_report_images TO service_role;
ALTER TABLE public.radiology_report_images ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Doctors can view own radiology images"
ON public.radiology_report_images FOR SELECT TO authenticated
USING (user_id = (select auth.uid()));
CREATE POLICY "Doctors can create own radiology images"
ON public.radiology_report_images FOR INSERT TO authenticated
WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Doctors can update own radiology images"
ON public.radiology_report_images FOR UPDATE TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Doctors can delete own radiology images"
ON public.radiology_report_images FOR DELETE TO authenticated
USING (user_id = (select auth.uid()));
CREATE INDEX radiology_report_images_report_idx ON public.radiology_report_images (report_id, sort_order);
CREATE INDEX radiology_report_images_user_idx ON public.radiology_report_images (user_id);

CREATE TABLE public.radiology_report_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.radiology_reports(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  version_number integer NOT NULL,
  source text NOT NULL CHECK (source IN ('ai', 'doctor', 'approval')),
  report_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (report_id, version_number)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.radiology_report_versions TO authenticated;
GRANT ALL ON public.radiology_report_versions TO service_role;
ALTER TABLE public.radiology_report_versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Doctors can view own radiology versions"
ON public.radiology_report_versions FOR SELECT TO authenticated
USING (user_id = (select auth.uid()));
CREATE POLICY "Doctors can create own radiology versions"
ON public.radiology_report_versions FOR INSERT TO authenticated
WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Doctors can update own radiology versions"
ON public.radiology_report_versions FOR UPDATE TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "Doctors can delete own radiology versions"
ON public.radiology_report_versions FOR DELETE TO authenticated
USING (user_id = (select auth.uid()));
CREATE INDEX radiology_report_versions_report_idx ON public.radiology_report_versions (report_id, version_number DESC);
CREATE INDEX radiology_report_versions_user_idx ON public.radiology_report_versions (user_id);

CREATE POLICY "Doctors can view own radiology files"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'radiology-images' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Doctors can upload own radiology files"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'radiology-images' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Doctors can update own radiology files"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'radiology-images' AND (storage.foldername(name))[1] = (select auth.uid())::text)
WITH CHECK (bucket_id = 'radiology-images' AND (storage.foldername(name))[1] = (select auth.uid())::text);
CREATE POLICY "Doctors can delete own radiology files"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'radiology-images' AND (storage.foldername(name))[1] = (select auth.uid())::text);