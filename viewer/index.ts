import {
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  clamp,
  pinchWidth,
  normalizeReaderOptions,
  MAX_PAGES,
  MAX_BYTES,
  PDF_RANGE_BYTES,
  normalizePreferences,
  normalizePosition,
  pageGeometry,
  type Position,
  type ReaderPreferences,
} from "../src/domain/reader";

declare const PDF_WORKER_SOURCE: string;
declare const PDF_RESOURCES: Record<string, string>;
declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (message: string) => void };
    readerCommand: (command: Record<string, unknown>) => void;
  }
}
const pagesEl = document.getElementById("pages")!;
const zoomHud = document.getElementById("zoom")!;
const status = document.getElementById("status")!;
const send = (type: string, detail: object = {}) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify({ type, ...detail }));
const workerUrl = URL.createObjectURL(
  new Blob([PDF_WORKER_SOURCE], { type: "text/javascript" }),
);
GlobalWorkerOptions.workerSrc = workerUrl;
class EmbeddedBinaryDataFactory {
  async fetch({ kind, filename }: { kind: string; filename: string }) {
    const folders: Record<string, string> = {
      cMapUrl: "cmaps",
      standardFontDataUrl: "standard_fonts",
      wasmUrl: "wasm",
    };
    const encoded = PDF_RESOURCES[`${folders[kind]}/${filename}`];
    if (!encoded) throw new Error(`Missing offline PDF resource: ${filename}`);
    return Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  }
}
type PendingRange = { id: number; begin: number; end: number };

class LocalPdfTransport extends PDFDataRangeTransport {
  private queue: PendingRange[] = [];
  private active?: PendingRange & { bytes: Uint8Array; offset: number };
  private sequence = 0;
  private aborted = false;
  private readonly failed: () => void;

  constructor(size: number, failed: () => void) {
    super(size, null, true);
    this.failed = failed;
  }

  requestDataRange(begin: number, end: number) {
    if (this.aborted) return;
    this.queue.push({ id: ++this.sequence, begin, end });
    this.startNext();
  }

  private startNext() {
    if (this.active || this.aborted) return;
    const next = this.queue.shift();
    if (!next) return;
    this.active = {
      ...next,
      bytes: new Uint8Array(next.end - next.begin),
      offset: 0,
    };
    this.requestChunk();
  }

  private requestChunk() {
    const range = this.active!;
    const begin = range.begin + range.offset;
    send("pdfRange", {
      id: range.id,
      begin,
      end: Math.min(range.end, begin + PDF_RANGE_BYTES),
    });
  }

  receive(command: Record<string, unknown>) {
    const range = this.active;
    if (!range || command.id !== range.id) return;
    try {
      if (
        typeof command.data !== "string" ||
        command.begin !== range.begin + range.offset
      )
        throw new Error("Missing PDF data");
      const chunk = atob(command.data);
      if (
        chunk.length !==
        Math.min(PDF_RANGE_BYTES, range.bytes.length - range.offset)
      )
        throw new Error("Incomplete PDF data");
      for (let i = 0; i < chunk.length; i++)
        range.bytes[range.offset + i] = chunk.charCodeAt(i);
      range.offset += chunk.length;
      if (range.offset < range.bytes.length) {
        this.requestChunk();
        return;
      }
      this.active = undefined;
      this.onDataRange(range.begin, range.bytes);
      this.startNext();
    } catch {
      this.abort();
      this.failed();
      void loadingTask?.destroy().catch(() => undefined);
    }
  }

  abort() {
    this.aborted = true;
    this.queue = [];
    this.active = undefined;
  }
}

function loadPdf(size: unknown, thumbnail = false) {
  if (
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > MAX_BYTES
  )
    throw new Error("Invalid local PDF size");
  rangeTransport = new LocalPdfTransport(size, () => {
    if (thumbnail) send("coverError");
    else fail(new Error("Could not read the local PDF"));
  });
  return getDocument({
    range: rangeTransport,
    rangeChunkSize: PDF_RANGE_BYTES,
    useWorkerFetch: false,
    BinaryDataFactory: EmbeddedBinaryDataFactory,
    cMapUrl: "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "standard_fonts/",
    wasmUrl: "wasm/",
    disableAutoFetch: true,
    disableStream: true,
    disableWorkerRendering: true,
    isOffscreenCanvasSupported: typeof OffscreenCanvas !== "undefined",
    canvasMaxAreaInBytes: (thumbnail ? 8 : 48) * 1024 * 1024,
  });
}

