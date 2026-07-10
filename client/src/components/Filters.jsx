export default function Filters({ filters, setFilters, count, onReprocess }) {
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  return (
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
      <span className="result-count">{count} shown</span>
      <button className="ghost" onClick={onReprocess} title="Re-run the parser over all stored messages">
        ↻ Re-scan
      </button>
    </div>
  );
}
