const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

const read = (path) => readFileSync(path, "utf8").replace(/^\s*#.*\n/gm, "");
const dir = join(__dirname, "..", "workflows");
const workflows = readdirSync(dir)
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => ({ file: f, text: read(join(dir, f)) }));
const actionsDir = join(__dirname, "..", "actions");
const actions = readdirSync(actionsDir).map((name) => ({
  file: `actions/${name}/action.yml`,
  text: read(join(actionsDir, name, "action.yml")),
}));
const workflow = (file) => workflows.find((w) => w.file === file).text;
const action = (name) => actions.find((a) => a.file === `actions/${name}/action.yml`).text;

function jobs(text) {
  const body = text.split(/^jobs:\n/m)[1] ?? "";
  const found = {};
  for (const block of body.split(/^(?=  [\w-]+:\n)/m)) {
    const name = /^  ([\w-]+):\n/.exec(block)?.[1];
    if (name) found[name] = block;
  }
  return found;
}

const header = (block) => block.split(/^ {4}steps:\n/m)[0];
const field = (block, key) =>
  new RegExp(`^ {4}${key}:(.*\\n(?: {6,}.*\\n)*)`, "m").exec(header(block))?.[1] ?? "";
const needs = (block) => field(block, "needs").match(/[\w-]+/g) ?? [];
const steps = (block) => block.split(/^ {6}- /m).slice(1);
const canWrite = (block) =>
  /contents: write|write-all|create-github-app-token|packages: write/.test(block);
const runsProjectCode = (block) =>
  /setup-ci-deps|setup-vp@|\b(?:vp|pnpm|npm|npx|yarn|bun|cargo|uv|pip|poetry|go|make) (?:install|i|ci|run|build|test|exec|sync|get|generate)\b/.test(
    block,
  );

for (const { file, text } of [...workflows, ...actions]) {
  test(`${file}: third-party actions are pinned to a full commit SHA`, () => {
    for (const m of text.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)) {
      const ref = m[1];
      // ./ and $/ are actions in this repository; $/ reads them at the workflow's own commit.
      if (ref.startsWith("./") || ref.startsWith("$/") || ref.startsWith("docker://")) continue;
      assert.match(ref, /@[0-9a-f]{40}$/, `${ref} is not pinned to a commit SHA`);
    }
  });
}

// Outside the steps of a job the word may not appear at all, because YAML can spread one expression over several lines.
// An escape such as "\\x73" could spell it, so that counts too.
function sharedSecrets(text) {
  const named = /secrets|\\[xu]/i;
  const outsideSteps = (block) => block.replace(/^ {4}steps:\n(?: {6}.*\n| *\n)*/m, "");
  return [
    ...(named.test(text.split(/^jobs:\n/m)[0]) ? ["the workflow"] : []),
    ...Object.entries(jobs(text))
      // A call of a reusable workflow passes secrets: explicitly.
      .filter(([, block]) => !/^ {4}uses: /m.test(block) && named.test(outsideSteps(block)))
      .map(([name]) => name),
  ];
}

