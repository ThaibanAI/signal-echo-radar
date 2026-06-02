const RSS_API = 'https://api.rss2json.com/v1/api.json';
const LIVE_REFRESH_MS = 2 * 60 * 1000;
const LIVE_TIMEOUT_MS = 15000;
const LIVE_ITEMS_PER_SOURCE = 8;
const SOURCES = [
  { name: 'NVD - CVEs', url: 'https://nvd.nist.gov/feeds/xml/cve/misc/nvd-rss.xml' },
  { name: 'CISA Alerts', url: 'https://www.cisa.gov/cybersecurity-advisories/cybersecurity-advisories.xml' },
  { name: 'PortSwigger Research', url: 'https://portswigger.net/research/rss' },
  { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
];

const SAMPLE_ITEMS = [
  { title: 'Critical Windows Netlogon RCE flaw now exploited in attacks', pubDate: '2026-06-01T08:10:00Z', description: 'Netlogon remote code execution with active exploitation in the wild. CVE-2026-0101.', source: 'BleepingComputer' },
  { title: 'CISA shares lessons learned from an incident response engagement', pubDate: '2026-05-31T14:10:00Z', description: 'Advisory on ransomware response and cyber hygiene. CVE-2024-36401 also referenced.', source: 'CISA Alerts' },
  { title: 'Palo Alto GlobalProtect VPN auth bypass flaw now exploited in attacks', pubDate: '2026-06-01T04:45:00Z', description: 'Active exploitation reported against auth bypass vulnerability. CVE-2026-0257.', source: 'The Hacker News' },
  { title: 'New Linux flaw gives root on multiple distributions', pubDate: '2026-05-30T22:00:00Z', description: 'Research analysis and proof of concept for a high severity Linux issue.', source: 'PortSwigger Research' },
  { title: 'Microsoft fixes KB5089549 Windows security update install issues', pubDate: '2026-06-01T01:20:00Z', description: 'Security update advisory with fixes for affected systems.', source: 'BleepingComputer' },
  { title: 'ChatGPT share links abused to host fake outage pages to deliver malware', pubDate: '2026-05-29T18:40:00Z', description: 'Malware delivery campaign and phishing infrastructure.', source: 'The Hacker News' },
  { title: 'WP Maps Pro bug exploited to create admin accounts on WordPress sites', pubDate: '2026-05-30T13:55:00Z', description: 'Actively exploited WordPress vulnerability. CVE-2026-39987.', source: 'BleepingComputer' },
  { title: 'Defending Against China-Nexus Covert Networks of Compromised Devices', pubDate: '2026-05-28T16:30:00Z', description: 'Strategic advisory on compromised device networks and mitigation guidance.', source: 'CISA Alerts' },
];

const els = {
  search: document.getElementById('search'),
  filters: document.getElementById('filters'),
  sourceFilter: document.getElementById('sourceFilter'),
  refreshBtn: document.getElementById('refreshBtn'),
  installBtn: document.getElementById('installBtn'),
  liveToggle: document.getElementById('liveToggle'),
  grid: document.getElementById('grid'),
  modal: document.getElementById('detailModal'),
  modalTitle: document.getElementById('detailTitle'),
  modalMeta: document.getElementById('detailMeta'),
  modalBody: document.getElementById('detailBody'),
  modalClose: document.getElementById('detailClose'),
  echoCount: document.getElementById('echoCount'),
  cveCount: document.getElementById('cveCount'),
  exploitedCount: document.getElementById('exploitedCount'),
  sourceCount: document.getElementById('sourceCount'),
  updatedAt: document.getElementById('updatedAt'),
};

const FILTERS = ['All Echoes', 'Critical', 'High', 'Medium', 'Low', 'Exploited', 'Advisory', 'Research'];
const state = { live: false, filter: 'All Echoes', query: '', source: 'all', groups: [], liveTimer: null, liveLoading: false, liveLastRefresh: null };
let deferredInstallPrompt = null;

function init() {
  renderFilters();
  renderSources();
  bind();
  setSample();
}

function bind() {
  els.search.addEventListener('input', e => { state.query = e.target.value.trim().toLowerCase(); render(); });
  els.sourceFilter.addEventListener('change', e => { state.source = e.target.value; render(); });
  els.refreshBtn.addEventListener('click', () => { setSample(true); stamp('Sample reshuffled'); });
  els.grid.addEventListener('click', e => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const group = state.groups.find(g => g.key === btn.dataset.key);
    if (!group) return;
    openDetailModal(group, btn.dataset.action);
  });
  els.liveToggle.addEventListener('click', async () => {
    if (state.live) {
      stopLiveMode();
      setSample();
      stamp('Back to sample mode');
    } else {
      await startLiveMode();
    }
  });
  if (els.installBtn) {
    els.installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      els.installBtn.classList.add('hidden');
      stamp('Install prompt handled');
    });
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (els.installBtn) els.installBtn.classList.remove('hidden');
    stamp('PWA install available');
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (els.installBtn) els.installBtn.classList.add('hidden');
    stamp('App installed');
  });
  if (els.modal) {
    els.modal.addEventListener('click', e => {
      if (e.target === els.modal || e.target.closest('[data-close-modal]')) closeDetailModal();
    });
  }
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeDetailModal();
  });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(err => {
        console.warn('Service worker registration failed', err);
      });
    });
  }
}

