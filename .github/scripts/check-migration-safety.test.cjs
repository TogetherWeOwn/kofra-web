const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
const { inspect, reason } = require("./check-migration-safety.cjs");

const kinds = (sql) => inspect(sql).map((f) => `${f.kind}:${f.name}`);
const namedAt = (revs) => (rev) => revs.includes(rev);

test("creating tables, columns with a default and indexes is safe", () => {
  assert.deepEqual(
    kinds(`CREATE TABLE a (id TEXT NOT NULL PRIMARY KEY, n INTEGER NOT NULL);
      ALTER TABLE a ADD COLUMN b TEXT;
      ALTER TABLE a ADD COLUMN c INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX a_b ON a (b); DROP INDEX a_b;`),
    [],
  );
});

test("drops and renames are flagged by the name they take away", () => {
  assert.deepEqual(kinds("DROP TABLE IF EXISTS old_thing;"), ["reference:old_thing"]);
  assert.deepEqual(kinds('ALTER TABLE t DROP COLUMN "legacy";'), ["reference:legacy"]);
  assert.deepEqual(kinds("ALTER TABLE t RENAME COLUMN a TO b;"), ["reference:a"]);
  assert.deepEqual(kinds("ALTER TABLE t RENAME TO u;"), ["reference:t"]);
  assert.deepEqual(kinds("ALTER TABLE t DROP CONSTRAINT t_pkey;"), []);
});

test("a NOT NULL column without a default is flagged", () => {
  assert.deepEqual(kinds("ALTER TABLE t ADD COLUMN c TEXT NOT NULL;"), ["not-null:t"]);
  assert.deepEqual(kinds("ALTER TABLE t ALTER COLUMN c SET NOT NULL;"), ["not-null:t"]);
  assert.deepEqual(kinds("ALTER TABLE t ADD COLUMN c TEXT NOT NULL DEFAULT '';"), []);
});

test("a table created in the same file may be dropped or renamed there", () => {
  assert.deepEqual(
    kinds("CREATE TABLE t_new (id TEXT); ALTER TABLE t_new RENAME TO t_final; DROP TABLE t_new;"),
    [],
  );
});

test("a rollback-safe comment accepts the next statement only", () => {
  assert.deepEqual(
    kinds("-- rollback-safe: rebuild keeps the name\nDROP TABLE a;\nDROP TABLE b;"),
    ["reference:b"],
  );
  assert.deepEqual(kinds("-- rollback-safe:\nDROP TABLE a;"), ["reference:a"]);
  assert.deepEqual(kinds("-- comment mentioning DROP TABLE x;\nSELECT 1;"), []);
  assert.deepEqual(kinds("INSERT INTO t VALUES ('drop table x; here');"), []);
});

test("DEFAULT and NOT NULL are read from the column, not from quoted text or CHECK expressions", () => {
  assert.deepEqual(kinds("ALTER TABLE t ADD COLUMN c TEXT NOT NULL CHECK (c <> 'default');"), [
    "not-null:t",
  ]);
  assert.deepEqual(
    kinds("ALTER TABLE t ADD COLUMN c TEXT CHECK (c IS NOT NULL OR d IS NULL);"),
    [],
  );
  assert.deepEqual(kinds("ALTER TABLE t ADD COLUMN c TEXT NOT NULL DEFAULT 'x';"), []);
  assert.deepEqual(kinds('ALTER TABLE t ADD COLUMN "a,b" TEXT NOT NULL;'), ["not-null:t"]);
});

test("a table created after its drop is a rebuild of a live table, not exempt", () => {
  assert.deepEqual(kinds("DROP TABLE live; CREATE TABLE live (k TEXT);"), ["reference:live"]);
  assert.deepEqual(kinds("CREATE TABLE fresh (k TEXT); DROP TABLE fresh;"), []);
});

test("a drop passes only when neither the live release nor this change still names it", () => {
  const drop = { kind: "reference", name: "legacy" };
  assert.match(reason(drop, "abc1234", namedAt(["abc1234"])), /live release/);
  assert.match(reason(drop, "abc1234", namedAt(["HEAD"])), /this change/);
  assert.equal(reason(drop, "abc1234", namedAt([])), "");
});

const dir = "apps/site/migrations/";
const pending = dir + "002 pending.sql";
const next = dir + "003.sql";
const sql = "CREATE TABLE a (id INTEGER);\nCREATE INDEX idx ON a (id);";

