#!/usr/bin/env python3
"""Fast, affected-area checks for the commits Git is about to send."""

import os
from pathlib import Path
import subprocess
import sys
import tempfile

def git(*args):
    return subprocess.check_output(("git", *args))


def paths(*args):
    return [os.fsdecode(path) for path in git(*args).split(b"\0") if path]


def check(*args, **kwargs):
    print("pre-push:", *(arg if arg.isprintable() else repr(arg) for arg in args), flush=True)
    subprocess.run(args, check=True, **kwargs)


def scan_commits(base, revision):
    # Use the base policy, as CI does. Scan patches per commit so a secret
    # introduced and then deleted in the same push still fails.
    with tempfile.TemporaryDirectory(prefix="kofra-pre-push-") as directory:
        policy = Path(directory)
        for name in (".gitleaks.toml", ".gitleaksignore"):
            entry = git("ls-tree", "--name-only", base, "--", name)
            fallback = b"[extend]\nuseDefault = true\n" if name.endswith(".toml") else b""
            contents = git("show", f"{base}:{name}") if entry else fallback
            (policy / name).write_bytes(contents)
        # Gitleaks also loads an ignore file from its git source directory.
        # Point it at the Git directory so it cannot load the branch's file.
        source = os.fsdecode(git("rev-parse", "--absolute-git-dir").strip())
        check(
            "gitleaks", "git", source, "--redact", "--no-banner", "--verbose",
            "--ignore-gitleaks-allow", f"--config={policy / '.gitleaks.toml'}",
            f"--gitleaks-ignore-path={policy / '.gitleaksignore'}",
            f"--log-opts=--text --diff-merges=first-parent {revision}",
        )



HOOK_PATHS = {".github/scripts/potato.py", ".github/scripts/test-pre-push.py"}
WORKFLOWS = ".github/workflows/"
ACTIONS = ".github/actions/"
ACTIONLINT_CONFIG = {".github/actionlint.yaml", ".github/actionlint.yml"}
PNPM_INPUTS = {"package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", ".node-version"}


def workflow_file(path):
    return path.startswith(WORKFLOWS) and Path(path).suffix in {".yml", ".yaml"}


def check_workflows(changed, head):
    workflows = sorted(path for path in changed if workflow_file(path))
    actions = any(path.startswith(ACTIONS) for path in changed)
    if not workflows and not actions and not changed & ACTIONLINT_CONFIG:
        return
    # Local actions, deleted workflows and lint configuration can affect
    # callers. Lint those callers as well when the checked-in definition moves.
    if actions or changed & ACTIONLINT_CONFIG or any(not Path(path).is_file() for path in workflows):
        workflows = [path for path in paths("ls-tree", "-r", "--name-only", "-z", head,
                                           "--", WORKFLOWS) if workflow_file(path)]
    if workflows:
        # Match the syntax and expression checks in the hosted workflow.
        check("actionlint", "-shellcheck=", "-pyflakes=", *workflows)
    manifests = [path for path in paths("ls-tree", "-r", "--name-only", "-z", head,
                                       "--", ACTIONS)
                 if Path(path).name in {"action.yml", "action.yaml"}] if actions else []
    if workflows or manifests:
        check("zizmor", "--offline", "--no-config", "--no-ignores", "--strict-collection",
              "--persona=auditor", *workflows, *manifests)


def check_hook(changed):
    for path in sorted(changed):
        if path.startswith(".githooks/") and Path(path).is_file():
            check("sh", "-n", path)
    if changed & HOOK_PATHS or any(path.startswith(".githooks/") for path in changed):
        check(sys.executable, "-I", ".github/scripts/test-pre-push.py")


def pnpm(*args, **kwargs):
    env = dict(os.environ, npm_config_offline="true", WRANGLER_SEND_METRICS="false")
    check("pnpm", *args, env=env, **kwargs)


def refresh_dependencies(changed):
    if changed & PNPM_INPUTS or any(Path(path).name == "package.json" for path in changed):
        pnpm("install", "--offline", "--frozen-lockfile", "--ignore-scripts")


def workspace_input(path):
    parts = path.split("/")
    return len(parts) > 2 and parts[0] in {"apps", "packages"} and not path.endswith(".md")


def filters(changed):
    directories = {"/".join(path.split("/")[:2]) for path in changed if workspace_input(path)}
    # Some shared folders are imported directly and have no pnpm manifest.
    direct_imports = {directory for directory in directories
                      if directory.startswith("packages/") and not Path(directory, "package.json").is_file()}
    if direct_imports:
        directories = directories - direct_imports | {"apps/site", "apps/console"}
    return [arg for directory in sorted(directories) if Path(directory, "package.json").is_file()
            for arg in ("--filter", f"...{{./{directory}}}")]


