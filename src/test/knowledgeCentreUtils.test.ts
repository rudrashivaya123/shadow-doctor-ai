import { describe, expect, it } from "vitest";
import { canApproveVerifiedCase, canReviewVersion, MAX_KNOWLEDGE_PDF_BYTES, validateKnowledgePdf } from "@/pages/knowledgeCentreUtils";

describe("Knowledge Centre safeguards", () => {
  it("accepts a PDF only when its name and file signature agree", async () => {
    const pdf = new File(["%PDF-1.7\ncontent"], "guideline.pdf", { type: "application/pdf" });
    await expect(validateKnowledgePdf(pdf)).resolves.toBeNull();
    const renamedText = new File(["not a PDF"], "guideline.pdf", { type: "application/pdf" });
    await expect(validateKnowledgePdf(renamedText)).resolves.toBe("The selected file is not a valid PDF.");
  });

  it("rejects PDFs larger than the private bucket limit", async () => {
    const oversized = {
      name: "large.pdf",
      size: MAX_KNOWLEDGE_PDF_BYTES + 1,
      slice: () => new Blob(["%PDF-"]).slice(0, 5),
    } as File;
    await expect(validateKnowledgePdf(oversized)).resolves.toBe("PDF files must be 25 MB or smaller.");
  });

  it("allows document review only after its source is approved and while pending", () => {
    expect(canReviewVersion("pending", "pending")).toBe(false);
    expect(canReviewVersion("rejected", "pending")).toBe(false);
    expect(canReviewVersion("approved", "approved")).toBe(false);
    expect(canReviewVersion("approved", "pending")).toBe(true);
  });

  it("requires de-identification and rights review before verified-case approval", () => {
    expect(canApproveVerifiedCase("verified_case", false, false)).toBe(false);
    expect(canApproveVerifiedCase("verified_case", true, false)).toBe(false);
    expect(canApproveVerifiedCase("verified_case", true, true)).toBe(true);
    expect(canApproveVerifiedCase("research", false, false)).toBe(true);
  });
});