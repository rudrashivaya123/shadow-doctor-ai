import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { extractDicomZip, selectEvenlySpaced } from "@/features/radiology/archive";

function dicomBytes(marker: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(140));
  bytes.set([68, 73, 67, 77], 128);
  bytes[139] = marker;
  return bytes;
}

function archiveFile(entries: Record<string, Uint8Array>): File {
  const zipped = zipSync(entries);
  const buffer = new ArrayBuffer(zipped.byteLength);
  new Uint8Array(buffer).set(zipped);
  return new File([buffer], "brain-study.zip", { type: "application/zip" });
}

describe("DICOM ZIP study upload", () => {
  it("selects representative images across the archive instead of only the first files", () => {
    expect(selectEvenlySpaced([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 5)).toEqual([1, 4, 7, 9, 12]);
    expect(selectEvenlySpaced([1, 2, 3], 5)).toEqual([1, 2, 3]);
  });

  it("extracts extensionless DICOM files and records omitted slices", async () => {
    const archive = archiveFile({
      "DICOMDIR": new Uint8Array([1, 2, 3]),
      "series/image1": dicomBytes(1),
      "series/image2": dicomBytes(2),
      "series/image3": dicomBytes(3),
      "series/image4": dicomBytes(4),
      "series/image5": dicomBytes(5),
      "series/image6": dicomBytes(6),
      "series/image7": dicomBytes(7),
    });
    const result = await extractDicomZip(archive, 3);
    expect(result.totalDicomFiles).toBe(7);
    expect(result.omittedCount).toBe(4);
    expect(result.files.map((item) => item.file.name)).toEqual(["0001-image1", "0004-image4", "0007-image7"]);
    expect(result.files.every((item) => item.file.type === "application/dicom")).toBe(true);
    expect(result.selectionNote).toContain("3 of 7 DICOM files");
    expect(result.selectionNote).toContain("Review the complete original study");
  });

  it("rejects ZIP archives that contain no DICOM Part 10 images", async () => {
    const archive = archiveFile({ "readme.txt": new Uint8Array([1, 2, 3]) });
    await expect(extractDicomZip(archive, 5)).rejects.toThrow("No DICOM Part 10 images");
  });
});
