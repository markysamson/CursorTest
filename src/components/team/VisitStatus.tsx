export type VisitStatus = "bought" | "rented" | "passed" | "none";

const LABELS: Record<VisitStatus, string> = {
  bought: "Owned",
  rented: "Rented",
  passed: "Passed",
  none: "Not visited",
};

const BADGE_CLASSES: Record<VisitStatus, string> = {
  bought: "bg-cloudera-navy text-white",
  rented: "bg-emerald-600 text-white",
  passed: "bg-amber-400 text-amber-950",
  none: "border border-dashed border-cloudera-border bg-white text-cloudera-gray",
};

/** Row border and background for a property the team has not just walked up to. */
export function visitRowClasses(status: VisitStatus): string {
  switch (status) {
    case "bought":
      return "border-cloudera-navy/50 bg-cloudera-blue-soft";
    case "rented":
      return "border-emerald-500/60 bg-emerald-50";
    case "passed":
      return "border-amber-400/80 bg-amber-50";
    default:
      return "border-cloudera-border bg-cloudera-muted/50";
  }
}

export function visitDetail(status: VisitStatus, amount: number | null): string {
  switch (status) {
    case "bought":
      return amount != null ? `Bought for £${amount}` : "Owned by your team";
    case "rented":
      return amount != null ? `You paid £${amount} rent here` : "You paid rent here";
    case "passed":
      return "You passed. No charge";
    default:
      return "Not visited yet";
  }
}

export function VisitStatusBadge({ status, className = "" }: { status: VisitStatus; className?: string }) {
  return (
    <span
      className={`inline-block shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${BADGE_CLASSES[status]} ${className}`}
    >
      {LABELS[status]}
    </span>
  );
}

const SUMMARY_ORDER: VisitStatus[] = ["bought", "rented", "passed", "none"];

/** Counts of each status across the board, so a team can see at a glance what is left to visit. */
export function VisitSummary({ statuses }: { statuses: VisitStatus[] }) {
  const counts: Record<VisitStatus, number> = { bought: 0, rented: 0, passed: 0, none: 0 };
  for (const s of statuses) counts[s] += 1;
  const visited = statuses.length - counts.none;

  return (
    <div className="mb-3">
      <p className="mb-2 text-sm font-semibold text-cloudera-navy">
        Visited {visited} of {statuses.length}
      </p>
      <ul className="flex flex-wrap gap-2">
        {SUMMARY_ORDER.map((status) => (
          <li key={status} className="flex items-center gap-1.5">
            <VisitStatusBadge status={status} />
            <span className="text-sm font-bold text-cloudera-navy">{counts[status]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
