"""Move HTTPS traffic between healthy instances. Invoke under the deployment lock."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time


def require(value, reason):
    if not value:
        raise RuntimeError(reason)


def invoke(*argv, body=None, seconds=30):
    # Never log Docker environment, HTTP headers, request data, or subprocess output.
    proc = subprocess.run(argv, input=body, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          timeout=seconds, check=False)
    if proc.returncode:
        raise RuntimeError(f"{argv[0]} {argv[1]} failed with exit {proc.returncode}")
    return proc.stdout


def docker(*args, **options):
    return invoke("docker", *args, **options).decode().strip()


def inspect(cid, fields):
    return docker("inspect", "--format", fields, cid)


def index_hash(cid):
    return docker("exec", cid, "sha256sum", "/app/dist/index.html").split()[0]


def mount(cid):
    return inspect(cid, '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}')


def wait_healthy(cid, target_hash):
    for _ in range(65):
        state = inspect(cid, "{{.State.Status}} {{.State.Health.Status}}")
        if state == "running healthy":
            break
        require(state == "running starting", "Application not running")
        time.sleep(1)
    require(state == "running healthy" and index_hash(cid) == target_hash, "Application readiness")
    docker("exec", cid, "node", "--input-type=module", "-e", """
      const health=await fetch("http://127.0.0.1:3000/api/system/health");
      if (!health.ok || (await health.json()).data?.status!=="ok") process.exit(1);
      const protectedRoute=await fetch("http://127.0.0.1:3000/api/fq/bootstrap",{method:"POST"});
      if (protectedRoute.status!==401 || (await protectedRoute.json()).error?.code!=="FQ_MISSING_API_KEY") process.exit(2);
    """, seconds=8)


def drain(cid):
    # Established connections on the app's listen port must disappear before disposal.
    code = r"""awk '$2 ~ /:0BB8$/ && $4=="01" {n++} END {print n+0}' /proc/net/tcp /proc/net/tcp6"""
    consecutive = 0
    for _ in range(65):
        idle = docker("exec", cid, "sh", "-ec", code) == "0"
        consecutive = consecutive + 1 if idle else 0
        if consecutive == 3:
            return
        time.sleep(.5)
    raise RuntimeError("Outstanding requests did not drain")


class Switch:
    def __init__(self, revision, expected, local=False):
        self.revision, self.expected = revision, expected
        self.project = "fqroll1220" if local else "fengqi-admin"
        self.base = "fqcheck-rolling" if local else "fengqi-admin-app"
        self.active = self.base + ":active" if local else self.base
        self.trial = self.base + ":release-" + revision[:7]
        self.name = self.project + "-candidate-" + revision[:7]
        self.url = "http://127.0.0.1:58499" if local else "https://fengqigame.com"
        self.events, self.bad = 0, 0
        self.stop = threading.Event()
        self.local = local
        self.switching = False
        self.replacing = False
        self.returning = False
        self.candidate = None

    def container(self, service):
        cid = docker("ps", "-q", "--no-trunc",
                     "--filter", "label=com.docker.compose.project=" + self.project,
                     "--filter", "label=com.docker.compose.service=" + service,
                     "--filter", "label=com.docker.compose.oneoff=False")
        require(re.fullmatch("[a-f0-9]{64}", cid), "Expected one running " + service)
        return cid

    def http(self, path):
        return invoke("curl", "-fsS", "--noproxy", "*", "--max-time", "3",
                      "--resolve", "fengqigame.com:443:127.0.0.1", self.url + path, seconds=6)

    def check_proxy(self, digest):
        require(hashlib.sha256(self.http("/")).hexdigest() == digest, "Proxy index mismatch")
        require(json.loads(self.http("/api/system/health"))["data"]["status"] == "ok", "Proxy health")
        require(self.container("db") == self.db and self.container("caddy") == self.proxy,
                "Unexpected database or proxy change")

    def monitor(self):
        while not self.stop.is_set():
            try:
                if json.loads(self.http("/api/system/health"))["data"]["status"] != "ok":
                    self.bad += 1
            except Exception:
                self.bad += 1
            self.events += 1
            self.stop.wait(.25)

    def route(self, upstream):
        expected = upstream + ":3000"
        conf = self.config.replace(b"reverse_proxy app:3000", b"reverse_proxy " + expected.encode())
        docker("exec", "-i", self.proxy, "caddy", "reload", "--address", "127.0.0.1:2019",
               "--config", "-", "--adapter", "caddyfile", body=conf)
        require(self.upstream() == '"dial":"' + expected + '"', "Upstream not confirmed")

    def upstream(self):
        cmd = r"""wget -qO- http://127.0.0.1:2019/config/ | grep -o '"dial":"[a-zA-Z0-9:-]*"'"""
        return docker("exec", self.proxy, "sh", "-ec", cmd)

    def preflight(self):
        self.old, self.db, self.proxy = (self.container(s) for s in ("app", "db", "caddy"))
        require(docker("compose", "ps", "-q", "app") == self.old, "Wrong compose project")
        require(inspect(self.old, "{{.Config.Image}}") in (self.active, self.active + ":latest"), "Unknown tag")
        require(docker("image", "inspect", "--format", "{{.Id}}", self.active)
                == inspect(self.old, "{{.Image}}"), "Unexpected image tag drift")
        require(docker("image", "inspect", "--format", '{{index .Config.Labels "org.opencontainers.image.revision"}}',
                       self.trial) == self.revision, "Unverified candidate")
        self.old_hash = index_hash(self.old)
        self.volume = mount(self.old)
        require(self.volume == self.project + "_uploads_single_data", "Volume mismatch")
        require(inspect(self.old, "{{.Image}}") != docker("image","inspect","--format","{{.Id}}",self.trial),
                "Image already active")
        self.config = Path("Caddyfile").read_bytes()
        require(self.config.count(b"reverse_proxy app:3000") == 1 and
                hashlib.sha256(self.config).hexdigest() ==
                docker("exec", self.proxy, "sha256sum", "/etc/caddy/Caddyfile").split()[0], "Proxy config mismatch")
        require(self.upstream() == '"dial":"app:3000"', "Unexpected running upstream")
        wait_healthy(self.old, self.old_hash)
        self.check_proxy(self.old_hash)
        self.rollback_tag = self.base + ":pre-" + self.revision[:7] + "-" + str(time.time_ns())
        docker("tag", inspect(self.old, "{{.Image}}"), self.rollback_tag)
        print("rollback_tag", self.rollback_tag, flush=True)

    def start_candidate(self):
        with tempfile.TemporaryDirectory(dir=".runtime") as temp:
            override = Path(temp) / "candidate.json"
            override.write_text(json.dumps({"services": {"app": {"image": self.trial}}}), encoding="ascii")
            docker("compose", "-f", "docker-compose.yml", "-f", str(override), "run",
                   "--no-deps", "--detach", "--pull", "never", "--name", self.name, "app", seconds=60)
        self.candidate = inspect(self.name, "{{.Id}}")
        require(inspect(self.candidate, "{{.Image}}") ==
                docker("image", "inspect", "--format", "{{.Id}}", self.trial), "Candidate image mismatch")
        require(mount(self.candidate) == self.volume, "Candidate volume mismatch")
        wait_healthy(self.candidate, self.expected)
        require(self.container("app") == self.old, "Old container changed")
        self.check_proxy(self.old_hash)

    def replace_primary(self, image, target):
        require(self.upstream() == '"dial":"' + self.name + ':3000"', "No healthy standby routing")
        wait_healthy(self.candidate, self.expected)
        self.check_proxy(self.expected)
        docker("tag", image, self.active)
        docker("compose", "up", "-d", "--no-deps", "--no-build", "--pull", "never", "--force-recreate", "app", seconds=90)
        primary = self.container("app")
        wait_healthy(primary, target)
        require(inspect(primary, "{{.Image}}") == docker("image","inspect","--format","{{.Id}}",image)
                and mount(primary) == self.volume, "Primary identity mismatch")

    def rollback(self):
        if self.replacing:
            # Keep traffic on the candidate while rebuilding the former primary.
            if self.returning:
                wait_healthy(self.candidate, self.expected)
                self.route(self.name)
                drain(self.container("app"))
            self.replace_primary(self.rollback_tag, self.old_hash)
        if self.switching:
            wait_healthy(self.container("app"), self.old_hash)
            self.route("app")
        self.check_proxy(self.old_hash)
        print("rollback_confirmed", flush=True)

    def release(self, after_cut=None):
        self.preflight()
        monitor = threading.Thread(target=self.monitor, daemon=True)
        monitor.start()
        try:
            self.start_candidate()
            require(not self.bad, "Probe failed before switching")
            self.switching = True
            self.route(self.name)
            self.check_proxy(self.expected)
            drain(self.old)
            require(not self.bad, "Probe failed on standby")
            self.replacing = True
            self.replace_primary(self.trial, self.expected)
            self.returning = True
            self.route("app")
            self.check_proxy(self.expected)
            if after_cut:
                after_cut()
            drain(self.candidate)
            self.check_proxy(self.expected)
            require(not self.bad and self.events > 0, "Continuity check failed")
        except BaseException:
            self.rollback()
            raise
        finally:
            self.stop.set()
            monitor.join()
            print("health_probes", self.events, "failed", self.bad, flush=True)
            if self.candidate and self.upstream() == '"dial":"app:3000"':
                # Never remove the temporary instance until the primary has passed the proxy check.
                primary = self.container("app")
                self.check_proxy(index_hash(primary))
                if inspect(self.candidate,"{{.State.Running}}")=="true":
                    drain(self.candidate)
                    docker("stop", "--time", "30", self.candidate, seconds=40)
                docker("rm", self.candidate)
        print("switch_confirmed", self.revision, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("revision")
    parser.add_argument("index_sha256")
    parser.add_argument("backup")
    args = parser.parse_args()
    require(Path.cwd().resolve() == Path("/opt/fengqigame"), "Wrong working directory")
    require(re.fullmatch(r"[a-f0-9]{40}", args.revision) and
            re.fullmatch(r"[a-f0-9]{64}", args.index_sha256), "Invalid build id")
    require(re.fullmatch(r"online-\d{8}-\d{6}-\d{6}", args.backup), "Missing online backup")
    backup = Path("backups")/args.backup
    require(backup.is_dir() and not backup.is_symlink() and 0 <= time.time()-backup.stat().st_mtime < 7200,
            "Online backup expired")
    names = ("database.dump", "uploads.tar.gz", "SHA256SUMS")
    require(all((backup / n).is_file() and not (backup / n).is_symlink() and (backup / n).stat().st_size
                for n in names), "Incomplete backup")
    checks = (backup / "SHA256SUMS").read_text(encoding="ascii").splitlines()
    require(len(checks)==2 and all(re.fullmatch("[a-f0-9]{64}  " + re.escape(names[i]), line)
                                    for i,line in enumerate(checks)), "Invalid backup manifest")
    require(subprocess.run(["sha256sum", "--check", "SHA256SUMS"], cwd=backup, capture_output=True).returncode == 0,
            "Backup verification failed")
    Switch(args.revision, args.index_sha256).release()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("SWITCH_FAILED", str(exc) if isinstance(exc, RuntimeError) else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
