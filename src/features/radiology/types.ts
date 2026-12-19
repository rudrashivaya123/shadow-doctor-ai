export type RadiologyModality = "X-ray" | "CT" | "MRI" | "Other";
export type RadiologyLanguage = "en" | "hi";
export type RadiologyDetailLevel = "concise" | "detailed";
export type RadiologyReportStatus = "draft" | "uploading" | "processing" | "generated" | "approved" | "failed";

export interface RadiologyFinding {
  section: string;
  observations: string;
  interpretation: string;
}

export interface RadiologyReportData {
  examination_name: string;
  clinical_indication: string;
  technique: string;
  comparison: string;
  findings: RadiologyFinding[];
  impression: string[];
  recommendations: string[];
  quality_assessment: string;
  limitations: string[];
  critical_findings: string[];
  specialist_review_required: true;
}

export interface RadiologyReport {
  id: string;
  user_id: string;
  patient_id: string | null;
  patient_name?: string;
  template_id: string;
  modality: RadiologyModality;
  body_part: string;
  examination_type: string;
  view_sequence: string;
  patient_age: number | null;
  patient_sex: string;
  clinical_indication: string;
  comparison: string;
  detail_level: RadiologyDetailLevel;
  language: RadiologyLanguage;
  status: RadiologyReportStatus;
  analysis_state: "idle" | "processing" | "paused" | "failed" | "completed";
  analysis_total_images: number;
  analysis_completed_images: number;
  analysis_pause_reason: string;
  analysis_resume_after: string | null;
  report_data: Partial<RadiologyReportData> | null;
  ai_model: string | null;
  generation_error: string;
  approved_at: string | null;
  consent_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RadiologyReportImage {
  id: string;
  report_id: string;
  original_name: string;
  mime_type: string;
  storage_path: string;
  rendered_storage_path: string | null;
  size_bytes: number;
  analysis_note: string;
  upload_status: "pending" | "ready" | "failed";
  sort_order: number;
  preview_url?: string;
}

export interface RadiologyReportVersion {
  id: string;
  report_id: string;
  version_number: number;
  source: "ai" | "doctor" | "approval";
  report_data: RadiologyReportData;
  created_at: string;
}

export interface RadiologyReportBundle {
  report: RadiologyReport;
  images: RadiologyReportImage[];
  versions: RadiologyReportVersion[];
}

export interface PendingRadiologyFile {
  localId: string;
  file: File;
  renderedBlob: Blob | null;
  previewUrl: string;
  conversionNote: string;
  analysisNote: string;
}

export interface RadiologyAnalysisProgress {
  completedImages: number;
  totalImages: number;
  finalising: boolean;
}

export type RadiologyGenerationResult =
  | { analysis_complete: false; completed_images: number; total_images: number; finalising: boolean }
  | ({ analysis_complete: true } & RadiologyReportBundle);