for (const { file, text } of workflows) {
  test(`${file}: permissions are declared, at the top or on every job`, () => {
    if (/^permissions:/m.test(text)) return;
    for (const [name, block] of Object.entries(jobs(text))) {
      assert.match(header(block), /^ {4}permissions:/m, `${name} has no permissions block`);
    }
  });

  test(`${file}: secrets reach steps, never the whole workflow or job`, () => {
    assert.deepEqual(sharedSecrets(text), []);
  });

  test(`${file}: no job both holds a write token and installs or runs project code`, () => {
    for (const [name, block] of Object.entries(jobs(text))) {
      if (/^ {4}uses: /m.test(block)) continue;
      assert.ok(!(canWrite(block) && runsProjectCode(block)), `${name} can write and runs code`);
    }
  });

  if (/^\s*pull_request_target:/m.test(text)) {
    test(`${file}: pull_request_target never checks out the pull request's code`, () => {
      assert.doesNotMatch(
        text,
        /ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.(?:sha|ref)/,
        "pull_request_target runs with secrets; checking out the PR head runs untrusted code with them",
      );
      assert.doesNotMatch(
        text,
        /\bgit\b["',\s[]+(?:checkout|switch|worktree|reset|restore|stash|merge|rebase|pull|cherry-pick|apply|am)\b/,
        "pull_request_target may fetch PR commits as git data, never put them in the working tree",
      );
      for (const [, path] of text.matchAll(/\brequire\(\s*([^)]*)\)/g)) {
        assert.match(path, /^["']node:|\.github\/scripts\//, `${path} is not a trusted script`);
      }
    });
  }
}

// A job with no status function in its if: gets an implicit success(), which is false when a
// job it needs was skipped, so it skips too and the required Check reads a skip.
function skipsWithItsNeeds(text) {
  const found = jobs(text);
  const canSkip = (name) =>
    name in found && (field(found[name], "if") !== "" || needs(found[name]).some(canSkip));
  return Object.entries(found).flatMap(([name, block]) => {
    if (/\b(?:always|cancelled|success|failure)\(\)/.test(field(block, "if"))) return [];
    const skippable = needs(block).filter(canSkip);
    if (skippable.length === 0) return [];
    return [
      `${name} skips whenever ${skippable.join(" or ")} skips. Add !cancelled() to its if: and check needs.${skippable[0]}.result.`,
    ];
  });
}

test("ci.yml: no required job skips just because a job it needs was skipped", () => {
  assert.deepEqual(skipsWithItsNeeds(workflows.find((w) => w.file === "ci.yml").text), []);
});

test("a secret for a whole workflow or job is seen in every form, in any workflow", () => {
  for (const file of ["ci.yml", "site-preview.yml", "deploy-production.yml"]) {
    const text = workflow(file);
    const [first] = Object.keys(jobs(text));
    for (const env of [
      "env:\n  TOKEN: ${{ secrets.EXAMPLE }}\n",
      "env:\n  TOKEN: >-\n    ${{\n    secrets.EXAMPLE\n    }}\n",
      "env:\n  TOKEN: |\n    ${{\n\n    secrets['EXAMPLE'] }}\n",
      "env:\n  A: b\n\n  ALL: ${{ toJSON(secrets) }}\n",
      "env: { TOKEN: '${{ secrets.EXAMPLE }}' }\n",
      'env: { TOKEN: "${{ \\x73ecrets.EXAMPLE }}" }\n',
    ]) {
      const inJob = env.replace(/^(?=.)/gm, "    ");
      const inStep = env.replace(/^(?=.)/gm, "        ");
      const step = `      - run: echo\n${inStep}`;
      assert.deepEqual(
        sharedSecrets(text.replace(/^jobs:\n/m, (jobsKey) => env + jobsKey)),
        ["the workflow"],
        `${file}: ${env}`,
      );
      assert.deepEqual(
        sharedSecrets(text.replace(/^ {4}steps:\n/m, (stepsKey) => inJob + stepsKey)),
        [first],
        `${file}, before the steps: ${env}`,
      );
      assert.deepEqual(
        sharedSecrets(`on: push\njobs:\n  a:\n    steps:\n${step}${inJob}`),
        ["a"],
        `after the steps: ${env}`,
      );
      assert.deepEqual(
        sharedSecrets(text.replace(/^ {4}steps:\n/m, (stepsKey) => stepsKey + step)),
        [],
        `${file}, in one step: ${env}`,
      );
    }
  }
});

// The names under `on:`, in any of the forms that GitHub accepts. An inline mapping also returns its inner keys.
function triggers(text) {
  const [, inline, block] = /^["']?on["']?:(.*)\n((?:(?: .*)?\n)*)/m.exec(text);
  const flow = inline.replace(/#.*/, "").trim();
  if (flow) return `${flow}\n${block.replace(/#.*/g, "")}`.match(/\w+/g) ?? [];
  const indent = /^ +/.exec(block)[0];
  return [...block.matchAll(new RegExp(`^${indent}(?:- *)?["']?(\\w+)`, "gm"))].map((m) => m[1]);
}

// A job reaches production through the environment that holds its credentials, or by starting a workflow that does.
// A workflow that names a production deploy counts, however it would start one. A message about it does not.
const reachesProduction = (text) =>
  Object.values(jobs(text)).some((block) =>
    /production|\$\{\{/i.test(/^ {4}environment:(.*\n(?: {6}.*\n)*)/m.exec(block)?.[1] ?? ""),
  ) ||
  /deploy(?:-[\w-]*| )production/i.test(
    text.replace(/^name:.*$|^ *#.*$|^ *echo "(?:[^"$`]|\$\{?\w)*"(?: >&2)?$/gm, ""),
  );

test("only a manual run starts a workflow that can reach production", () => {
  const reaching = workflows.filter(({ text }) => reachesProduction(text));
  assert.ok(
    reaching.some(({ file }) => file === "deploy-production.yml"),
    "deploy-production.yml is not recognized",
  );
  for (const { file, text } of reaching) {
    assert.deepEqual(
      triggers(text),
      ["workflow_dispatch"],
      `${file} can reach production without a manual run`,
    );
  }
});

const productionTag = "refs/tags/production-20261228-180000";
const ownIf = (block) =>
  (/^ {4}if:(.*\n(?: {6,}.*\n)*)/m.exec(header(block))?.[1] ?? "true")
    .replace(/^\s*[>|]-?\s*\n/, "")
    .replace(/\$\{\{|\}\}/g, "")
    .trim();
const needed = (block) => {
  const [, inline, list] = /^ {4}needs:(.*)\n((?: {6}- .*\n)*)/m.exec(header(block)) ?? [
    null,
    "",
    "",
  ];
  return `${inline}\n${list}`.match(/[\w-]+(?=[\s,\]]|$)/g)?.filter((name) => name !== "-") ?? [];
};
// Whether a job can start on `ref` for some result of the jobs it needs. A job that needs a skipped one is skipped too,
// unless its own condition asks for the state of the run.
function canStart(all, name, ref, inputs = {}) {
  const condition = ownIf(all[name]);
  const needs = needed(all[name]);
  const asks = /\b(?:always|cancelled|failure|success)\(\)/.test(condition);
  if (!asks && !needs.every((need) => canStart(all, need, ref, inputs))) return false;
  const evaluate = new Function(
    "github",
    "inputs",
    "needs",
    "startsWith",
    "always",
    "cancelled",
    "failure",
    `return (${condition})`,
  );
  const repository = { repository: "TogetherWeOwn/kofra-web" };
  const github = {
    ...repository,
    ref,
    ref_protected: true,
    run_attempt: 1,
    event_name: "workflow_dispatch",
  };
  return ["success", "failure"].some((result) =>
    evaluate(
      github,
      inputs,
      Object.fromEntries(
        needs.map((need) => [need, { result, outputs: { pending: "true", attempt: 1 } }]),
      ),
      (value, prefix) => value.startsWith(prefix),
      () => true,
      () => false,
      () => result === "failure",
    ),
  );
}
const environmentName = (block) => {
  const [, inline, nested] = /^ {4}environment:(.*)\n((?: {6}.*\n)*)/m.exec(block) ?? [
    null,
    "",
    "",
  ];
  return (/\bname: *(\$\{\{.*?\}\}[\w-]*|[\w-]+)/.exec(inline || nested)?.[1] ?? inline).trim();
};
// An expression can be `production`.
const productionJobs = (all) =>
  all.flatMap(({ file, text }) =>
    Object.entries(jobs(text))
      .filter(([, block]) => /production|\$\{\{/i.test(environmentName(block)))
      .map(([name]) => ({ file, name, all: jobs(text) })),
  );

test("a job gets a production environment only on a production- tag", () => {
  for (const [environment, count] of [
    [" production", 1],
    ["\n      name: production", 1],
    [" { name: production, deployment: false }", 1],
    [" ${{ inputs.target }}", 1],
    ["\n      url: https://example.com\n      name: ${{ inputs.target || 'production' }}", 1],
    [" staging", 0],
    ["\n      name: staging\n      url: ${{ steps.x.outputs.url }}", 0],
  ]) {
    const text = `on: workflow_dispatch\njobs:\n  new:\n    environment:${environment}\n    steps:\n      - run: true\n`;
    const found = productionJobs([{ file: "new.yml", text }]);
    assert.equal(found.length, count, environment);
    for (const { all, name } of found)
      assert.equal(
        canStart(all, name, "refs/heads/main"),
        true,
        "a job without a condition passes",
      );
  }
  const found = productionJobs(workflows);
  assert.deepEqual(found.map(({ file, name }) => `${file} ${name}`).sort(), [
    "deploy-production.yml deploy_production",
  ]);
  for (const { file, name, all } of found) {
    assert.ok(
      [{}].some((input) => canStart(all, name, productionTag, input)),
      `${file} ${name} refuses the tag`,
    );
    for (const ref of [
      "refs/heads/main",
      "refs/heads/production-x",
      "refs/tags/main",
      "refs/tags/v2026.1228.0",
      "refs/tags/preproduction-1",
    ]) {
      for (const input of [{}])
        assert.equal(
          canStart(all, name, ref, input),
          false,
          `${file} ${name} gets production on ${ref}`,
        );
    }
  }
});

test("the manual-run rule sees every way to name a production deploy", () => {
  for (const command of [
    "gh workflow run deploy-production.yml --ref main",
    "gh workflow run \\\n            deploy-production.yml",
    "gh workflow run --ref main deploy-production.yml",
    "gh workflow run -R o/r 'Deploy production'",
    "gh api -X POST repos/o/r/actions/workflows/deploy-production.yml/dispatches",
    'echo "$(gh workflow run --ref main deploy-production.yml)"',
  ]) {
    assert.equal(
      reachesProduction(
        `on: push\njobs:\n  a:\n    steps:\n      - run: |\n            ${command}\n`,
      ),
      true,
      command,
    );
  }
  assert.equal(
    reachesProduction(
      'on: push\njobs:\n  a:\n    steps:\n      # deploy-production.yml\n      - run: |\n          echo "Start deploy-production.yml."\n',
    ),
    false,
  );
});

test("no automatic workflow has a token that can start another workflow", () => {
  const starts = (text) =>
    /actions["']?: *["']?write|write-all/.test(text) || !/^permissions:/m.test(text);
  // Closes issues without an answer; it needs the permission for its own saved state.
  const allowed = ["stale-needs-more-info.yml"];
  const found = workflows.filter(
    ({ file, text }) =>
      starts(text) &&
      triggers(text).some((name) => name !== "workflow_dispatch") &&
      !allowed.includes(file),
  );
  assert.deepEqual(
    found.map(({ file }) => file),
    [],
  );
});

test("the manual-run rule sees an automatic trigger in every form", () => {
  for (const on of [
    "on:\n  push:\n    branches:\n      - main\n  workflow_dispatch:\n",
    'on:\n  workflow_dispatch:\n  schedule:\n    - cron: "17 9 * * *"\n',
    "on:\n  workflow_run: # after CI\n    workflows: [CI]\n",
    "on:\n  - workflow_dispatch\n  - push\n",
    "on: [push, workflow_dispatch]\n",
    "on: [workflow_dispatch,\n  push]\n",
    "on: [\n  workflow_dispatch, push]\n",
    "on: push\n",
    "on: { push: { branches: [main] } }\n",
  ]) {
    assert.notDeepEqual(triggers(`name: x\n\n${on}\njobs:\n`), ["workflow_dispatch"], on);
  }
  assert.deepEqual(
    triggers(
      "on:\n  workflow_dispatch:\n    inputs:\n      push:\n        type: string\n\njobs:\n",
    ),
    ["workflow_dispatch"],
  );
});

test("a release stops unless its commit is the head of main with a passed Check", (t) => {
  const bin = mkdtempSync(join(tmpdir(), "release-gate-"));
  t.after(() => rmSync(bin, { recursive: true }));
  writeFileSync(
    join(bin, "gh"),
    '#!/usr/bin/env bash\ncase $2 in\n  */commits/main) cat "$MAIN" ;;\n  */check-runs\\?check_name=Check*) echo "$CHECKS"; [[ -z $NEXT ]] || echo "$NEXT" > "$MAIN" ;;\n  *) exit 1 ;;\nesac\n',
    { mode: 0o755 },
  );
  const sha = "a".repeat(40);
  // `next` is where main moves to while the gate reads the Check.
  const gateWhile = (next, main, ...check_runs) => {
    writeFileSync(join(bin, "main"), main && JSON.stringify({ sha: main }));
    return spawnSync("bash", [join(__dirname, "release-gate.sh")], {
      encoding: "utf8",
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REPOSITORY: "o/r",
        GITHUB_SHA: sha,
        MAIN: join(bin, "main"),
        NEXT: next && JSON.stringify({ sha: next }),
        CHECKS: JSON.stringify({ check_runs }),
      },
    });
  };
  const gate = (...answers) => gateWhile("", ...answers);
  const passed = { status: "completed", conclusion: "success" };
  assert.equal(gate(sha, passed).status, 0);
  const moved = gate("b".repeat(40), passed);
  assert.equal(moved.status, 1);
  assert.match(moved.stdout, /main is at b{40}/);
  assert.equal(
    gateWhile("b".repeat(40), sha, passed).status,
    1,
    "main moved while the gate read the Check",
  );
  for (const [name, stopped] of Object.entries({
    failed: gate(sha, { status: "completed", conclusion: "failure" }),
    "still running": gate(sha, { status: "in_progress", conclusion: null }),
    "one of two failed": gate(sha, passed, { status: "completed", conclusion: "failure" }),
    missing: gate(sha),
    "unreadable main": gate("", passed),
  })) {
    assert.notEqual(stopped.status, 0, `a release starts with a Check that is ${name}`);
  }
});

// Nothing here reads YAML, which can write one thing in many ways. So the gate has exactly one form, the text before it
// may not name a secret or change how a step runs, and nothing may follow the steps of a job.
const GATE = `name: Check the release commit
        env:
          GH_TOKEN: \${{ github.token }}
        run: bash .github/scripts/release-gate.sh

`;

function ungatedJobs(text) {
  const [top] = text.split(/^jobs:\n/m);
  return Object.entries(jobs(text))
    .filter(([, block]) => {
      const all = steps(block);
      const gate = all.indexOf(GATE);
      const before = [top, header(block), ...all.slice(0, gate)].join("");
      const list = block.split(/^ {4}steps:\n/m)[1] ?? "";
      return (
        (gate < 0 && /secret/i.test(block)) ||
        /secret|shell|defaults|continue-on-error|\\/i.test(
          gate < 0 ? top + header(block) : before,
        ) ||
        !/^(?: {6}.*\n|\n)*$/.test(list)
      );
    })
    .map(([name]) => name);
}

test("each production job checks its commit before it reads a secret", () => {
  const text = workflow("deploy-production.yml");
  assert.deepEqual(ungatedJobs(text), []);
  const run = "        run: bash .github/scripts/release-gate.sh\n";
  for (const broken of [
    "",
    `        if: false\n${run}`,
    `        continue-on-error: true\n${run}`,
    `        shell: echo {0}\n${run}`,
    `        "continue-on-error": true\n${run}`,
    `        'if': false\n${run}`,
    `${run}        env:\n          TOKEN: \${{ secrets.TOKEN }}\n`,
    `${run}        env:\n          TOKEN: \${{ secrets['TOKEN'] }}\n`,
    `${run}        env:\n          ALL: \${{ toJSON(secrets) }}\n`,
    `${run}        env:\n          TOKEN: >-\n            \${{\n            secrets.TOKEN }}\n`,
    `${run}        shell: "bash"\n`,
  ]) {
    assert.notDeepEqual(ungatedJobs(text.replace(run, broken)), [], broken || "the gate removed");
  }
  const env = "env:\n  TOKEN: >-\n    ${{\n    secrets.TOKEN }}\n";
  for (const added of [
    "defaults:\n  run:\n    shell: echo {0}\n",
    "defaults: { run: { shell: 'echo {0}' } }\n",
    '"defaults": { "run": { "shell": "echo {0}" } }\n',
    env,
    'env: { TOKEN: "${{ \\x73ecrets.TOKEN }}" }\n',
  ]) {
    const inJob = added.replace(/^(?=.)/gm, "    ");
    for (const broken of [
      text.replace(/^jobs:/m, () => `${added}jobs:`),
      text.replace(/^ {4}steps:/gm, () => `${inJob}    steps:`),
      `${text}${inJob}`,
    ]) {
      assert.notDeepEqual(ungatedJobs(broken), [], added);
    }
  }
});

// The site has no database in production. Once it has one, the deploy has to ask it which migrations it has.
const asksProduction = (text) =>
  steps(text).some(
    (step) =>
      /^ {8}run: (?:\|\n {10})?scripts\/shared-check live-base /m.test(step) &&
      !/^(?: {8})?["']?(?:if|continue-on-error|shell)["']?\s*:/m.test(step),
  );
const unasked = (files, deploy) =>
  [...files, deploy].some((text) =>
    /\bd1(?:_databases)?\b/i.test(text.replace(/@[0-9a-f]{40}/g, "")),
  ) && !asksProduction(deploy);

test("the deploy checks its migrations as soon as the site has a database", () => {
  const root = join(__dirname, "..", "..");
  const configs = readdirSync(join(root, "apps/site")).filter((f) =>
    /^[^.].*\.(?:jsonc?|toml)$/.test(f),
  );
  const files = [
    ...configs.map((f) => `apps/site/${f}`),
    "scripts/site-release.mjs",
    "scripts/release-deploy.sh",
  ].map((f) => readFileSync(join(root, f), "utf8"));
  const deploy = workflow("deploy-production.yml");
  assert.equal(unasked(files, deploy), false, "add checks/live-base from mausbot-tools");

  const add = (step) => deploy.replace("      - name: Setup dependencies\n", (next) => step + next);
  const migrates =
    "      - run: wrangler d1 migrations apply SITE_DB --remote --config other.jsonc\n";
  const asks = "      - name: Ask\n        run: scripts/shared-check live-base --worker w\n";
  assert.equal(unasked(files, add(migrates)), true, "a command in the workflow");
  assert.equal(unasked([...files, '{ "d1_databases": [] }'], deploy), true, "a binding");
  assert.equal(unasked(files, add(asks + migrates)), false);
  for (const broken of [
    "      - name: shared-check live-base\n        run: echo\n",
    asks.replace("scripts/", "echo scripts/"),
    `${asks}        if: false\n`,
  ]) {
    assert.equal(unasked(files, add(broken + migrates)), true, broken);
  }
});

test("every job that checks out code does not keep the token unless it pushes", () => {
  for (const { file, text } of workflows) {
    for (const [name, block] of Object.entries(jobs(text))) {
      for (const step of steps(block)) {
        if (!/uses: actions\/checkout@/.test(step)) continue;
        if (/persist-credentials: true/.test(step)) {
          assert.ok(canWrite(block), `${file} ${name} keeps checkout credentials but never writes`);
        }
      }
    }
  }
});

test("ci.yml: Check fails on any skip that changes did not ask for", () => {
  const program = /jq -e '([^']+)'/.exec(jobs(workflow("ci.yml")).check)[1];
  const gates = {
    typecheck: "true",
    build: "true",
    test: "true",
    test_packages: "",
    test_web: "true",
  };
  const passes = (skipped, outputs = gates) => {
    const results = { changes: { result: "success", outputs } };
    for (const job of ["lint", "build", "test", "test_web", "migrations"]) {
      results[job] = { result: skipped.includes(job) ? "skipped" : "success", outputs: {} };
    }
    return spawnSync("jq", ["-e", program], { input: JSON.stringify(results) }).status === 0;
  };
  assert.equal(passes([]), true);
  assert.equal(passes(["test", "migrations"], { ...gates, test: "false" }), true);
  assert.equal(passes(["test"]), false);
  assert.equal(passes(["lint"]), false);
  assert.equal(passes(["build"], { ...gates, build: "false" }), false);
});

test("ci.yml: no gate continues on error", () => {
  assert.doesNotMatch(workflow("ci.yml"), /continue-on-error/);
});

test("ci-changes runs every job on a push to main and whenever git cannot answer", () => {
  const text = action("ci-changes");
  assert.match(text, /mode=\(--full\)/);
  const gitCalls = text.match(/^\s*git /gm) ?? [];
  assert.equal((text.match(/\|\| fail_open /g) ?? []).length, gitCalls.length);
});

test("setup-ci-deps saves the toolchain before anything installs or runs project code", () => {
  const text = action("setup-ci-deps");
  const save = text.indexOf("- name: Save Vite+");
  assert.ok(save !== -1 && save < text.indexOf("- name: Install dependencies"));
  for (const step of text.slice(text.indexOf("  steps:\n"), save).split(/^ {4}- /m)) {
    assert.doesNotMatch(step, /uses: actions\/cache@/, "a combined cache saves after the job");
    assert.doesNotMatch(step, /\b(?:vp|pnpm|npm|npx) (?:install|i|ci|run|exec|dlx|test|build)\b/);
    if (/setup-vp@/.test(step)) assert.match(step, /run-install: false/);
  }
});

test("Cloudflare credentials reach only environment jobs, and production only in the deploy", () => {
  for (const { file, text } of workflows) {
    for (const [name, block] of Object.entries(jobs(text))) {
      const environment = /^ {4}environment:(?: *\n {6}name:)? *(\S+)/m.exec(header(block))?.[1];
      if (/secrets\.CLOUDFLARE_/.test(block)) {
        assert.ok(
          environment,
          `${file} ${name} reads Cloudflare credentials outside an environment`,
        );
      }
      if (environment === "production") {
        assert.equal(file, "deploy-production.yml", `${file} ${name} uses production`);
      }
    }
  }
});

test("site-preview.yml: only a labeled same-repository PR deploys, with no production settings", () => {
  const text = workflow("site-preview.yml");
  for (const block of Object.values(jobs(text))) {
    assert.match(field(block, "if"), /head\.repo\.full_name == github\.repository/);
    assert.match(field(block, "if"), /labels\.\*\.name, 'preview'/);
  }
  assert.doesNotMatch(
    text,
    /KOFRA_WEB_ANALYTICS_TOKEN|KOFRA_PRICES_LIVE|KOFRA_SIGNUP_LINKS|WORKERS_OBSERVABILITY_ENABLED/,
  );
});

test("site preview deploy, teardown and retry for one PR share one concurrency group", () => {
  const groups = workflows
    .filter(({ file }) => file.startsWith("site-preview"))
    .flatMap(({ text }) => Object.values(jobs(text)))
    .map((block) => /^ {4}concurrency:\n {6}group: (.*)$/m.exec(header(block))?.[1])
    .filter(Boolean);
  assert.equal(groups.length, 3);
  for (const group of groups) {
    assert.match(
      group,
      /^site-preview-\$\{\{ (?:github\.event\.pull_request|matrix)\.number \}\}$/,
    );
  }
});

test("site-preview-cleanup.yml: the teardown marker goes only after a successful destroy", () => {
  for (const [name, block] of Object.entries(jobs(workflow("site-preview-cleanup.yml")))) {
    const list = steps(block);
    const destroy = list.findIndex((step) => /site-release\.mjs destroy/.test(step));
    list.forEach((step, i) => {
      if (!/--remove-label preview/.test(step)) return;
      assert.ok(destroy !== -1 && destroy < i, `${name} clears the marker before a destroy`);
      assert.doesNotMatch(step, /always\(\)|failure\(\)|cancelled\(\)|continue-on-error/);
      assert.doesNotMatch(list[destroy], /continue-on-error/);
    });
  }
});

test("release.yml: a preview release stays a draft", () => {
  const text = workflow("release.yml");
  assert.match(
    text,
    /echo "release_channel=preview" >> "\$GITHUB_OUTPUT"\n\s*echo "is_prerelease=true"/,
  );
  for (const block of Object.values(jobs(text))) {
    for (const step of steps(block)) {
      if (/uses: softprops\/action-gh-release@/.test(step)) {
        assert.match(step, /draft: \$\{\{ needs\.preflight\.outputs\.is_prerelease \}\}/);
      }
      if (/--draft=false/.test(step)) assert.match(step, /if: .*release_channel != 'preview'/);
    }
  }
});

test("release.yml: the release tests run every test command ci.yml's Test job runs", () => {
  const release = jobs(workflow("release.yml")).test;
  for (const [, command] of jobs(workflow("ci.yml")).test.matchAll(
    /^ {8}run: (node --test .+)$/gm,
  )) {
    assert.ok(release.includes(`run: ${command}`), `release.yml's test job skips ${command}`);
  }
});

test("pr-limits.yml: nothing is labeled, commented on or closed until PR_LIMITS_ENFORCE is true", () => {
  for (const block of Object.values(jobs(workflow("pr-limits.yml")))) {
    for (const step of steps(block).filter((s) => /pr-limits\.cjs/.test(s))) {
      assert.match(step, /DRY_RUN: \$\{\{ vars\.PR_LIMITS_ENFORCE != 'true'/);
      assert.match(step, /dryRun: process\.env\.DRY_RUN === "true"/);
    }
  }
});

test("no workflow pushes to main, where changes land through reviewed pull requests", () => {
  for (const { file, text } of workflows) {
    assert.doesNotMatch(text, /git push[^\n]*\bmain\b/, `${file} pushes to main`);
  }
});
