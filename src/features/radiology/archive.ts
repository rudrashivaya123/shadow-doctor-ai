import { unzipSync } from "fflate";
import { MAX_RADIOLOGY_FILE_BYTES } from "./report";

export const MAX_DICOM_ZIP_BYTES = 100 * 1024 * 1024;
export const MAX_DICOM_ZIP_EXTRACTED_BYTES = 200 * 1024 * 1024;
export const MAX_DICOM_ZIP_ENTRIES = 2_000;

export interface ExtractedDicomFile {
  file: File;
  analysisNote: string;
}

export interface DicomZipExtractionResult {
  files: ExtractedDicomFile[];
  totalDicomFiles: number;
  omittedCount: number;
  selectionNote: string;
}

export function isDicomZip(file: File): boolean {
  return file.name.toLowerCase().endsWith(".zip") || ["application/zip", "application/x-zip-compressed"].includes(file.type);
}

export function selectEvenlySpaced<T>(items: T[], limit: number): T[] {
  if (limit <= 0) return [];
  if (items.length <= limit) return items;
  if (limit === 1) return [items[0]];
  return Array.from({ length: limit }, (_, index) => items[Math.round(index * (items.length - 1) / (limit - 1))]);
}

async function readArchiveBytes(file: File): Promise<Uint8Array> {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("The ZIP file could not be read."));
    reader.readAsArrayBuffer(file);
  });
  return new Uint8Array(buffer);
}

function hasDicomSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 132 && String.fromCharCode(...bytes.subarray(128, 132)) === "DICM";
}

function arrayBufferCopy(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function safeEntryName(path: string): string {
  const name = path.split("/").pop()?.replace(/[\u0000-\u001f\\]/g, "").trim() || "dicom-image";
  return name.slice(-180);
}

export async function extractDicomZip(file: File, limit: number): Promise<DicomZipExtractionResult> {
  if (!isDicomZip(file)) throw new Error("Choose a ZIP archive containing DICOM images.");
  if (file.size === 0) throw new Error(`${file.name} is empty.`);
  if (file.size > MAX_DICOM_ZIP_BYTES) throw new Error(`${file.name} exceeds the 100 MB ZIP limit.`);
  if (limit < 1) throw new Error("Remove an image before adding another DICOM ZIP study.");

  const archiveBytes = await readArchiveBytes(file);
  if (archiveBytes.length < 4 || archiveBytes[0] !== 0x50 || archiveBytes[1] !== 0x4b || archiveBytes[2] !== 0x03 || archiveBytes[3] !== 0x04) {
    throw new Error(`${file.name} is not a valid ZIP archive.`);
  }

  let entryCount = 0;
  let extractedBytes = 0;
  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(archiveBytes, {
      filter: (entry) => {
        if (entry.name.endsWith("/") || entry.name.startsWith("__MACOSX/")) return false;
        entryCount += 1;
        if (entryCount > MAX_DICOM_ZIP_ENTRIES) throw new Error("ZIP archives can contain at most 2,000 files.");
        extractedBytes += entry.originalSize;
        if (extractedBytes > MAX_DICOM_ZIP_EXTRACTED_BYTES) throw new Error("The extracted ZIP contents exceed the 200 MB safety limit.");
        return true;
      },
    });
  } catch (error) {
    if (error instanceof Error && /ZIP archives|extracted ZIP/.test(error.message)) throw error;
    throw new Error("This ZIP could not be extracted. Use a standard, unencrypted ZIP archive.");
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const dicomEntries = Object.entries(unzipped)
    .filter(([, bytes]) => hasDicomSignature(bytes))
    .sort(([left], [right]) => collator.compare(left, right))
    .map(([path, bytes], index) => ({ path, bytes, index }));

  if (!dicomEntries.length) throw new Error("No DICOM Part 10 images were found in this ZIP archive.");
  for (const entry of dicomEntries) {
    if (entry.bytes.byteLength > MAX_RADIOLOGY_FILE_BYTES) throw new Error(`${safeEntryName(entry.path)} exceeds the 20 MB DICOM file limit.`);
  }

  const selected = selectEvenlySpaced(dicomEntries, limit);
  const omittedCount = dicomEntries.length - selected.length;
  const selectionNote = omittedCount > 0
    ? `ZIP ${file.name}: ${selected.length} of ${dicomEntries.length} DICOM files were selected evenly by archive file order, including the first and last; ${omittedCount} were not analysed. Review the complete original study.`
    : `ZIP ${file.name}: all ${dicomEntries.length} DICOM file(s) were included for AI analysis.`;

  return {
    totalDicomFiles: dicomEntries.length,
    omittedCount,
    selectionNote,
    files: selected.map((entry) => ({
      file: new File([arrayBufferCopy(entry.bytes)], `${String(entry.index + 1).padStart(4, "0")}-${safeEntryName(entry.path)}`, { type: "application/dicom" }),
      analysisNote: `${selectionNote} Archive entry: ${entry.path.slice(0, 500)}.`,
    })),
  };
}
