ALTER TABLE public.radiology_report_images
  ADD COLUMN analysis_note text NOT NULL DEFAULT '';

ALTER TABLE public.radiology_report_images
  ADD CONSTRAINT radiology_report_images_analysis_note_length
  CHECK (char_length(analysis_note) <= 2000);