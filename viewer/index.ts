import {
  getDocument,
  GlobalWorkerOptions,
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
const tileHeight = 768;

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
  if (!pdf || errorSent) return;
  const visibleTop = pagesEl.scrollTop;
  const from = Math.max(0, visibleTop - 400);
  const to = visibleTop + pagesEl.clientHeight + 600;
  for (const [index, page] of pages.entries()) {
    const visible =
      !page.element.hidden &&
      page.top + page.displayHeight >= from &&
      page.top <= to;
    if (!visible) {
      clearTiles(page);
      continue;
    }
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
    for (let number = first; number <= last && activeRenders < 2; number++) {
      if (!page.tiles.has(number)) void renderTile(page, index + 1, number);
    }
  }
}
async function renderTile(page: Page, pageNumber: number, number: number) {
  const version = generation;
  const canvas = document.createElement("canvas");
  const tile: Tile = { canvas, generation: version };
  page.tiles.set(number, tile);
  activeRenders++;
  let scratch: HTMLCanvasElement | undefined;
  try {
    const width = pagesEl.clientWidth,
      y = number * tileHeight,
      height = Math.min(tileHeight, page.displayHeight - y);
    const pixelBudget = renderOptions.highQuality ? 6_000_000 : 2_000_000;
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
            (renderOptions.highQuality ? 8_000_000 : 3_000_000) /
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
    page.element.appendChild(canvas);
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
  }
}
function applyRenderOptions(value: unknown) {
  const next = normalizeReaderOptions(value);
  const redraw =
    next.antiAliasing !== renderOptions.antiAliasing ||
    next.highQuality !== renderOptions.highQuality;
  renderOptions = next;
  pagesEl.style.backgroundColor = next.darkPdf ? "#fff" : "";
  pagesEl.style.filter = next.darkPdf ? "invert(0.9) hue-rotate(180deg)" : "";
  if (redraw) {
    generation++;
    for (const page of pages) clearTiles(page);
    queueRender();
  }
}

async function open(command: Record<string, unknown>) {
  if (pdf) return;
  try {
    const uri = command.uri;
    if (typeof uri !== "string" || !uri.startsWith("file://"))
      throw new Error("Local PDF required");
    prefs = normalizePreferences(command.preferences);
    applyRenderOptions(command.renderOptions);
    current = normalizePosition(command.position);
    status.textContent = "Відкриваємо PDF…";
    loadingTask = getDocument({
      url: uri,
      useWorkerFetch: false,
      BinaryDataFactory: EmbeddedBinaryDataFactory,
      cMapUrl: "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "standard_fonts/",
      wasmUrl: "wasm/",
      disableAutoFetch: true,
      disableStream: true,
      isOffscreenCanvasSupported: false,
    });
    pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PAGES)
      throw new Error(
        `Ліміт першої версії — ${MAX_PAGES} сторінок на документ.`,
      );
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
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
window.readerCommand = (command) => {
  switch (command.type) {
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
    pinch.nextWidth = pinchWidth(
      pinch.width,
      pinch.distance,
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    );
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
      tapTimer = setTimeout(() => send("toggle"), 260);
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
