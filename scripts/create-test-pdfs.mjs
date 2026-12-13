import { mkdir, writeFile } from "node:fs/promises";
// Small, original vector fixtures. No network, third-party PDFs or personal files.
const folder = "test-results/fixtures";
await mkdir(folder, { recursive: true });
function pdfDocument(sizes) {
  const objects = [];
  const object = (value) => {
    objects.push(value);
    return objects.length;
  };
  const catalog = object("");
  const tree = object("");
  const font = object("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pages = [];
  for (const [index, [width, height]] of sizes.entries()) {
    const commands = ["1 1 1 rg", `0 0 ${width} ${height} re f`];
    for (let panel = 0; panel < Math.ceil(height / 480); panel++) {
      const top = height - panel * 480 - 20;
      const y = Math.max(20, top - 440);
      if (top <= y) break;
      const left = index === 1 ? width * 0.2 : width * 0.08;
      const right = index === 1 ? width * 0.1 : width * 0.08;
      commands.push(
        `${panel % 2 ? ".16 .39 .32" : ".82 .90 .76"} rg`,
        `${left} ${y} ${width - left - right} ${top - y} re f`,
      );
      commands.push(
        panel % 2 ? "1 1 1 rg" : ".05 .15 .10 rg",
        `BT /F1 24 Tf ${left + 20} ${y + (top - y) / 2} Td (PAGE ${index + 1} - PANEL ${panel + 1}) Tj ET`,
      );
    }
    const stream = commands.join("\n");
    const content = object(
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    );
    pages.push(
      object(
        `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] =
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((id) => `${id} 0 R`).join(" ")}] >>`;
  let body = "%PDF-1.7\n";
  const offsets = [0];
  for (const [index, value] of objects.entries()) {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${value}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return body;
}
await writeFile(
  `${folder}/manhwa-demo.pdf`,
  pdfDocument([
    [600, 1200],
    [900, 1800],
    [600, 12000],
    [450, 900],
    [600, 1200],
  ]),
);
await writeFile(
  `${folder}/hundred-pages.pdf`,
  pdfDocument(Array.from({ length: 100 }, () => [600, 1200])),
);
await writeFile(
  `${folder}/broken.pdf`,
  "%PDF-1.7\nThis is deliberately incomplete.",
);
console.log(`Created original test PDFs in ${folder}`);