function repository(t, files) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "migration-safety-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  fs.mkdirSync(path.join(cwd, dir), { recursive: true });
  function snapshot(changes) {
    for (const [file, contents] of Object.entries(changes)) {
      const target = path.join(cwd, file);
      if (contents === null) fs.unlinkSync(target);
      else fs.writeFileSync(target, contents);
    }
    git("add", "-A");
    git("commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  }
  const base = snapshot(files);
  function check(expected, message, revision = base) {
    const script = path.join(__dirname, "check-migration-safety.cjs");
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, revision, dir], {
      cwd,
      encoding: "utf8",
    });
    assert.equal(status, expected, stderr + stdout);
    assert.match(stdout, message);
  }
  return { git, snapshot, check };
}

for (const [name, change] of Object.entries({
  empty: { [pending]: "" },
  "commented out": { [pending]: "/* " + sql + " */" },
  removed: { [pending]: null },
  renamed: { [pending]: null, [next]: sql },
  truncated: { [pending]: sql.split("\n")[0] },
  rewritten: { [pending]: "-- rollback-safe: reviewed\n" + sql.replace("INTEGER", "TEXT") },
  appended: { [pending]: sql + "\nSELECT 1;" },
})) {
  test(`rejects a pending migration that is ${name}`, (t) => {
    const { snapshot, check } = repository(t, { [pending]: sql });
    snapshot(change);
    check(1, /002 pending\.sql.*committed migrations/);
  });
}

test("protects a migration added to the supplied base after the branch diverged", (t) => {
  const { git, snapshot, check } = repository(t, { "app.js": "initial" });
  const start = git("rev-parse", "HEAD");
  const base = snapshot({ [pending]: sql });
  git("checkout", "-q", start);
  snapshot({ "app.js": "other" });
  check(1, /committed migrations/, base);
});

test("removing only a drop still changes a pending migration", (t) => {
  const add = "ALTER TABLE a ADD COLUMN note TEXT;";
  const { snapshot, check } = repository(t, {
    [pending]: add + "\nALTER TABLE a DROP COLUMN obsolete;",
  });
  snapshot({ [pending]: add });
  check(1, /committed migrations/);
});

test("edits to a mixed-case SQL file cannot hide behind an extension", (t) => {
  const file = dir + "002_pending.SQL";
  const { snapshot, check } = repository(t, { [file]: sql });
  snapshot({ [file]: "" });
  check(1, /committed migrations/);
});

test("the checker reads committed SQL even when a local edit restores it", (t) => {
  const { git, snapshot, check } = repository(t, { [pending]: sql });
  snapshot({ [pending]: "" });
  git("restore", "--source=HEAD^", "--", pending);
  check(1, /committed migrations/);
});

test("changes outside the migration directory do not enter the check", (t) => {
  const { snapshot, check } = repository(t, { [pending]: sql, "fixture.sql": sql });
  snapshot({ "fixture.sql": null, [dir + "notes.md"]: "notes" });
  check(0, /Checked 0 migration/);
});

test("allows removing the last comment but keeps the migration file", (t) => {
  const { git, snapshot, check } = repository(t, { [pending]: "-- archive\n" });
  for (const contents of ["\n", ""]) {
    snapshot({ [pending]: contents });
    assert.equal(git("ls-tree", "--name-only", "HEAD", "--", pending), pending);
    assert.equal(git("cat-file", "-s", "HEAD:" + pending), String(contents.length));
    check(0, /Checked 1 migration/);
  }
  snapshot({ [pending]: null });
  check(1, /committed migrations/);
});

test("accepts comment edits without rechecking historical DDL", (t) => {
  const { snapshot, check } = repository(t, {
    [pending]: "DROP TABLE legacy; -- old",
    "app.js": "legacy",
  });
  snapshot({
    [pending]: "/* note */ DROP/**/TABLE legacy/* before delimiter */; -- new",
    [next]: sql,
  });
  check(0, /rollback-safe/);
});

for (const [prefix, end] of [
  ["SELECT", ";"],
  ["SELECT", ""],
  ["WITH t AS (SELECT 1) SELECT", ";"],
  ["SELECT 0 UNION ALL SELECT", ";"],
]) {
  test(`preserves trailing expression comments in ${prefix} 1+2 /* note */${end}`, (t) => {
    const migration = (note) => `${prefix} 1+2 /* ${note} */${end}`;
    const db = new DatabaseSync(":memory:");
    try {
      for (const note of ["old", "new"]) {
        // A compound SELECT takes its column names from the first arm.
        const expected = prefix.includes("UNION") ? "0" : `1+2 /* ${note} */`;
        assert.equal(db.prepare(migration(note)).columns()[0].name, expected);
      }
    } finally {
      db.close();
    }
    const { snapshot, check } = repository(t, { [pending]: migration("old") });
    snapshot({ [pending]: migration("new") });
    check(1, /committed migrations/);
  });
}

test("comments beside operators change implicit SELECT column names", (t) => {
  const { snapshot, check } = repository(t, { [pending]: "SELECT 1+2, 'a'||'b', 3<=4;" });
  snapshot({ [pending]: "SELECT 1/**/+2, 'a'||/* note */'b', 3-- note\n<=4;" });
  check(1, /committed migrations/);
});