type Tile = {
  canvas: HTMLCanvasElement;
  task?: RenderTask;
  generation: number;
};
type Page = {
  pdf: PDFPageProxy;
  width: number;
  height: number;
  top: number;
  displayHeight: number;
  element: HTMLDivElement;
  tiles: Map<number, Tile>;
};
let pdf: PDFDocumentProxy | undefined;
let loadingTask: PDFDocumentLoadingTask | undefined;
let rangeTransport: LocalPdfTransport | undefined;
let prefs = normalizePreferences(null);
let renderOptions = normalizeReaderOptions(null);
let pages: Page[] = [];
let current: Position = { page: 1, ratio: 0 };
let generation = 0;
let activeRenders = 0;
let queued = false;
let positionTimer: ReturnType<typeof setTimeout> | undefined;
let errorSent = false;
let layoutWidth = 0;
const tileHeight = 512;
const residentPages = new Set<Page>();
let cleaning = false;
let suspended = false;
let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
function updateTouchAction() {
  pagesEl.style.touchAction =
    renderOptions.panZoomedPage && prefs.width > 1 ? "none" : "pan-y";
}

function fail(error: unknown) {
  if (errorSent) return;
  errorSent = true;
  console.error("PDF reader failure", error);
  const name = error instanceof Error ? error.name : "";
  const message =
    name === "PasswordException"
      ? "Цей PDF захищено паролем. Підтримка паролів буде додана пізніше."
      : error instanceof Error && error.message.startsWith("Ліміт")
        ? error.message
        : "Не вдалося відкрити PDF. Можливо, файл пошкоджений або має непідтримуваний вміст.";
  status.textContent = message;
  status.hidden = false;
  send("error", { message });
}
function position(): Position {
  if (!pages.length || !pages[0].displayHeight) return current;
  if (prefs.mode === "pages") {
    const page = pages[current.page - 1];
    return {
      page: current.page,
      ratio: clamp(pagesEl.scrollTop / page.displayHeight, 0, 1),
    };
  }
  const y = pagesEl.scrollTop;
  // Binary search keeps scrolling independent of total page count.
  let low = 0,
    high = pages.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (pages[mid].top <= y) low = mid;
    else high = mid - 1;
  }
  return {
    page: low + 1,
    ratio: clamp((y - pages[low].top) / pages[low].displayHeight, 0, 1),
  };
}
function reportPosition() {
  current = position();
  send("position", current);
}
function clearTiles(page: Page) {
  residentPages.delete(page);
  if (!page.tiles.size) return;
  for (const tile of page.tiles.values()) {
    tile.task?.cancel();
    tile.canvas.remove();
    if (!tile.task) tile.canvas.width = tile.canvas.height = 0;
  }
  page.tiles.clear();
  page.pdf.cleanup();
}
function layout(anchor: Position) {
  if (!pdf || pages.length !== pdf.numPages) return;
  generation++;
  updateTouchAction();
  current = normalizePosition(anchor, pages.length);
  let top = 0;
  const width = pagesEl.clientWidth;
  layoutWidth = width;
  for (const [index, page] of pages.entries()) {
    clearTiles(page);
    const geometry = pageGeometry(
      page.width,
      page.height,
      width,
      prefs,
      index + 1,
    );
    page.displayHeight = geometry.height;
    const shown = prefs.mode === "manhwa" || index === current.page - 1;
    page.element.hidden = !shown;
    page.top = top;
    page.element.style.height = `${geometry.height}px`;
    page.element.style.marginBottom = `${prefs.gap}px`;
    if (shown) top += geometry.height + prefs.gap;
  }
  const page = pages[current.page - 1];
  updateBottomPadding();
  pagesEl.scrollTop = page.top + current.ratio * page.displayHeight;
  queueRender();
  reportPosition();
}
function updateBottomPadding() {
  if (!pages.length) return;
  const lastPage =
    prefs.mode === "manhwa" ? pages[pages.length - 1] : pages[current.page - 1];
  pagesEl.style.paddingBottom = `${Math.max(0, pagesEl.clientHeight - lastPage.displayHeight)}px`;
}
function go(target: Position) {
  const next = normalizePosition(target, pages.length);
  if (prefs.mode === "pages" && next.page !== current.page) layout(next);
  else {
    current = next;
    const page = pages[next.page - 1];
    pagesEl.scrollTop = page.top + next.ratio * page.displayHeight;
    queueRender();
    reportPosition();
  }
}
function updatePrefs(next: ReaderPreferences) {
  const anchor = position();
  prefs = normalizePreferences(next);
  layout(anchor);
  send("preferences", { preferences: prefs });
}
function queueRender() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    renderVisible();
  });
}
function renderVisible() {
  if (!pdf || errorSent || cleaning || suspended) return;
  const visibleTop = pagesEl.scrollTop;
  const from = Math.max(0, visibleTop - 160);
  const visibleBottom = visibleTop + pagesEl.clientHeight;
  const to = visibleBottom + 256;
  let next:
    | { page: Page; pageNumber: number; tile: number; priority: number }
    | undefined;
  for (const page of residentPages) {
    if (
      page.element.hidden ||
      page.top + page.displayHeight < from ||
      page.top > to
    )
      clearTiles(page);
  }
  let low = 0,
    high = pages.length - 1;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (pages[mid].top + pages[mid].displayHeight < from) low = mid + 1;
    else high = mid;
  }
  const start = prefs.mode === "pages" ? current.page - 1 : low;
  for (let index = start; index < pages.length; index++) {
    const page = pages[index];
    if (page.element.hidden || page.top > to) break;
    const first = Math.max(0, Math.floor((from - page.top) / tileHeight));
    const last = Math.min(
      Math.ceil(page.displayHeight / tileHeight) - 1,
      Math.floor((to - page.top) / tileHeight),
    );
    for (const [number, tile] of page.tiles) {
      if (number < first || number > last) {
        tile.task?.cancel();
        tile.canvas.remove();
        if (!tile.task) tile.canvas.width = tile.canvas.height = 0;
        page.tiles.delete(number);
      }
    }
    if (activeRenders > 0) continue;
    for (let tile = first; tile <= last; tile++) {
      if (page.tiles.has(tile)) continue;
      const top = page.top + tile * tileHeight;
      const bottom = Math.min(top + tileHeight, page.top + page.displayHeight);
      const priority = Math.max(visibleTop - bottom, top - visibleBottom, 0);
      if (!next || priority < next.priority)
        next = { page, pageNumber: index + 1, tile, priority };
    }
  }
  if (next) void renderTile(next.page, next.pageNumber, next.tile);
}
async function renderTile(page: Page, pageNumber: number, number: number) {
  const version = generation;
  const canvas = document.createElement("canvas");
  const tile: Tile = { canvas, generation: version };
  page.tiles.set(number, tile);
  residentPages.add(page);
  clearTimeout(cleanupTimer);
  activeRenders++;
  let scratch: HTMLCanvasElement | undefined;
  try {
    const width = pagesEl.clientWidth,
      y = number * tileHeight,
      height = Math.min(tileHeight, page.displayHeight - y);
    // Share the canvas budget across the viewport and the small prefetch region.
    const pixelBudget = Math.min(
      renderOptions.highQuality ? 3_000_000 : 1_500_000,
      ((renderOptions.highQuality ? 12_000_000 : 4_000_000) * height) /
        (pagesEl.clientHeight + 2 * tileHeight),
    );
    const displayScale = Math.min(
      window.devicePixelRatio || 1,
      renderOptions.highQuality ? 3 : 1.5,
      Math.sqrt(pixelBudget / (width * height)),
    );
    const scale = renderOptions.antiAliasing
      ? Math.min(
          displayScale * 1.35,
          renderOptions.highQuality ? 4 : 2,
          Math.sqrt(
            (renderOptions.highQuality ? 4_000_000 : 2_000_000) /
              (width * height),
          ),
        )
      : displayScale;
    canvas.width = Math.ceil(width * displayScale);
    canvas.height = Math.ceil(height * displayScale);
    canvas.style.cssText =
      "top:" +
      y +
      "px;width:" +
      width +
      "px;height:" +
      height +
      "px;image-rendering:" +
      (renderOptions.antiAliasing ? "auto" : "pixelated") +
      ";";

    const target = renderOptions.antiAliasing
      ? (scratch = document.createElement("canvas"))
      : canvas;
    target.width = Math.ceil(width * scale);
    target.height = Math.ceil(height * scale);
    const geometry = pageGeometry(
      page.width,
      page.height,
      width,
      prefs,
      pageNumber,
    );
    const context = target.getContext("2d", { alpha: false })!;
    context.save();
    context.fillStyle = "#fff";
    context.fillRect(0, 0, target.width, target.height);
    context.imageSmoothingEnabled = renderOptions.antiAliasing;
    context.imageSmoothingQuality = renderOptions.highQuality
      ? "high"
      : "medium";
    context.beginPath();
    context.rect(
      geometry.left * scale,
      0,
      (geometry.right - geometry.left) * scale,
      target.height,
    );
    context.clip();
    tile.task = page.pdf.render({
      canvas: target,
      canvasContext: context,
      viewport: page.pdf.getViewport({ scale: geometry.factor }),
      transform: [scale, 0, 0, scale, geometry.offsetX * scale, -y * scale],
    });
    await tile.task.promise;
    context.restore();
    if (page.tiles.get(number) !== tile || version !== generation) return;
    if (scratch) {
      const output = canvas.getContext("2d", { alpha: false })!;
      output.imageSmoothingEnabled = true;
      output.imageSmoothingQuality = "high";
      output.drawImage(scratch, 0, 0, canvas.width, canvas.height);
    }
    page.element.appendChild(canvas);
  } catch (error) {
    if (
      !(
        error instanceof Error && error.name === "RenderingCancelledException"
      ) &&
      version === generation
    )
      fail(error);
  } finally {
    tile.task = undefined;
    if (scratch) scratch.width = scratch.height = 0;
    if (!canvas.isConnected) canvas.width = canvas.height = 0;
    activeRenders--;
    if (page.tiles.size === 0) page.pdf.cleanup();
    queueRender();
    scheduleCleanup();
  }
}
function scheduleCleanup() {
  clearTimeout(cleanupTimer);
  cleanupTimer = setTimeout(() => {
    if (activeRenders !== 0 || !pdf || cleaning) return;
    cleaning = true;
    void pdf
      .cleanup()
      .catch(() => undefined)
      .finally(() => {
        cleaning = false;
        queueRender();
      });
  }, 1500);
}
function applyRenderOptions(value: unknown) {
  const next = normalizeReaderOptions(value);
  const redraw =
    next.antiAliasing !== renderOptions.antiAliasing ||
    next.highQuality !== renderOptions.highQuality;
  renderOptions = next;
  updateTouchAction();
  pagesEl.style.backgroundColor = next.darkPdf ? "#fff" : "";
  pagesEl.style.filter = next.darkPdf ? "invert(0.9) hue-rotate(180deg)" : "";
  if (redraw) {
    generation++;
    for (const page of pages) clearTiles(page);
    queueRender();
  }
}

