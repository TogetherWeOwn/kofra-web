#!/usr/bin/env node
"use strict";

const { execFileSync } = require("node:child_process");

function parseStatements(sql) {
  const statements = [];
  let text = "";
  let marked = false;
  let i = 0;
  const finish = () => {
    const normalized = text.replace(/\s+/g, " ").trim();
    if (normalized) statements.push({ text: normalized, marked });
    text = "";
    marked = false;
  };
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === "--") {
      const end = sql.indexOf("\n", i);
      const comment = sql.slice(i + 2, end === -1 ? sql.length : end);
      if (/^\s*rollback-safe:\s*\S/i.test(comment)) marked = true;
      i = end === -1 ? sql.length : end;
    } else if (two === "/*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
      text += " ";
    } else if (sql[i] === "'" || sql[i] === '"' || sql[i] === "`") {
      const quote = sql[i];
      let j = i + 1;
      while (j < sql.length && !(sql[j] === quote && sql[j + 1] !== quote))
        j += sql[j] === quote ? 2 : 1;
      text += sql.slice(i, j + 1);
      i = j + 1;
    } else if (sql[i] === ";") {
      finish();
      i += 1;
    } else {
      text += sql[i];
      i += 1;
    }
  }
  finish();
  return statements;
}

const IDENT = String.raw`("[^"]+"|` + "`[^`]+`" + String.raw`|\[[^\]]+\]|[\w$.]+)`;

