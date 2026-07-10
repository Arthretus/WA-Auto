import { useState } from 'react';
import { deadlineMeta } from './DriveCard.jsx';

const EDITABLE = [
  ['company', 'Company'],
  ['role', 'Role'],
  ['ctc', 'CTC'],
  ['stipend', 'Stipend'],
  ['location', 'Location'],
  ['work_mode', 'Work mode'],
  ['deadline', 'Deadline'],
  ['cgpa', 'CGPA'],
  ['batch', 'Batch'],
  ['eligibility', 'Eligibility'],
  ['apply_link', 'Apply link'],
];

export default function DriveDetail({ drive, onClose, onDismiss, onSave, onToggleApplied }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => Object.fromEntries(EDITABLE.map(([k]) => [k, drive[k] || ''])));
  const [saving, setSaving] = useState(false);
  const dl = deadlineMeta(drive);

  const save = async () => {
    setSaving(true);
    try {
      await onSave(drive.id, form);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <div className="avatar big">{(drive.company || '?').charAt(0).toUpperCase()}</div>
          <div className="modal-title">
            <h2>{drive.company || 'Unknown company'}</h2>
            {drive.role && <p>{drive.role}</p>}
          </div>
          <button className="ghost" onClick={onClose}>✕</button>
        </header>

        {!editing ? (
          <div className="modal-body">
            <div className="detail-grid">
              <Detail label="CTC / Package" value={drive.ctc} />
              <Detail label="Stipend" value={drive.stipend} />
              <Detail label="Location" value={drive.location} />
              <Detail label="Work mode" value={drive.work_mode} />
              <Detail
                label="Deadline"
                value={dl.text ? `${dl.text}${dl.rel ? ` (${dl.rel})` : ''}` : null}
                tone={dl.tone}
              />
              <Detail label="CGPA cutoff" value={drive.cgpa && `${drive.cgpa}+`} />
              <Detail label="Batch" value={drive.batch} />
              <Detail label="Eligibility" value={drive.eligibility} wide />
            </div>

            {drive.apply_link && (
              <a className="apply-btn" href={drive.apply_link} target="_blank" rel="noreferrer">
                Open application link ↗
              </a>
            )}

            <details className="raw">
              <summary>Original WhatsApp message</summary>
              <pre>{drive.raw_excerpt}</pre>
            </details>

            <div className="modal-actions">
              <button
                className={drive.applied ? 'ghost applied-on' : 'primary'}
                onClick={() => onToggleApplied?.(drive, !drive.applied)}
              >
                {drive.applied ? '✓ Applied — unmark' : 'Mark as applied'}
              </button>
              <button className="ghost" onClick={() => setEditing(true)}>✎ Correct details</button>
              <button className="ghost danger" onClick={() => onDismiss(drive.id)}>Dismiss</button>
            </div>
          </div>
        ) : (
          <div className="modal-body">
            <div className="edit-grid">
              {EDITABLE.map(([k, label]) => (
                <label key={k} className="field">
                  <span>{label}</span>
                  <input
                    value={form[k]}
                    onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button className="primary" onClick={save} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button className="ghost" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Detail({ label, value, tone, wide }) {
  if (!value) return null;
  return (
    <div className={`detail ${wide ? 'detail-wide' : ''}`}>
      <span className="detail-label">{label}</span>
      <span className={`detail-value ${tone ? `deadline-${tone}` : ''}`}>{value}</span>
    </div>
  );
}
