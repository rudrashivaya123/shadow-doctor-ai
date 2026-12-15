import { describe, expect, it } from "vitest";
import { decodeDicomFirstFrame, windowDicomValue } from "@/features/radiology/dicom";
import { validateRadiologyFile } from "@/features/radiology/report";

function ascii(value: string) {
  return Array.from(value).map((character) => character.charCodeAt(0));
}

function dicomElement(target: number[], group: number, element: number, vr: string, value: number[]) {
  target.push(group & 255, group >> 8, element & 255, element >> 8, ...ascii(vr));
  if (["OB", "OW", "OF", "SQ", "UT", "UN"].includes(vr)) {
    target.push(0, 0, value.length & 255, (value.length >> 8) & 255, (value.length >> 16) & 255, (value.length >> 24) & 255);
  } else {
    target.push(value.length & 255, value.length >> 8);
  }
  target.push(...value);
}

function unsignedShort(value: number) {
  return [value & 255, value >> 8];
}

function sampleDicom(): Uint8Array<ArrayBuffer> {
  const bytes = new Array(128).fill(0);
  bytes.push(...ascii("DICM"));
  const syntax = ascii("1.2.840.10008.1.2.1\0");
  dicomElement(bytes, 0x0002, 0x0010, "UI", syntax);
  dicomElement(bytes, 0x0028, 0x0002, "US", unsignedShort(1));
  dicomElement(bytes, 0x0028, 0x0004, "CS", ascii("MONOCHROME2 "));
  dicomElement(bytes, 0x0028, 0x0008, "IS", ascii("2 "));
  dicomElement(bytes, 0x0028, 0x0010, "US", unsignedShort(2));
  dicomElement(bytes, 0x0028, 0x0011, "US", unsignedShort(2));
  dicomElement(bytes, 0x0028, 0x0100, "US", unsignedShort(8));
  dicomElement(bytes, 0x0028, 0x0103, "US", unsignedShort(0));
  dicomElement(bytes, 0x0028, 0x1050, "DS", ascii("128 "));
  dicomElement(bytes, 0x0028, 0x1051, "DS", ascii("256 "));
  dicomElement(bytes, 0x7fe0, 0x0010, "OB", [0, 64, 128, 255]);
  const buffer = new ArrayBuffer(bytes.length);
  const result = new Uint8Array(buffer);
  result.set(bytes);
  return result;
}

describe("DICOM first-frame conversion", () => {
  it("decodes actual uncompressed DICOM pixels and retains the frame-count limitation", () => {
    const decoded = decodeDicomFirstFrame(sampleDicom());
    expect(decoded.rows).toBe(2);
    expect(decoded.columns).toBe(2);
    expect(decoded.frames).toBe(2);
    expect(Array.from(decoded.pixels)).toEqual([
      0, 0, 0, 255,
      64, 64, 64, 255,
      128, 128, 128, 255,
      255, 255, 255, 255,
    ]);
  });

  it("supports MONOCHROME1 inversion without fabricating image values", () => {
    expect(windowDicomValue(0, 128, 256, true)).toBe(255);
    expect(windowDicomValue(255, 128, 256, true)).toBe(0);
  });

  it("validates the DICOM Part 10 signature", async () => {
    const file = new File([sampleDicom()], "study.dcm", { type: "application/dicom" });
    expect(await validateRadiologyFile(file)).toBeNull();
  });
});
