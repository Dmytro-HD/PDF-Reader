const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const model = import("../src/domain/reader.ts");
const schema = import("../src/domain/schema.ts");
const workflow = import("../src/domain/importOperation.ts");
const incoming = import("../src/domain/incoming.ts");

test("incoming PDF links preserve encoded names and URI grants without allowing remote files", async () => {
  const { isLocalPdfUri, redirectSystemPath } = await incoming;
  assert.equal(isLocalPdfUri("content://downloads/document/msf%3A42"), true);
  assert.equal(isLocalPdfUri("https://example.org/a.pdf"), false);
  assert.equal(isLocalPdfUri("javascript:alert(1)"), false);
  assert.equal(isLocalPdfUri("content://provider/file\ninvalid"), false);
  const uri = "content://downloads/document/msf%3A42";
  const link = new URL("pdf-reader://incoming");
  link.searchParams.set("uri", uri);
  link.searchParams.set("name", "Манхва & книжка.pdf");
  const result = new URL(
    redirectSystemPath({ path: link.href }),
    "https://local",
  );
  assert.equal(result.pathname, "/incoming");
  assert.equal(result.searchParams.get("uri"), uri);
  assert.equal(result.searchParams.get("name"), "Манхва & книжка.pdf");
  assert.equal(redirectSystemPath({ path: "/settings" }), "/settings");
});

test("migration v2 retains existing reading positions and deduplicates only live documents", async () => {
  const { MIGRATION_2 } = await schema;
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      "CREATE TABLE documents(id TEXT PRIMARY KEY, page INTEGER, ratio REAL, deleted INTEGER DEFAULT 0); PRAGMA user_version=1;",
    );
    db.prepare("INSERT INTO documents(id,page,ratio) VALUES (?,?,?)").run(
      "existing",
      3,
      0.42,
    );
    db.exec(MIGRATION_2);
    const row = db
      .prepare("SELECT * FROM documents WHERE id=?")
      .get("existing");
    assert.equal(row.page, 3);
    assert.equal(row.ratio, 0.42);
    assert.equal(row.digest, null);
    db.prepare("UPDATE documents SET digest=? WHERE id=?").run(
      "same-pdf",
      "existing",
    );
    assert.throws(() =>
      db
        .prepare("INSERT INTO documents(id,digest) VALUES (?,?)")
        .run("duplicate", "same-pdf"),
    );
    db.prepare("UPDATE documents SET deleted=1 WHERE id=?").run("existing");
    db.prepare("INSERT INTO documents(id,digest) VALUES (?,?)").run(
      "replacement",
      "same-pdf",
    );
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 2);
  } finally {
    db.close();
  }
});

