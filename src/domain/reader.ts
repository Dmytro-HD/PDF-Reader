export type ReaderMode = "manhwa" | "pages";
export type Crop = { left: number; right: number };
export type ReaderPreferences = {
  mode: ReaderMode;
  width: number;
  crop: Crop;
  overrides: Record<string, Crop>;
  pan: number;
  gap: number;
};
export type Position = { page: number; ratio: number };
export const DEFAULT_PREFERENCES: ReaderPreferences = {
  mode: "manhwa",
  width: 1,
  crop: { left: 0, right: 0 },
  overrides: {},
  pan: 0.5,
  gap: 0,
};
export const MAX_FILE_MB = 250;
export const MAX_BYTES = MAX_FILE_MB * 1024 * 1024;
export const PDF_RANGE_BYTES = 256 * 1024;
export const MIN_WIDTH = 0.25;
export const MAX_WIDTH = 6;
export function pinchWidth(
  startWidth: number,
  initialDistance: number,
  distance: number,
) {
  return clamp(
    (startWidth * distance) / Math.max(1, initialDistance),
    MIN_WIDTH,
    MAX_WIDTH,
  );
}
export const MAX_PAGES = 1000;
export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));
function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
export function normalizeCrop(value: unknown): Crop {
  const crop =
    value && typeof value === "object" ? (value as Partial<Crop>) : {};
  const left = clamp(finite(crop.left, 0), 0, 0.4);
  return {
    left,
    right: clamp(finite(crop.right, 0), 0, Math.min(0.4, 0.8 - left)),
  };
}
export function normalizePreferences(value: unknown): ReaderPreferences {
  const input =
    value && typeof value === "object"
      ? (value as Partial<ReaderPreferences>)
      : {};
  const overrides: Record<string, Crop> = {};
  if (input.overrides && typeof input.overrides === "object") {
    for (const [key, crop] of Object.entries(input.overrides)) {
      if (/^[1-9]\d*$/.test(key) && Number(key) <= MAX_PAGES)
        overrides[key] = normalizeCrop(crop);
    }
  }
  return {
    mode: input.mode === "pages" ? "pages" : "manhwa",
    width: clamp(finite(input.width, 1), MIN_WIDTH, MAX_WIDTH),
    crop: normalizeCrop(input.crop),
    overrides,
    pan: clamp(finite(input.pan, 0.5), 0, 1),
    gap: input.gap === 12 ? 12 : 0,
  };
}
export function normalizePosition(
  value: unknown,
  pageCount = MAX_PAGES,
): Position {
  const position =
    value && typeof value === "object" ? (value as Partial<Position>) : {};
  return {
    page: clamp(
      Math.floor(finite(position.page, 1)),
      1,
      Math.max(1, pageCount),
    ),
    ratio: clamp(finite(position.ratio, 0), 0, 1),
  };
}
export function pageGeometry(
  rawWidth: number,
  rawHeight: number,
  viewport: number,
  prefs: ReaderPreferences,
  page: number,
) {
  const crop = prefs.overrides[String(page)] ?? prefs.crop;
  const factor =
    (viewport * prefs.width) / (rawWidth * (1 - crop.left - crop.right));
  const contentWidth = viewport * prefs.width;
  const x =
    contentWidth <= viewport
      ? (viewport - contentWidth) / 2
      : (viewport - contentWidth) * prefs.pan;
  return {
    factor,
    height: rawHeight * factor,
    offsetX: x - rawWidth * crop.left * factor,
    contentWidth,
    left: Math.max(0, x),
    right: Math.min(viewport, x + contentWidth),
  };
}
export function parseViewerMessage(
  raw: string,
): Record<string, unknown> | null {
  if (raw.length > 100_000) return null;
  try {
    const value = JSON.parse(raw);
    if (
      !value ||
      typeof value !== "object" ||
      ![
        "ready",
        "pdfRange",
        "loaded",
        "position",
        "preferences",
        "toggle",
        "scroll",
        "error",
      ].includes(value.type)
    )
      return null;
    if (
      value.type === "loaded" &&
      (!Number.isInteger(value.pages) ||
        value.pages < 1 ||
        value.pages > MAX_PAGES)
    )
      return null;
    if (
      value.type === "position" &&
      (!Number.isInteger(value.page) ||
        value.page < 1 ||
        value.page > MAX_PAGES ||
        !Number.isFinite(value.ratio) ||
        value.ratio < 0 ||
        value.ratio > 1)
    )
      return null;
    if (
      value.type === "preferences" &&
      (!value.preferences || typeof value.preferences !== "object")
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export type ReaderOptions = {
  keepScreenOn: boolean;
  antiAliasing: boolean;
  darkPdf: boolean;
  highQuality: boolean;
  autoFullscreen: boolean;
  panZoomedPage: boolean;
  protectZoom: boolean;
};
export const DEFAULT_READER_OPTIONS: ReaderOptions = {
  keepScreenOn: false,
  antiAliasing: true,
  darkPdf: false,
  highQuality: true,
  autoFullscreen: false,
  panZoomedPage: false,
  protectZoom: false,
};
export function normalizeReaderOptions(value: unknown): ReaderOptions {
  const input =
    value && typeof value === "object" ? (value as Partial<ReaderOptions>) : {};
  return {
    keepScreenOn: input.keepScreenOn === true,
    antiAliasing: input.antiAliasing !== false,
    darkPdf: input.darkPdf === true,
    highQuality: input.highQuality !== false,
    autoFullscreen: input.autoFullscreen === true,
    panZoomedPage: input.panZoomedPage === true,
    protectZoom: input.protectZoom === true,
  };
}
