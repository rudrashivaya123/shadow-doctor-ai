import { supabase } from "@/integrations/supabase/client";
import type { RadiologyGenerationResult, RadiologyReport, RadiologyReportBundle, RadiologyReportData } from "./types";

export async function radiologyInvocationError(error: unknown): Promise<Error> {
  const fallback = error instanceof Error ? error.message : "The radiology service could not be reached.";
  const context = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (context?.json) {
    try {
      const body = await context.json() as { error?: unknown; message?: unknown };
      const message = typeof body.error === "string" ? body.error : typeof body.message === "string" ? body.message : "";
      if (message) return new Error(message);
    } catch { /* Use the SDK message when the error response has no JSON body. */ }
  }
  return new Error(fallback);
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("radiology-reports", { body });
  if (data?.error) throw new Error(data.error);
  if (error) throw await radiologyInvocationError(error);
  return data as T;
}

export function listRadiologyReports() {
  return invoke<{ reports: RadiologyReport[] }>({ action: "list" });
}

export function getRadiologyReport(reportId: string) {
  return invoke<RadiologyReportBundle>({ action: "get", report_id: reportId });
}

export function createRadiologyReport(input: Record<string, unknown>) {
  return invoke<{ report: RadiologyReport }>({ action: "create", ...input });
}

export interface PreparedRadiologyUpload {
  image_id: string;
  storage_path: string;
  upload_token: string;
  rendered_storage_path: string | null;
  rendered_upload_token: string | null;
}

export function prepareRadiologyUploads(reportId: string, images: Record<string, unknown>[]) {
  return invoke<{ uploads: PreparedRadiologyUpload[] }>({ action: "prepare_uploads", report_id: reportId, images });
}

export async function uploadRadiologyFile(path: string, token: string, file: Blob, contentType: string) {
  const { error } = await supabase.storage.from("radiology-images").uploadToSignedUrl(path, token, file, { contentType });
  if (error) throw new Error(error.message || "Image upload failed.");
}

export function generateRadiologyReport(reportId: string, resume: boolean) {
  return invoke<RadiologyGenerationResult>({ action: "generate", report_id: reportId, resume });
}

export function deleteRadiologyReport(reportId: string) {
  return invoke<{ deleted: true }>({ action: "delete", report_id: reportId });
}

export function saveRadiologyReport(reportId: string, reportData: RadiologyReportData) {
  return invoke<RadiologyReportBundle>({ action: "save", report_id: reportId, report_data: reportData });
}

export function approveRadiologyReport(reportId: string, reportData: RadiologyReportData) {
  return invoke<RadiologyReportBundle>({ action: "approve", report_id: reportId, report_data: reportData, attestation: true });
}
