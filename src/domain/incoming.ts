export type IncomingPdf = { uri: string; name: string; requestId: string };
export function isLocalPdfUri(uri: unknown): uri is string {
  return (
    typeof uri === "string" &&
    uri.length <= 16384 &&
    /^(content|file):\/\/[^\s\u0000-\u001f]+$/i.test(uri)
  );
}
// Hex survives repeated URL decoding without changing encoded document IDs.
export function encodeIncomingPayload(value: IncomingPdf): string {
  return encodeURIComponent(JSON.stringify(value))
    .replace(
      /%([0-9a-f]{2})|([\s\S])/gi,
      (_match, escaped, literal) =>
        escaped ?? literal.charCodeAt(0).toString(16).padStart(2, "0"),
    )
    .toLowerCase();
}
export function decodeIncomingPayload(payload: string): IncomingPdf {
  if (
    !payload ||
    payload.length > 65536 ||
    payload.length % 2 ||
    !/^[0-9a-f]+$/i.test(payload)
  )
    throw new Error(
      "Некоректні дані файла. Відкрий PDF із вихідного застосунку ще раз.",
    );
  const value = JSON.parse(
    decodeURIComponent(payload.replace(/../g, (byte) => "%" + byte)),
  );
  if (
    !value ||
    !isLocalPdfUri(value.uri) ||
    typeof value.name !== "string" ||
    typeof value.requestId !== "string" ||
    !value.requestId
  )
    throw new Error("Не вдалося прочитати адресу PDF. Відкрий файл ще раз.");
  return {
    uri: value.uri,
    name: value.name.slice(0, 180),
    requestId: value.requestId.slice(0, 100),
  };
}
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial?: boolean;
}): string {
  try {
    const url = new URL(path);
    if (url.protocol === "pdf-reader:" && url.hostname === "incoming")
      return "/incoming?" + url.searchParams.toString();
    if (isLocalPdfUri(path))
      return (
        "/incoming?payload=" +
        encodeIncomingPayload({
          uri: path,
          name: "Імпортований PDF",
          requestId: String(Date.now()),
        })
      );
    return path;
  } catch {
    return path.startsWith("/") ? path : "/";
  }
}
