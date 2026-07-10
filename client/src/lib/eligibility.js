// Client-side eligibility filters. Heuristic, tuned for how placement posts
// phrase eligibility (e.g. "Eligible Branches: BTech CC, CS, IT, DS, AI/ML…").

const BRANCH_TOKENS = /\b(CC|CSE?|IT|DS|AI\/?ML|AIML|CSFT|MC|ECE|EEE|EE|ME|MECH|CIVIL|BT|CHEM|AERO|EIE|ENC)\b/i;

// Show the drive unless it states a CGPA cutoff higher than the user's CGPA.
// Unknown cutoff => shown (we don't hide something we can't rule out).
export function cgpaEligible(drive, myCgpa) {
  const mine = parseFloat(myCgpa);
  if (!myCgpa || Number.isNaN(mine)) return true;
  if (drive.cgpa == null || drive.cgpa === '') return true;
  const cut = parseFloat(drive.cgpa);
  if (Number.isNaN(cut)) return true;
  return cut <= mine;
}

// Show the drive if its eligibility lists the user's branch — or lists no
// branches at all (then we can't rule the user out, so show it).
export function branchEligible(drive, branch) {
  const b = (branch || '').trim();
  if (!b) return true;
  const text = drive.eligibility || '';
  if (!text) return true;
  if (!BRANCH_TOKENS.test(text)) return true; // eligibility isn't branch-specific
  const re = new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return re.test(text);
}