def check_project(changed, _head):
    shared = any(path.startswith("tsconfig") for path in changed) or bool(changed & PNPM_INPUTS)
    all_workspaces = ("--filter", "./apps/*", "--filter", "./packages/*")
    selected = all_workspaces if shared else filters(changed)

    refresh_dependencies(changed)
    if selected:
        pnpm(*selected, "--fail-if-no-match", "run", "check")
        if any(workspace_input(path) and "/e2e/" not in path for path in changed) or shared:
            pnpm(*selected, "--fail-if-no-match", "run", "test:unit")

    build_paths = {path for path in changed if "/e2e/" not in path
                   and not path.endswith((".spec.ts", ".test.ts", ".spec.js", ".test.js"))}
    builds = all_workspaces if shared else filters(build_paths)
    if builds:
        # Keep dependent apps but exclude library packages from the app build.
        apps = (*builds, "--filter", "!./packages/**", "--filter", "!kofra-web")
        pnpm(*apps, "run", "build")
        pnpm(*apps, "exec", "node", "scripts/budgets.mjs")


def require_current_main(head):
    # A branch can pass its own checks and still break main. If main has since
    # changed a type the branch uses, the merged code fails to typecheck.
    # Refresh main and refuse a stale branch, so the checks below test the
    # code that will merge.
    # Never stop a push at a credential prompt; fall back to the cached ref.
    fetch = subprocess.run(("git", "fetch", "--quiet", "--no-tags", "origin",
                            "+refs/heads/main:refs/remotes/origin/main"),
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, check=False)
    if fetch.returncode:
        print("pre-push: could not fetch origin/main; using the cached ref", file=sys.stderr)
    current = subprocess.run(("git", "merge-base", "--is-ancestor", "refs/remotes/origin/main", head),
                             check=False)
    if current.returncode == 1:
        raise ValueError("origin/main has commits this branch lacks. Rebase onto origin/main so "
                         "typecheck, tests and byte budgets run against the code that will merge.")
    if current.returncode:
        raise ValueError("Could not compare this branch with origin/main. Fetch origin/main and retry.")


def check_size(revision):
    # GitHub rejects files over 100 MiB. Check all blobs introduced by the
    # update, including a large file added and removed before the final tree.
    objects = git("rev-list", "--objects", "--no-object-names", revision)
    sizes = subprocess.check_output(
        ("git", "cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"),
        input=objects,
    )
    for entry in sizes.splitlines():
        oid, kind, size = entry.split()
        if kind == b"blob" and int(size) > 100 * 1024 * 1024:
            raise ValueError(f"Git blob {oid.decode()} exceeds GitHub's 100 MiB limit")


def main():
    remote, url = sys.argv[1:]
    updates = [line.split() for line in sys.stdin if line.strip()]
    tips = {local for _, local, _, _ in updates if local.strip("0")}
    if not tips:
        return
    head = git("rev-parse", "HEAD").decode().strip()
    if any(git("rev-parse", tip + "^{commit}").decode().strip() != head for tip in tips):
        raise ValueError("Check out each ref being pushed so checks can run against its committed tree.")
    if git("status", "--porcelain", "--untracked-files=normal"):
        raise ValueError("Commit or stash local changes before pushing.")
    require_current_main(head)
    # Use the PR's whole patch on every update, including the first branch push.
    base = git("merge-base", "refs/remotes/origin/main", head).decode().strip()
    changed = set()
    # If pushing directly to main, the old advertised tip is also a base.
    ranges = {base}
    for _, local, target, previous in updates:
        if local.strip("0") and target == "refs/heads/main" and previous.strip("0"):
            ranges.add(git("merge-base", previous, head).decode().strip())
    for start in sorted(ranges):
        check("git", "diff", "--check", start, head)
        changed.update(paths("diff", "--no-renames", "--name-only", "-z", start, head))
    origin = os.fsdecode(git("remote", "get-url", "origin").strip())
    revisions = {f"{start}..{head}" for start in ranges}
    if url != origin:
        # Cached origin refs say nothing about a mirror or other push URL.
        # Use the advertised old commit when known. A new endpoint can receive
        # the entire reachable history, so scan it when no old tip is known.
        revisions = set()
        for _, local, _, previous in updates:
            if not local.strip("0"):
                continue
            known = previous.strip("0") and subprocess.run(
                ("git", "cat-file", "-e", previous + "^{commit}"), check=False
            ).returncode == 0
            revisions.add(f"{previous}..{head}" if known else head)
        if head in revisions:
            revisions = {head}
    for revision in sorted(revisions):
        check_size(revision)
        scan_commits(base, revision)
    check_workflows(changed, head)
    check_hook(changed)
    check_project(changed, head)
    if git("rev-parse", "HEAD").decode().strip() != head or git("status", "--porcelain"):
        raise ValueError("The worktree changed during checks. Retry the push from the original clean tree.")
    print(f"pre-push: passed for {remote} at {head[:12]}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"pre-push: {error}")
