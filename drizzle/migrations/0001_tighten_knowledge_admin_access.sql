CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE POLICY "Knowledge sources are server-managed"
  ON public.medical_sources FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY "Knowledge documents are server-managed"
  ON public.medical_documents FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY "Knowledge versions are server-managed"
  ON public.medical_document_versions FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY "Knowledge processing jobs are server-managed"
  ON public.document_processing_jobs FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
CREATE POLICY "Knowledge audit logs are server-managed"
  ON public.knowledge_audit_logs FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);