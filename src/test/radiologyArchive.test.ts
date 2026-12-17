import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { extractDicomZip } from "@/features/radiology/archive";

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

describe("complete DICOM ZIP study upload", () => {
  it("keeps every DICOM file, including extensionless entries", async () => {
    const entries: Record<string, Uint8Array> = { DICOMDIR: new Uint8Array([1, 2, 3]) };
    for (let index = 1; index <= 112; index += 1) entries[`series/image${index}`] = dicomBytes(index);
    const result = await extractDicomZip(archiveFile(entries));
    expect(result.totalDicomFiles).toBe(112);
    expect(result.files).toHaveLength(112);
    expect(result.files[0].file.name).toBe("0001-image1");
    expect(result.files[111].file.name).toBe("0112-image112");
    expect(result.files.every((item) => item.file.type === "application/dicom")).toBe(true);
    expect(result.coverageNote).toContain("all 112 DICOM files will be analysed");
  });

  it("rejects insufficient capacity instead of silently selecting a subset", async () => {
    const archive = archiveFile({ "1.dcm": dicomBytes(1), "2.dcm": dicomBytes(2), "3.dcm": dicomBytes(3), "4.dcm": dicomBytes(4) });
    await expect(extractDicomZip(archive, 3)).rejects.toThrow("No files were omitted automatically");
  });

  it("rejects ZIP archives that contain no DICOM Part 10 images", async () => {
    const archive = archiveFile({ "readme.txt": new Uint8Array([1, 2, 3]) });
    await expect(extractDicomZip(archive)).rejects.toThrow("No DICOM Part 10 images");
  });
});
