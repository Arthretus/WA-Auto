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

  const pick = async (e) => {
    const id = e.target.value;
    if (!id) return;
    const g = groups.find((x) => x.id === id);
    setBusy(true);
    try {
      await api.setGroup(id, g?.name);
      onChange?.();
    } finally {
      setBusy(false);
    }
  };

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
              <label>Placement group</label>
              <select value={status?.targetGroupId || ''} onChange={pick} disabled={busy}>
                <option value="">— all groups (choose one to narrow) —</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} {g.participants ? `(${g.participants})` : ''}
                  </option>
                ))}
              </select>
              <button className="ghost danger" onClick={doLogout} disabled={busy}>
                Log out
              </button>
              <p className="muted hint">
                Pick your placement group so only its messages are scanned. Changing it
                re-reads recent history automatically.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
