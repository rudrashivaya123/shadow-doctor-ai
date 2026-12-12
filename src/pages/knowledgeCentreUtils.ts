export const MAX_KNOWLEDGE_PDF_BYTES = 25_000_000;

export async function validateKnowledgePdf(file: File | null): Promise<string | null> {
  if (!file) return "Choose a PDF file first.";
  if (!file.name.toLowerCase().endsWith(".pdf")) return "Only PDF files are accepted.";
  if (file.size === 0) return "The selected PDF is empty.";
  if (file.size > MAX_KNOWLEDGE_PDF_BYTES) return "PDF files must be 25 MB or smaller.";

  let signature = "";
  try {
    signature = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(new Error("Could not read the file header"));
      reader.readAsText(file.slice(0, 5));
    });
  } catch {
    return "The selected file could not be checked. Choose a valid PDF.";
  }
  return signature.startsWith("%PDF-") ? null : "The selected file is not a valid PDF.";
}

export function canReviewVersion(sourceStatus: string | null | undefined, versionStatus: string): boolean {
  return sourceStatus === "approved" && versionStatus === "pending";
}

export function canApproveVerifiedCase(documentType: string, deidentified: boolean, rightsReviewed: boolean): boolean {
  return documentType !== "verified_case" || (deidentified && rightsReviewed);
}