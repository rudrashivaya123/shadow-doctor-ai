ALTER TABLE public.radiology_reports
  ADD COLUMN analysis_state text NOT NULL DEFAULT 'idle',
  ADD COLUMN analysis_total_images integer NOT NULL DEFAULT 0,
  ADD COLUMN analysis_completed_images integer NOT NULL DEFAULT 0,
  ADD COLUMN analysis_lease_token uuid,
  ADD COLUMN analysis_lease_expires_at timestamptz,
  ADD COLUMN analysis_pause_reason text NOT NULL DEFAULT '',
  ADD COLUMN analysis_resume_after timestamptz,
  ADD CONSTRAINT radiology_reports_analysis_state_check CHECK (analysis_state IN ('idle', 'processing', 'paused', 'failed', 'completed')),
  ADD CONSTRAINT radiology_reports_analysis_progress_check CHECK (analysis_total_images >= 0 AND analysis_completed_images >= 0 AND analysis_completed_images <= analysis_total_images);

CREATE TABLE public.radiology_report_analysis_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.radiology_reports(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  batch_index integer NOT NULL,
  image_ids uuid[] NOT NULL DEFAULT '{}',
  report_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT radiology_analysis_batch_index_positive CHECK (batch_index >= 0),
  CONSTRAINT radiology_analysis_batch_unique UNIQUE (report_id, batch_index)
);

GRANT SELECT ON public.radiology_report_analysis_batches TO authenticated;
GRANT ALL ON public.radiology_report_analysis_batches TO service_role;

ALTER TABLE public.radiology_report_analysis_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own radiology analysis batches"
  ON public.radiology_report_analysis_batches
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

CREATE INDEX radiology_analysis_batches_user_id_idx
  ON public.radiology_report_analysis_batches (user_id);