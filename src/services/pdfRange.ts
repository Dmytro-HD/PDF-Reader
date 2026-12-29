import { EncodingType, readAsStringAsync } from "expo-file-system/legacy";
import { PDF_RANGE_BYTES } from "../domain/reader";
import { documentFile, type DocumentRecord } from "./storage";

export async function sendPdfRange(
  document: DocumentRecord,
  message: Record<string, unknown>,
  reply: (value: object) => void,
) {
  const { id, begin, end } = message;
  const file = documentFile(document);
  if (
    typeof id !== "number" ||
    !Number.isSafeInteger(id) ||
    typeof begin !== "number" ||
    !Number.isSafeInteger(begin) ||
    typeof end !== "number" ||
    !Number.isSafeInteger(end) ||
    begin < 0 ||
    end <= begin ||
    end > file.size ||
    end - begin > PDF_RANGE_BYTES
  ) {
    reply({ type: "pdfRangeError", id });
    return;
  }
  try {
    const data = await readAsStringAsync(file.uri, {
      encoding: EncodingType.Base64,
      position: begin,
      length: end - begin,
    });
    reply({ type: "pdfRangeData", id, begin, data });
  } catch {
    reply({ type: "pdfRangeError", id });
  }
}
