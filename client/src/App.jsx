import { useEffect, useState, useCallback } from 'react';
import { api } from './api.js';
import { cgpaEligible, branchEligible } from './lib/eligibility.js';
import ConnectionPanel from './components/ConnectionPanel.jsx';
import Filters from './components/Filters.jsx';
import DriveCard from './components/DriveCard.jsx';
import DriveDetail from './components/DriveDetail.jsx';

const load = (k, d) => localStorage.getItem(k) ?? d;

export default function App() {
  const [status, setStatus] = useState(null);
  const [drives, setDrives] = useState([]);
  const [filters, setFilters] = useState({ search: '', mode: '', sort: 'posted' });
  const [profile, setProfile] = useState(() => ({
    branch: load('waauto.branch', 'IT'),
    cgpa: load('waauto.cgpa', ''),
    eligibleOnly: load('waauto.eligibleOnly', 'false') === 'true',
    status: load('waauto.status', 'all'), // all | unapplied | applied
  }));
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);

  // Persist the profile/filter prefs across sessions.
  useEffect(() => {
    localStorage.setItem('waauto.branch', profile.branch);
    localStorage.setItem('waauto.cgpa', profile.cgpa);
    localStorage.setItem('waauto.eligibleOnly', String(profile.eligibleOnly));
    localStorage.setItem('waauto.status', profile.status);
  }, [profile]);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api.status());
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadDrives = useCallback(async () => {
    try {
      setDrives(await api.drives(filters));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  // Poll connection status (QR / ready) frequently until connected.
  useEffect(() => {
    loadStatus();
    const id = setInterval(loadStatus, 4000);
    return () => clearInterval(id);
  }, [loadStatus]);

  useEffect(() => {
    loadDrives();
  }, [loadDrives]);

  // Refresh drives when connection becomes ready / a new drive may have landed.
  useEffect(() => {
    if (!status?.connected) return;
    const id = setInterval(loadDrives, 8000);
    return () => clearInterval(id);
  }, [status?.connected, loadDrives]);

  const onDismiss = async (id) => {
    await api.dismissDrive(id);
    setSelected(null);
    loadDrives();
    loadStatus();
  };

  const onSave = async (id, fields) => {
    const updated = await api.updateDrive(id, fields);
    setSelected(updated);
    loadDrives();
  };

  const onToggleApplied = async (drive, applied) => {
    // Optimistic update, then persist.
    setDrives((ds) => ds.map((d) => (d.id === drive.id ? { ...d, applied: applied ? 1 : 0 } : d)));
    setSelected((s) => (s && s.id === drive.id ? { ...s, applied: applied ? 1 : 0 } : s));
    try {
      await api.setApplied(drive.id, applied);
    } catch {
      loadDrives();
    }
    loadStatus();
  };

  // Client-side refinement on top of the server's search/mode/sort.
  const visible = drives.filter((d) => {
    if (profile.status === 'applied' && !d.applied) return false;
    if (profile.status === 'unapplied' && d.applied) return false;
    if (profile.eligibleOnly) {
      if (!cgpaEligible(d, profile.cgpa)) return false;
      if (!branchEligible(d, profile.branch)) return false;
    }
    return true;
  });

  const c = status?.counts || {};

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">◎</span>
          <div>
            <h1>WA-Auto</h1>
            <p className="tagline">Placement drives, pulled straight from your WhatsApp group</p>
          </div>
        </div>
        <div className="stats">
          <Stat label="Drives" value={c.drives ?? '—'} />
          <Stat label="Upcoming" value={c.upcoming ?? '—'} accent />
          <Stat label="Applied" value={c.applied ?? '—'} />
          <Stat label="Messages scanned" value={c.messages ?? '—'} muted />
        </div>
      </header>

      <ConnectionPanel status={status} onChange={() => { loadStatus(); loadDrives(); }} />

      <main className="content">
        <Filters
          filters={filters}
          setFilters={setFilters}
          profile={profile}
          setProfile={setProfile}
          count={visible.length}
          total={drives.length}
          onReprocess={async () => { await api.reprocess(); loadDrives(); loadStatus(); }}
        />

        {loading ? (
          <div className="empty">Loading…</div>
        ) : visible.length === 0 ? (
          <div className="empty">
            <p className="empty-title">{drives.length === 0 ? 'No drives yet' : 'No drives match your filters'}</p>
            <p className="empty-sub">
              {drives.length > 0
                ? 'Try clearing the CGPA/branch or status filters above.'
                : status?.connected
                ? 'Connected — new company posts in your group will appear here automatically.'
                : 'Connect WhatsApp above and pick your placement group to start.'}
            </p>
          </div>
        ) : (
          <div className="grid">
            {visible.map((d) => (
              <DriveCard
                key={d.id}
                drive={d}
                onOpen={() => setSelected(d)}
                onToggleApplied={onToggleApplied}
              />
            ))}
          </div>
        )}
      </main>

      {selected && (
        <DriveDetail
          drive={selected}
          onClose={() => setSelected(null)}
          onDismiss={onDismiss}
          onSave={onSave}
          onToggleApplied={onToggleApplied}
        />
      )}

      <footer className="footer">
        WA-Auto ·{' '}
        {status?.llm?.enabled
          ? `AI parsing (${status.llm.provider} · ${status.llm.model})`
          : 'rule-based parsing'}
        {' '}· your data stays local
      </footer>
    </div>
  );
}

function Stat({ label, value, accent, muted }) {
  return (
    <div className={`stat ${accent ? 'stat-accent' : ''} ${muted ? 'stat-muted' : ''}`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}
