import { useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { Button } from "../../components/ui/primitives";
import { Async, Empty, Notice, PageHeader, Panel } from "../../components/employee/EmployeeShell";
import { ensurePolicyFolder, errMsg, getPolicies, POLICY_FOLDER, useAsync } from "../../lib/employeePortal";
import { frappe } from "../../lib/api/frappeClient";
import { confirmDialog } from "../../components/ui/dialogs";
import { FileList } from "../../components/ui/FileList";

const title = (fileName) => fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");

export default function Policies() {
  const policies = useAsync(getPolicies, []);
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function upload(file) {
    if (!file) return;
    if (!(await confirmDialog({ title: "Publish Policy", message: `Publish "${file.name}" to every employee's Policies & Documents?`, confirmLabel: "Publish" }))) { if (fileRef.current) fileRef.current.value = ""; return; }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensurePolicyFolder();
      const saved = await frappe.uploadFile(file, { isPrivate: false, folder: POLICY_FOLDER });
      if (!saved?.file_url) throw new Error("The upload did not return a file URL.");
      setMessage(`${file.name} published successfully.`);
      await policies.reload();
    } catch (e) {
      setError(errMsg(e, "Couldn't publish the policy."));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // FileList asks before deleting and shows any error.
  async function remove(policy) {
    setError("");
    setMessage("");
    await frappe.deleteDoc("File", policy.name);
    setMessage(`${policy.file_name} removed from published policies.`);
    await policies.reload();
  }

  return (
    <>
      <PageHeader icon={FileText} title="Policies & Documents" subtitle="Publish, update, and remove company policies visible to employees" actions={
        <>
          <input ref={fileRef} type="file" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          <Button onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload size={14} /> {busy ? "Uploading…" : "Upload Policy"}
          </Button>
        </>
      } />
      {error && <Notice>{error}</Notice>}
      {message && <Notice tone="info">{message}</Notice>}
      <Panel title="Published Company Policies" hint={`Employees can view policies in the "${POLICY_FOLDER}" folder.`}>
        <Async state={policies}>
          {(rows) => rows.length === 0 ? <Empty text="No policies published yet. Upload a policy to make it available to employees." /> : (
            <FileList files={rows} onDelete={remove} showAccess={false} dateLabel="Published" titleOf={(p) => title(p.file_name)} />
          )}
        </Async>
      </Panel>
      <p className="text-[12px] text-[var(--color-text-muted)]">To update a policy, upload its revised file and remove the outdated version.</p>
    </>
  );
}
