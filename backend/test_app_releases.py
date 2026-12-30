"""Release metadata and channel isolation tests; no database or network required."""
import json
import os
import unittest
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app_releases import create_app_release_router, parse_release

URL = (
    "https://expo.dev/accounts/mustafabalasinorwala/projects/vajihi-scout-mumbra/"
    "builds/00000000-1111-2222-3333-444444444444"
)


def sample(**changes):
    result = {
        "channel": "production",
        "version": "4.3.0",
        "version_code": 50,
        "download_url": URL,
        "release_notes": ["Secure QR attendance", "Improved notifications"],
        "min_supported_version_code": 0,
    }
    result.update(changes)
    return result


class ReleaseValidationTests(unittest.TestCase):
    def test_disabled(self):
        self.assertIsNone(parse_release(""))
        self.assertIsNone(parse_release("  "))

    def test_valid(self):
        self.assertEqual(parse_release(json.dumps(sample())), sample())

    def test_required_minimum(self):
        raw = sample(min_supported_version_code=49)
        self.assertEqual(parse_release(json.dumps(raw)), raw)

    def test_bad_payloads(self):
        for data in (
            "not json", "null", "[]", "{}",
            json.dumps(sample(version="4.3")), json.dumps(sample(version="4.3.0\n")),
            json.dumps(sample(version_code=True)), json.dumps(sample(version_code=-1)),
            json.dumps(sample(version_code=2_100_000_001)),
            json.dumps(sample(version_code="50")),
            json.dumps(sample(min_supported_version_code=51)),
            json.dumps(sample(min_supported_version_code=True)),
            json.dumps(sample(channel="preview")),
            json.dumps(sample(channel=[])),
            json.dumps(sample(release_notes=[" "])),
            json.dumps(sample(release_notes=["a"] * 9)),
            json.dumps(sample(release_notes=[123])),
            json.dumps(sample(release_notes=["x" * 181])),
        ):
            with self.subTest(data=data[:80]):
                with self.assertRaises(ValueError):
                    parse_release(data)

    def test_block_external_or_disguised_urls(self):
        for url in (
            URL.replace("https:", "http:"),
            URL.replace("expo.dev", "expo.dev.evil.invalid"),
            URL.replace("expo.dev", "expo.dev@evil.invalid"),
            URL.replace("/mustafabalasinorwala/", "/unknown-account/"),
            URL.replace("/vajihi-scout-mumbra/", "/other-project/"),
            URL + "?redirect=https://evil.invalid",
            URL + "#fragment",
            URL + "\n",
            "https://expo.dev/artifacts/eas/unverified.apk",
            "file:///sdcard/app.apk",
            "javascript:alert(1)",
        ):
            with self.subTest(url=url):
                with self.assertRaises(ValueError):
                    parse_release(json.dumps(sample(download_url=url)))

    def test_output_has_only_known_public_fields(self):
        data = parse_release(json.dumps(sample(secret="do not return")))
        self.assertNotIn("secret", data)
        self.assertEqual(data, sample())


class ReleaseApiTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(create_app_release_router(), prefix="/api")
        self.client = TestClient(app)

    def get_release(self, raw, channel="production"):
        with patch.dict(os.environ, {"VAJIHI_ANDROID_RELEASE": raw}):
            return self.client.get("/api/app/android-release", params={"channel": channel})

    def test_public_release_and_no_cache(self):
        response = self.get_release(json.dumps(sample()))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["release"], sample())
        self.assertEqual(response.headers["cache-control"], "no-store")

    def test_no_release_configured(self):
        response = self.get_release("")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"release": None})

    def test_production_test_isolation(self):
        self.assertEqual(self.get_release(json.dumps(sample()), "push-test").json(), {"release": None})
        raw = json.dumps(sample(channel="push-test"))
        self.assertEqual(self.get_release(raw, "production").json(), {"release": None})
        self.assertEqual(self.get_release(raw, "push-test").json()["release"]["channel"], "push-test")

    def test_unknown_channel(self):
        self.assertEqual(self.get_release(json.dumps(sample()), "preview").json(), {"release": None})

    def test_bad_configuration_does_not_publish_link(self):
        result = self.get_release(json.dumps(sample(download_url="https://evil.invalid/secret")))
        self.assertEqual(result.status_code, 503)
        self.assertNotIn("evil.invalid", result.text)
        self.assertEqual(result.headers["cache-control"], "no-store")

    def test_release_can_be_withdrawn(self):
        self.assertIsNotNone(self.get_release(json.dumps(sample())).json()["release"])
        self.assertIsNone(self.get_release("").json()["release"])


if __name__ == "__main__":
    unittest.main()
