"""Online-only backup. No application lifecycle operations, even on failure."""
import argparse
import contextlib
import datetime
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
BACKUPS = ROOT / "backups"
PAIR = re.compile(r"online-\d{8}-\d{6}-\d{6}")
FILE = re.compile(r"map-[1-9]\d*/[0-9a-f-]{36}(?:\.[^/\\\x00-\x1f]{0,16})?")
MIB = 1 << 20


class Skip(Exception):
    """Only fixed diagnostic codes may reach the service journal."""


def require(value, code):
    if not value:
        raise Skip(code)


def run(*args, timeout=12, stdout=subprocess.PIPE, stdin=subprocess.DEVNULL):
    result = subprocess.run(args, cwd=ROOT, stdin=stdin, stdout=stdout,
                            stderr=subprocess.DEVNULL, timeout=timeout, check=False)
    require(result.returncode == 0, "COMMAND_FAILED_" + args[0])
    return (result.stdout or b"").decode("utf8").strip()


def digest(stream):
    h = hashlib.sha256()
    while block := stream.read(MIB):
        h.update(block)
    return h.hexdigest()


def file_hash(path):
    with path.open("rb") as stream:
        return digest(stream)


def inspect_container(service):
    cid = run("docker", "compose", "ps", "-q", service)
    require(re.fullmatch("[a-f0-9]{12,64}", cid), "SERVICE_NOT_UNIQUE")
    fields = "{{.Id}} {{.Image}} {{.State.StartedAt}} {{.State.Health.Status}}"
    parts = run("docker", "inspect", "--format", fields, cid).split()
    require(len(parts) == 4 and parts[3] == "healthy", "SERVICE_UNHEALTHY")
    return tuple(parts[:3])


def check_capacity(expected=0):
    if hasattr(os, "getloadavg"):
        require(os.getloadavg()[0] < max(1, (os.cpu_count() or 1) * 0.65), "BUSY")
    if sys.platform == "linux":
        memory = Path("/proc/meminfo").read_text(encoding="ascii")
        available = int(re.search(r"MemAvailable:\s+(\d+)", memory)[1])
        require(available >= 1024 * 1024, "LOW_MEMORY")
    require(shutil.disk_usage(BACKUPS).free > 2048 * MIB + expected * 2, "LOW_DISK")


def db_cmd(db, command):
    return ["docker", "exec", "-i", db, "sh", "-ec",
            'export PGOPTIONS="-c lock_timeout=500ms -c statement_timeout=90s '
            '-c idle_in_transaction_session_timeout=150s -c default_transaction_read_only=on"; '
            'exec timeout 160 nice -n 19 ' + command + ' -U "$POSTGRES_USER" -d "$POSTGRES_DB"']


