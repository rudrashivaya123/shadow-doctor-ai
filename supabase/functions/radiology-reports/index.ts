import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { GatewayError, streamResponse } from "npm:@lovable.dev/ai-gateway";
import type {} from "../_shared/ai-gateway/models.d.ts";
import {
  buildRadiologyPrompt,
  radiologyActionSchema,
  RADIOLOGY_SYSTEM_PROMPT,
  REPORT_JSON_SCHEMA,
  reportDataSchema,
  TEMPLATE_SECTIONS,
} from "./report-contract.ts";

const BUCKET = "radiology-images";
const MODEL = "openai/gpt-6-astra";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 5;
const generationLimits = new Map<string, { count: number; resetAt: number }>();

type AdminClient = SupabaseClient;
type ReportRow = Record<string, unknown> & { id: string; user_id: string; template_id: string; patient_id: string | null };

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function authenticate(req: Request) {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error } = await client.auth.getUser();
  return error || !user ? null : user;
}

async function subscriptionAllowed(admin: AdminClient, userId: string) {
  const { data, error } = await admin.from("subscriptions").select("plan_status, subscription_end_date").eq("user_id", userId).maybeSingle();
  if (error || !data) return false;
  if (data.plan_status === "active") return true;
  const expired = new Date(data.subscription_end_date).getTime() <= Date.now();
  if (expired && data.plan_status === "trial") {
    await admin.from("subscriptions").update({ plan_status: "expired", updated_at: new Date().toISOString() }).eq("user_id", userId).eq("plan_status", "trial");
  }
  return !expired;
}

function generationRateAllowed(userId: string) {
  const now = Date.now();
  const current = generationLimits.get(userId);
  if (!current || current.resetAt <= now) {
    generationLimits.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (current.count >= RATE_MAX) return false;
  current.count += 1;
  return true;
}

async function ownedReport(admin: AdminClient, reportId: string, userId: string): Promise<ReportRow | null> {
  const { data, error } = await admin.from("radiology_reports").select("*").eq("id", reportId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Could not read the radiology report.");
  return data as ReportRow | null;
}

async function createVersion(admin: AdminClient, report: ReportRow, data: unknown, source: "ai" | "doctor" | "approval") {
  const { data: latest } = await admin.from("radiology_report_versions").select("version_number").eq("report_id", report.id).order("version_number", { ascending: false }).limit(1).maybeSingle();
  const { error } = await admin.from("radiology_report_versions").insert({
    report_id: report.id,
    user_id: report.user_id,
    version_number: (latest?.version_number ?? 0) + 1,
    source,
    report_data: data,
  });
  if (error) throw new Error("Could not save the report version.");
}

async function reportBundle(admin: AdminClient, report: ReportRow) {
  const [{ data: images, error: imagesError }, { data: versions, error: versionsError }] = await Promise.all([
    admin.from("radiology_report_images").select("id, report_id, original_name, mime_type, storage_path, rendered_storage_path, size_bytes, analysis_note, upload_status, sort_order").eq("report_id", report.id).order("sort_order"),
    admin.from("radiology_report_versions").select("id, report_id, version_number, source, report_data, created_at").eq("report_id", report.id).order("version_number", { ascending: false }),
  ]);
  if (imagesError || versionsError) throw new Error("Could not load report history.");
  const imagesWithUrls = await Promise.all((images ?? []).map(async (image) => {
    const path = image.rendered_storage_path || image.storage_path;
    const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, 3600);
    return { ...image, preview_url: data?.signedUrl };
  }));
  let patientName: string | undefined;
  if (report.patient_id) {
    const { data: patient } = await admin.from("patients").select("name").eq("id", report.patient_id).eq("user_id", report.user_id).maybeSingle();
    patientName = patient?.name;
  }
  return { report: { ...report, patient_name: patientName }, images: imagesWithUrls, versions: versions ?? [] };
}

function normaliseDoctorData(report: ReportRow, input: unknown) {
  const parsed = reportDataSchema.safeParse(input);
  if (!parsed.success) throw new Error("The report contains missing or invalid structured fields.");
  const data = parsed.data;
  const requiredSections = TEMPLATE_SECTIONS[report.template_id] ?? TEMPLATE_SECTIONS.other;
  const findings = requiredSections.map((section) => {
    const existing = data.findings.find((finding) => finding.section.toLowerCase() === section.toLowerCase());
    return existing ?? { section, observations: "Not assessable from the supplied image(s).", interpretation: "No interpretation can be made for this section." };
  });
  return {
    ...data,
    findings,
    clinical_indication: String(report.clinical_indication || "Not provided"),
    comparison: String(report.comparison || "No previous study provided for comparison"),
    specialist_review_required: true as const,
  };
}

async function validateStoredImage(admin: AdminClient, path: string, kind: "dicom" | "image") {
  const { data: blob, error } = await admin.storage.from(BUCKET).download(path);
  if (error || !blob || blob.size === 0 || blob.size > MAX_FILE_BYTES) throw new Error("An uploaded image is missing, empty or too large.");
  const bytes = new Uint8Array(await blob.slice(0, 132).arrayBuffer());
  if (kind === "dicom") {
    if (bytes.length < 132 || String.fromCharCode(...bytes.slice(128, 132)) !== "DICM") throw new Error("An uploaded DICOM file is invalid.");
  } else {
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const webp = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!png && !jpeg && !webp) throw new Error("An uploaded image has an invalid file signature.");
  }
  return blob;
}

