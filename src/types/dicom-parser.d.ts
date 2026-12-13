declare module "dicom-parser" {
  interface DicomElement {
    dataOffset: number;
    length: number;
  }
  interface DicomDataSet {
    byteArray: Uint8Array;
    elements: Record<string, DicomElement | undefined>;
    string(tag: string): string | undefined;
    uint16(tag: string): number | undefined;
    intString(tag: string): number | undefined;
  }
  export function parseDicom(bytes: Uint8Array): DicomDataSet;
}
