"""Public on/off feed for the homelab map on jsvendsli.dev.

Reads the Uptime Kuma status page internally and publishes ONLY service names
and up/down. Kuma's own heartbeat messages (which can contain internal IPs and
error text) never leave this process. Services in HIDE are reduced to a count.
"""
import json, os, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

KUMA = os.environ.get("KUMA", "http://10.10.10.102:3001")
SLUG = os.environ.get("SLUG", "sites")
ORIGINS = [o.strip() for o in os.environ.get("ALLOW_ORIGINS", "https://jsvendsli.dev").split(",") if o.strip()]
TTL = 30

# Allowlist: Kuma monitor name -> (machine, public service name). A service name of
# None means the monitor is the machine's own status (all of them must be up).
# HELPER marks plumbing containers, published only as a count per machine.
# Monitors not listed here are never published, so new ones can't leak by accident.
_cache = {"t": 0.0, "body": None}

HELPER = "+helper"
MACHINES = [
    ("proxmox", "host"), ("docker", "vm"), ("media", "lxc"), ("caddy", "lxc"),
    ("adguard", "lxc"), ("files", "lxc"), ("homepage", "lxc"), ("uptime-kuma", "lxc"),
    ("minecraft", "lxc"), ("home-assistant", "vm"), ("devserver", "vm"),
]
MAP = {
    "Proxmox": ("proxmox", None),
    "Pocket ID": ("docker", "pocket-id"),
    "tinyauth": ("docker", "tinyauth"),
    "dice": ("docker", "dice"),
    "devpage (jsvendsli.dev)": ("docker", "crypto"),
    "dashboard": ("docker", "dashboard"),
    "n8n": ("docker", "n8n"),
    "Beszel": ("docker", "beszel"),
    "homelab-hub": ("docker", "homelab-hub"),
    "it-tools": ("docker", "it-tools"),
    "devpage-updater (apps)": ("docker", HELPER),
    "beszel-agent (apps)": ("docker", HELPER),
    "socket-proxy (apps)": ("docker", HELPER),
    "watchtower (apps)": ("docker", HELPER),
    "Jellyfin": ("media", "jellyfin"),
    "Seerr": ("media", "seerr"),
    "FileFlows": ("media", "fileflows"),
    "beszel-agent (media)": ("media", HELPER),
    "socket-proxy (media)": ("media", HELPER),
    "watchtower (media)": ("media", HELPER),
    # the download stack: count only, never by name
    "Sonarr": ("media", HELPER), "Radarr": ("media", HELPER), "Prowlarr": ("media", HELPER),
    "qBittorrent": ("media", HELPER), "bazarr (media)": ("media", HELPER),
    "flaresolverr (media)": ("media", HELPER), "gluetun (media)": ("media", HELPER),
    "notifiarr (media)": ("media", HELPER),
    "Caddy HTTPS": ("caddy", None),
    "AdGuard DNS": ("adguard", None),
    "AdGuard Home": ("adguard", None),
    "files (copyparty)": ("files", None),
    "Homepage": ("homepage", None),
    "Minecraft (public 25565)": ("minecraft", None),
    "Home Assistant": ("home-assistant", None),
    "HomeAssistant": ("home-assistant", None),
    "AFFiNE": ("devserver", None),
}


def kuma(path):
    with urllib.request.urlopen(KUMA + path, timeout=5) as r:
        return json.load(r)


def build():
    page = kuma(f"/api/status-page/{SLUG}")
    beats = kuma(f"/api/status-page/heartbeat/{SLUG}")["heartbeatList"]
    own, services, helpers = {}, {}, {}  # machine -> up / (machine, svc) -> up / machine -> [up, total]
    for group in page["publicGroupList"]:
        for m in group["monitorList"]:
            if m["name"] not in MAP:
                continue
            b = beats.get(str(m["id"])) or []
            up = bool(b) and b[-1].get("status") == 1
            mach, svc = MAP[m["name"]]
            if svc is None:
                own[mach] = own.get(mach, True) and up
            elif svc == HELPER:
                h = helpers.setdefault(mach, [0, 0])
                h[0] += up
                h[1] += 1
            else:
                services[(mach, svc)] = services.get((mach, svc), True) and up
    own["uptime-kuma"] = True  # this answer came from Kuma, so it's up
    machines = []
    for name, kind in MACHINES:
        entry = {"name": name, "kind": kind, "services": [[svc, up] for (mach, svc), up in services.items() if mach == name]}
        if name in own:
            entry["up"] = own[name]
        if name in helpers:
            entry["helpers"] = helpers[name]
        machines.append(entry)
    ups = list(own.values()) + list(services.values())
    up = sum(ups) + sum(h[0] for h in helpers.values())
    total = len(ups) + sum(h[1] for h in helpers.values())
    return {"updated": int(time.time()), "up": up, "total": total, "machines": machines}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] != "/status.json":
            return self.send_error(404)
        now = time.time()
        if _cache["body"] is None or now - _cache["t"] > TTL:
            try:
                _cache["body"] = json.dumps(build(), separators=(",", ":")).encode()
                _cache["t"] = now
            except Exception:
                _cache["body"] = None
        body = _cache["body"] or b'{"error":"unavailable"}'
        self.send_response(200 if _cache["body"] else 503)
        self.send_header("Content-Type", "application/json")
        origin = self.headers.get("Origin", "")
        self.send_header("Access-Control-Allow-Origin", origin if origin in ORIGINS else ORIGINS[0])
        self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", f"public, max-age={TTL}")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("0.0.0.0", 8080), Handler).serve_forever()
