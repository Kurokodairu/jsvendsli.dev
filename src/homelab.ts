// The homelab map: an ASCII tree of machines and services with live on/off dots.
// Data: https://status.jsvendsli.dev/status.json (names + up/down only; see
// infra/homelab-status). Until it answers, or if the homelab is unreachable,
// the tree is drawn from SKELETON with grey dots and the summary stays quiet.

type Service = [name: string, up: boolean | null];
// `up` is the machine's own status (single-purpose machines); docker/media have none
type Machine = { name: string; kind: string; up?: boolean | null; services: Service[]; helpers?: [up: number | null, total: number] };
type Feed = { up: number; total: number; machines: Machine[] };

const FEED = 'https://status.jsvendsli.dev/status.json';
const REFRESH_MS = 60_000;

// what each machine is for (beside it when there is room, otherwise on hover)
const ABOUT: Record<string, string> = {
  proxmox: 'the one box everything below runs on',
  docker: 'VM with most of the apps',
  media: 'movies and shows',
  caddy: 'reverse proxy for every *.jsvendsli.dev name',
  adguard: 'DNS and ad blocking for the house',
  files: 'file sharing',
  homepage: 'dashboard of all of this',
  'uptime-kuma': 'watches everything here (and feeds these dots)',
  minecraft: 'server for friends',
  'home-assistant': 'lights, curtains, automations',
  devserver: 'where this site was built',
};

const s = (names: string[]): Service[] => names.map((n) => [n, null]);
const one = (name: string, kind: string): Machine => ({ name, kind, up: null, services: [] });
const SKELETON: Machine[] = [
  one('proxmox', 'host'),
  { name: 'docker', kind: 'vm', services: s(['pocket-id', 'crypto', 'dice', 'tinyauth', 'beszel', 'dashboard', 'homelab-hub', 'it-tools', 'n8n']), helpers: [null, 4] },
  { name: 'media', kind: 'lxc', services: s(['jellyfin', 'fileflows', 'seerr']), helpers: [null, 11] },
  one('caddy', 'lxc'), one('adguard', 'lxc'), one('files', 'lxc'), one('homepage', 'lxc'),
  one('uptime-kuma', 'lxc'), one('minecraft', 'lxc'), one('home-assistant', 'vm'), one('devserver', 'vm'),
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
  const own = (m: Machine) => (m.up !== undefined ? ' ' + dot(m.up) : '');
  const labelLen = (m: Machine) => m.name.length + (m.up !== undefined ? 2 : 0);
  const nameW = Math.max(...rest.filter((m) => m.services.length || m.helpers).map(labelLen), 4) + 2;
  const items = (m: Machine) => {
    const list = m.services.map(([n, up]) => ({ text: n, html: `${dot(up)} <span class="svc">${esc(n)}</span>` }));
    if (m.helpers) {
      const [up, total] = m.helpers;
      const hu = up === null || total === 0 ? null : up === total; // null = unknown, grey
      list.push({ text: `+${total} helpers`, html: `${dot(hu)} <span class="svc dim">+${total} helpers</span>` });
    }
    return list;
  };
  const itemW = Math.max(...machines.flatMap((m) => items(m).map((i) => i.text.length))) + 4;

  const name = (m: Machine) => `<span class="m" title="${esc(ABOUT[m.name] ?? '')}">${esc(m.name)}</span>${own(m)}`;
  const single = [root, ...rest.filter((m) => !m.services.length && !m.helpers)];
  const aboutAt = Math.max(...single.map((m) => labelLen(m) + (m === root ? 0 : 3))) + 2;
  // all or none: a half-filled column looks broken on phones
  const showAbout = single.every((m) => aboutAt + (ABOUT[m.name] ?? '').length <= cols);
  const about = (m: Machine, indent: number) => showAbout && ABOUT[m.name]
    ? ' '.repeat(aboutAt - indent - labelLen(m)) + `<span class="about">${esc(ABOUT[m.name])}</span>` : '';

  const lines: string[] = [];
  lines.push(name(root) + about(root, 0));

  rest.forEach((m, i) => {
    const last = i === rest.length - 1;
    const branch = last ? '└─ ' : '├─ ';
    const cont = last ? '   ' : '│  ';
    const label = name(m);
    const fill = ' ' + '─'.repeat(Math.max(1, nameW - labelLen(m) - 1)) + ' ';
    const list = items(m);
    if (!list.length) { lines.push(`<span class="br">${branch}</span>${label}${about(m, 3)}`); return; } // single-purpose machine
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

export function initHomelab(): HTMLElement | null {
  const pre = document.querySelector<HTMLElement>('.homelab .tree');
  const sum = document.querySelector<HTMLElement>('.homelab .hl-sum');
  if (!pre || !sum) return null;

  let machines = SKELETON;
  let previous = '';
  let cols = 0;

  function render() {
    const html = layout(machines, cols).map((l) => `<span class="ln">${l}</span>`).join('\n');
    if (html === previous) return;
    previous = html;
    pre!.innerHTML = html;
  }

  function summary(feed: Feed | null) {
    const label = feed ? `${feed.up}/${feed.total} up` : '';
    if (sum!.textContent !== (feed ? '● ' + label : '')) {
      sum!.innerHTML = feed ? `${dot(feed.up === feed.total)} ${esc(label)}` : '';
    }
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
      machines = machines.map((m) => ({ ...m, up: m.up === undefined ? undefined : null, services: m.services.map(([n]) => [n, null] as Service), helpers: m.helpers ? [null, m.helpers[1]] : undefined }));
      summary(null);
    }
    render();
  }

  function measure() {
    const width = Math.floor(pre!.clientWidth / charWidth(pre!));
    if (width === cols || width <= 0) return;
    cols = width;
    render();
  }
  measure();
  document.fonts.ready.then(measure);
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
  new ResizeObserver(measure).observe(pre);
  return pre;
}