async function open(command: Record<string, unknown>) {
  if (loadingTask) return;
  try {
    prefs = normalizePreferences(command.preferences);
    applyRenderOptions(command.renderOptions);
    current = normalizePosition(command.position);
    status.textContent = "Відкриваємо PDF…";
    loadingTask = loadPdf(command.size);
    pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PAGES)
      throw new Error(
        `Ліміт першої версії — ${MAX_PAGES} сторінок на документ.`,
      );
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      page.cleanup();
      const element = document.createElement("div");
      element.className = "page";
      element.setAttribute("aria-label", `Сторінка ${i}`);
      pagesEl.appendChild(element);
      pages.push({
        pdf: page,
        width: viewport.width,
        height: viewport.height,
        top: 0,
        displayHeight: 0,
        element,
        tiles: new Map(),
      });
      if (i % 20 === 0)
        status.textContent = `Готуємо сторінки… ${i} / ${pdf.numPages}`;
    }
    layout(current);
    status.hidden = true;
    send("loaded", { pages: pdf.numPages });
  } catch (error) {
    fail(error);
  }
}
async function cover(command: Record<string, unknown>) {
  if (loadingTask) return;
  const canvas = document.createElement("canvas");
  try {
    loadingTask = loadPdf(command.size, true);
    const document = await loadingTask.promise;
    const page = await document.getPage(1);
    const raw = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(
        160 / raw.width,
        240 / Math.min(raw.height, raw.width * 1.5),
      ),
    });
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.min(240, Math.ceil(viewport.height)));
    const context = canvas.getContext("2d", { alpha: false })!;
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const data = canvas.toDataURL("image/jpeg", 0.72).split(",")[1];
    await loadingTask.destroy();
    loadingTask = undefined;
    send("cover", { data });
  } catch {
    await loadingTask?.destroy().catch(() => undefined);
    loadingTask = undefined;
    send("coverError");
  } finally {
    canvas.width = canvas.height = 0;
  }
}
window.readerCommand = (command) => {
  switch (command.type) {
    case "pdfRangeData":
    case "pdfRangeError":
      rangeTransport?.receive(command);
      break;
    case "activity":
      suspended = command.active !== true;
      if (suspended) {
        generation++;
        for (const page of residentPages) clearTiles(page);
        scheduleCleanup();
      } else queueRender();
      break;
    case "cover":
      void cover(command);
      break;
    case "open":
      void open(command);
      break;
    case "go":
      if (pages.length) go(normalizePosition(command.position, pages.length));
      break;
    case "preferences":
      if (pages.length) updatePrefs(normalizePreferences(command.preferences));
      break;
    case "renderOptions":
      applyRenderOptions(command.options);
      break;
    case "closeSettings":
      break;
    case "snapshot":
      reportPosition();
      break;
    case "theme": {
      const light = command.light === true;
      document.documentElement.style.setProperty(
        "--bg",
        light ? "#eaece5" : "#171c1c",
      );
      document.documentElement.style.setProperty(
        "--panel",
        light ? "#f6f7f0" : "#202828",
      );
      document.documentElement.style.setProperty(
        "--text",
        light ? "#1b3029" : "#f4f5ed",
      );
      document.documentElement.style.setProperty(
        "--muted",
        light ? "#52635c" : "#a1b2af",
      );
      document.documentElement.style.setProperty(
        "--accent",
        light ? "#247558" : "#96e2c5",
      );
      break;
    }
  }
};
pagesEl.addEventListener(
  "scroll",
  () => {
    queueRender();
    clearTimeout(positionTimer);
    positionTimer = setTimeout(reportPosition, 180);
  },
  { passive: true },
);
let down = { x: 0, y: 0, time: 0, active: false, moved: false };
let suppressTapUntil = 0;
let tapTimer: ReturnType<typeof setTimeout> | undefined;
let lastTap = { x: 0, y: 0, time: 0 };
let hudTimer: ReturnType<typeof setTimeout> | undefined;
function showZoom(width: number, persistent = false) {
  clearTimeout(hudTimer);
  zoomHud.textContent = Math.round(width * 100) + "%";
  zoomHud.hidden = false;
  if (!persistent)
    hudTimer = setTimeout(() => {
      zoomHud.hidden = true;
    }, 900);
}
function anchorAt(y: number): Position {
  if (prefs.mode === "pages") {
    const p = pages[current.page - 1];
    return {
      page: current.page,
      ratio: clamp((pagesEl.scrollTop + y) / p.displayHeight, 0, 1),
    };
  }
  const absolute = pagesEl.scrollTop + y;
  let index = pages.findIndex(
    (page) => page.top + page.displayHeight >= absolute,
  );
  if (index < 0) index = pages.length - 1;
  return {
    page: index + 1,
    ratio: clamp(
      (absolute - pages[index].top) / pages[index].displayHeight,
      0,
      1,
    ),
  };
}
type Pinch = {
  distance: number;
  activated: boolean;
  width: number;
  nextWidth: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  top: number;
  left: number;
  anchor: Position;
  fractionX: number;
};
let pinch: Pinch | undefined;
let drag:
  | {
      x: number;
      y: number;
      scroll: number;
      pan: number;
      dx: number;
      moved: boolean;
    }
  | undefined;
