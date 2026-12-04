import unittest
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock, call, patch
from urllib.error import HTTPError

from test_site_sweep import GITHUB_API, cleanup_reason, github_pr_closed, sweep

NOW = datetime(2026, 12, 4, tzinfo=UTC)


def worker(name, *, age=1, idle=1):
    return {
        "id": name,
        "created_on": (NOW - timedelta(hours=age)).isoformat(),
        "modified_on": (NOW - timedelta(hours=idle)).isoformat(),
    }


class SweepTests(unittest.TestCase):
    def test_selects_closed_idle_and_expired_sites(self):
        closed = Mock(side_effect=lambda pr: pr == 49)
        self.assertEqual(
            cleanup_reason(worker("ts-kofra-web-pr49-site"), NOW, closed),
            "pull request closed",
        )
        self.assertEqual(
            cleanup_reason(
                worker("ts-kofra-web-pr50-site", age=24, idle=24), NOW, closed
            ),
            "site not redeployed for 24 hours",
        )
        self.assertEqual(
            cleanup_reason(
                worker("ts-kofra-web-growthmigrate-site", age=72), NOW, closed
            ),
            "site reached 72 hours",
        )
        self.assertIsNone(cleanup_reason(worker("ts-kofra-web-pr50-site"), NOW, closed))
        self.assertEqual(closed.call_args_list, [call(49), call(50)])

    def test_removes_only_matching_test_workers_across_pages(self):
        api = Mock(
            side_effect=[
                {"result": []},
                {
                    "result": [
                        worker("kofra-site", age=100),
                        worker("ts-other-pr49-site", age=100),
                    ],
                    "result_info": {"total_pages": 2},
                },
                {"result": [worker("ts-kofra-web-growthmigrate-site-preview", age=72)]},
                None,
            ]
        )
        sweep(api, Mock(return_value=False), NOW, apply=True)
        self.assertEqual(
            api.call_args_list,
            [
                call("workers/domains?per_page=100&page=1"),
                call("workers/scripts?per_page=100&page=1"),
                call("workers/scripts?per_page=100&page=2"),
                call(
                    "workers/scripts/ts-kofra-web-growthmigrate-site-preview",
                    method="DELETE",
                ),
            ],
        )

    def test_refuses_to_delete_when_a_test_site_has_a_custom_domain(self):
        api = Mock(return_value={"result": [{"service": "ts-kofra-web-pr49-site"}]})
        with self.assertRaisesRegex(RuntimeError, "custom domain"):
            sweep(api, Mock(return_value=True), NOW)
        api.assert_called_once_with("workers/domains?per_page=100&page=1")

    def test_missing_pull_request_does_not_stop_cleanup(self):
        error = HTTPError(f"{GITHUB_API}/pulls/9999", 404, "Not Found", {}, None)
        api = Mock(
            side_effect=[
                {"result": []},
                {
                    "result": [
                        worker("ts-kofra-web-pr9999-site"),
                        worker("ts-kofra-web-pr9999-expired", age=72),
                    ]
                },
                None,
            ]
        )
        with patch("test_site_sweep.OPENER.open", side_effect=error) as lookup:
            sweep(
                api, lambda number: github_pr_closed(number, "fixture"), NOW, apply=True
            )
        self.assertEqual(lookup.call_count, 1)
        api.assert_called_with(
            "workers/scripts/ts-kofra-web-pr9999-expired", method="DELETE"
        )
        self.assertEqual(api.call_count, 3)

    def test_dry_run_does_not_delete(self):
        api = Mock(
            side_effect=[
                {"result": []},
                {"result": [worker("ts-kofra-web-growthmigrate-site", age=72)]},
            ]
        )
        sweep(api, Mock(return_value=False), NOW)
        self.assertEqual(api.call_count, 2)
