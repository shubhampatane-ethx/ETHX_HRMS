// The hiring pipeline, in the order a candidate moves through it. Shown above every recruitment page, with the
// current step highlighted, so HR always sees where they are in the flow.
import { Link, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export const RECRUITMENT_PIPELINE = [
  { id: "requisitions", label: "Requisitions", to: "/hr/recruitment/requisitions", hint: "Raise and approve manpower" },
  { id: "openings", label: "Job Openings", to: "/hr/recruitment/openings", hint: "Open positions and their route" },
  { id: "cv", label: "CV Matching", to: "/hr/recruitment/candidates?view=search", hint: "Match and screen CVs" },
  { id: "candidates", label: "Candidates", to: "/hr/recruitment/candidates", hint: "Everyone in the pipeline" },
  { id: "interviews", label: "Interviews", to: "/hr/recruitment/interviews", hint: "Rounds and feedback" },
  { id: "offers", label: "Offers", to: "/hr/recruitment/offers", hint: "Decision, approval and response" },
  { id: "client", label: "Client & SOW", to: "/hr/recruitment/client-review", hint: "Client decision and SOW" },
  { id: "onboarding", label: "Onboarding", to: "/hr/onboarding", hint: "Joining tasks until the first day" },
];

function currentStepId(pathname, search) {
  if (pathname.startsWith("/hr/recruitment/requisitions")) return "requisitions";
  if (pathname.startsWith("/hr/recruitment/openings")) return "openings";
  if (pathname.startsWith("/hr/recruitment/candidates")) return new URLSearchParams(search).get("view") === "search" ? "cv" : "candidates";
  if (pathname.startsWith("/hr/recruitment/interviews")) return "interviews";
  if (pathname.startsWith("/hr/recruitment/offers")) return "offers";
  if (pathname.startsWith("/hr/recruitment/client-review")) return "client";
  if (pathname.startsWith("/hr/onboarding")) return "onboarding";
  return null;
}

export function RecruitmentPipeline() {
  const { pathname, search } = useLocation();
  const current = currentStepId(pathname, search);
  const at = RECRUITMENT_PIPELINE.findIndex((s) => s.id === current);
  return (
    <nav aria-label="Hiring pipeline" className="mb-5 overflow-x-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2">
      <ol className="flex min-w-max items-stretch gap-1">
        {RECRUITMENT_PIPELINE.map((s, i) => {
          const active = s.id === current;
          const done = at >= 0 && i < at;
          return (
            <li key={s.id} className="flex items-center">
              <Link
                to={s.to}
                title={s.hint}
                aria-current={active ? "step" : undefined}
                className={`flex flex-col rounded-lg border px-3 py-1.5 transition-colors ${active ? "border-[var(--color-red)] bg-[var(--color-red-soft,#fdf2f4)] text-[var(--color-text)]" : "border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-border)] hover:text-[var(--color-text)]"}`}
              >
                <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                  <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] ${active ? "bg-[var(--color-red)] text-white" : done ? "bg-[var(--color-green)] text-white" : "bg-[var(--color-surface-2)] text-[var(--color-text-faint)]"}`}>{i + 1}</span>
                  {s.label}
                </span>
                <span className="text-[10.5px] text-[var(--color-text-faint)]">{s.hint}</span>
              </Link>
              {i < RECRUITMENT_PIPELINE.length - 1 && <ChevronRight size={14} className="mx-0.5 shrink-0 text-[var(--color-text-faint)]" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