@contextlib.contextmanager
def export_snapshot(db):
    # Keep one read-only transaction open only while pg_dump imports the snapshot.
    # Never log row values, dump bytes, subprocess output or environment details.
    cmd = db_cmd(db, "psql -XqAt -v ON_ERROR_STOP=1")
    sql = """
    BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    SELECT pg_export_snapshot(),pg_database_size(current_database());
    SELECT COALESCE(json_agg(json_build_array(map_id,storage_name,size_bytes,sha256)), '[]')
      FROM map_files WHERE kind='file';
    """
    with subprocess.Popen(cmd, cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as proc:
        try:
            proc.stdin.write(sql.encode())
            proc.stdin.flush()
            token, size = proc.stdout.readline().decode().strip().split("|")
            require(re.fullmatch("[0-9A-Fa-f-]+", token), "NO_SNAPSHOT")
            files = {}
            for map_id, name, length, checksum in json.loads(proc.stdout.readline()):
                key = f"map-{map_id}/{name}"
                require(FILE.fullmatch(key) and key not in files and checksum, "BAD_MANIFEST")
                files[key] = (length, checksum)
            check_capacity(int(size) + sum(n for n, _ in files.values()))
            yield token, files
        finally:
            proc.stdin.close()  # EOF rolls back the read-only transaction.
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
        require(proc.returncode == 0, "SNAPSHOT_EXPIRED")


def dump_database(db, target, token):
    opts = "pg_dump -Fc -Z1 --no-owner --no-privileges --lock-wait-timeout=500ms"
    if token:
        opts += " --snapshot=" + token
    with target.open("xb") as out:
        run(*db_cmd(db, opts), stdout=out, timeout=150)
    require(target.stat().st_size > 0, "EMPTY_DUMP")
    with target.open("rb") as stream:
        run("docker", "exec", "-i", db, "timeout", "120", "nice", "-n", "19",
            "pg_restore", "--file=/dev/null", stdin=stream, timeout=130)


def verify_uploads(archive, expected):
    seen = {}
    with gzip.open(archive, "rb") as raw:
        with tarfile.open(fileobj=raw, mode="r|") as tar:
            for item in tar:
                key = item.name.removeprefix("./").rstrip("/")
                if item.isdir() and (key in (".", "") or re.fullmatch(r"map-[1-9]\d*", key)):
                    require(not item.name.startswith("/"), "INVALID_FOLDER")
                    continue
                require(item.isfile() and FILE.fullmatch(key) and key not in seen, "UNSAFE_MEMBER")
                require(key in expected and item.size == expected[key][0], "UPLOAD_CHANGED")
                with tar.extractfile(item) as stream:
                    seen[key] = (item.size, digest(stream))
        while raw.read(MIB):  # consume the gzip trailer and check its CRC
            pass
    require(seen == expected, "UPLOAD_MISMATCH")


def dump_uploads(app, target, files):
    fmt = '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Type}} {{.Name}}{{end}}{{end}}'
    mount = run("docker", "inspect", "--format", fmt, app[0]).split()
    require(len(mount) == 2 and mount[0] == "volume" and
            re.fullmatch(r"[A-Za-z0-9_.-]+_uploads_single_data", mount[1]), "UNEXPECTED_VOLUME")
    with target.open("xb") as out:
        run("docker", "run", "--rm", "--pull=never", "--network=none", "--read-only",
            "--user=1000:1000", "--cap-drop=ALL", "--security-opt=no-new-privileges",
            "--cpus=0.25", "--memory=128m", "--pids-limit=16",
            "--mount", f"type=volume,source={mount[1]},target=/source,readonly,volume-nocopy",
            "--entrypoint", "timeout", app[1], "150", "tar", "-czf", "-", "-C", "/source", ".",
            stdout=out, timeout=165)
    verify_uploads(target, files)


def native_uploads(target):
    directory = ROOT / "uploads"
    require(directory.is_dir() and not directory.is_symlink(), "MISSING_UPLOADS")
    files = {}
    with tarfile.open(target, "x:gz", compresslevel=1) as tar:
        tar.add(directory, arcname=".", recursive=False)
        for path in directory.rglob("*"):
            key = path.relative_to(directory).as_posix()
            require(not path.is_symlink() and path.resolve().is_relative_to(directory), "UNSAFE_PATH")
            if path.is_file() and FILE.fullmatch(key):
                files[key] = (path.stat().st_size, file_hash(path))
            else:
                require(path.is_dir() and re.fullmatch(r"map-[1-9]\d*", key), "UNSAFE_PATH")
            tar.add(path, arcname=key, recursive=False)
    verify_uploads(target, files)


def build_pair(stage):
    check_capacity()
    app, db = inspect_container("app"), inspect_container("db")
    with export_snapshot(db[0]) as (snapshot, files):
        dump_database(db[0], stage / "database.dump", snapshot)
    check_capacity()
    dump_uploads(app, stage / "uploads.tar.gz", files)
    require(inspect_container("db") == db and inspect_container("app") == app, "SERVICE_CHANGED")
    hashes = [f"{file_hash(stage / name)}  {name}\n" for name in ("database.dump", "uploads.tar.gz")]
    (stage / "SHA256SUMS").write_text("".join(hashes), encoding="ascii", newline="\n")


def expire(days):
    # Do not touch older, manually protected or unrecognised backups.
    cutoff = time.time() - days * 86400
    names = {"database.dump", "uploads.tar.gz", "SHA256SUMS"}
    for path in BACKUPS.iterdir():
        if not PAIR.fullmatch(path.name) or path.is_symlink() or not path.is_dir():
            continue
        if path.stat().st_mtime >= cutoff:
            continue
        contents = list(path.iterdir())
        if {p.name for p in contents} == names and all(p.is_file() and not p.is_symlink() for p in contents):
            for member in contents:
                member.unlink()
            path.rmdir()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--retention", type=int, default=14)
    parser.add_argument("--single", choices=["database", "uploads"])
    parser.add_argument("--native", action="store_true")
    args = parser.parse_args()
    require(1 <= args.retention <= 36500, "INVALID_RETENTION")
    require(not args.native or args.single == "uploads", "NATIVE_UNSUPPORTED")
    os.umask(0o077)
    BACKUPS.mkdir(exist_ok=True)
    require(not BACKUPS.is_symlink() and BACKUPS.resolve().parent == ROOT, "UNSAFE_DESTINATION")
    with (BACKUPS / ".online.lock").open("ab") as lock:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        publish(args)


def publish(args):
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    with tempfile.TemporaryDirectory(dir=BACKUPS, prefix=".incomplete-") as tmp:
        stage = Path(tmp)
        if not args.single:
            build_pair(stage)
            folder = BACKUPS / f"online-{stamp}"
            stage.rename(folder)
            expire(args.retention)
            print("ONLINE_BACKUP_OK", folder.name)
            return
        check_capacity()
        name = f"fengqi-uploads-{stamp}.tar.gz" if args.single == "uploads" else f"fengqi-{stamp}.dump"
        output = stage / name
        if args.native:
            native_uploads(output)
        else:
            db = inspect_container("db")
            if args.single == "database":
                dump_database(db[0], output, None)
            else:
                app = inspect_container("app")
                with export_snapshot(db[0]) as (_, files):
                    pass
                dump_uploads(app, output, files)
                require(inspect_container("app") == app, "SERVICE_CHANGED")
            require(inspect_container("db") == db, "SERVICE_CHANGED")
        output.rename(BACKUPS / name)
        prefix, suffix = ("fengqi-uploads-", ".tar.gz") if args.single == "uploads" else ("fengqi-", ".dump")
        for old in BACKUPS.glob(prefix + "*" + suffix):
            if (re.fullmatch(r"\d{8}-\d{6}-\d{6}", old.name[len(prefix):-len(suffix)])
                    and old.is_file() and not old.is_symlink()
                    and old.stat().st_mtime < time.time() - args.retention * 86400):
                old.unlink()
        print(name)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        reason = str(exc) if isinstance(exc, Skip) else type(exc).__name__
        print("ONLINE_BACKUP_SKIPPED", reason, file=sys.stderr)
        sys.exit(1)
