DROP POLICY "Doctors can create own radiology reports" ON public.radiology_reports;
CREATE POLICY "Doctors can create own radiology reports"
ON public.radiology_reports FOR INSERT TO authenticated
WITH CHECK (
  user_id = (select auth.uid())
  AND (patient_id IS NULL OR EXISTS (
    SELECT 1 FROM public.patients p
    WHERE p.id = patient_id AND p.user_id = (select auth.uid())
  ))
);

DROP POLICY "Doctors can update own radiology reports" ON public.radiology_reports;
CREATE POLICY "Doctors can update own radiology reports"
ON public.radiology_reports FOR UPDATE TO authenticated
USING (
  user_id = (select auth.uid())
  AND (patient_id IS NULL OR EXISTS (
    SELECT 1 FROM public.patients p
    WHERE p.id = patient_id AND p.user_id = (select auth.uid())
  ))
)
WITH CHECK (
  user_id = (select auth.uid())
  AND (patient_id IS NULL OR EXISTS (
    SELECT 1 FROM public.patients p
    WHERE p.id = patient_id AND p.user_id = (select auth.uid())
  ))
);

DROP POLICY "Doctors can create own radiology images" ON public.radiology_report_images;
CREATE POLICY "Doctors can create own radiology images"
ON public.radiology_report_images FOR INSERT TO authenticated
WITH CHECK (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.radiology_reports r
    WHERE r.id = report_id AND r.user_id = (select auth.uid())
  )
);

DROP POLICY "Doctors can update own radiology images" ON public.radiology_report_images;
CREATE POLICY "Doctors can update own radiology images"
ON public.radiology_report_images FOR UPDATE TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.radiology_reports r
    WHERE r.id = report_id AND r.user_id = (select auth.uid())
  )
);

DROP POLICY "Doctors can create own radiology versions" ON public.radiology_report_versions;
CREATE POLICY "Doctors can create own radiology versions"
ON public.radiology_report_versions FOR INSERT TO authenticated
WITH CHECK (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.radiology_reports r
    WHERE r.id = report_id AND r.user_id = (select auth.uid())
  )
);

DROP POLICY "Doctors can update own radiology versions" ON public.radiology_report_versions;
CREATE POLICY "Doctors can update own radiology versions"
ON public.radiology_report_versions FOR UPDATE TO authenticated
USING (user_id = (select auth.uid()))
WITH CHECK (
  user_id = (select auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.radiology_reports r
    WHERE r.id = report_id AND r.user_id = (select auth.uid())
  )
);