function bare(identifier) {
  const unquoted = identifier.replace(/^["`[]|["`\]]$/g, "");
  return unquoted
    .split(".")
    .pop()
    .replace(/^["`[]|["`\]]$/g, "");
}

function inspect(sql) {
  const statements = parseStatements(sql);
  const createdAt = new Map();
  statements.forEach(({ text }, index) => {
    const match = new RegExp(
      `^create\\s+(?:temp\\w*\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${IDENT}`,
      "i",
    ).exec(text);
    const name = match && bare(match[1]).toLowerCase();
    if (name && !createdAt.has(name)) createdAt.set(name, index);
  });
  const findings = [];
  for (const [index, { text, marked }] of statements.entries()) {
    if (marked) continue;
    const before = findings.length;
    let match;
    if ((match = new RegExp(`^drop\\s+table\\s+(?:if\\s+exists\\s+)?${IDENT}`, "i").exec(text))) {
      findings.push({
        kind: "reference",
        name: bare(match[1]),
        message: `drops table ${bare(match[1])}`,
      });
    } else if (
      (match = new RegExp(
        `^alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${IDENT}\\s+(.*)$`,
        "i",
      ).exec(text))
    ) {
      const table = bare(match[1]);
      const action = match[2];
      let m;
      if ((m = new RegExp(`^rename\\s+to\\s+${IDENT}`, "i").exec(action))) {
        findings.push({
          kind: "reference",
          name: table,
          message: `renames table ${table} to ${bare(m[1])}`,
        });
      } else if (
        (m = new RegExp(`^rename\\s+(?:column\\s+)?${IDENT}\\s+to\\s+${IDENT}`, "i").exec(action))
      ) {
        findings.push({
          kind: "reference",
          name: bare(m[1]),
          message: `renames column ${table}.${bare(m[1])}`,
        });
      }
      for (const part of splitTopLevel(action)) {
        if (
          (m = new RegExp(`^drop\\s+(?:column\\s+)?(?:if\\s+exists\\s+)?${IDENT}`, "i").exec(
            part,
          )) &&
          !/^(constraint|primary|foreign|unique|check|index|default)$/i.test(bare(m[1]))
        ) {
          findings.push({
            kind: "reference",
            name: bare(m[1]),
            message: `drops column ${table}.${bare(m[1])}`,
          });
        } else if (
          /^add\s+(?:column\s+)?(?!constraint\b|primary\b|foreign\b|unique\b|check\b)/i.test(
            part,
          ) &&
          /\bnot\s+null\b/i.test(columnClauses(part)) &&
          !/\bdefault\b|\bgenerated\b/i.test(columnClauses(part))
        ) {
          findings.push({
            kind: "not-null",
            name: table,
            message: `adds a NOT NULL column to ${table} without a DEFAULT`,
          });
        } else if (/^alter\s+(?:column\s+)?\S+\s+set\s+not\s+null\b/i.test(part)) {
          findings.push({
            kind: "not-null",
            name: table,
            message: `sets a column of ${table} NOT NULL`,
          });
        }
      }
    }
    for (const finding of findings.splice(before)) {
      const created = createdAt.get(finding.name.toLowerCase());
      if (!(finding.kind === "reference" && created !== undefined && created < index))
        findings.push(finding);
    }
  }
  return findings;
}

function columnClauses(part) {
  let out = "";
  let depth = 0;
  for (let i = 0; i < part.length; i += 1) {
    const ch = part[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      let j = i + 1;
      while (j < part.length && !(part[j] === ch && part[j + 1] !== ch))
        j += part[j] === ch ? 2 : 1;
      out += depth ? " " : " Q ";
      i = j;
    } else if (ch === "(") {
      if (depth === 0) out += " ( ";
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) out += " ) ";
    } else if (depth === 0) {
      out += ch;
    }
  }
  return out.replace(/\bcheck\s*\(\s*\)/gi, " ");
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "'" || text[i] === '"' || text[i] === "`") {
      const quote = text[i];
      i += 1;
      while (i < text.length && !(text[i] === quote && text[i + 1] !== quote))
        i += text[i] === quote ? 2 : 1;
    } else if (text[i] === "(") depth += 1;
    else if (text[i] === ")") depth -= 1;
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

const EXCLUDED = [
  ":(exclude,glob)**/migrations*/**",
  ":(exclude,glob)**/*.md",
  ":(exclude,glob)**/*.lock",
  ":(exclude,glob)**/package-lock.json",
  ":(exclude,glob)**/pnpm-lock.yaml",
];

function referencedAt(rev, name) {
  try {
    execFileSync(
      "git",
      ["grep", "-q", "-I", "-i", "-w", "-F", "-e", name, rev, "--", ".", ...EXCLUDED],
      { stdio: "ignore" },
    );
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    throw error;
  }
}

function reason(finding, base, usedAt) {
  if (finding.kind === "not-null") return "the previous release keeps writing rows without it";
  if (usedAt(base, finding.name)) {
    return `the live release (${base.slice(0, 12)}) still uses "${finding.name}"; stop using it in one release and drop it in the next`;
  }
  if (usedAt("HEAD", finding.name)) return `this change still uses "${finding.name}"`;
  return "";
}

// As in sqlite3_complete, a trigger ends only at the token sequence ; END ;
// so neither an internal semicolon nor a CASE expression's END finishes it.
function statementState(state, token) {
  if (state === "trigger" || state === "step" || state === "end") {
    if (token === ";") return state === "end" ? "start" : "step";
    return state === "step" && /^END$/i.test(token) ? "end" : "trigger";
  }
  if (token === ";") return "start";
  if (state === "start") {
    if (/^DROP$/i.test(token)) return "drop";
    if (/^SELECT$/i.test(token)) return "select";
    if (/^EXPLAIN$/i.test(token)) return "explain";
  }
  if (state === "start" || state === "explain") {
    if (/^CREATE$/i.test(token)) return "create";
    if (state === "explain" && /^(QUERY|PLAN)$/i.test(token)) return state;
    return "statement";
  }
  if (state === "create") {
    if (/^TRIGGER$/i.test(token)) return "trigger";
    if (!/^TEMP(ORARY)?$/i.test(token)) return "statement";
  }
  return state;
}

function migrationSql(sql) {
  const tokens = new RegExp(
    [
      /(--[^\n]*|\/\*[\s\S]*?\*\/|[ \t\r\n\f]+|\ufeff)/,
      /[xX]?'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]/,
      // Keep exponent signs and adjacent identifier characters attached to numbers.
      /0[xX][\da-fA-F_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?[\w$\u0080-\uffff]*/,
      // A $ inside an identifier belongs to it. Named parameters can include
      // :: and a suffix where even --, /* and semicolons are part of the name.
      /[_a-zA-Z\u0080-\uffff][\w$\u0080-\uffff]*/,
      /[:@$#](?:[\w$\u0080-\uffff]|::)+(?:\([^)]*\)?)?|\?\d*/,
      /->>?|\|\||<<|>>|<=|>=|<>|==|!=|[\s\S]/,
    ]
      .map((pattern) => pattern.source)
      .join("|"),
    "g",
  );
  // readMigration rejects NUL, so it unambiguously separates whole tokens.
  let result = "";
  let state = "start";
  let separators = "";
  for (const match of sql.matchAll(tokens)) {
    const [token, separator] = match;
    if (separator) {
      // DROP has no expressions or declared types. Token boundaries still matter.
      if (state !== "start" && state !== "drop") separators += token + "\0";
      continue;
    }
    // SQLite uses exact expression text for implicit names, even in subqueries.
    // Only the gap just before a SELECT's terminator is outside its expressions.
    if (state !== "select" || token !== ";") result += separators;
    separators = "";
    result += token + "\0";
    state = statementState(state, token);
  }
  return result + separators;
}

function readMigration(id) {
  const blob = execFileSync("git", ["cat-file", "blob", id], { maxBuffer: Infinity });
  if (blob.includes(0)) throw new Error("Unexpected NUL in SQL migration");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(blob);
}

function run(base, dirs) {
  // Compare the actual trees, including pending migrations on the supplied base.
  // With rename detection off, moving a file always includes a deletion.
  const changed = execFileSync(
    "git",
    ["diff", "--raw", "-z", "--no-abbrev", "--no-renames", base, "HEAD", "--", ...dirs],
    { encoding: "utf8" },
  ).split("\0");
  let failed = false;
  let checked = 0;
  for (let i = 0; i + 1 < changed.length; i += 2) {
    const file = changed[i + 1];
    if (!/\.sql$/i.test(file)) continue;
    checked += 1;
    const [oldMode, mode, oldId, newId, status] = changed[i].split(" ");
    const regular = mode === "100644" || mode === "100755";
    if (regular && status === "M" && oldMode === ":" + mode) {
      const current = readMigration(newId);
      if (current.length && migrationSql(current) === migrationSql(readMigration(oldId))) continue;
    }
    if (!regular || status !== "A") {
      failed = true;
      console.log(
        `::error file=${file}::Keep committed migrations intact, including pending ones. Only comments may change in ${file}. Put new SQL in a new migration.`,
      );
      continue;
    }
    for (const finding of inspect(readMigration(newId))) {
      const why = reason(finding, base, referencedAt);
      if (why) {
        failed = true;
        console.log(
          `::error file=${file}::${file} ${finding.message}, which is not rollback-safe: ${why}. Add a DEFAULT, or split it into expand then contract releases. A reviewed exception takes a "-- rollback-safe: <reason>" comment on the statement.`,
        );
      }
    }
  }
  console.log(
    failed ? "Not rollback-safe." : `Checked ${checked} migration file(s): rollback-safe.`,
  );
  return failed ? 1 : 0;
}

module.exports = { parseStatements, inspect, reason };

if (require.main === module) {
  const [base, ...dirs] = process.argv.slice(2);
  if (!/^[0-9a-f]{7,40}$/.test(base || "")) {
    console.error("usage: check-migration-safety.cjs <base-sha> [migration-dir ...]");
    process.exit(2);
  }
  process.exit(run(base, dirs.length ? dirs : ["migrations/"]));
}