test("a changed nested SELECT name can stop the migration before the next statement", (t) => {
  const migration = (expr) => `SELECT [1+2] FROM (SELECT ${expr}); CREATE TABLE result(n);`;
  const before = migration("1+2");
  const after = migration("1/**/+2");
  for (const sql of [before, after]) {
    const db = new DatabaseSync(":memory:");
    try {
      if (sql === before) db.exec(sql);
      else assert.throws(() => db.exec(sql), /no such column: 1\+2/);
      assert.equal(db.prepare("PRAGMA table_info(result)").all().length, sql === before ? 1 : 0);
    } finally {
      db.close();
    }
  }
  const { snapshot, check } = repository(t, { [pending]: before });
  snapshot({ [pending]: after });
  check(1, /committed migrations/);
});

for (const expr of ["1/**/+2", "1 + 2"]) {
  test(`changing an implicit column name to ${expr} changes a NATURAL JOIN`, (t) => {
    const query = (value) =>
      `SELECT count(*) AS n FROM (SELECT ${value}) NATURAL JOIN (SELECT 0 AS "1+2");`;
    const before = query("1+2");
    const after = query(expr);
    const db = new DatabaseSync(":memory:");
    try {
      assert.equal(db.prepare(before).get().n, 0);
      assert.equal(db.prepare(after).get().n, 1);
    } finally {
      db.close();
    }
    const { snapshot, check } = repository(t, { [pending]: before });
    snapshot({ [pending]: after });
    check(1, /committed migrations/);
  });
}

test("allows documentation at statement boundaries but keeps the whole trigger body", (t) => {
  const migration = (note) => `-- ${note}
    CREATE TABLE result(n);
    /* ${note} */
    CREATE TEMP TRIGGER t AFTER INSERT ON result BEGIN
      SELECT CASE WHEN new.n THEN '; END;' END;
      /* inside */ UPDATE result SET n=9;
    END;
    -- ${note}
    INSERT INTO result VALUES (1);`;
  const before = migration("old");
  const after = migration("new");
  assert.deepEqual(stored(before), ["n", "", 9]);
  assert.deepEqual(stored(after), ["n", "", 9]);
  const { snapshot, check } = repository(t, { [pending]: before });
  snapshot({ [pending]: after });
  check(0, /Checked 1 migration/);
  snapshot({ [pending]: after.replace("inside", "edited") });
  check(1, /committed migrations/);
  snapshot({ [pending]: after.replace("VALUES (1)", "VALUES (2)") });
  check(1, /committed migrations/);
});

test("large migrations can be added and their comments edited without hiding SQL changes", (t) => {
  const { snapshot, check } = repository(t, { [pending]: sql });
  const padding = "--" + "x".repeat(1_050_000 - sql.length - 3) + "\n";
  const added = snapshot({ [next]: padding + sql });
  check(0, /Checked 1 migration/);
  const edited = padding.replace("x", "y") + sql;
  snapshot({ [next]: edited });
  check(0, /Checked 1 migration/, added);
  snapshot({ [next]: edited.replace("INTEGER", "TEXT") });
  check(1, /committed migrations/, added);
});

for (const [before, after] of [
  ["1/**/AS n", "1AS n"],
  ["1</**/=2", "1<=2"],
  ["1e/**/+2", "1e+2"],
  ["'a/**/+b'", "'a+b'"],
  ["'it''s -- a'", "'it''s -- b'"],
  ["'a  /* b */'", "'a /* b */'"],
  ['"a""/* b */"', '"a""/* c */"'],
  ["`a--b`", "`a--c`"],
  ["[a/*b*/]", "[a/*c*/]"],
  ["a/**/b", "ab"],
  ["1 - -2", "1 --2"],
  ["1 + 2", "1 + 3"],
  ["1 OR 0 AND 0", "(1 OR 0) AND 0"],
  ["1 < 2", "1 <= 2"],
]) {
  test(`preserves SQL in ${before}`, (t) => {
    const { snapshot, check } = repository(t, { [pending]: `SELECT ${before};` });
    snapshot({ [pending]: `SELECT ${after};` });
    check(1, /committed migrations/);
  });
}

// Execute only these synthetic fixtures. SQLite can use the original SQL text
// for column names and declared types, even when the tokens look identical.
function stored(sql) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql);
    const { name, type } = db.prepare("PRAGMA table_info(result)").get();
    return [name, type, db.prepare("SELECT * FROM result").get()[name]];
  } finally {
    db.close();
  }
}

