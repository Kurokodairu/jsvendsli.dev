// The homelab map: an ASCII tree of machines and services with live on/off dots.
// Data: https://status.jsvendsli.dev/status.json (names + up/down only; see
// infra/homelab-status). Until it answers, or if the homelab is unreachable,
// the tree is drawn from SKELETON with grey dots and the summary stays quiet.

type Service = [name: string, up: boolean | null];
type Machine = { name: string; kind: string; services: Service[]; helpers?: [up: number, total: number] };
type Feed = { up: number; total: number; machines: Machine[] };

const FEED = 'https://status.jsvendsli.dev/status.json';
const REFRESH_MS = 60_000;

// what each machine is for (shown on hover)
const ABOUT: Record<string, string> = {
  proxmox: 'the one box everything below runs on',
  docker: 'VM with most of the apps',
  media: 'movies and shows',
  caddy: 'reverse proxy for every *.jsvendsli.dev name',
  adguard: 'DNS and ad blocking for the house',
  files: 'file sharing',
  homepage: 'dashboard of all of this',
  kuma: 'watches everything here (and feeds these dots)',
  minecraft: 'server for friends',
  'home-assistant': 'lights, curtains, automations',
  devserver: 'where this site was built',
};

const s = (names: string[]): Service[] => names.map((n) => [n, null]);
const SKELETON: Machine[] = [
  { name: 'proxmox', kind: 'host', services: s(['proxmox']) },
  { name: 'docker', kind: 'vm', services: s(['pocket-id', 'crypto', 'dice', 'tinyauth', 'beszel', 'dashboard', 'homelab-hub', 'it-tools', 'n8n', 'beszel-agent', 'crypto-updater', 'socket-proxy', 'watchtower']) },
  { name: 'media', kind: 'lxc', services: s(['jellyfin', 'fileflows', 'seerr', 'beszel-agent', 'socket-proxy', 'watchtower']), helpers: [0, 8] },
  { name: 'caddy', kind: 'lxc', services: s(['https']) },
  { name: 'adguard', kind: 'lxc', services: s(['dns', 'web']) },
  { name: 'files', kind: 'lxc', services: s(['copyparty']) },
  { name: 'homepage', kind: 'lxc', services: s(['homepage']) },
  { name: 'kuma', kind: 'lxc', services: s(['uptime-kuma']) },
  { name: 'minecraft', kind: 'lxc', services: s(['server']) },
  { name: 'home-assistant', kind: 'vm', services: s(['home-assistant']) },
  { name: 'devserver', kind: 'vm', services: s(['affine']) },
];

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const dot = (up: boolean | null) => `<span class="dot ${up === null ? '' : up ? 'up' : 'down'}">●</span>`;

function charWidth(pre: HTMLElement) {
  const probe = document.createElement('span');
  probe.textContent = '0'.repeat(20);
  probe.style.visibility = 'hidden';
  pre.appendChild(probe);
  const w = probe.getBoundingClientRect().width / 20;
  probe.remove();
  return w || 8;
}

// Lay the tree out for the current width: each machine on a branch, its
// services after it in columns, wrapping under a │ when they don't fit.
function layout(machines: Machine[], cols: number): string[] {
  const [root, ...rest] = machines;
  const nameW = Math.max(...rest.map((m) => m.name.length)) + 2;
  const items = (m: Machine) => {
    const list = m.services.map(([n, up]) => ({ text: n, html: `${dot(up)} <span class="svc">${esc(n)}</span>` }));
    if (m.helpers) {
      const [up, total] = m.helpers;
      const hu = total === 0 ? null : up === total;
      list.push({ text: `+${total} helpers`, html: `${dot(hu)} <span class="svc dim">+${total} helpers</span>` });
    }
    return list;
  };
  const itemW = Math.max(...machines.flatMap((m) => items(m).map((i) => i.text.length))) + 4;

  const lines: string[] = [];
  const rootUp = root.services[0]?.[1] ?? null;
  lines.push(`<span class="m" title="${esc(ABOUT[root.name] ?? '')}">${esc(root.name)}</span> ${dot(rootUp)}`);

  rest.forEach((m, i) => {
    const last = i === rest.length - 1;
    const branch = last ? '└─ ' : '├─ ';
    const cont = last ? '   ' : '│  ';
    const label = `<span class="m" title="${esc(ABOUT[m.name] ?? '')}">${esc(m.name)}</span>`;
    const fill = ' ' + '─'.repeat(Math.max(1, nameW - m.name.length - 1)) + ' ';
    const list = items(m);
    const pad = (it: { text: string; html: string }) => it.html + ' '.repeat(Math.max(1, itemW - it.text.length - 2));

    // services on the machine's own line, unless wrapping under it fits more per row (phones)
    const perInline = Math.floor((cols - 3 - nameW - 1) / itemW);
    const perBelow = Math.floor((cols - 5) / itemW);
    const inline = perInline >= 2 || (perInline >= 1 && perBelow <= perInline);
    if (inline) {
      const per = Math.max(1, Math.floor((cols - 3 - nameW - 1) / itemW));
      const indent = cont + ' '.repeat(nameW + 1);
      for (let k = 0; k < list.length; k += per) {
        const row = list.slice(k, k + per).map(pad).join('');
        lines.push(k === 0 ? `<span class="br">${branch}</span>${label}<span class="br">${fill}</span>${row}` : `<span class="br">${indent}</span>${row}`);
      }
    } else {
      lines.push(`<span class="br">${branch}</span>${label}`);
      const per = Math.max(1, Math.floor((cols - 5) / itemW));
      for (let k = 0; k < list.length; k += per) {
        lines.push(`<span class="br">${cont}  </span>${list.slice(k, k + per).map(pad).join('')}`);
      }
    }
  });
  return lines;
}

export function initHomelab(): { pre: HTMLElement; lines: () => HTMLElement[] } | null {
  const pre = document.querySelector<HTMLElement>('.homelab .tree');
  const sum = document.querySelector<HTMLElement>('.homelab .hl-sum');
  if (!pre || !sum) return null;

  let machines = SKELETON;

  function render() {
    const cols = Math.floor(pre!.clientWidth / charWidth(pre!));
    pre!.innerHTML = layout(machines, cols).map((l) => `<span class="ln">${l}</span>`).join('\n');
  }

  function summary(feed: Feed | null) {
    if (!feed) { sum!.innerHTML = ''; return; }
    const all = feed.up === feed.total;
    sum!.innerHTML = `${dot(all)} ${feed.up}/${feed.total} up`;
  }

  async function refresh() {
    try {
      const r = await fetch(FEED, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      const feed = (await r.json()) as Feed;
      if (!Array.isArray(feed.machines) || !feed.machines.length) throw new Error('bad feed');
      machines = feed.machines;
      summary(feed);
    } catch {
      machines = machines.map((m) => ({ ...m, services: m.services.map(([n]) => [n, null] as Service), helpers: m.helpers ? [0, m.helpers[1]] : undefined }));
      summary(null);
    }
    render();
  }

  render();
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
  let t = 0;
  window.addEventListener('resize', () => { clearTimeout(t); t = window.setTimeout(render, 150); });
  return { pre, lines: () => [...pre.querySelectorAll<HTMLElement>('.ln')] };
}
