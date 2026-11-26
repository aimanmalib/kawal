// Kawal's mark: a solid stamp with a tick over a rule — "checked, at this block". The same tile sits in the header,
// the saved answer on the home page, the footer and the favicon, so one small crop of any of them reads as Kawal.
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="mark-tile">
      <rect width="24" height="24" rx="6" fill="var(--accent)" />
      <path
        d="M6.5 10.4l3.4 3.4 7.6-7.6M6.5 18h11"
        fill="none"
        stroke="var(--accent-ink)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
