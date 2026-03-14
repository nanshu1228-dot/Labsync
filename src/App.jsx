import { useState, useEffect, useCallback } from 'react';
import * as db from './lib/db';
import { getCharTypes } from './lib/helpers';
import Dashboard from './components/Dashboard';
import Inbox from './components/Inbox';
import Library from './components/Library';
import Analysis from './components/Analysis';
import Settings from './components/Settings';
import CmdK from './components/CmdK';

const DEFAULT_SETTINGS = {
  aiEndpoint: '', aiKey: '', aiModel: 'deepseek-chat', aiDeepModel: '',
  rootFolder: 'Steel-Lab',
};

export default function App() {
  const [tab, setTab] = useState('dashboard');
  const [theme, setTheme] = useState(() => localStorage.getItem('steellab:theme') || 'light');
  const [samples, setSamples] = useState([]);
  const [characs, setCharacs] = useState({});
  const [inbox, setInbox] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [stats, setStats] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [user, setUser] = useState(null); // { email, isAdmin, features }

  // 从 settings 计算当前生效的 charTypes
  const charTypes = getCharTypes(settings);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('steellab:theme', theme);
  }, [theme]);

  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setCmdkOpen(true); }
      if (e.key === 'Escape') setCmdkOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Auto-detect identity from Cloudflare Access (with cache + retry)
  useEffect(() => {
    (async () => {
      try {
        // Try cached auth first
        const cached = sessionStorage.getItem('steellab:user');
        if (cached) {
          try { setUser(JSON.parse(cached)); } catch {}
        }

        const [s, ib, t, st, stats] = await Promise.all([
          db.getSamples(), db.getInbox(), db.getTemplates(), db.getSettings(), db.getStats(),
        ]);
        setSamples(s || []); setInbox(ib || []); setTemplates(t || []);
        if (st && typeof st === 'object') setSettings(p => ({ ...p, ...st }));
        setStats(stats);
        if (s?.length) setActiveId(s[0].id);

        // Auth: try up to 2 times
        let auth = await db.getAuthMe().catch(() => null);
        if (!auth?.email) auth = await db.getAuthMe().catch(() => null);
        if (auth) {
          setUser(auth);
          sessionStorage.setItem('steellab:user', JSON.stringify(auth));
        }
      } catch (e) { console.error('Init error:', e); setError(e.message); }
      setLoading(false);
    })();
  }, []);

  const reload = useCallback(async () => {
    try {
      const [s, ib, stats] = await Promise.all([db.getSamples(), db.getInbox(), db.getStats()]);
      setSamples(s || []); setInbox(ib || []); setStats(stats);
    } catch (e) { console.error(e); }
  }, []);

  const refreshStats = useCallback(async () => {
    try { setStats(await db.getStats()); } catch (e) { console.error(e); }
  }, []);

  const loadCharacs = useCallback(async (sampleId) => {
    try {
      const cs = await db.getCharacs(sampleId);
      setCharacs(p => ({ ...p, [sampleId]: cs }));
      return cs;
    } catch (e) { console.error(e); return []; }
  }, []);

  const pendingCount = inbox.filter(f => f.status !== 'assigned').length;
  const isAdmin = user?.isAdmin;
  const features = user?.features || {};

  if (loading) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 14 }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: 'linear-gradient(135deg, #c96442, #b85636)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 800, color: '#fff' }}>Fe</div>
        <span style={{ color: 'var(--text-muted)', fontSize: 15 }}>Loading Steel Lab...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16, padding: 40 }}>
        <div style={{ fontSize: 36 }}>⚠️</div>
        <div style={{ fontWeight: 600, fontSize: 18 }}>连接后端失败</div>
        <div style={{ color: 'var(--text-muted)', fontSize: 14, textAlign: 'center', maxWidth: 400 }}>{error}</div>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>重试</button>
      </div>
    );
  }

  const navItems = [
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'inbox', label: 'Inbox' },
    { key: 'library', label: '样品库' },
    { key: 'analysis', label: '分析' },
    { key: 'settings', label: 'Settings' },
  ];

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <nav style={{
        height: 54, borderBottom: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '0 24px', background: 'var(--surface)', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 30, height: 30, borderRadius: 8,
            background: 'linear-gradient(135deg, #c96442, #b85636)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 13, fontWeight: 800, color: '#fff', fontFamily: 'var(--font-mono)',
          }}>Fe</div>
          <span style={{ fontSize: 'var(--font-size-md)', fontWeight: 700, letterSpacing: '-0.02em' }}>Steel Lab</span>
          <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-faint)', fontFamily: 'var(--font-mono)' }}>
            {samples.length} samples
          </span>
        </div>

        <div style={{ display: 'flex', gap: 2, background: 'var(--bg-secondary)', borderRadius: 10, padding: 3 }}>
          {navItems.map(({ key, label }) => (
            <button key={key}
              style={{
                padding: '6px 18px', borderRadius: 8, fontSize: 'var(--font-size-sm)', fontWeight: 500,
                background: tab === key ? 'var(--surface)' : 'transparent',
                color: tab === key ? 'var(--text)' : 'var(--text-muted)',
                boxShadow: tab === key ? 'var(--shadow-sm)' : 'none',
                border: 'none', cursor: 'pointer', transition: 'all var(--transition-fast)',
              }}
              onClick={() => setTab(key)}>
              {label}
              {key === 'inbox' && pendingCount > 0 && (
                <span className="badge" style={{ background: 'var(--accent)', marginLeft: 6, fontSize: 10 }}>{pendingCount}</span>
              )}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setCmdkOpen(true)} title="Cmd+K"
            style={{ color: 'var(--text-muted)', fontSize: 'var(--font-size-xs)', fontFamily: 'var(--font-mono)' }}>
            ⌘K
          </button>
          <button className="btn-icon" onClick={() => setTheme(t => t === 'light' ? 'dark' : 'light')} style={{ fontSize: 15 }}>
            {theme === 'light' ? '🌙' : '☀️'}
          </button>
          {user?.email ? (
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-muted)', padding: '4px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
              onClick={() => setTab('settings')} title="Settings">
              {user.email.split('@')[0]}
            </span>
          ) : (
            <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--text-faint)', padding: '4px 10px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', cursor: 'pointer' }}
              onClick={async () => { const auth = await db.getAuthMe().catch(() => null); if (auth?.email) { setUser(auth); sessionStorage.setItem('steellab:user', JSON.stringify(auth)); } else { window.location.reload(); } }}>
              Login
            </span>
          )}
        </div>
      </nav>

      <div style={{ flex: 1, overflow: 'hidden' }}>
        {tab === 'dashboard' && <Dashboard stats={stats} samples={samples} setTab={setTab} setActiveId={setActiveId} refreshStats={refreshStats} />}
        {tab === 'inbox' && <Inbox inbox={inbox} setInbox={setInbox} samples={samples} setSamples={setSamples} settings={settings} loadCharacs={loadCharacs} refreshStats={refreshStats} reload={reload} charTypes={charTypes} />}
        {tab === 'library' && <Library samples={samples} setSamples={setSamples} characs={characs} loadCharacs={loadCharacs} templates={templates} setTemplates={setTemplates} activeId={activeId} setActiveId={setActiveId} settings={settings} refreshStats={refreshStats} reload={reload} charTypes={charTypes} />}
        {tab === 'analysis' && <Analysis samples={samples} setTab={setTab} setActiveId={setActiveId} settings={settings} />}
        {tab === 'settings' && <Settings settings={settings} setSettings={setSettings} templates={templates} setTemplates={setTemplates} user={user} charTypes={charTypes} features={features} />}
      </div>

      {cmdkOpen && <CmdK onClose={() => setCmdkOpen(false)} setTab={setTab} setActiveId={setActiveId} />}
    </div>
  );
}
