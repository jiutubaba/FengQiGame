"""Regression checks run only against temporary synthetic files."""
import hashlib
import importlib.util
import io
import os
from pathlib import Path
import tarfile
import tempfile
import time
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("online_backup", ROOT / "运维" / "online_backup.py")
backup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup)
NAME = "map-1/00000000-0000-4000-8000-000000000001.txt"
BODY = b"backup-test"
MANIFEST = {NAME: (len(BODY), hashlib.sha256(BODY).hexdigest())}


class OnlineBackupTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.temp = Path(scratch.name)
        self.archive = self.temp / "sample.tar.gz"

    def create(self, name=NAME, content=BODY, kind=tarfile.REGTYPE):
        with tarfile.open(self.archive, "w:gz") as tar:
            item = tarfile.TarInfo("./" + name)
            item.type = kind
            item.size = len(content)
            tar.addfile(item, io.BytesIO(content))

    def test_manifest_and_empty_volume(self):
        self.create()
        backup.verify_uploads(self.archive, MANIFEST)
        with tarfile.open(self.archive, "w:gz"):
            pass
        backup.verify_uploads(self.archive, {})
        with self.assertRaises(backup.Skip):
            backup.verify_uploads(self.archive, MANIFEST)

    def test_unexpected_files_and_content(self):
        for name in ("../entry", "map-1/../other", "map-2/" + NAME.split("/")[1]):
            self.create(name)
            with self.assertRaises(backup.Skip):
                backup.verify_uploads(self.archive, MANIFEST)
        for body in (b"short", b"backup-TEST"):
            self.create(content=body)
            with self.assertRaises(backup.Skip):
                backup.verify_uploads(self.archive, MANIFEST)
        self.create(kind=tarfile.SYMTYPE)
        with self.assertRaises(backup.Skip):
            backup.verify_uploads(self.archive, MANIFEST)
        self.create()
        self.archive.write_bytes(self.archive.read_bytes()[:-6])
        with self.assertRaises((OSError, EOFError, tarfile.TarError)):
            backup.verify_uploads(self.archive, MANIFEST)

    def test_failure_never_publishes_or_expires(self):
        previously_verified = self.temp / "online-20260101-000000-000000"
        previously_verified.mkdir()
        with patch.object(backup, "BACKUPS", self.temp), \
                patch.object(backup, "build_pair", side_effect=backup.Skip("TEST")), \
                patch.object(backup, "expire") as expire:
            with self.assertRaises(backup.Skip):
                backup.publish(backup.argparse.Namespace(single=None, retention=14))
            expire.assert_not_called()
        self.assertEqual(list(self.temp.iterdir()), [previously_verified])

    def test_only_owned_expired_pairs(self):
        old = time.time() - 20 * 86400
        for i in range(3):
            source = self.temp / f"online-20260101-000000-00000{i}"
            source.mkdir()
            for name in ("database.dump", "uploads.tar.gz", "SHA256SUMS"):
                (source / name).touch()
            if i == 1:
                (source / ".keep").touch()
            if i != 2:
                os.utime(source, (old, old))
        with patch.object(backup, "BACKUPS", self.temp):
            backup.expire(14)
        self.assertEqual(sorted(p.name[-1] for p in self.temp.iterdir()), ["1", "2"])

    def test_busy_fails_before_dump(self):
        with patch.object(backup.os, "getloadavg", return_value=(99999, 0, 0), create=True), \
                patch.object(backup, "run") as run:
            with self.assertRaisesRegex(backup.Skip, "BUSY"):
                backup.build_pair(self.temp)
            run.assert_not_called()

    def test_read_only_helper_and_database_limits(self):
        app = ("id", "image", "before")
        with patch.object(backup, "run", side_effect=["volume test_uploads_single_data", ""]) as run, \
                patch.object(backup, "verify_uploads"):
            backup.dump_uploads(app, self.archive, {})
        args = run.call_args.args
        self.assertIn("--read-only", args)
        self.assertIn("--network=none", args)
        self.assertIn("readonly,volume-nocopy", args[args.index("--mount") + 1])
        self.assertIn("default_transaction_read_only=on", backup.db_cmd("test", "pg_dump")[-1])


if __name__ == "__main__":
    unittest.main()
