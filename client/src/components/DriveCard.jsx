export function deadlineMeta(drive) {
  if (!drive.deadline_ts) return { text: drive.deadline || null, tone: 'none' };
  const days = Math.ceil((drive.deadline_ts - Date.now()) / 86400000);
  let tone = 'ok';
  if (days < 0) tone = 'past';
  else if (days <= 3) tone = 'urgent';
  else if (days <= 7) tone = 'soon';
  const rel =
    days < 0 ? 'closed' : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `${days} days left`;
  return { text: drive.deadline, rel, tone };
}

export default function DriveCard({ drive, onOpen, onToggleApplied }) {
  const dl = deadlineMeta(drive);
  const applied = !!drive.applied;

  const toggle = (e) => {
    e.stopPropagation(); // don't open the modal when ticking
    onToggleApplied?.(drive, !applied);
  };

  return (
    <div className={`card ${applied ? 'applied' : ''}`} onClick={onOpen} role="button" tabIndex={0}>
      <div className="card-top">
        <div className="avatar">{(drive.company || '?').charAt(0).toUpperCase()}</div>
        <div className="card-title">
          <h3>{drive.company || 'Unknown company'}</h3>
          {drive.role && <p className="role">{drive.role}</p>}
        </div>
        <span
          className={`applied-tick ${applied ? 'on' : ''}`}
          onClick={toggle}
          role="checkbox"
          aria-checked={applied}
          title={applied ? 'Applied — click to unmark' : 'Mark as applied'}
        >
          {applied ? '✓ Applied' : '＋ Applied'}
        </span>
        {drive.work_mode && <span className={`mode mode-${drive.work_mode.toLowerCase()}`}>{drive.work_mode}</span>}
      </div>

      <div className="card-facts">
        {drive.ctc && <Fact icon="💰" text={drive.ctc} />}
        {drive.stipend && <Fact icon="🪙" text={drive.stipend} />}
        {drive.location && <Fact icon="📍" text={drive.location} />}
        {drive.cgpa && <Fact icon="🎓" text={`CGPA ${drive.cgpa}+`} />}
        {drive.batch && <Fact icon="📅" text={`Batch ${drive.batch}`} />}
      </div>

      <div className="card-foot">
        {dl.text ? (
          <span className={`deadline deadline-${dl.tone}`}>
            ⏰ {dl.text}{dl.rel ? ` · ${dl.rel}` : ''}
          </span>
        ) : (
          <span className="deadline deadline-none">No deadline found</span>
        )}
        {drive.apply_link && <span className="has-link">🔗 link</span>}
      </div>
    </div>
  );
}

function Fact({ icon, text }) {
  return (
    <span className="fact">
      <span className="fact-icon">{icon}</span>
      {text}
    </span>
  );
}
