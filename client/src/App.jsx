import { useEffect, useState, useCallback } from 'react';
import { api } from './api.js';
import ConnectionPanel from './components/ConnectionPanel.jsx';
import Filters from './components/Filters.jsx';
import DriveCard from './components/DriveCard.jsx';
import DriveDetail from './components/DriveDetail.jsx';

export default function App() {
  const [status, setStatus] = useState(null);
  const [drives, setDrives] = useState([]);
  const [filters, setFilters] = useState({ search: '', mode: '', sort: 'posted' });
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);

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
          <Stat label="Messages scanned" value={c.messages ?? '—'} muted />
        </div>
      </header>

      <ConnectionPanel status={status} onChange={() => { loadStatus(); loadDrives(); }} />

      <main className="content">
        <Filters
          filters={filters}
          setFilters={setFilters}
          count={drives.length}
          onReprocess={async () => { await api.reprocess(); loadDrives(); loadStatus(); }}
        />

        {loading ? (
          <div className="empty">Loading…</div>
        ) : drives.length === 0 ? (
          <div className="empty">
            <p className="empty-title">No drives yet</p>
            <p className="empty-sub">
              {status?.connected
                ? 'Connected — new company posts in your group will appear here automatically.'
                : 'Connect WhatsApp above and pick your placement group to start.'}
            </p>
          </div>
        ) : (
          <div className="grid">
            {drives.map((d) => (
              <DriveCard key={d.id} drive={d} onOpen={() => setSelected(d)} />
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