function renderFilters() {
  els.filters.innerHTML = FILTERS.map(name => `<button class="filter ${name === state.filter ? 'active' : ''}" data-filter="${name}">${name}</button>`).join('');
  els.filters.addEventListener('click', e => {
    const btn = e.target.closest('.filter');
    if (!btn) return;
    state.filter = btn.dataset.filter;
    [...els.filters.querySelectorAll('.filter')].forEach(el => el.classList.toggle('active', el.dataset.filter === state.filter));
    render();
  });
}

function renderSources() {
  els.sourceFilter.innerHTML = '<option value="all">All sources</option>' + SOURCES.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
}

function setSample(shuffle = false) {
  const items = SAMPLE_ITEMS.map(normalizeItem);
  state.groups = groupSignals(shuffle ? items.sort(() => Math.random() - 0.5) : items);
  render();
  stamp(shuffle ? 'Loaded sample echoes · reshuffled' : 'Loaded sample echoes');
}

function normalizeItem(item) {
  const text = `${item.title} ${item.description}`.toLowerCase();
  const cves = [...new Set((text.match(/cve-\d{4}-\d{4,7}/gi) || []).map(c => c.toUpperCase()))];
  const severity = /\bcritical\b/i.test(text) ? 'Critical' : /\bhigh\b/i.test(text) ? 'High' : /\bmedium\b/i.test(text) ? 'Medium' : /\blow\b/i.test(text) ? 'Low' : 'Unknown';
  const exploited = /(exploited|active exploitation|in the wild|weaponized|zero[- ]day|known exploited|kev)/i.test(text);
  const advisory = /(advisory|security update|patch tuesday|bulletin|mitigation|lesson learned|fixes)/i.test(text);
  const research = /(research|analysis|proof of concept|poc|exploit|study)/i.test(text);
  const source = item.source || 'Unknown';
  const groupKey = cves[0] || slugify(item.title);
  return { ...item, source, link: item.link || '', cves, severity, exploited, advisory, research, groupKey };
}

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 6).join('-');
}

function groupSignals(items) {
  const map = new Map();
  for (const item of items) {
    const key = item.groupKey;
    if (!map.has(key)) {
      map.set(key, { key, title: item.cves[0] || item.title, sources: new Set(), mentions: [], cves: new Set(), severity: item.severity, exploited: item.exploited, advisory: item.advisory, research: item.research, firstSeen: item.pubDate, lastSeen: item.pubDate });
    }
    const g = map.get(key);
    g.sources.add(item.source);
    g.mentions.push(item);
    g.firstSeen = new Date(g.firstSeen) < new Date(item.pubDate) ? g.firstSeen : item.pubDate;
    g.lastSeen = new Date(g.lastSeen) > new Date(item.pubDate) ? g.lastSeen : item.pubDate;
    if (item.exploited) g.exploited = true;
    if (item.severity === 'Critical' || item.severity === 'High') g.severity = item.severity;
    if (item.advisory) g.advisory = true;
    if (item.research) g.research = true;
    item.cves.forEach(cve => g.cves.add(cve));
  }
  return [...map.values()].map(g => {
    const sourceCount = g.sources.size;
    const mentionCount = g.mentions.length;
    const score = Math.min(5, Math.max(1, Math.round((sourceCount * 1.4) + (mentionCount * 0.25) + (g.exploited ? 1.3 : 0))));
    return { ...g, sourceCount, mentionCount, score, cves: [...g.cves], sources: [...g.sources] };
  }).sort((a, b) => b.score - a.score || b.sourceCount - a.sourceCount || b.mentionCount - a.mentionCount);
}

