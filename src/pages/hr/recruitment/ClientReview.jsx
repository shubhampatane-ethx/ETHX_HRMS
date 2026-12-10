// Client Review & SOW: every candidate on a client (external) opening, with where they are in the client steps,
// the client's decision, and whether the SOW / NDA is signed. Opening a row goes to the candidate's profile,
// where each step is recorded.
import { Link } from "react-router-dom";
import { Async, Grid, PageHeader, Panel, StatusPill } from "../../../components/employee/EmployeeShell";
import { Button } from "../../../components/ui/primitives";
import { listApplicants, listOpenings, stageOf } from "../../../lib/recruitment";
import { flowState, isExternal, readFlow } from "../../../lib/recruitmentFlow";
import { useAsync } from "../../../lib/employeePortal";
import { candidateUrl } from "./shared";

const SHOWN = ["Shortlisted", "Interview", "Selected", "Offer", "Hired", "Hold"];

async function loadClientCandidates() {
  const [openings, applicants] = await Promise.all([listOpenings(), listApplicants()]);
  const external = new Map((openings || []).filter(isExternal).map((o) => [o.name, o]));
  return (applicants || [])
    .filter((a) => external.has(a.job_title) && SHOWN.includes(stageOf(a)))
    .map((a) => {
      const opening = external.get(a.job_title);
      const flow = readFlow(a);
      const state = flowState(a, { opening });
      return {
        name: a.name,
        applicant: a.applicant_name || a.name,
        client: opening.custom_client || "—",
        position: opening.job_title,
        stage: stageOf(a),
        step: state.currentStep?.label || (state.ended ? state.ended : "All client steps done"),
        decision: flow.client_decision?.decision || "—",
        sow: flow.agreements?.on ? "Signed" : "Pending",
      };
    });
}

export default function ClientReview() {
  const data = useAsync(loadClientCandidates, []);
  return (
    <div className="space-y-4">
      <PageHeader title="Client Review & SOW" subtitle="Submit a candidate to a client, record the client's decision and confirm the SOW before deployment." />
      <Panel title="Client submissions">
        <Async state={data}>
          {(rows) => (
            <Grid
              rows={rows}
              empty="No candidates are on a client opening yet."
              columns={[
                { key: "applicant", label: "Candidate", render: (r) => <Link to={candidateUrl(r.name)} className="font-medium hover:underline">{r.applicant}</Link> },
                { key: "client", label: "Client & Position", render: (r) => <span>{r.client}<span className="block text-[11px] text-[var(--color-text-faint)]">{r.position}</span></span> },
                { key: "stage", label: "Stage", render: (r) => r.stage },
                { key: "step", label: "Next Client Step" },
                { key: "decision", label: "Client Decision", render: (r) => <StatusPill status={r.decision} /> },
                { key: "sow", label: "SOW", render: (r) => <StatusPill status={r.sow} /> },
                { key: "_a", label: "", render: (r) => <Link to={candidateUrl(r.name)}><Button variant="secondary" size="sm">Manage Steps</Button></Link> },
              ]}
            />
          )}
        </Async>
      </Panel>
    </div>
  );
}
