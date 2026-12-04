"""Hourly cleanup for Kofra Web's isolated, stateless Workers.dev sites."""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime, timedelta

SITE_NAME = re.compile(r"ts-kofra-web-([a-z0-9]+)(?:-[a-z0-9]+)*")
CLOUDFLARE_API = "https://api.cloudflare.com/client/v4"
GITHUB_API = "https://api.github.com/repos/TogetherWeOwn/kofra-web"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, file, code, message, headers, new_url):
        return None


OPENER = urllib.request.build_opener(NoRedirect())


def request_json(url, token, *, method="GET", missing_ok=False):
    request = urllib.request.Request(
        url, method=method, headers={"Authorization": f"Bearer {token}"}
    )
    try:
        with OPENER.open(request, timeout=30) as response:
            return json.load(response) if response.status != 204 else None
    except urllib.error.HTTPError as error:
        if missing_ok and error.code == 404:
            return None
        raise RuntimeError(f"{method} failed with HTTP {error.code}") from None


def list_cloudflare(api, resource):
    """Follow Cloudflare's cursor or page metadata."""
    page = 1
    cursor = None
    seen = set()
    while True:
        params = (
            {"per_page": 100, "cursor": cursor}
            if cursor
            else {"per_page": 100, "page": page}
        )
        payload = api(f"{resource}?{urllib.parse.urlencode(params)}")
        rows = payload["result"]
        info = payload.get("result_info") or {}
        yield from rows
        cursor = info.get("cursor")
        total_pages = info.get("total_pages")
        if cursor:
            if cursor in seen:
                raise RuntimeError(f"{resource} repeated a page cursor")
            seen.add(cursor)
        elif total_pages is not None and page < total_pages:
            page += 1
        else:
            return


def cleanup_reason(worker, now, pr_closed):
    name = worker["id"]
    match = SITE_NAME.fullmatch(name)
    if not match:
        return None
    created = datetime.fromisoformat(worker["created_on"])
    modified = datetime.fromisoformat(worker.get("modified_on") or worker["created_on"])
    if now - created >= timedelta(hours=72):
        return "site reached 72 hours"
    if now - modified >= timedelta(hours=24):
        return "site not redeployed for 24 hours"
    pr = re.fullmatch(r"pr([1-9][0-9]*)", match[1])
    if pr and pr_closed(int(pr[1])):
        return "pull request closed"
    return None


def sweep(api, pr_closed, now, *, apply=False):
    # A custom domain indicates a provisioning error. Fail before any deletion.
    domains = list(list_cloudflare(api, "workers/domains"))
    for domain in domains:
        if SITE_NAME.fullmatch(domain.get("service") or ""):
            raise RuntimeError(f"{domain['service']} has a custom domain")

    workers = list(list_cloudflare(api, "workers/scripts"))
    candidates = set()
    action = "Removed" if apply else "Would remove"
    for worker in workers:
        name = worker["id"]
        if name in candidates:
            continue
        reason = cleanup_reason(worker, now, pr_closed)
        if not reason:
            continue
        if apply:
            # Leave Cloudflare's dependency and route protections in force.
            api(f"workers/scripts/{name}", method="DELETE")
        candidates.add(name)
        print(f"{action} {name} ({reason})")
    print(f"{action} {len(candidates)} isolated test Workers")


def github_pr_closed(number, token):
    result = request_json(f"{GITHUB_API}/pulls/{number}", token, missing_ok=True)
    return result is not None and result["state"] == "closed"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="Delete eligible Workers")
    args = parser.parse_args()
    account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    cf_token = os.environ["CLOUDFLARE_API_TOKEN"]
    gh_token = os.environ["GITHUB_TOKEN"]
    if not re.fullmatch(r"[a-f0-9]{32}", account) or not cf_token or not gh_token:
        raise RuntimeError("The staging credentials are incomplete")

    def cloudflare(resource, *, method="GET"):
        payload = request_json(
            f"{CLOUDFLARE_API}/accounts/{account}/{resource}",
            cf_token,
            method=method,
            missing_ok=method == "DELETE",
        )
        if payload is not None and payload.get("success") is not True:
            raise RuntimeError(f"Cloudflare rejected {method}")
        return payload

    sweep(
        cloudflare,
        lambda number: github_pr_closed(number, gh_token),
        datetime.now(UTC),
        apply=args.apply,
    )


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, KeyError) as error:
        print(f"Test site cleanup failed ({error})", file=sys.stderr)
        sys.exit(1)
