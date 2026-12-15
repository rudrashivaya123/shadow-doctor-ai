import { parseDicom } from "dicom-parser";

const UNCOMPRESSED_SYNTAXES = new Set([
  "1.2.840.10008.1.2",
  "1.2.840.10008.1.2.1",
  "1.2.840.10008.1.2.2",
]);

function firstNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value?.split("\\")[0]);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function windowDicomValue(value: number, center: number, width: number, invert: boolean): number {
  const scaled = width > 1 ? ((value - (center - 0.5)) / (width - 1) + 0.5) * 255 : value;
  const clamped = Math.max(0, Math.min(255, Math.round(scaled)));
  return invert ? 255 - clamped : clamped;
}

export interface DicomConversionResult {
  blob: Blob;
  note: string;
}

export interface DecodedDicomFrame {
  pixels: Uint8ClampedArray<ArrayBuffer>;
  columns: number;
  rows: number;
  frames: number;
}

export function decodeDicomFirstFrame(bytes: Uint8Array): DecodedDicomFrame {
  let dataset: ReturnType<typeof parseDicom>;
  try {
    dataset = parseDicom(bytes);
  } catch {
    throw new Error("This DICOM file could not be parsed. Export a standard DICOM Part 10 image and try again.");
  }

  const transferSyntax = dataset.string("x00020010")?.replace(/\0/g, "").trim() ?? "";
  if (!UNCOMPRESSED_SYNTAXES.has(transferSyntax)) {
    throw new Error("This DICOM uses a compressed transfer syntax that is not supported yet. Export it as uncompressed DICOM, JPG or PNG.");
  }

  const rows = dataset.uint16("x00280010");
  const columns = dataset.uint16("x00280011");
  const samples = dataset.uint16("x00280002") ?? 1;
  const bits = dataset.uint16("x00280100") ?? 8;
  const pixelRepresentation = dataset.uint16("x00280103") ?? 0;
  const photometric = dataset.string("x00280004")?.trim() ?? "";
  const planar = dataset.uint16("x00280006") ?? 0;
  const frames = Math.max(1, dataset.intString("x00280008") ?? 1);
  const pixelElement = dataset.elements.x7fe00010 ?? dataset.elements.x7fe00008;
  if (!rows || !columns || !pixelElement || rows * columns > 16_777_216) {
    throw new Error("The DICOM pixel data or image dimensions are missing or unsupported.");
  }
  if (![8, 16].includes(bits) || ![1, 3].includes(samples)) {
    throw new Error("Only 8-bit and 16-bit grayscale or RGB DICOM images are supported.");
  }
  if (samples === 1 && !["MONOCHROME1", "MONOCHROME2"].includes(photometric)) {
    throw new Error("Only MONOCHROME1 and MONOCHROME2 grayscale DICOM images are supported.");
  }
  if (samples === 3 && (bits !== 8 || photometric !== "RGB")) {
    throw new Error("Only uncompressed 8-bit RGB colour DICOM images are supported.");
  }

  const bytesPerSample = bits / 8;
  const frameLength = rows * columns * samples * bytesPerSample;
  if (pixelElement.dataOffset + frameLength > dataset.byteArray.byteLength) {
    throw new Error("The DICOM pixel data is incomplete.");
  }
  const view = new DataView(dataset.byteArray.buffer, dataset.byteArray.byteOffset + pixelElement.dataOffset, frameLength);
  const littleEndian = transferSyntax !== "1.2.840.10008.1.2.2";
  const slope = firstNumber(dataset.string("x00281053"), 1);
  const intercept = firstNumber(dataset.string("x00281052"), 0);
  const declaredCenter = firstNumber(dataset.string("x00281050"), Number.NaN);
  const declaredWidth = firstNumber(dataset.string("x00281051"), Number.NaN);
  const values = new Float32Array(rows * columns * samples);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < values.length; index += 1) {
    let raw: number;
    if (bits === 8) raw = view.getUint8(index);
    else raw = pixelRepresentation === 1 ? view.getInt16(index * 2, littleEndian) : view.getUint16(index * 2, littleEndian);
    const value = raw * slope + intercept;
    values[index] = value;
    if (samples === 1) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }

  const pixels = new Uint8ClampedArray(new ArrayBuffer(rows * columns * 4));
  const invert = photometric === "MONOCHROME1";
  const center = Number.isFinite(declaredCenter) ? declaredCenter : (min + max) / 2;
  const width = Number.isFinite(declaredWidth) ? declaredWidth : Math.max(1, max - min);
  for (let pixel = 0; pixel < rows * columns; pixel += 1) {
    let red: number;
    let green: number;
    let blue: number;
    if (samples === 1) {
      red = green = blue = windowDicomValue(values[pixel], center, width, invert);
    } else if (planar === 1) {
      const planeSize = rows * columns;
      red = values[pixel];
      green = values[pixel + planeSize];
      blue = values[pixel + planeSize * 2];
    } else {
      red = values[pixel * 3];
      green = values[pixel * 3 + 1];
      blue = values[pixel * 3 + 2];
    }
    const offset = pixel * 4;
    pixels[offset] = red;
    pixels[offset + 1] = green;
    pixels[offset + 2] = blue;
    pixels[offset + 3] = 255;
  }
  return { pixels, columns, rows, frames };
}

export async function convertDicomFirstFrame(file: File): Promise<DicomConversionResult> {
  const { pixels, columns, rows, frames } = decodeDicomFirstFrame(new Uint8Array(await file.arrayBuffer()));
  const canvas = document.createElement("canvas");
  canvas.width = columns;
  canvas.height = rows;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not render this DICOM image.");
  context.putImageData(new ImageData(pixels, columns, rows), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The DICOM image could not be converted for analysis.");
  return {
    blob,
    note: frames > 1
      ? `DICOM first frame converted for analysis; ${frames - 1} additional frame(s) were not analysed.`
      : "DICOM first frame converted for analysis; the original file is retained privately.",
  };
}