function renderGroupCard(g) {
  const bars = Array.from({ length: 5 }, (_, i) => `<span class="bar ${i < g.score ? 'filled' : ''}" style="height:${18 + i * 5}px"></span>`).join('');
  const badges = [g.severity !== 'Unknown' ? `<span class="badge ${g.severity.toLowerCase()}">${g.severity}</span>` : '', g.exploited ? '<span class="badge exploited">Exploited</span>' : '', g.cves[0] ? `<span class="badge cve">${g.cves[0]}</span>` : ''].filter(Boolean).join('');
  const sourceChips = g.sources.map(s => `<span class="source">${escapeHtml(s)}</span>`).join('');
  const sample = g.mentions[0];
  return `
    <article class="signal card">
      <div class="topline">
        <div>
          <div class="meta">${badges}</div>
          <h3 class="title">${escapeHtml(g.title)}</h3>
        </div>
        <div class="pulse"><div style="text-align:center"><strong>${g.score}</strong><small>echo</small></div></div>
      </div>
      <div class="score-row">
        <div class="bars" aria-hidden="true">${bars}</div>
        <div class="description">${escapeHtml(sample.description.slice(0, 170))}${sample.description.length > 170 ? '…' : ''}</div>
      </div>
      <div class="detail">
        <span>${g.sourceCount} sources · ${g.mentionCount} mentions</span>
        <span>First seen ${formatDate(g.firstSeen)}</span>
      </div>
      <div class="sources">${sourceChips}</div>
      <div class="links">
        <button class="link-btn" type="button" data-action="story" data-key="${escapeHtml(g.key)}">Representative story</button>
        <button class="link-btn" type="button" data-action="timeline" data-key="${escapeHtml(g.key)}">Open echo timeline</button>
      </div>
    </article>
  `;
}

function updateStats(groups) {
  const allSources = new Set();
  let cveHits = 0;
  let exploited = 0;
  groups.forEach(g => { g.sources.forEach(s => allSources.add(s)); if (g.cves.length) cveHits += 1; if (g.exploited) exploited += 1; });
  els.echoCount.textContent = String(groups.length);
  els.cveCount.textContent = String(cveHits);
  els.exploitedCount.textContent = String(exploited);
  els.sourceCount.textContent = String(allSources.size);
}

async function startLiveMode() {
  state.live = true;
  setLiveToggle(true);
  clearLiveTimer();
  stamp('Connecting to live feeds…');
  await refreshLive();
  state.liveTimer = window.setInterval(() => {
    refreshLive().catch(err => console.warn('Live refresh failed', err));
  }, LIVE_REFRESH_MS);
}

function stopLiveMode() {
  state.live = false;
  clearLiveTimer();
  setLiveToggle(false);
}

function clearLiveTimer() {
  if (state.liveTimer) {
    window.clearInterval(state.liveTimer);
    state.liveTimer = null;
  }
}

function setLiveToggle(on) {
  els.liveToggle.setAttribute('aria-pressed', String(on));
  els.liveToggle.textContent = `Live feed: ${on ? 'on' : 'off'}`;
}

