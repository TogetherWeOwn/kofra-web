const assert = require("node:assert/strict");
const { join } = require("node:path");
const { test } = require("node:test");
const { decide, enforceOpenLimit, parseExemptions, sweep } = require("./pr-limits.cjs");

process.chdir(join(__dirname, "..", ".."));

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-01T00:00:00Z");
const at = (ms) => new Date(ms).toISOString();
const context = { repo: { owner: "o", repo: "r" } };
const core = { info() {}, notice() {}, warning() {} };

function pr({
  number = 7,
  labels = [],
  labeledAt = {},
  updatedAt = NOW,
  mergeable = "CONFLICTING",
}) {
  return {
    number,
    mergeable,
    baseRefName: "main",
    updatedAt: at(updatedAt),
    author: { login: "outsider" },
    labels: { nodes: labels.map((name) => ({ name })) },
    timelineItems: {
      nodes: Object.entries(labeledAt).map(([name, t]) => ({ createdAt: at(t), label: { name } })),
    },
  };
}

function fakeGithub({ prs = [], fresh = {}, openPrs = [], writes = "record" }) {
  const calls = [];
  const write = (name) => async (args) => {
    if (writes === "throw") throw new Error(`${name} ran during a dry run`);
    calls.push([name, args.name ?? args.state ?? ""]);
  };
  return {
    calls,
    async graphql(query, variables) {
      if (query.includes("pullRequests(")) {
        return { repository: { pullRequests: { pageInfo: { hasNextPage: false }, nodes: prs } } };
      }
      if (query.includes("pullRequest(")) {
        return { repository: { pullRequest: fresh[variables.number] } };
      }
      return { search: { nodes: openPrs.map((number) => ({ number })) } };
    },
    rest: {
      issues: {
        addLabels: write("addLabels"),
        createComment: write("createComment"),
        removeLabel: write("removeLabel"),
      },
      pulls: { update: write("update") },
      repos: { getCollaboratorPermissionLevel: async () => ({ data: { permission: "read" } }) },
    },
  };
}

async function runSweep(t, github, dryRun = false) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  t.mock.method(globalThis, "setTimeout", (resolve) => resolve());
  await sweep({ github, context, core, dryRun });
  return github.calls;
}

const opened = (number, { action = "opened", sender = "outsider" } = {}) => ({
  ...context,
  payload: {
    action,
    sender: { login: sender },
    pull_request: { number, user: { login: "outsider", type: "User" }, labels: [] },
  },
});

test("a missing, empty or malformed exemption list fails instead of exempting nobody", () => {
  for (const text of ["", "# only a comment\n", "github:maintainer\nnot a login\n"]) {
    assert.throws(() => parseExemptions(text));
  }
});

test("activity after the closing notice sends the PR back to triage", () => {
  const noticed = NOW - 80 * HOUR;
  const labels = ["triage:closing"];
  const labeledAt = { "triage:closing": noticed };
  assert.equal(
    decide(pr({ labels, labeledAt, updatedAt: noticed }), new Set(), NOW),
    "close-notice",
  );
  assert.equal(
    decide(pr({ labels, labeledAt, updatedAt: noticed + HOUR }), new Set(), NOW),
    "clear-notice",
  );
});

test("a conflicting PR is closed only after seven idle days with the rebase label", () => {
  const labels = ["needs-rebase", "vouch:unvouched"];
  assert.equal(decide(pr({ labels, updatedAt: NOW - 24 * HOUR }), new Set(), NOW), "skip");
  assert.equal(
    decide(pr({ labels, updatedAt: NOW - 8 * 24 * HOUR }), new Set(), NOW),
    "close-conflict",
  );
});

test("the sweep re-reads a PR before closing it and spares one updated since the listing", async (t) => {
  const noticed = NOW - 80 * HOUR;
  const listed = pr({
    labels: ["triage:closing"],
    labeledAt: { "triage:closing": noticed },
    updatedAt: noticed,
  });
  const fresh = {
    state: "OPEN",
    mergeable: "MERGEABLE",
    updatedAt: at(NOW - HOUR),
    labels: listed.labels,
  };
  assert.deepEqual(await runSweep(t, fakeGithub({ prs: [listed], fresh: { 7: fresh } })), []);
});

test("a rebase request is posted before the label that starts its clock", async (t) => {
  const conflicting = pr({ labels: ["vouch:unvouched"] });
  assert.deepEqual(await runSweep(t, fakeGithub({ prs: [conflicting] })), [
    ["createComment", ""],
    ["addLabels", ""],
  ]);
});

test("closing a PR removes the label that closed it, so a maintainer's reopen sticks", async (t) => {
  const noticed = NOW - 80 * HOUR;
  const listed = pr({
    labels: ["triage:closing"],
    labeledAt: { "triage:closing": noticed },
    updatedAt: noticed,
  });
  const fresh = {
    state: "OPEN",
    mergeable: "MERGEABLE",
    updatedAt: listed.updatedAt,
    labels: listed.labels,
  };
  assert.deepEqual(await runSweep(t, fakeGithub({ prs: [listed], fresh: { 7: fresh } })), [
    ["createComment", ""],
    ["update", "closed"],
    ["removeLabel", "triage:closing"],
  ]);
});

async function closesOverLimit(payload, openPrs) {
  const github = fakeGithub({ openPrs });
  await enforceOpenLimit({ github, context: payload, core, dryRun: false });
  return github.calls.some(([name]) => name === "update");
}

test("the open PR limit spares a reopen by someone else and counts only older PRs", async () => {
  const reopened = opened(10, { action: "reopened", sender: "maintainer" });
  assert.equal(await closesOverLimit(reopened, [1, 2, 3, 10]), false);
  assert.equal(await closesOverLimit(opened(10), [5, 10, 11, 12, 13]), false);
  assert.equal(await closesOverLimit(opened(10), [1, 2, 3, 10]), true);
});

test("a dry run writes nothing", async (t) => {
  const noticed = NOW - 80 * HOUR;
  const closing = pr({
    labels: ["triage:closing"],
    labeledAt: { "triage:closing": noticed },
    updatedAt: noticed,
  });
  const fresh = {
    state: "OPEN",
    mergeable: "MERGEABLE",
    updatedAt: closing.updatedAt,
    labels: closing.labels,
  };
  const prs = [closing, pr({ number: 8, labels: ["vouch:unvouched"] })];
  await runSweep(t, fakeGithub({ prs, fresh: { 7: fresh }, writes: "throw" }), true);
  const github = fakeGithub({ openPrs: [1, 2, 3, 10], writes: "throw" });
  await enforceOpenLimit({ github, context: opened(10), core, dryRun: true });
});