for (const parameter of ["$p::part(--)", ":1(/*)", "@p(--)", "#p(--)", "\ufeff$p(--)"]) {
  test(`a suffix in ${parameter} cannot hide a later statement`, (t) => {
    const migration = (n) =>
      `SELECT ${parameter}; CREATE TABLE result AS SELECT ${n} AS n; /* end */`;
    assert.deepEqual(stored(migration(1)), ["n", "", 1]);
    assert.deepEqual(stored(migration(2)), ["n", "", 2]);
    const { snapshot, check } = repository(t, { [pending]: migration(1) });
    snapshot({ [pending]: migration(2) });
    check(1, /committed migrations/);
  });
}

for (const [before, after, value] of [
  ["$p::part(a/**/b)", "$p::part(a/*x*/b)", null],
  ["1+2", "1/**/+2", 3],
  ["1+2", "1 + 2", 3],
]) {
  test(`rejects changing the unaliased SQLite column name to ${after}`, (t) => {
    const migration = (expr) => `CREATE TABLE result AS SELECT ${expr};`;
    assert.deepEqual(stored(migration(before)), [before, "", value]);
    assert.deepEqual(stored(migration(after)), [after, "", value]);
    const { snapshot, check } = repository(t, { [pending]: migration(before) });
    snapshot({ [pending]: migration(after) });
    check(1, /committed migrations/);
  });
}

test("a SELECT after a trigger's internal semicolon can depend on an unaliased name", (t) => {
  const migration = (expr) => `CREATE TABLE result(n);
    CREATE TRIGGER t AFTER INSERT ON result BEGIN
      SELECT 1;
      SELECT RAISE(IGNORE) FROM (SELECT ${expr}) NATURAL JOIN (SELECT 0 AS "1+2");
      UPDATE result SET n=9;
    END;
    INSERT INTO result VALUES (1);`;
  const before = migration("1+2");
  const after = migration("1/**/+2");
  assert.deepEqual(stored(before), ["n", "", 9]);
  assert.deepEqual(stored(after), ["n", "", 1]);
  const { snapshot, check } = repository(t, { [pending]: before });
  snapshot({ [pending]: after });
  check(1, /committed migrations/);
});

test("a comment in a declared type can change the stored value", (t) => {
  const migration = (type) => `CREATE TABLE result(n ${type}); INSERT INTO result VALUES ('007');`;
  const before = migration("DOUBLE PRECISION");
  const after = migration("DOUBLE/*TEXT*/PRECISION");
  assert.deepEqual(stored(before), ["n", "DOUBLE PRECISION", 7]);
  assert.deepEqual(stored(after), ["n", "DOUBLE/*TEXT*/PRECISION", "007"]);
  const { snapshot, check } = repository(t, { [pending]: before });
  snapshot({ [pending]: after });
  check(1, /committed migrations/);
});

test("allows comments only at statement boundaries around parameters and identifiers containing $", (t) => {
  const migration = (note, inside = "old") =>
    `-- ${note}\nSELECT $p(--) AS a$b /* ${inside} */; /* ${note} */ CREATE TABLE result AS SELECT 1 AS a$b; -- ${note}`;
  assert.deepEqual(stored(migration("old")), ["a$b", "", 1]);
  assert.deepEqual(stored(migration("new")), ["a$b", "", 1]);
  const { snapshot, check } = repository(t, { [pending]: migration("old") });
  snapshot({ [pending]: migration("new") });
  check(0, /Checked 1 migration/);
  snapshot({ [pending]: migration("old", "new") });
  check(1, /committed migrations/);
});

test("new migrations still check both releases and required columns", (t) => {
  const { snapshot, check } = repository(t, { "app.js": "legacy" });
  snapshot({
    "app.js": "current",
    [next]: "DROP TABLE legacy; DROP TABLE current; ALTER TABLE a ADD b TEXT NOT NULL;",
  });
  check(1, /live release.*legacy[\s\S]*this change still uses "current"[\s\S]*without a DEFAULT/);
});

test("documentation after a trigger does not exempt new SQL from inspection", (t) => {
  const trigger = "CREATE TRIGGER t AFTER INSERT ON a BEGIN SELECT 1; END;";
  const { snapshot, check } = repository(t, { [pending]: sql + "\n" + trigger });
  snapshot({ [pending]: sql + "\n" + trigger + "\n/* note */" });
  check(0, /Checked 1 migration/);
  snapshot({ [next]: "ALTER TABLE a ADD b TEXT NOT NULL;" });
  check(1, /003\.sql.*without a DEFAULT/);
});

test("new migrations allow reviewed exceptions and names unused in both releases", (t) => {
  const { snapshot, check } = repository(t, { [pending]: sql });
  snapshot({
    [next]:
      "-- rollback-safe: synthetic fixture\nALTER TABLE a ADD b TEXT NOT NULL; DROP TABLE old;",
  });
  check(0, /Checked 1 migration/);
});