async function verifiedImages(admin: AdminClient, report: ReportRow) {
  const { data: images, error } = await admin.from("radiology_report_images").select("*").eq("report_id", report.id).order("sort_order");
  if (error || !images?.length || images.length > 5) throw new Error("Between one and five uploaded images are required.");
  const verified = [];
  for (const image of images) {
    const originalBlob = await validateStoredImage(admin, image.storage_path, image.mime_type === "application/dicom" ? "dicom" : "image");
    const analysisPath = image.rendered_storage_path || image.storage_path;
    const blob = image.rendered_storage_path
      ? await validateStoredImage(admin, analysisPath, "image")
      : originalBlob;
    await admin.from("radiology_report_images").update({ upload_status: "ready", size_bytes: originalBlob.size }).eq("id", image.id);
    verified.push({
      blob,
      mime: image.rendered_storage_path ? "image/png" : image.mime_type,
      note: image.analysis_note || (image.rendered_storage_path ? `${image.original_name}: DICOM first frame only` : image.original_name),
    });
  }
  return verified;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

async function generateWithAi(report: ReportRow, images: { blob: Blob; mime: string; note: string }[]) {
  const content: Array<{ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "high" }> = [{
    type: "input_text",
    text: buildRadiologyPrompt({
      ...report,
      image_count: images.length,
      dicom_notes: images.filter((image) => image.note.includes("DICOM")).map((image) => image.note).join("; "),
    }),
  }];
  for (const image of images) {
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    content.push({ type: "input_image", image_url: `data:${image.mime};base64,${bytesToBase64(bytes)}`, detail: "high" });
  }
  const stream = await streamResponse({
    model: MODEL,
    instructions: RADIOLOGY_SYSTEM_PROMPT,
    input: [{ role: "user", content }],
    reasoning: { effort: "high" },
    text: { format: { type: "json_schema", name: "radiology_report", schema: REPORT_JSON_SCHEMA, strict: true } },
  });
  let output = "";
  let refusal = "";
  let incomplete = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") output += event.delta;
    if (event.type === "response.refusal.delta") refusal += event.delta;
    if (event.type === "response.incomplete") incomplete = event.response.incomplete_details?.reason ?? "incomplete";
  }
  if (refusal) throw new Error(`The AI could not produce this report: ${refusal}`);
  if (incomplete || !output) throw new Error("The AI returned an incomplete report. No report was saved.");
  let parsedJson: unknown;
  try { parsedJson = JSON.parse(output); } catch { throw new Error("The AI returned an unreadable report. No report was saved."); }
  return normaliseDoctorData(report, parsedJson);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  let admin: AdminClient | undefined;
  let activeReport: ReportRow | null = null;
  try {
    const user = await authenticate(req);
    if (!user) return response({ error: "Authentication required" }, 401);
    admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (!await subscriptionAllowed(admin, user.id)) {
      return response({ error: "Your free trial has ended. Upgrade to continue.", code: "TRIAL_EXPIRED" }, 403);
    }
    let raw: unknown;
    try { raw = await req.json(); } catch { return response({ error: "Invalid JSON body" }, 400); }
    const parsed = radiologyActionSchema.safeParse(raw);
    if (!parsed.success) return response({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, 400);
    const body = parsed.data;

    if (body.action === "list") {
      const { data: reports, error } = await admin.from("radiology_reports").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error("Could not load radiology history.");
      const patientIds = [...new Set((reports ?? []).map((report) => report.patient_id).filter(Boolean))];
      const { data: patients } = patientIds.length ? await admin.from("patients").select("id, name").in("id", patientIds).eq("user_id", user.id) : { data: [] };
      const names = new Map((patients ?? []).map((patient) => [patient.id, patient.name]));
      return response({ reports: (reports ?? []).map((report) => ({ ...report, patient_name: report.patient_id ? names.get(report.patient_id) : undefined })) });
    }

    if (body.action === "create") {
      const { data: patient, error: patientError } = await admin.from("patients").select("id").eq("id", body.patient_id).eq("user_id", user.id).maybeSingle();
      if (patientError || !patient) return response({ error: "Select a valid patient from your records." }, 400);
      const { data: report, error } = await admin.from("radiology_reports").insert({
        user_id: user.id,
        patient_id: body.patient_id,
        consent_confirmed_at: new Date().toISOString(),
        template_id: body.template_id,
        modality: body.modality,
        body_part: body.body_part,
        examination_type: body.examination_type,
        view_sequence: body.view_sequence,
        patient_age: body.patient_age,
        patient_sex: body.patient_sex,
        clinical_indication: body.clinical_indication,
        comparison: body.comparison,
        detail_level: body.detail_level,
        language: body.language,
        status: "draft",
      }).select("*").single();
      if (error) throw new Error("Could not create the radiology report.");
      return response({ report });
    }

    if (!("report_id" in body)) return response({ error: "A report ID is required." }, 400);
    activeReport = await ownedReport(admin, body.report_id, user.id);
    if (!activeReport) return response({ error: "Report not found." }, 404);

    if (body.action === "get") return response(await reportBundle(admin, activeReport));

    if (body.action === "delete") {
      const { data: images } = await admin.from("radiology_report_images").select("storage_path, rendered_storage_path").eq("report_id", activeReport.id);
      const paths = (images ?? []).flatMap((image) => [image.storage_path, image.rendered_storage_path].filter((path): path is string => Boolean(path)));
      if (paths.length) {
        const { error } = await admin.storage.from(BUCKET).remove(paths);
        if (error) throw new Error("Could not remove the private study images.");
      }
      const { error } = await admin.from("radiology_reports").delete().eq("id", activeReport.id).eq("user_id", user.id);
      if (error) throw new Error("Could not delete the radiology report.");
      return response({ deleted: true });
    }

    if (body.action === "prepare_uploads") {
      const { count } = await admin.from("radiology_report_images").select("id", { count: "exact", head: true }).eq("report_id", activeReport.id);
      if ((count ?? 0) > 0) return response({ error: "Images have already been prepared for this study. Open it to regenerate the report." }, 409);
      const uploads = [];
      for (let index = 0; index < body.images.length; index += 1) {
        const image = body.images[index];
        const isDicom = image.mime_type === "application/dicom";
        const basePath = `${user.id}/${activeReport.id}/${crypto.randomUUID()}`;
        const storagePath = `${basePath}.${isDicom ? "dcm" : image.mime_type.split("/")[1]}`;
        const renderedPath = isDicom ? `${basePath}-first-frame.png` : null;
        const { data: originalUpload, error: originalError } = await admin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
        if (originalError) throw new Error("Could not prepare a secure image upload.");
        let renderedUpload = null;
        if (renderedPath) {
          const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(renderedPath);
          if (error) throw new Error("Could not prepare the DICOM preview upload.");
          renderedUpload = data;
        }
        const { data: row, error } = await admin.from("radiology_report_images").insert({
          report_id: activeReport.id,
          user_id: user.id,
          original_name: image.original_name,
          mime_type: image.mime_type,
          storage_path: storagePath,
          rendered_storage_path: renderedPath,
          size_bytes: image.size_bytes,
          analysis_note: image.analysis_note,
          upload_status: "pending",
          sort_order: index,
        }).select("id").single();
        if (error) throw new Error("Could not save the image reference.");
        uploads.push({
          image_id: row.id,
          storage_path: storagePath,
          upload_token: originalUpload.token,
          rendered_storage_path: renderedPath,
          rendered_upload_token: renderedUpload?.token ?? null,
        });
      }
      await admin.from("radiology_reports").update({ status: "uploading", updated_at: new Date().toISOString() }).eq("id", activeReport.id);
      return response({ uploads });
    }

    if (body.action === "save" || body.action === "approve") {
      if (activeReport.status === "processing" || activeReport.status === "uploading") return response({ error: "Wait for image analysis to finish before saving." }, 409);
      const reportData = normaliseDoctorData(activeReport, body.report_data);
      if (body.action === "approve") {
        if (reportData.findings.some((finding) => !finding.observations.trim()) || !reportData.impression.some((item) => item.trim())) {
          return response({ error: "Complete the findings and impression before approving the report." }, 400);
        }
      }
      const approved = body.action === "approve";
      const { data: updated, error } = await admin.from("radiology_reports").update({
        report_data: reportData,
        status: approved ? "approved" : "generated",
        approved_at: approved ? new Date().toISOString() : null,
        generation_error: "",
        updated_at: new Date().toISOString(),
      }).eq("id", activeReport.id).select("*").single();
      if (error) throw new Error("Could not save the report.");
      await createVersion(admin, activeReport, reportData, approved ? "approval" : "doctor");
      return response(await reportBundle(admin, updated as ReportRow));
    }

    if (!generationRateAllowed(user.id)) return response({ error: "Image analysis limit reached. Please wait one minute." }, 429);
    if (activeReport.status === "processing") return response({ error: "This study is already being analysed." }, 409);
    await admin.from("radiology_reports").update({ status: "processing", generation_error: "", approved_at: null, updated_at: new Date().toISOString() }).eq("id", activeReport.id);
    try {
      const images = await verifiedImages(admin, activeReport);
      const reportData = await generateWithAi(activeReport, images);
      const dicomNotes = images.filter((image) => image.note.includes("DICOM")).map((image) => image.note);
      if (dicomNotes.length) reportData.limitations = [...new Set([...reportData.limitations, ...dicomNotes])].slice(0, 15);
      const { data: updated, error } = await admin.from("radiology_reports").update({
        report_data: reportData,
        status: "generated",
        ai_model: MODEL,
        generation_error: "",
        approved_at: null,
        updated_at: new Date().toISOString(),
      }).eq("id", activeReport.id).select("*").single();
      if (error) throw new Error("Could not save the generated report.");
      await createVersion(admin, activeReport, reportData, "ai");
      return response(await reportBundle(admin, updated as ReportRow));
    } catch (error) {
      const gatewayError = error instanceof GatewayError ? error : null;
      const message = gatewayError?.code === "payment_required"
        ? "AI usage is unavailable until workspace credits are restored."
        : gatewayError?.code === "rate_limited"
          ? "The AI service is busy. Please wait before trying again."
          : error instanceof Error && !/SQL|key|token|secret/i.test(error.message)
            ? error.message
            : "The report could not be generated. Please try again later.";
      await admin.from("radiology_reports").update({ status: "failed", generation_error: message.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", activeReport.id);
      const status = gatewayError?.code === "payment_required" ? 402 : gatewayError?.code === "rate_limited" ? 429 : 422;
      return response({ error: message }, status);
    }
  } catch (error) {
    console.error("Radiology report request failed", error instanceof Error ? error.message : "Unknown error");
    return response({ error: error instanceof Error && !/SQL|key|token|secret/i.test(error.message) ? error.message : "The radiology request could not be completed." }, 500);
  }
});
