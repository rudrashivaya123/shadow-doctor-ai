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

export async function readRadiologyGeneration(response: Response): Promise<RadiologyGenerationResult> {
  if (!response.ok) {
    throw await radiologyInvocationError({ context: response });
  }
  if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
    const data = await response.json();
    if (data.error) throw new Error(data.error);
    return data;
  }
  if (!response.body) throw new Error("Analysis connection was interrupted. Reopen the study to check saved progress before resuming.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let result: RadiologyGenerationResult | undefined;
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      if (done && pending.trim()) lines.push(pending);
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === "result") {
          if (event.status >= 400 || event.data.error) throw new Error(event.data.error || "Report generation failed. Completed batches are saved.");
          result = event.data;
        }
      }
      if (done) break;
    }
  } finally { reader.releaseLock(); }
  if (!result) throw new Error("Analysis connection was interrupted. Reopen the study to check saved progress before resuming.");
  return result;
}

export async function generateRadiologyReport(reportId: string, resume: boolean) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error("Please sign in again to generate a report.");
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/radiology-reports`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action: "generate", report_id: reportId, resume }),
  });
  return readRadiologyGeneration(response);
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
