ALTER TABLE public.medical_documents
  ADD COLUMN deidentified boolean NOT NULL DEFAULT false,
  ADD COLUMN rights_reviewed boolean NOT NULL DEFAULT false;
ALTER TABLE public.medical_documents
  ADD CONSTRAINT verified_cases_must_be_deidentified_and_rights_reviewed
  CHECK (document_type <> 'verified_case' OR (deidentified AND rights_reviewed));
CREATE UNIQUE INDEX medical_document_versions_content_sha256_unique_idx
  ON public.medical_document_versions (content_sha256)
  WHERE content_sha256 IS NOT NULL;