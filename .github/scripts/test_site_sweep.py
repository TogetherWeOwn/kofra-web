"""Hourly cleanup for Kofra Web's isolated, stateless Workers.dev sites."""

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import UTC, datetime, timedelta

SITE_NAME = re.compile(r"ts-kofra-web-([a-z0-9]+)(?:-[a-z0-9]+)?")
CLOUDFLARE_API = "https://api.cloudflare.com/client/v4"
GITHUB_API = "https://api.github.com/repos/TogetherWeOwn/kofra-web"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, file, code, message, headers, new_url):
        return None


OPENER = urllib.request.build_opener(NoRedirect())


def request_json(url, token, *, method="GET"):
    request = urllib.request.Request(
        url, method=method, headers={"Authorization": f"Bearer {token}"}
    )
    try:
        with OPENER.open(request, timeout=30) as response:
            return json.load(response) if response.status != 204 else None
    except urllib.error.HTTPError as error:
        if method == "DELETE" and error.code == 404:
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
    key = match[1]
    pr = re.fullmatch(r"pr([1-9][0-9]*)", key)
    if pr and pr_closed(int(pr[1])):
        return "pull request closed"

    created = datetime.fromisoformat(worker["created_on"])
    modified = datetime.fromisoformat(worker.get("modified_on") or worker["created_on"])
    if now - created >= timedelta(hours=72):
        return "site reached 72 hours"
    if now - modified >= timedelta(hours=24):
        return "site idle for 24 hours"
    return None


def sweep(api, pr_closed, now):
    # A custom domain indicates a provisioning error. Fail before any deletion.
    domains = list(list_cloudflare(api, "workers/domains"))
    for domain in domains:
        if SITE_NAME.fullmatch(domain.get("service") or ""):
            raise RuntimeError(f"{domain['service']} has a custom domain")

    workers = list(list_cloudflare(api, "workers/scripts"))
    deleted = set()
    for worker in workers:
        name = worker["id"]
        reason = cleanup_reason(worker, now, pr_closed)
        if reason and name not in deleted:
            # Leave Cloudflare's dependency and route protections in force.
            api(f"workers/scripts/{name}", method="DELETE")
            deleted.add(name)
            print(f"Removed {name} ({reason})")
    print(f"Removed {len(deleted)} isolated test Workers")


def main():
    account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    cf_token = os.environ["CLOUDFLARE_API_TOKEN"]
    gh_token = os.environ["GITHUB_TOKEN"]
    if not re.fullmatch(r"[a-f0-9]{32}", account) or not cf_token or not gh_token:
        raise RuntimeError("The staging credentials are incomplete")

    def cloudflare(resource, *, method="GET"):
        payload = request_json(
            f"{CLOUDFLARE_API}/accounts/{account}/{resource}", cf_token, method=method
        )
        if payload is not None and payload.get("success") is not True:
            raise RuntimeError(f"Cloudflare rejected {method}")
        return payload

    def pr_closed(number):
        result = request_json(f"{GITHUB_API}/pulls/{number}", gh_token)
        return result["state"] == "closed"

    sweep(cloudflare, pr_closed, datetime.now(UTC))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, KeyError) as error:
        print(f"Test site cleanup failed ({error})", file=sys.stderr)
        sys.exit(1)
