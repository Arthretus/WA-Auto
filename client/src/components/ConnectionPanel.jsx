import { useEffect, useState } from 'react';
import { api } from '../api.js';

const STATE_LABEL = {
  starting: 'Starting…',
  qr: 'Scan the QR code',
  authenticated: 'Authenticating…',
  ready: 'Connected',
  disconnected: 'Disconnected',
  auth_failure: 'Authentication failed',
};

export default function ConnectionPanel({ status, onChange }) {
  const [qr, setQr] = useState(null);
  const [groups, setGroups] = useState([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');

  const state = status?.state;
  const connected = status?.connected;

  // Fetch the QR image whenever we're in the qr state.
  useEffect(() => {
    let active = true;
    if (state === 'qr') {
      api.qr().then((r) => active && setQr(r.qr)).catch(() => {});
    } else {
      setQr(null);
    }
    return () => { active = false; };
  }, [state, status?.hasQr]);

  // Load groups once connected so the user can pick their placement group.
  useEffect(() => {
    if (connected) {
      api.groups().then(setGroups).catch(() => {});
    }
  }, [connected]);

  const selectGroup = async (g) => {
    setBusy(true);
    try {
      await api.setGroup(g.id, g.name);
      onChange?.();
    } finally {
      setBusy(false);
    }
  };

  // Filter by name, then sort biggest-first (announcement/community groups
  // tend to have the most members, so they surface at the top).
  const filtered = groups
    .filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (b.participants ?? 0) - (a.participants ?? 0));

  const doLogout = async () => {
    setBusy(true);
    try {
      await api.logout();
      onChange?.();
    } finally {
      setBusy(false);
    }
  };

  const dot = connected ? 'ok' : state === 'auth_failure' || state === 'disconnected' ? 'bad' : 'wait';

  return (
    <section className={`panel ${connected ? 'panel-collapsed' : ''}`}>
      <div className="panel-head" onClick={() => setOpen((o) => !o)}>
        <div className="conn-status">
          <span className={`dot ${dot}`} />
          <strong>WhatsApp:</strong>&nbsp;{STATE_LABEL[state] || state || '…'}
          {status?.info?.pushname && <span className="muted">&nbsp;· {status.info.pushname}</span>}
          {status?.targetGroupName && (
            <span className="chip">📌 {status.targetGroupName}</span>
          )}
        </div>
        <button className="ghost">{open ? '▲' : '▼'}</button>
      </div>

      {open && (
        <div className="panel-body">
          {!connected && state === 'qr' && (
            <div className="qr-wrap">
              {qr ? (
                <>
                  <img src={qr} alt="WhatsApp QR code" className="qr" />
                  <div className="qr-steps">
                    <p className="qr-title">Link this app to WhatsApp</p>
                    <ol>
                      <li>Open WhatsApp on your phone</li>
                      <li>Tap <b>⋮ / Settings → Linked devices</b></li>
                      <li>Tap <b>Link a device</b> and scan this code</li>
                    </ol>
                  </div>
                </>
              ) : (
                <p className="muted">Generating QR code…</p>
              )}
            </div>
          )}

          {!connected && state !== 'qr' && (
            <p className="muted">
              {state === 'auth_failure'
                ? 'Login failed — the panel will refresh with a new QR shortly.'
                : 'Waiting for WhatsApp Web… a QR code will appear here.'}
            </p>
          )}

          {connected && (
            <div className="group-picker">
              <div className="gp-head">
                <label>
                  Placement group
                  <span className="muted">&nbsp;· {groups.length} groups found</span>
                </label>
                <button className="ghost danger" onClick={doLogout} disabled={busy}>
                  Log out
                </button>
              </div>

              <input
                className="gp-search"
                type="text"
                placeholder="Type to filter — e.g. “placement”, “2027”…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />

              <div className="gp-list">
                {filtered.length === 0 ? (
                  <p className="muted gp-empty">No groups match “{query}”.</p>
                ) : (
                  filtered.map((g) => {
                    const active = g.id === status?.targetGroupId;
                    return (
                      <button
                        key={g.id}
                        className={`gp-item ${active ? 'active' : ''}`}
                        onClick={() => selectGroup(g)}
                        disabled={busy}
                      >
                        <span className="gp-name">{g.name}</span>
                        <span className="gp-meta">
                          {g.participants != null && <span className="gp-count">👥 {g.participants}</span>}
                          {active && <span className="gp-check">✓ selected</span>}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <p className="muted hint">
                Pick your placement / announcement group so only its messages are scanned.
                Groups are sorted by size — announcement groups are usually the largest.
                Changing your choice re-reads recent history automatically.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
