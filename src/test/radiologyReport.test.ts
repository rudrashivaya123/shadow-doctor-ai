import { describe, expect, it } from "vitest";
import { RADIOLOGY_TEMPLATES } from "@/features/radiology/templates";
import {
  AI_RADIOLOGY_DISCLAIMER,
  buildRadiologyReportText,
  emptyRadiologyReport,
  safeRadiologyReportData,
  validateRadiologyFile,
} from "@/features/radiology/report";
import type { RadiologyReport } from "@/features/radiology/types";

const report: RadiologyReport = {
  id: "report-1",
  user_id: "user-1",
  patient_id: "patient-1",
  template_id: "chest-xray",
  modality: "X-ray",
  body_part: "Chest",
  examination_type: "Chest radiograph",
  view_sequence: "PA",
  patient_age: 45,
  patient_sex: "Female",
  clinical_indication: "Cough",
  comparison: "",
  detail_level: "concise",
  language: "en",
  status: "generated",
  analysis_state: "completed",
  analysis_total_images: 1,
  analysis_completed_images: 1,
  analysis_pause_reason: "",
  analysis_resume_after: null,
  report_data: null,
  ai_model: null,
  generation_error: "",
  approved_at: null,
  consent_confirmed_at: null,
  created_at: "2026-12-13T00:00:00Z",
  updated_at: "2026-12-13T00:00:00Z",
};

describe("radiology report safeguards", () => {
  it("provides every requested specialised template with examination-specific sections", () => {
    expect(RADIOLOGY_TEMPLATES.map((template) => template.id)).toEqual([
      "chest-xray", "xray-spine", "xray-pelvis", "xray-abdomen", "xray-extremity",
      "ct-brain", "ct-chest", "ct-abdomen-pelvis", "mri-brain", "mri-spine", "mri-joint", "other",
    ]);
    for (const template of RADIOLOGY_TEMPLATES) expect(template.findingSections.length).toBeGreaterThan(2);
  });

  it("labels every exported report and includes all mandatory sections", () => {
    const data = emptyRadiologyReport("chest-xray", "Cough", "");
    data.impression = ["No definitive diagnosis is made."];
    const text = buildRadiologyReportText(report, data, "Test Patient");
    expect(text).toContain(AI_RADIOLOGY_DISCLAIMER);
    for (const heading of ["PATIENT INFORMATION", "EXAMINATION NAME", "CLINICAL INDICATION", "TECHNIQUE", "COMPARISON WITH PREVIOUS STUDY", "FINDINGS", "IMPRESSION", "RECOMMENDATIONS"]) {
      expect(text).toContain(heading);
    }
    expect(text).toContain("Observations:");
    expect(text).toContain("Interpretation:");
    expect(text).toContain("not independently signed or finalised by AI");
  });

  it("defaults every collection field to a safe empty array", () => {
    const safe = safeRadiologyReportData({ examination_name: "CT brain" }, "ct-brain");
    expect(safe.impression).toEqual([]);
    expect(safe.recommendations).toEqual([]);
    expect(safe.limitations).toEqual([]);
    expect(safe.critical_findings).toEqual([]);
    expect(safe.specialist_review_required).toBe(true);
  });

  it("rejects a renamed text file and accepts a valid PNG signature", async () => {
    const invalid = new File([new Uint8Array([1, 2, 3, 4])], "scan.png", { type: "image/png" });
    expect(await validateRadiologyFile(invalid)).toContain("valid image signature");
    const valid = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0])], "scan.png", { type: "image/png" });
    expect(await validateRadiologyFile(valid)).toBeNull();
  });
});
