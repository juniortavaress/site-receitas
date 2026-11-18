"""Where uploaded photos live: the local disk, or a public Supabase Storage bucket."""
import json
import logging
import os
import urllib.error
import urllib.request

log = logging.getLogger(__name__)


class StorageError(RuntimeError):
    pass


class LocalStorage:
    """Files on disk, served by the app under /uploads."""

    def __init__(self, directory: str):
        self.directory = directory
        os.makedirs(directory, exist_ok=True)

    def save(self, name: str, data: bytes) -> None:
        with open(os.path.join(self.directory, name), "wb") as fh:
            fh.write(data)

    def read(self, name: str) -> bytes:
        try:
            with open(os.path.join(self.directory, name), "rb") as fh:
                return fh.read()
        except OSError as e:
            raise StorageError("file not found") from e

    def delete(self, names) -> None:
        for name in names:
            try:
                os.remove(os.path.join(self.directory, name))
            except OSError:
                pass

    def url(self, name: str) -> str:
        return f"/uploads/{name}"


class SupabaseStorage:
    """Supabase Storage over its REST API (no SDK needed). The bucket must be public for reads."""

    def __init__(self, base_url: str, key: str, bucket: str):
        self.base = base_url.rstrip("/")
        self.key = key
        self.bucket = bucket

    def _headers(self, extra: dict) -> dict:
        headers = {"apikey": self.key, **extra}
        if not self.key.startswith("sb_"):  # legacy JWT keys also go in Authorization
            headers["Authorization"] = f"Bearer {self.key}"
        return headers

    def _call(self, method: str, path: str, body: bytes | None, headers: dict) -> None:
        req = urllib.request.Request(self.base + path, data=body, method=method, headers=self._headers(headers))
        try:
            with urllib.request.urlopen(req, timeout=20):
                return
        except urllib.error.HTTPError as e:
            raise StorageError(f"storage returned {e.code}") from e
        except (urllib.error.URLError, TimeoutError) as e:
            raise StorageError("storage unavailable") from e

    def save(self, name: str, data: bytes) -> None:
        self._call("POST", f"/storage/v1/object/{self.bucket}/{name}", data, {
            "Content-Type": "image/webp", "x-upsert": "true", "cache-control": "max-age=31536000",
        })

    def read(self, name: str) -> bytes:
        req = urllib.request.Request(self.url(name))
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                return resp.read()
        except (urllib.error.URLError, TimeoutError) as e:
            raise StorageError("storage unavailable") from e

    def delete(self, names) -> None:
        names = list(names)
        if names:
            self._call("DELETE", f"/storage/v1/object/{self.bucket}", json.dumps({"prefixes": names}).encode(),
                       {"Content-Type": "application/json"})

    def url(self, name: str) -> str:
        return f"{self.base}/storage/v1/object/public/{self.bucket}/{name}"


def from_config(config) -> "LocalStorage | SupabaseStorage":
    if config.get("SUPABASE_URL") and config.get("SUPABASE_SERVICE_KEY"):
        return SupabaseStorage(config["SUPABASE_URL"], config["SUPABASE_SERVICE_KEY"],
                               config.get("SUPABASE_BUCKET") or "recipes")
    return LocalStorage(config["UPLOAD_DIR"])
