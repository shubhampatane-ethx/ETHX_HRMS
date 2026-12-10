// Client Review & SOW: every candidate on a client (external) opening, with where they are in the client steps,
// the client's decision, and whether the SOW / NDA is signed. Opening a row goes to the candidate's profile,
// where each step is recorded. The company's contractor paperwork is kept here too: the SOW is emailed to a
// contractor together with the NDA and the Contractor Information Form.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Async, Grid, PageHeader, Panel, StatusPill } from "../../../components/employee/EmployeeShell";
import { Button } from "../../../components/ui/primitives";
import { confirmDialog, notify } from "../../../components/ui/dialogs";
import { listApplicants, listOpenings, stageOf } from "../../../lib/recruitment";
import { flowState, isExternal, readFlow } from "../../../lib/recruitmentFlow";
import { CONTRACTOR_DOCS, listContractorDocs, sendSowPack, uploadContractorDoc } from "../../../lib/contractorDocs";
import { errMsg, useAsync } from "../../../lib/employeePortal";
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
        email: a.email_id || "",
        client: opening.custom_client || "—",
        position: opening.job_title,
        stage: stageOf(a),
        step: state.currentStep?.label || (state.ended ? state.ended : "All client steps done"),
        decision: flow.client_decision?.decision || "—",
        sow: flow.agreements?.on ? "Signed" : "Pending",
      };
    });
}

function ContractorDocs() {
  const docs = useAsync(listContractorDocs, []);
  const [busy, setBusy] = useState("");
  async function upload(doc, picked) {
    const file = picked?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return notify({ tone: "error", title: "File Too Large", message: "Each file must be 10 MB or smaller." });
    setBusy(doc.key);
    try {
      await uploadContractorDoc(doc, file);
      notify({ tone: "success", title: `${doc.label} saved.` });
      docs.reload();
    } catch (e) {
      notify({ tone: "error", title: "Couldn't Save", message: errMsg(e, "The file wasn't saved.") });
    }
    setBusy("");
  }
  return (
    <Panel title="Contractor Documents">
      <p className="mb-3 text-[12px] text-[var(--color-text-muted)]">The SOW is sent to a contractor with the NDA and the Contractor Information Form attached. The other two are never sent alone.</p>
      <Async state={docs}>
        {(current) => (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {CONTRACTOR_DOCS.map((doc) => (
              <div key={doc.key} className="rounded-lg border border-[var(--color-border)] p-3">
                <p className="text-[13px] font-medium text-[var(--color-text)]">{doc.label}</p>
                <p className="mt-0.5 truncate text-[11.5px] text-[var(--color-text-faint)]">{current[doc.key]?.file_name || "No file yet"}</p>
                <label className="mt-2 inline-flex cursor-pointer items-center rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-[12px] text-[var(--color-text)] hover:border-[var(--color-red)]">
                  {busy === doc.key ? "Saving…" : current[doc.key] ? "Replace File" : "Upload File"}
                  <input type="file" className="hidden" accept=".pdf,.doc,.docx" disabled={Boolean(busy)} onChange={(e) => { upload(doc, e.target.files); e.target.value = ""; }} />
                </label>
              </div>
            ))}
          </div>
        )}
      </Async>
    </Panel>
  );
}

export default function ClientReview() {
  const data = useAsync(loadClientCandidates, []);
  const [sending, setSending] = useState("");

  async function sendSow(row) {
    if (!row.email) return notify({ tone: "error", title: "No Email", message: `${row.applicant} has no email address on the profile.` });
    const ok = await confirmDialog({
      title: "Send SOW",
      message: `Send the Statement of Work to ${row.applicant} (${row.email}) with the NDA and the Contractor Information Form attached?`,
      confirmLabel: "Send",
    });
    if (!ok) return;
    setSending(row.name);
    try {
      await sendSowPack({ name: row.name, email_id: row.email }, {
        subject: `Statement of Work, NDA and Contractor Form - ${row.position}`,
        message: `<p>Dear ${row.applicant.split(" ")[0] || "there"},</p><p>Please find attached the Statement of Work for the ${row.position} role, along with the Non-Disclosure Agreement and the Contractor Information Form. Kindly review, sign and return them.</p><p>Regards,<br>ETHX Softcon HR</p>`,
      });
      notify({ tone: "success", title: "SOW Sent", message: `Sent to ${row.email} with the NDA and the Contractor Information Form.` });
    } catch (e) {
      notify({ tone: "error", title: "Couldn't Send", message: errMsg(e, "Check the outgoing email settings.") });
    }
    setSending("");
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Client Review & SOW" subtitle="Submit a candidate to a client, record the client's decision and confirm the SOW before deployment." />
      <ContractorDocs />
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
                { key: "_a", label: "", render: (r) => <div className="flex flex-wrap gap-1.5">
                  <Button variant="secondary" size="sm" disabled={Boolean(sending)} onClick={() => sendSow(r)}>{sending === r.name ? "Sending…" : "Send SOW"}</Button>
                  <Link to={candidateUrl(r.name)}><Button variant="secondary" size="sm">Manage Steps</Button></Link>
                </div> },
              ]}
            />
          )}
        </Async>
      </Panel>
    </div>
  );
}
