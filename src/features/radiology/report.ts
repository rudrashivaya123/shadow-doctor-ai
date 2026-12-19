import { getRadiologyTemplate } from "./templates";
import type { RadiologyReport, RadiologyReportData } from "./types";

export const AI_RADIOLOGY_DISCLAIMER = "AI-generated preliminary report. Requires review, correction and approval by a qualified medical professional before clinical use.";
export const MAX_RADIOLOGY_IMAGES = 2_000;
export const MAX_RADIOLOGY_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_RADIOLOGY_STUDY_BYTES = 200 * 1024 * 1024;

export function emptyRadiologyReport(templateId: string, indication = "", comparison = ""): RadiologyReportData {
  const template = getRadiologyTemplate(templateId);
  return {
    examination_name: template.examinationType,
    clinical_indication: indication,
    technique: template.technique,
    comparison,
    findings: template.findingSections.map((section) => ({ section, observations: "", interpretation: "" })),
    impression: [],
    recommendations: [],
    quality_assessment: "",
    limitations: [],
    critical_findings: [],
    specialist_review_required: true,
  };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function safeRadiologyReportData(value: unknown, templateId = "other"): RadiologyReportData {
  const fallback = emptyRadiologyReport(templateId);
  if (!value || typeof value !== "object") return fallback;
  const input = value as Partial<RadiologyReportData>;
  return {
    examination_name: typeof input.examination_name === "string" ? input.examination_name : fallback.examination_name,
    clinical_indication: typeof input.clinical_indication === "string" ? input.clinical_indication : fallback.clinical_indication,
    technique: typeof input.technique === "string" ? input.technique : fallback.technique,
    comparison: typeof input.comparison === "string" ? input.comparison : fallback.comparison,
    findings: Array.isArray(input.findings)
      ? input.findings.filter(Boolean).map((finding) => ({
          section: typeof finding.section === "string" ? finding.section : "Findings",
          observations: typeof finding.observations === "string" ? finding.observations : "",
          interpretation: typeof finding.interpretation === "string" ? finding.interpretation : "",
        }))
      : fallback.findings,
    impression: stringArray(input.impression),
    recommendations: stringArray(input.recommendations),
    quality_assessment: typeof input.quality_assessment === "string" ? input.quality_assessment : "",
    limitations: stringArray(input.limitations),
    critical_findings: stringArray(input.critical_findings),
    specialist_review_required: true,
  };
}

export function buildRadiologyReportText(report: RadiologyReport, data: RadiologyReportData, patientName = "Not named"): string {
  const patient = [
    `Name: ${patientName}`,
    `Age: ${report.patient_age ?? "Not provided"}`,
    `Sex: ${report.patient_sex || "Not provided"}`,
  ].join("\n");
  const findings = data.findings.map((finding) => `${finding.section}\nObservations: ${finding.observations}\nInterpretation: ${finding.interpretation}`).join("\n\n");
  return [
    AI_RADIOLOGY_DISCLAIMER,
    "",
    "PATIENT INFORMATION",
    patient,
    "",
    "EXAMINATION NAME",
    data.examination_name,
    "",
    "CLINICAL INDICATION",
    data.clinical_indication || "Not provided",
    "",
    "TECHNIQUE",
    data.technique,
    "",
    "COMPARISON WITH PREVIOUS STUDY",
    data.comparison || "No previous study provided for comparison",
    "",
    "FINDINGS",
    findings,
    "",
    "IMPRESSION",
    data.impression.length ? data.impression.map((item, index) => `${index + 1}. ${item}`).join("\n") : "No impression entered",
    "",
    "RECOMMENDATIONS",
    data.recommendations.length ? data.recommendations.map((item) => `- ${item}`).join("\n") : "No additional recommendations entered",
    "",
    "QUALITY ASSESSMENT",
    data.quality_assessment || "Not assessed",
    "",
    "LIMITATIONS",
    data.limitations.length ? data.limitations.map((item) => `- ${item}`).join("\n") : "No additional limitations entered",
    "",
    "URGENT HUMAN REVIEW FLAGS",
    data.critical_findings.length ? data.critical_findings.map((item) => `- ${item}`).join("\n") : "No potential critical finding was identified by the AI; clinical review remains mandatory.",
    "",
    "Qualified specialist review is required. This report is not independently signed or finalised by AI.",
  ].join("\n");
}

export function radiologyFileKind(file: File): "standard" | "dicom" | "unsupported" {
  const name = file.name.toLowerCase();
  if (name.endsWith(".dcm") || file.type === "application/dicom") return "dicom";
  if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "standard";
  return "unsupported";
}

async function readBytes(file: Blob, start: number, end: number): Promise<Uint8Array> {
  const slice = file.slice(start, end);
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("Could not read the selected file"));
    reader.readAsArrayBuffer(slice);
  });
  return new Uint8Array(buffer);
}

export async function validateRadiologyFile(file: File): Promise<string | null> {
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_RADIOLOGY_FILE_BYTES) return `${file.name} exceeds the 20 MB limit.`;
  const kind = radiologyFileKind(file);
  if (kind === "unsupported") return `${file.name} must be a JPG, PNG, WebP or DICOM file.`;
  try {
    if (kind === "dicom") {
      if (file.size < 132) return `${file.name} is not a valid DICOM Part 10 file.`;
      const bytes = await readBytes(file, 128, 132);
      if (String.fromCharCode(...bytes) !== "DICM") return `${file.name} is not a valid DICOM Part 10 file.`;
      return null;
    }
    const bytes = await readBytes(file, 0, 12);
    const isPng = bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!isPng && !isJpeg && !isWebp) return `${file.name} does not contain a valid image signature.`;
    return null;
  } catch {
    return `${file.name} could not be read.`;
  }
}