pagesEl.addEventListener(
  "touchstart",
  (event) => {
    if (
      event.touches.length !== 1 ||
      !renderOptions.panZoomedPage ||
      prefs.width <= 1 ||
      !pages.length
    )
      return;
    const touch = event.touches[0];
    drag = {
      x: touch.clientX,
      y: touch.clientY,
      scroll: pagesEl.scrollTop,
      pan: prefs.pan,
      dx: 0,
      moved: false,
    };
  },
  { passive: true },
);
pagesEl.addEventListener(
  "touchmove",
  (event) => {
    if (!drag || pinch || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = touch.clientX - drag.x,
      dy = touch.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    event.preventDefault();
    if (!drag.moved) {
      clearTimeout(tapTimer);
      send("scroll");
      drag.moved = true;
    }
    const overflow = pagesEl.clientWidth * (prefs.width - 1);
    drag.dx = clamp(dx, -overflow * (1 - drag.pan), overflow * drag.pan);
    pagesEl.scrollTop = drag.scroll - dy;
    pagesEl.style.transform = "translateX(" + drag.dx + "px)";
  },
  { passive: false },
);
function finishDrag() {
  const gesture = drag;
  drag = undefined;
  if (!gesture || pinch || !gesture.moved) return;
  pagesEl.style.transform = "";
  suppressTapUntil = performance.now() + 400;
  const overflow = pagesEl.clientWidth * (prefs.width - 1);
  updatePrefs({
    ...prefs,
    pan: clamp(gesture.pan - gesture.dx / Math.max(1, overflow), 0, 1),
  });
}
pagesEl.addEventListener("touchend", finishDrag, { passive: true });
pagesEl.addEventListener("touchcancel", finishDrag, { passive: true });
function zoomAt(
  width: number,
  anchor: Position,
  fractionX: number,
  x: number,
  y: number,
) {
  const pan =
    width > 1
      ? clamp(
          (fractionX * pagesEl.clientWidth * width - x) /
            (pagesEl.clientWidth * (width - 1)),
          0,
          1,
        )
      : 0.5;
  prefs = normalizePreferences({ ...prefs, width, pan });
  layout(anchor);
  const page = pages[anchor.page - 1];
  pagesEl.scrollTop = page.top + anchor.ratio * page.displayHeight - y;
  reportPosition();
  queueRender();
  send("preferences", { preferences: prefs });
  showZoom(prefs.width);
}
function horizontalFraction(anchor: Position, x: number) {
  const page = pages[anchor.page - 1];
  const geometry = pageGeometry(
    page.width,
    page.height,
    pagesEl.clientWidth,
    prefs,
    anchor.page,
  );
  const crop = prefs.overrides[String(anchor.page)] ?? prefs.crop;
  const rawX = (x - geometry.offsetX) / geometry.factor;
  return clamp(
    (rawX / page.width - crop.left) / (1 - crop.left - crop.right),
    0,
    1,
  );
}
pagesEl.addEventListener(
  "touchstart",
  (event) => {
    if (event.touches.length !== 2 || !pdf || pages.length !== pdf.numPages)
      return;
    event.preventDefault();
    drag = undefined;
    pagesEl.style.transform = "";
    clearTimeout(tapTimer);
    down.active = false;
    send("scroll");
    const [a, b] = Array.from(event.touches);
    const rect = pagesEl.getBoundingClientRect();
    const x = (a.clientX + b.clientX) / 2 - rect.left,
      y = (a.clientY + b.clientY) / 2 - rect.top;
    const anchor = anchorAt(y);
    pinch = {
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      activated: !renderOptions.protectZoom,
      width: prefs.width,
      nextWidth: prefs.width,
      x,
      y,
      targetX: x,
      targetY: y,
      top: rect.top,
      left: rect.left,
      anchor,
      fractionX: horizontalFraction(anchor, x),
    };
  },
  { passive: false },
);
pagesEl.addEventListener(
  "touchmove",
  (event) => {
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    const [a, b] = Array.from(event.touches);
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (!pinch.activated) {
      if (
        Math.abs(distance - pinch.distance) <
        Math.max(16, pinch.distance * 0.08)
      )
        return;
      pinch.activated = true;
      pinch.distance = distance;
    }
    pinch.nextWidth = pinchWidth(pinch.width, pinch.distance, distance);
    // Use the untransformed viewport for coordinates while the preview is scaled.
    pinch.targetX = (a.clientX + b.clientX) / 2 - pinch.left;
    pinch.targetY = (a.clientY + b.clientY) / 2 - pinch.top;
    pagesEl.style.transformOrigin = pinch.x + "px " + pinch.y + "px";
    pagesEl.style.transform =
      "translate(" +
      (pinch.targetX - pinch.x) +
      "px," +
      (pinch.targetY - pinch.y) +
      "px) scale(" +
      pinch.nextWidth / pinch.width +
      ")";
    showZoom(pinch.nextWidth, true);
  },
  { passive: false },
);
function finishPinch(event: TouchEvent) {
  if (!pinch || event.touches.length >= 2) return;
  const gesture = pinch;
  pinch = undefined;
  pagesEl.style.transform = "";
  suppressTapUntil = performance.now() + 400;
  if (!gesture.activated || event.type === "touchcancel") {
    zoomHud.hidden = true;
    return;
  }
  zoomAt(
    gesture.nextWidth,
    gesture.anchor,
    gesture.fractionX,
    gesture.targetX,
    gesture.targetY,
  );
}
pagesEl.addEventListener("touchend", finishPinch, { passive: true });
pagesEl.addEventListener("touchcancel", finishPinch, { passive: true });
pagesEl.addEventListener("pointerdown", (event) => {
  down = {
    x: event.clientX,
    y: event.clientY,
    time: performance.now(),
    active: true,
    moved: false,
  };
});
pagesEl.addEventListener(
  "pointermove",
  (event) => {
    if (
      down.active &&
      !down.moved &&
      Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6
    ) {
      down.moved = true;
      send("scroll");
    }
  },
  { passive: true },
);
pagesEl.addEventListener("pointercancel", () => {
  if (down.active && !down.moved) send("scroll");
  down.active = false;
});
pagesEl.addEventListener("pointerup", (event) => {
  const time = performance.now();
  if (
    !pinch &&
    time > suppressTapUntil &&
    down.active &&
    !down.moved &&
    time - down.time < 250 &&
    Math.hypot(event.clientX - down.x, event.clientY - down.y) < 8
  ) {
    if (
      !renderOptions.protectZoom &&
      time - lastTap.time < 300 &&
      Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 30 &&
      pages.length
    ) {
      clearTimeout(tapTimer);
      const rect = pagesEl.getBoundingClientRect();
      const x = event.clientX - rect.left,
        y = event.clientY - rect.top;
      const anchor = anchorAt(y);
      zoomAt(
        prefs.width < 1.5 ? 2 : 1,
        anchor,
        horizontalFraction(anchor, x),
        x,
        y,
      );
      lastTap.time = 0;
    } else {
      lastTap = { x: event.clientX, y: event.clientY, time };
      clearTimeout(tapTimer);
      if (renderOptions.protectZoom) send("toggle");
      else tapTimer = setTimeout(() => send("toggle"), 260);
    }
  }
  down.active = false;
});
let resizeTimer: ReturnType<typeof setTimeout>;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  // Hiding a toolbar only changes height. Keep the ongoing touch scroll and
  // existing canvases intact; only rotation/width changes require a new layout.
  if (Math.abs(pagesEl.clientWidth - layoutWidth) < 1) {
    updateBottomPadding();
    queueRender();
    return;
  }
  resizeTimer = setTimeout(() => layout(position()), 100);
});
window.addEventListener("pagehide", () => {
  reportPosition();
  for (const page of pages) clearTiles(page);
  void loadingTask?.destroy();
  URL.revokeObjectURL(workerUrl);
});
window.addEventListener("unhandledrejection", (event) => fail(event.reason));
send("ready");
