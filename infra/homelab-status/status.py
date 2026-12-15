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

# Allowlist: Kuma monitor name -> (machine, public name). Monitors not listed here
# are never published, so a new monitor in Kuma can't leak by accident.
MACHINES = [
    ("proxmox", "host"), ("docker", "vm"), ("media", "lxc"), ("caddy", "lxc"),
    ("adguard", "lxc"), ("files", "lxc"), ("homepage", "lxc"), ("kuma", "lxc"),
    ("minecraft", "lxc"), ("home-assistant", "vm"), ("devserver", "vm"),
]
MAP = {
    "Proxmox": ("proxmox", "proxmox"),
    "Pocket ID": ("docker", "pocket-id"),
    "tinyauth": ("docker", "tinyauth"),
    "dice": ("docker", "dice"),
    "devpage (jsvendsli.dev)": ("docker", "crypto"),
    "devpage-updater (apps)": ("docker", "crypto-updater"),
    "dashboard": ("docker", "dashboard"),
    "n8n": ("docker", "n8n"),
    "Beszel": ("docker", "beszel"),
    "homelab-hub": ("docker", "homelab-hub"),
    "it-tools": ("docker", "it-tools"),
    "beszel-agent (apps)": ("docker", "beszel-agent"),
    "socket-proxy (apps)": ("docker", "socket-proxy"),
    "watchtower (apps)": ("docker", "watchtower"),
    "Jellyfin": ("media", "jellyfin"),
    "Seerr": ("media", "seerr"),
    "FileFlows": ("media", "fileflows"),
    "beszel-agent (media)": ("media", "beszel-agent"),
    "socket-proxy (media)": ("media", "socket-proxy"),
    "watchtower (media)": ("media", "watchtower"),
    "Caddy HTTPS": ("caddy", "https"),
    "AdGuard DNS": ("adguard", "dns"),
    "AdGuard Home": ("adguard", "web"),
    "files (copyparty)": ("files", "copyparty"),
    "Homepage": ("homepage", "homepage"),
    "Minecraft (public 25565)": ("minecraft", "server"),
    "Home Assistant": ("home-assistant", "home-assistant"),
    "HomeAssistant": ("home-assistant", "home-assistant"),  # ping + http merge into one
    "AFFiNE": ("devserver", "affine"),
}
# The download stack: published only as a count on the media box, never by name.
HELPERS = {"Sonarr", "Radarr", "Prowlarr", "qBittorrent", "bazarr (media)", "flaresolverr (media)",
           "gluetun (media)", "notifiarr (media)"}
_cache = {"t": 0.0, "body": None}


def kuma(path):
    with urllib.request.urlopen(KUMA + path, timeout=5) as r:
        return json.load(r)


def build():
    page = kuma(f"/api/status-page/{SLUG}")
    beats = kuma(f"/api/status-page/heartbeat/{SLUG}")["heartbeatList"]
    state = {}  # (machine, name) -> up; merged entries must all be up
    helpers_up = helpers_total = 0
    for group in page["publicGroupList"]:
        for m in group["monitorList"]:
            b = beats.get(str(m["id"])) or []
            up = bool(b) and b[-1].get("status") == 1
            if m["name"] in HELPERS:
                helpers_total += 1
                helpers_up += up
            elif m["name"] in MAP:
                key = MAP[m["name"]]
                state[key] = state.get(key, True) and up
    state[("kuma", "uptime-kuma")] = True  # this answer came from Kuma, so it's up
    machines = []
    for name, kind in MACHINES:
        services = [[svc, up] for (mach, svc), up in state.items() if mach == name]
        extra = {"helpers": [helpers_up, helpers_total]} if name == "media" and helpers_total else {}
        machines.append({"name": name, "kind": kind, "services": services, **extra})
    up = sum(state.values()) + helpers_up
    return {"updated": int(time.time()), "up": up, "total": len(state) + helpers_total, "machines": machines}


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
