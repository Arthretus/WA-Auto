export default function Filters({ filters, setFilters, profile, setProfile, count, total, onReprocess }) {
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const setP = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setProfile((p) => ({ ...p, [k]: v }));
  };

  return (
    <div className="filters-wrap">
      <div className="filters">
        <input
          className="search"
          type="text"
          placeholder="Search company, role, location…"
          value={filters.search}
          onChange={set('search')}
        />
        <select value={filters.mode} onChange={set('mode')}>
          <option value="">Any mode</option>
          <option value="Remote">Remote</option>
          <option value="Hybrid">Hybrid</option>
          <option value="Onsite">Onsite</option>
        </select>
        <select value={filters.sort} onChange={set('sort')}>
          <option value="posted">Newest first</option>
          <option value="deadline">Deadline (soonest)</option>
          <option value="company">Company (A–Z)</option>
        </select>
        <span className="result-count">
          {count} shown{total != null && total !== count ? ` of ${total}` : ''}
        </span>
        <button className="ghost" onClick={onReprocess} title="Re-run the parser over all stored messages">
          ↻ Re-scan
        </button>
      </div>

      <div className="profile-bar">
        <span className="pb-label">My profile</span>

        <label className="pb-field">
          Branch
          <input
            className="pb-branch"
            type="text"
            value={profile.branch}
            onChange={setP('branch')}
            placeholder="IT"
          />
        </label>

        <label className="pb-field">
          CGPA
          <input
            className="pb-cgpa"
            type="number"
            min="0"
            max="10"
            step="0.01"
            value={profile.cgpa}
            onChange={setP('cgpa')}
            placeholder="e.g. 8.2"
          />
        </label>

        <label className="pb-check" title="Hide drives whose branch/CGPA criteria you don't meet">
          <input type="checkbox" checked={profile.eligibleOnly} onChange={setP('eligibleOnly')} />
          Eligible only
        </label>

        <select className="pb-status" value={profile.status} onChange={setP('status')}>
          <option value="all">All drives</option>
          <option value="unapplied">Not applied</option>
          <option value="applied">Applied</option>
        </select>
      </div>
    </div>
  );
}
