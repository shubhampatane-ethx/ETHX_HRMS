import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, X } from "lucide-react";
import { frappe } from "../../lib/api/frappeClient";
import { dmy, errMsg } from "../../lib/employeePortal";
import { Button, Card, DateField, Input, LinkField } from "../ui/primitives";
import { Modal, Notice } from "../employee/EmployeeShell";

/**
 * submittable: the doctype is submittable (e.g. Attendance) - new records are submitted after saving, and editing a
 * submitted record cancels it and saves an amended copy (submitted records cannot be edited directly).
 * validate(payload, { recordName, values }): optional; returns the payload to save (it may tidy values) or throws an
 * Error whose message is shown on the form.
 */
/**
 * Optional extras:
 *  - a field with `virtual: true` isn't saved on the record (e.g. a login to create alongside it);
 *  - afterSave(saved, values): runs once the record is saved; whatever it returns is passed to onSaved as the second argument;
 *  - preview: a Details / Preview switch, Preview showing the record as it will be saved;
 *  - modal: show the form in a pop-up instead of on the page;
 *  - title: the heading (defaults to "New <doctype>" / "Edit <doctype>").
 */
export function HrRecordForm({ doctype, fields, recordName, onCancel, onSaved, submittable = false, validate, defaults, afterSave, preview = false, modal = false, title }) {
  const [view, setView] = useState("details");
  const [values, setValues] = useState({});
  const [state, setState] = useState(recordName ? "loading" : "ready");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!recordName) {
      setValues({ ...(defaults || {}) });
      setState("ready");
      return undefined;
    }
    setState("loading");
    frappe
      .getDoc(doctype, recordName)
      .then((doc) => {
        if (!cancelled) {
          setValues(doc);
          setState("ready");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorMessage(err));
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
    // defaults only matter when the form opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, recordName]);

  function setField(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setState("saving");
    setError("");
    let payload = Object.fromEntries(
      fields
        .filter((field) => !field.virtual)
        .map((field) => [field.name, values[field.name]])
        .filter(([, value]) => value !== undefined && value !== "")
    );
    try {
      if (validate) payload = await validate(payload, { recordName, values });
      let saved;
      if (submittable && recordName && Number(values.docstatus) === 1) {
        await frappe.cancelDoc(doctype, recordName);
        saved = await frappe.createDoc(doctype, { ...payload, amended_from: recordName });
        await frappe.submitDoc(await frappe.getDoc(doctype, saved.name));
      } else if (recordName) {
        saved = await frappe.updateDoc(doctype, recordName, payload);
        if (submittable && Number(saved?.docstatus) === 0) await frappe.submitDoc(await frappe.getDoc(doctype, recordName));
      } else {
        saved = await frappe.createDoc(doctype, payload);
        if (submittable) await frappe.submitDoc(await frappe.getDoc(doctype, saved.name));
      }
      // The record is saved now; a problem in the follow-up step is reported by the caller, not as a failed save.
      const extra = afterSave ? await afterSave(saved, values).catch((x) => ({ error: x })) : undefined;
      onSaved(saved, extra);
    } catch (err) {
      setError(errorMessage(err));
      setState("ready");
    }
  }

  const heading = title || (recordName ? `Edit ${doctype}` : `New ${doctype}`);
  const body = state === "loading" ? (
        <div className="flex h-28 items-center justify-center text-[13px] text-[var(--color-text-muted)]">Loading record...</div>
      ) : state === "error" ? (
        <p className="text-[13px] text-[var(--color-red-hover)]">{error}</p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {preview && (
            <div className="inline-flex rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-0.5" role="tablist">
              {[["details", "Details"], ["preview", "Preview"]].map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors ${view === id ? "bg-[var(--color-surface)] text-[var(--color-text)] shadow-sm" : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"}`}>{label}</button>
              ))}
            </div>
          )}
          {/* Fields stay mounted while previewing, so the browser still checks required ones on submit. */}
          <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${preview && view === "preview" ? "hidden" : ""}`}>
            {fields.map((field) => (
              <Field key={field.name} field={field} value={values[field.name]} onChange={(value) => setField(field.name, value)} />
            ))}
          </div>
          {preview && view === "preview" && <Preview fields={fields} values={values} />}
          {error && <Notice>{error}</Notice>}
          <div className={`flex gap-2 ${modal ? "justify-end border-t border-[var(--color-border)] pt-4" : ""}`}>
            {modal && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
            <Button type="submit" disabled={state === "saving"}>
              {state === "saving" && <Loader2 size={14} className="animate-spin" />}
              {recordName ? "Save Changes" : "Create Record"}
            </Button>
            {!modal && <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>}
          </div>
        </form>
      );

  if (modal) return <Modal title={heading} onClose={onCancel} wide="xl">{body}</Modal>;

  return (
    <Card className="border-[var(--color-border-strong)] p-5">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--color-red-hover)]">
            HRMS record
          </p>
          <h2 className="mt-1 text-[16px] font-semibold text-[var(--color-text)]">{heading}</h2>
        </div>
        <button type="button" onClick={onCancel} className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]" aria-label="Close Form">
          <X size={17} />
        </button>
      </div>
      {body}
    </Card>
  );
}

// Short lists HR manages themselves: a missing entry can be added straight from the picker ("+ Create").
const CREATABLE = {
  "Employee Grade": async (text) => (await frappe.createDoc("Employee Grade", { __newname: text, name: text })).name || text,
};

/** The record as it will be saved: every field with what's filled in (passwords hidden unless shown). */
function Preview({ fields, values }) {
  const [reveal, setReveal] = useState(false);
  const shown = (f) => {
    const v = values[f.name];
    if (v === undefined || v === null || v === "") return <span className="italic text-[var(--color-text-faint)]">{f.required ? "Missing" : "Not set"}</span>;
    if (f.type === "date") return dmy(v);
    if (f.type === "password") return <span className="inline-flex items-center gap-2"><span className="font-mono">{reveal ? v : "•".repeat(Math.min(12, String(v).length))}</span><button type="button" onClick={() => setReveal(!reveal)} className="text-[11px] text-[var(--color-red-hover)] hover:underline">{reveal ? "Hide" : "Show"}</button></span>;
    return String(v);
  };
  const missing = fields.filter((f) => f.required && !values[f.name]).length;
  return (
    <div className="space-y-2">
      {missing > 0 && <p className="text-[12px] text-[var(--color-amber)]">{missing} required field{missing === 1 ? "" : "s"} still empty. Fill {missing === 1 ? "it" : "them"} under Details.</p>}
      <dl className="grid grid-cols-1 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] sm:grid-cols-2 sm:divide-y-0">
        {fields.map((f) => (
          <div key={f.name} className="flex items-baseline justify-between gap-4 border-[var(--color-border)] px-3.5 py-2.5 sm:border-b">
            <dt className="text-[12px] text-[var(--color-text-muted)]">{f.label}</dt>
            <dd className="text-right text-[13px] font-medium text-[var(--color-text)]">{shown(f)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function PasswordField({ field, value, onChange }) {
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{field.label}</span>
      <span className="relative block">
        <input type={show ? "text" : "password"} autoComplete="new-password" required={field.required} minLength={field.minLength} value={value ?? ""} onChange={(event) => onChange(event.target.value)} className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] py-2 pl-3 pr-9 text-[13px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]" />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)]">{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
      </span>
      {field.hint && <span className="mt-1 block text-[11px] text-[var(--color-text-faint)]">{field.hint}</span>}
    </label>
  );
}

/** Free text with suggestions (`field.suggest()` returns the list). Whatever is typed is kept, even if it's new. */
function SuggestField({ field, value, onChange }) {
  const [options, setOptions] = useState([]);
  const id = `suggest-${field.name}`;
  useEffect(() => {
    let live = true;
    Promise.resolve(field.suggest ? field.suggest() : []).then((list) => { if (live) setOptions(list || []); }).catch(() => {});
    return () => { live = false; };
  }, [field]);
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{field.label}</span>
      <input list={id} required={field.required} value={value ?? ""} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]" />
      <datalist id={id}>{options.map((o) => <option key={o} value={o} />)}</datalist>
      {field.hint && <span className="mt-1 block text-[11px] text-[var(--color-text-faint)]">{field.hint}</span>}
    </label>
  );
}

function Field({ field, value, onChange }) {
  if (field.type === "password") return <PasswordField field={field} value={value} onChange={onChange} />;
  if (field.type === "suggest") return <SuggestField field={field} value={value} onChange={onChange} />;
  if (field.hint && (field.type === "email" || field.type === "text" || !field.type)) {
    return <div><Input label={field.label} type={field.type || "text"} required={field.required} value={value ?? ""} onChange={(event) => onChange(event.target.value)} /><span className="mt-1 block text-[11px] text-[var(--color-text-faint)]">{field.hint}</span></div>;
  }
  if (field.type === "link") {
    return <LinkField label={field.label} linkDoctype={field.linkDoctype} value={value} onChange={onChange} required={field.required} frappe={frappe} onCreate={CREATABLE[field.linkDoctype]} filters={field.linkFilters} include={field.linkInclude} />;
  }
  if (field.type === "date") {
    return <DateField label={field.label} value={value} onChange={onChange} required={field.required} />;
  }
  if (field.type === "select") {
    return (
      <label className="block">
        <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{field.label}</span>
        <select value={value ?? ""} required={field.required} onChange={(event) => onChange(event.target.value)} className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]">
          <option value="">Select...</option>
          {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
    );
  }
  if (field.type === "textarea") {
    return (
      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{field.label}</span>
        <textarea value={value ?? ""} required={field.required} onChange={(event) => onChange(event.target.value)} rows={4} className="w-full resize-y rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] outline-none focus:border-[var(--color-red)]" />
      </label>
    );
  }
  return <Input label={field.label} type={field.type || "text"} required={field.required} value={value ?? ""} onChange={(event) => onChange(event.target.value)} />;
}

function errorMessage(error) {
  return errMsg(error, "Couldn't save this record.");
}