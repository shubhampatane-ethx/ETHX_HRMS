import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { frappe } from "../../lib/api/frappeClient";
import { Button } from "../../components/ui/primitives";
import { Async, Grid, Notice, Panel } from "../../components/employee/EmployeeShell";
import { dmyHm, errMsg, listTry, useAsync } from "../../lib/employeePortal";
import { confirmDialog } from "../../components/ui/dialogs";

/** Deleted employees (and their logins) are kept here, so a record removed by mistake can be restored with its details. */
export default function RecycleBin({ onRestored }) {
  const list = useAsync(() => listTry("Deleted Document", { filters: [["deleted_doctype", "in", ["Employee", "User"]], ["restored", "=", 0]], fields: ["name", "deleted_doctype", "deleted_name", "creation", "owner", "data"], orderBy: "creation desc", limit: 200 }, ["name", "deleted_doctype", "deleted_name", "creation", "owner"]), []);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState(null);
  const label = (r) => { try { const d = JSON.parse(r.data || "{}"); return d.employee_name || d.full_name || r.deleted_name; } catch { return r.deleted_name; } };

  async function restore(r) {
    if (!(await confirmDialog(`Restore ${label(r)} (${r.deleted_name})? The record comes back as it was when it was deleted.`))) return;
    setBusy(r.name);
    setMsg(null);
    try {
      await frappe.callMethod("frappe.core.doctype.deleted_document.deleted_document.restore", { name: r.name });
      setMsg({ ok: true, text: `${label(r)} has been restored.` });
      list.reload();
      onRestored?.();
    } catch (x) {
      setMsg({ ok: false, text: errMsg(x, "Couldn't restore this record. Its ID may already be in use by someone else.") });
    }
    setBusy("");
  }

  return (
    <Panel title="Recycle Bin" hint="Deleted employees and logins stay here until the Administrator clears them. Restore one to bring it back.">
      {msg && <div className="mb-3"><Notice tone={msg.ok ? "info" : "error"}>{msg.text}</Notice></div>}
      <Async state={list}>
        {(rows) => <Grid rows={rows} empty="Nothing has been deleted." columns={[
          { key: "who", label: "Deleted Record", render: (r) => <span><b className="font-medium">{label(r)}</b><span className="block text-[11px] text-[var(--color-text-faint)]">{r.deleted_name}</span></span> },
          { key: "deleted_doctype", label: "Type", render: (r) => (r.deleted_doctype === "User" ? "Login" : "Employee") },
          { key: "creation", label: "Deleted On", render: (r) => dmyHm(r.creation) },
          { key: "owner", label: "Deleted By" },
          { key: "_a", label: "", render: (r) => <div className="flex justify-end"><Button variant="secondary" size="sm" disabled={busy === r.name} onClick={() => restore(r)}><RotateCcw size={12} /> {busy === r.name ? "Restoring…" : "Restore"}</Button></div> },
        ]} />}
      </Async>
    </Panel>
  );
}