test("mixed page sizes have the same fitted content width without distorting proportions", async () => {
  const { normalizePreferences, pageGeometry } = await model;
  const prefs = normalizePreferences({ width: 1.25 });
  const a = pageGeometry(600, 1200, 400, prefs, 1);
  const b = pageGeometry(1200, 2400, 400, prefs, 2);
  assert.equal(a.contentWidth, 500);
  assert.equal(b.contentWidth, 500);
  assert.equal(a.height, b.height);
  assert.equal(a.height, 1000);
  assert.equal(a.offsetX, -50);
});
test("asymmetric margins and page overrides preserve the configured visible region", async () => {
  const { normalizePreferences, pageGeometry } = await model;
  const prefs = normalizePreferences({
    crop: { left: 0.1, right: 0.2 },
    overrides: { 2: { left: 0, right: 0 } },
  });
  const a = pageGeometry(1000, 2000, 350, prefs, 1);
  const b = pageGeometry(1000, 2000, 350, prefs, 2);
  assert.equal(a.factor, 0.5);
  assert.equal(a.offsetX, -50);
  assert.equal(a.height, 1000);
  assert.equal(b.factor, 0.35);
  assert.equal(b.offsetX, 0);
});
test("corrupt persisted settings cannot create zero crop width or invalid geometry", async () => {
  const { normalizePreferences, pageGeometry, normalizePosition } = await model;
  const prefs = normalizePreferences({
    width: Infinity,
    crop: { left: 1, right: 1 },
    pan: -8,
    overrides: { nope: {}, 9999: {} },
  });
  assert.equal(prefs.width, 1);
  assert.equal(prefs.pan, 0);
  assert.deepEqual(prefs.overrides, {});
  assert.ok(Number.isFinite(pageGeometry(600, 12000, 400, prefs, 1).height));
  assert.deepEqual(normalizePosition({ page: -1, ratio: NaN }, 12), {
    page: 1,
    ratio: 0,
  });
  assert.deepEqual(normalizePosition({ page: 200, ratio: 1.5 }, 12), {
    page: 12,
    ratio: 1,
  });
});
test("reader bridge rejects malformed messages and out of range positions", async () => {
  const { parseViewerMessage } = await model;
  for (const raw of [
    "bad",
    "null",
    "[]",
    '{"type":"execute"}',
    '{"type":"loaded","pages":0}',
    '{"type":"position","page":1,"ratio":-1}',
    '{"type":"preferences","preferences":null}',
  ])
    assert.equal(parseViewerMessage(raw), null);
  assert.deepEqual(
    parseViewerMessage('{"type":"position","page":10,"ratio":0.42}'),
    { type: "position", page: 10, ratio: 0.42 },
  );
});
test("a normalized anchor remains tied to the same panel after changing width and margins", async () => {
  const { normalizePreferences, pageGeometry } = await model;
  const ratio = 0.62;
  const before = pageGeometry(800, 16000, 400, normalizePreferences(null), 1);
  const after = pageGeometry(
    800,
    16000,
    400,
    normalizePreferences({ width: 1.6, crop: { left: 0.1, right: 0.1 } }),
    1,
  );
  assert.equal(
    (before.height * ratio) / before.factor,
    (after.height * ratio) / after.factor,
  );
});
test("migration is repeatable, bookmarks are unique by page, and deletion cascades", async () => {
  const { SCHEMA, SCHEMA_VERSION } = await schema;
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    db.exec(SCHEMA);
    db.exec(SCHEMA);
    assert.equal(
      db.prepare("PRAGMA user_version").get().user_version,
      SCHEMA_VERSION,
    );
    db.prepare(
      "INSERT INTO documents(id,name,originalName,filename,size,addedAt) VALUES (?,?,?,?,?,?)",
    ).run("a", "Манхва", "a.pdf", "a.pdf", 100, 1);
    db.prepare("INSERT INTO reading_preferences VALUES (?,?)").run("a", "{}");
    db.prepare("INSERT INTO bookmarks VALUES (?,?,?,?,?)").run(
      "b",
      "a",
      2,
      0.42,
      1,
    );
    assert.throws(() =>
      db
        .prepare("INSERT INTO bookmarks VALUES (?,?,?,?,?)")
        .run("c", "a", 2, 0.7, 2),
    );
    db.prepare("UPDATE documents SET deleted=1 WHERE id=?").run("a");
    assert.equal(
      db.prepare("SELECT count(*) n FROM documents WHERE deleted=0").get().n,
      0,
    );
    db.prepare("DELETE FROM documents WHERE id=?").run("a");
    assert.equal(db.prepare("SELECT count(*) n FROM bookmarks").get().n, 0);
    assert.equal(
      db.prepare("SELECT count(*) n FROM reading_preferences").get().n,
      0,
    );
  } finally {
    db.close();
  }
});
for (const stage of ["copy", "commitFile", "insertRecord"])
  test(`interrupted import rolls back when ${stage} fails`, async () => {
    const { commitImport } = await workflow;
    const events = [];
    const steps = Object.fromEntries(
      ["copy", "commitFile", "insertRecord", "rollbackFiles"].map((name) => [
        name,
        async () => {
          events.push(name);
          if (stage === name) throw new Error(stage);
        },
      ]),
    );
    await assert.rejects(commitImport(steps), new RegExp(stage));
    assert.equal(events.at(-1), "rollbackFiles");
    assert.equal(events.filter((name) => name === "rollbackFiles").length, 1);
  });
test("successful import commits the file before inserting metadata and never removes it", async () => {
  const { commitImport } = await workflow;
  const events = [];
  await commitImport(
    Object.fromEntries(
      ["copy", "commitFile", "insertRecord", "rollbackFiles"].map((name) => [
        name,
        async () => {
          events.push(name);
        },
      ]),
    ),
  );
  assert.deepEqual(events, ["copy", "commitFile", "insertRecord"]);
});