async function fetchJson(url, timeoutMs = LIVE_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadLive() {
  const cacheBuster = Date.now();
  const feedPromises = SOURCES.map(async source => {
    const feedUrl = `${RSS_API}?rss_url=${encodeURIComponent(source.url)}&_=${cacheBuster}`;
    const data = await fetchJson(feedUrl);
    return (data.items || [])
      .slice(0, LIVE_ITEMS_PER_SOURCE)
      .map(item => normalizeItem({
        title: item.title || 'Untitled',
        pubDate: item.pubDate || item.published || new Date().toISOString(),
        description: stripHtml(item.description || item.content || item.summary || ''),
        source: source.name,
        link: item.link || item.guid || '',
      }));
  });
  const results = await Promise.allSettled(feedPromises);
  const items = results.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  const failed = results.filter(r => r.status === 'rejected').length;
  if (!items.length) {
    throw new Error('No live items');
  }
  state.groups = groupSignals(items);
  state.liveLastRefresh = new Date();
  render();
  stamp(failed ? `Live refresh loaded · ${items.length} items (${failed} sources failed)` : `Live refresh loaded · ${items.length} items`);
}

async function refreshLive() {
  if (!state.live || state.liveLoading) return;
  state.liveLoading = true;
  try {
    await loadLive();
  } catch (err) {
    console.warn('Live mode unavailable', err);
    state.liveLastRefresh = new Date();
    stamp('Live feed unavailable right now');
  } finally {
    state.liveLoading = false;
  }
}

function openDetailModal(group, action) {
  if (!els.modal || !els.modalBody || !els.modalTitle || !els.modalMeta) return;
  const sample = group.mentions[0];
  const timeline = group.mentions
    .slice()
    .sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate))
    .map(item => `
      <article class="timeline-item">
        <div class="timeline-head">
          <strong>${escapeHtml(item.title)}</strong>
          <span>${escapeHtml(item.source)} · ${formatDate(item.pubDate)}</span>
        </div>
        <p>${escapeHtml(item.description.slice(0, 240))}${item.description.length > 240 ? '…' : ''}</p>
        ${item.link ? `<a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">Open original story</a>` : ''}
      </article>
    `)
    .join('');
  const storyLink = sample.link ? `<a class="primary-link" href="${escapeHtml(sample.link)}" target="_blank" rel="noopener noreferrer">Open original story</a>` : '<span class="muted-note">Sample mode does not include a live original-story URL.</span>';

  els.modalTitle.textContent = action === 'timeline' ? 'Echo timeline' : 'Representative story';
  els.modalMeta.textContent = `${group.sourceCount} sources · ${group.mentionCount} mentions · ${group.exploited ? 'Exploited' : 'Non-exploited'} echo`;
  els.modalBody.innerHTML = action === 'timeline'
    ? `
      <div class="modal-story">
        <h3>${escapeHtml(sample.title)}</h3>
        <p>${escapeHtml(sample.description)}</p>
        <div class="modal-links">${storyLink}</div>
      </div>
      <div class="timeline-list">${timeline}</div>
    `
    : `
      <div class="modal-story">
        <h3>${escapeHtml(sample.title)}</h3>
        <div class="modal-kicker">
          <span class="badge ${group.severity.toLowerCase()}">${escapeHtml(group.severity)}</span>
          ${group.exploited ? '<span class="badge exploited">Exploited</span>' : ''}
          ${group.cves[0] ? `<span class="badge cve">${escapeHtml(group.cves[0])}</span>` : ''}
        </div>
        <p>${escapeHtml(sample.description)}</p>
        <div class="modal-links">${storyLink}</div>
      </div>
      <div class="timeline-list compact">${timeline}</div>
    `;
  els.modal.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeDetailModal() {
  if (!els.modal) return;
  els.modal.classList.add('hidden');
  document.body.classList.remove('modal-open');
}

function render() {
  const visible = state.groups.filter(g => {
    if (state.source !== 'all' && !g.sources.includes(state.source)) return false;
    if (state.filter !== 'All Echoes') {
      if (state.filter === 'Exploited' && !g.exploited) return false;
      if (state.filter === 'Advisory' && !g.advisory) return false;
      if (state.filter === 'Research' && !g.research) return false;
      if (['Critical', 'High', 'Medium', 'Low'].includes(state.filter) && g.severity !== state.filter) return false;
    }
    if (!state.query) return true;
    return `${g.title} ${g.cves.join(' ')} ${g.sources.join(' ')}`.toLowerCase().includes(state.query);
  });
  updateStats(visible);
  els.grid.innerHTML = visible.length ? visible.map(renderGroupCard).join('') : '<div class="empty card">No echo matched the current lens.</div>';
}

function stripHtml(html) {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div.textContent || div.innerText || '';
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  const diff = Date.now() - d.getTime();
  const hours = Math.floor(diff / 3600000);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, s => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[s]));
}

function stamp(text) {
  els.updatedAt.textContent = text;
}

setInterval(() => {
  if (state.live && state.liveLastRefresh) {
    const minutes = Math.max(0, Math.round((Date.now() - state.liveLastRefresh.getTime()) / 60000));
    if (!state.liveLoading) stamp(minutes === 0 ? 'Live feed ready' : `Live feed refreshed ${minutes}m ago`);
  }
}, 30000);

init();
