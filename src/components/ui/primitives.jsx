import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { isStandardDesignation } from "../../lib/designations";

export function Card({ children, className = "" }) {
  return (
    <div
      className={`rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] ${className}`}
    >
      {children}
    </div>
  );
}

export function StatCard({ label, value, trend }) {
  return (
    <Card className="p-4">
      <p className="text-[12px] text-[var(--color-text-muted)]">{label}</p>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-2xl font-semibold text-[var(--color-text)]">{value}</span>
        {trend && (
          <span
            className={
              trend.startsWith("-")
                ? "text-[11px] text-[var(--color-text-muted)]"
                : "text-[11px] text-[var(--color-green)]"
            }
          >
            {trend}
          </span>
        )}
      </div>
    </Card>
  );
}

export function Button({ children, variant = "primary", size = "md", className = "", ...props }) {
  const base = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-[color,background-color,border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-red)]/40 focus-visible:ring-offset-1 active:translate-y-px disabled:opacity-50 disabled:pointer-events-none";
  const sizes = { md: "h-9 px-4 text-[13px]", sm: "h-8 px-3 text-[12px]" };
  const variants = {
    primary: "bg-[var(--color-red)] text-[var(--color-on-accent)] shadow-sm hover:bg-[var(--color-red-hover)] hover:shadow",
    secondary:
      "bg-[var(--color-surface)] text-[var(--color-text)] border border-[var(--color-border-strong)] shadow-sm hover:border-[var(--color-red-deep)] hover:bg-[var(--color-surface-2)]",
    ghost: "text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-2)]",
    // Destructive, but quiet until hovered (Delete next to Edit).
    danger: "bg-[var(--color-surface-2)] text-[var(--color-text-muted)] border border-[var(--color-border-strong)] hover:border-[var(--color-red-hover)] hover:text-[var(--color-red-hover)] hover:bg-[var(--color-red-wash)]",
  };
  return (
    <button className={`${base} ${sizes[size] || sizes.md} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Input({ label, ...props }) {
  return (
    <label className="block">
      {label && <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{label}</span>}
      <input
        className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none focus:border-[var(--color-red)]"
        {...props}
      />
    </label>
  );
}

export function Table({ columns, rows, emptyLabel = "No records yet." }) {
  if (!rows?.length) {
    return (
      <div className="flex h-32 items-center justify-center text-[13px] text-[var(--color-text-muted)]">
        {emptyLabel}
      </div>
    );
  }
  return (
    <table className="w-full text-left text-[13px]">
      <thead>
        <tr className="border-b border-[var(--color-border)]">
          {columns.map((c) => (
            <th key={c.key} className="px-4 py-2.5 font-medium text-[var(--color-text-muted)]">
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className="border-b border-[var(--color-border)] last:border-0 hover:bg-[var(--color-surface-2)]">
            {columns.map((c) => (
              <td key={c.key} className="px-4 py-2.5 text-[var(--color-text)]">
                {c.render ? c.render(row) : row[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Human-readable title field per Frappe doctype (falls back to the record ID). */
// Short lists anyone filling a form may add to: a name typed that doesn't exist yet is created on the spot, so saving
// never fails with "Could not find Designation: …". Other lists (Employee, Company, Project…) must be picked from.
const AUTO_CREATE = {
  Designation: (f, text) => f.createDoc("Designation", { designation_name: text }),
  Branch: (f, text) => f.createDoc("Branch", { branch: text }),
  "Employee Grade": (f, text) => f.createDoc("Employee Grade", { __newname: text, name: text }),
  "Employment Type": (f, text) => f.createDoc("Employment Type", { employee_type_name: text }),
  Gender: (f, text) => f.createDoc("Gender", { gender: text }),
  KRA: (f, text) => f.createDoc("KRA", { title: text }),
};

const TITLE_FIELDS = {
  Employee: "employee_name",
  User: "full_name",
  Customer: "customer_name",
  Supplier: "supplier_name",
};

/**
 * Searchable dropdown for a Frappe Link field. Options are shown as
 * "Name  ID" (e.g. "Vishal Walunj  HR-EMP-00001") and can be searched by
 * either; the form value is always the record ID that Frappe expects. After
 * picking, the box shows the name. Free typing of an exact ID still works,
 * and Frappe validates the link server-side on save.
 */
/** `filters` narrows the choices, e.g. [["is_group", "=", 0]] so group departments can't be picked. */
/** `include` lists records offered even though `filters` leaves them out, e.g. ["All Departments"]. */
export function LinkField({ label, linkDoctype, value, onChange, required, frappe, titleField, onCreate, filters, include }) {
  const title = titleField || TITLE_FIELDS[linkDoctype] || "name";
  const [options, setOptions] = useState([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [invalid, setInvalid] = useState(""); // typed text that isn't a record and can't be added
  const inputRef = useRef(null);
  const autoCreate = AUTO_CREATE[linkDoctype];

  // The browser blocks submitting while the typed text isn't a real record (instead of the server failing later).
  useEffect(() => {
    inputRef.current?.setCustomValidity(creating ? `Adding "${query.trim() || value}"… try again in a moment.` : invalid);
  }, [invalid, creating, query, value]);

  /** Typed text that matches no option: an existing record of any case (even one hidden from the list), else a new one. */
  async function resolveTyped(text) {
    setCreating(true);
    setCreateError("");
    try {
      const lower = text.toLowerCase();
      const hits = await frappe.getList(linkDoctype, { filters: [["name", "like", text]], fields: ["name"], limit: 20 }).catch(() => []);
      let id = hits.find((h) => String(h.name).toLowerCase() === lower)?.name;
      if (!id && (onCreate || autoCreate)) {
        const made = onCreate ? await onCreate(text) : await autoCreate(frappe, text);
        id = typeof made === "string" ? made : made?.name || text;
      }
      if (id) {
        setOptions((list) => [{ id, title: "" }, ...list.filter((o) => o.id !== id)]);
        setInvalid("");
        onChange(id);
      } else {
        setInvalid(`"${text}" isn't in the list. Choose one from the list.`);
      }
    } catch (e) {
      setInvalid(`Couldn't add "${text}": ${e?.userMessage || (e?.message && !e.response ? e.message : "you may not have permission")}. Choose one from the list.`);
    }
    setCreating(false);
  }

  // `onCreate(text)` (optional) adds a missing option, e.g. a new Employee Grade, and returns its ID.
  async function create(text) {
    setCreating(true);
    setCreateError("");
    try {
      const made = onCreate ? await onCreate(text) : await autoCreate(frappe, text);
      const id = typeof made === "string" ? made : made?.name || text;
      setOptions((list) => [{ id, title: "" }, ...list.filter((o) => o.id !== id)]);
      setInvalid("");
      onChange(id);
      setOpen(false);
    } catch (e) {
      setCreateError(e?.message && !e.response ? e.message : `Couldn't create "${text}" - you may not have permission.`);
    }
    setCreating(false);
  }

  useEffect(() => {
    let cancelled = false;
    const fetchWith = (fields) => frappe.getList(linkDoctype, { fields, limit: 500, orderBy: "modified desc", ...(filters ? { filters } : {}) });
    fetchWith(Array.from(new Set(["name", title])))
      .catch(() => fetchWith(["name"])) // title field not available/permitted -> IDs only
      // Designations: only ETHX's own titles are offered (not ERPNext's built-in defaults), plus the current value.
      .then((rows) => (linkDoctype === "Designation" ? rows.filter((r) => r.name === value || isStandardDesignation(r.name)) : rows))
      .then(async (rows) => {
        if (!include?.length) return rows;
        const extra = await frappe.getList(linkDoctype, { fields: ["name"], filters: [["name", "in", include]], limit: include.length }).catch(() => []);
        return [...extra.filter((x) => !rows.some((r) => r.name === x.name)), ...rows];
      })
      .then((rows) => { if (!cancelled) setOptions(rows.map((r) => ({ id: r.name, title: r[title] && r[title] !== r.name ? r[title] : "" }))); })
      .catch(() => { if (!cancelled) setOptions([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkDoctype, title, frappe, JSON.stringify(filters || []), JSON.stringify(include || [])]);

  const selected = options.find((o) => o.id === value);
  const shown = open ? query : selected ? selected.title || selected.id : value ?? "";

  const q = query.trim().toLowerCase();
  const filtered = (open && q ? options.filter((o) => o.id.toLowerCase().includes(q) || o.title.toLowerCase().includes(q)) : options).slice(0, 50);

  function pick(o) {
    setInvalid("");
    onChange(o.id);
    setOpen(false);
  }

  function commitTyped() {
    const text = query.trim().replace(/\s+/g, " ");
    const exact = options.find((o) => o.id.toLowerCase() === text.toLowerCase() || (o.title && o.title.toLowerCase() === text.toLowerCase()));
    setOpen(false);
    if (exact) { setInvalid(""); onChange(exact.id); return; }
    if (!text) { if (value && !query) return; setInvalid(""); onChange(""); return; }
    if (text === (selected?.title || selected?.id || value || "")) return;
    onChange(text);
    resolveTyped(text);
  }

  // Enter takes the highlighted suggestion; on lists that can be added to, only when the person moved to it, else what they typed.
  const moved = useRef(false);
  function onKeyDown(e) {
    if (e.key === "ArrowDown") { e.preventDefault(); moved.current = true; setOpen(true); setActive((a) => Math.min(a + 1, filtered.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moved.current = true; setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && open) { e.preventDefault(); if (filtered[active] && (moved.current || !q || !(onCreate || autoCreate))) pick(filtered[active]); else commitTyped(); moved.current = false; }
    else if (e.key === "Escape") setOpen(false);
  }

  return (
    <label className="relative block">
      <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{label}</span>
      <input
        ref={inputRef}
        value={shown}
        onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); setInvalid(""); moved.current = false; }}
        onFocus={() => { setQuery(""); setActive(0); setOpen(true); }}
        onBlur={() => { if (open) commitTyped(); }}
        onKeyDown={onKeyDown}
        required={required && !value}
        autoComplete="off"
        placeholder={`Search ${linkDoctype}…`}
        className={`w-full rounded-md border ${invalid ? "border-[var(--color-red)]" : "border-[var(--color-border-strong)]"} bg-[var(--color-surface-2)] px-3 py-2 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none focus:border-[var(--color-red)]`}
      />
      {!open && creating && <span className="mt-1 block text-[11px] text-[var(--color-text-muted)]">Adding "{value}"…</span>}
      {!open && !creating && invalid && <span className="mt-1 block text-[11px] text-[var(--color-red-hover)]">{invalid}</span>}
      {open && (
        <ul className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] py-1 shadow-xl">
          {filtered.length === 0 && <li className="px-3 py-2 text-[12px] text-[var(--color-text-muted)]">{onCreate || autoCreate ? "No matches - press Enter to add what you typed" : "No matches"}</li>}
          {filtered.map((o, i) => (
            <li
              key={o.id}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-[13px] ${i === active ? "bg-[var(--color-red-wash)]" : ""} ${o.id === value ? "text-[var(--color-red-hover)]" : "text-[var(--color-text)]"}`}
            >
              <span className="truncate">{o.title || o.id}</span>
              {o.title && <span className="shrink-0 text-[11px] text-[var(--color-text-muted)]">{o.id}</span>}
            </li>
          ))}
          {(onCreate || autoCreate) && q && !options.some((o) => o.id.toLowerCase() === q || o.title.toLowerCase() === q) && (
            <li onMouseDown={(e) => { e.preventDefault(); create(query.trim()); }} className="cursor-pointer border-t border-[var(--color-border)] px-3 py-1.5 text-[13px] text-[var(--color-red-hover)] hover:bg-[var(--color-red-wash)]">
              {creating ? "Creating…" : `+ Create "${query.trim()}"`}
            </li>
          )}
          {createError && <li className="px-3 py-1.5 text-[12px] text-[var(--color-red-hover)]">{createError}</li>}
        </ul>
      )}
    </label>
  );
}


/** "2026-09-29" -> "29/09/2026" */
function isoToDmy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** "29/09/2026" -> "2026-09-29", or "" when not a real calendar date */
function dmyToIso(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return "";
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/* ------------------------------- date picker ------------------------------- */

const MONTHS_CAL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS_CAL = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad2 = (n) => String(n).padStart(2, "0");
const isoOf = (dt) => `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
const parseIsoDate = (iso) => {
  const [y, m, d] = String(iso || "").slice(0, 10).split("-").map(Number);
  return y ? new Date(y, m - 1, d) : null;
};

/** Six weeks (42 days), Monday first, covering the month. */
function calendarDays(year, month) {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - offset + i));
}

const PANEL_H = 344;
const PANEL_W = 296;

/**
 * The calendar panel. It floats above the page (portal) under its field, flips above it when there isn't room below,
 * and closes on an outside click or Escape. The month and the year in the header are buttons: the month opens a
 * 12-month grid, the year opens a grid of years (a decade at a time), so going back several years is a few clicks.
 * Clicking a day picks it; Today and Clear are in the footer.
 */
function CalendarPanel({ anchor, value, min, max, onPick, onClose }) {
  const today = new Date();
  const selected = parseIsoDate(value);
  const [view, setView] = useState(() => {
    const base = selected || today;
    return { y: base.getFullYear(), m: base.getMonth() };
  });
  const [mode, setMode] = useState("days"); // days | months | years
  const [decade, setDecade] = useState(() => Math.floor((selected || today).getFullYear() / 12) * 12);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const panelRef = useRef(null);

  useLayoutEffect(() => {
    function place() {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const below = r.bottom + 6;
      const top = below + PANEL_H > window.innerHeight && r.top > PANEL_H ? r.top - PANEL_H - 6 : below;
      const left = Math.min(Math.max(8, r.left), window.innerWidth - PANEL_W - 8);
      setPos({ top, left });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  useEffect(() => {
    function away(e) {
      if (!panelRef.current?.contains(e.target) && !anchor.current?.contains(e.target)) onClose();
    }
    function esc(e) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [anchor, onClose]);

  const days = calendarDays(view.y, view.m);
  const step = (n) => setView((v) => {
    const dt = new Date(v.y, v.m + n, 1);
    return { y: dt.getFullYear(), m: dt.getMonth() };
  });
  const selIso = value || "";
  const todayIso = isoOf(today);
  const navBtn = "flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-2)] hover:text-[var(--color-text)]";
  const titleBtn = "rounded-md px-2 py-1 text-[13.5px] font-semibold tracking-tight text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)]";
  const openYears = () => {
    setDecade(Math.floor(view.y / 12) * 12);
    setMode("years");
  };

  // Header: prev / next move by a month, a year or a decade depending on what is showing.
  let prev = () => step(-1);
  let next = () => step(1);
  let title;
  if (mode === "years") {
    prev = () => setDecade((d) => d - 12);
    next = () => setDecade((d) => d + 12);
    title = <div className="text-[13.5px] font-semibold tracking-tight text-[var(--color-text)]">{decade} – {decade + 11}</div>;
  } else if (mode === "months") {
    prev = () => setView((v) => ({ ...v, y: v.y - 1 }));
    next = () => setView((v) => ({ ...v, y: v.y + 1 }));
    title = <button type="button" onClick={openYears} className={titleBtn} title="Choose a year">{view.y}</button>;
  } else {
    title = (
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setMode("months")} className={titleBtn} title="Choose a month">{MONTHS_CAL[view.m]}</button>
        <button type="button" onClick={openYears} className={titleBtn} title="Choose a year">{view.y}</button>
      </div>
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Choose a date"
      style={{ top: pos.top, left: pos.left, width: PANEL_W }}
      className="fixed z-[1000] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-[0_16px_48px_-12px_rgba(15,23,42,0.28)]"
    >
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={prev} aria-label="Previous" className={navBtn}><ChevronLeft size={16} /></button>
        {title}
        <button type="button" onClick={next} aria-label="Next" className={navBtn}><ChevronRight size={16} /></button>
      </div>

      {mode === "years" && (
        <div className="grid grid-cols-4 gap-2 py-1">
          {Array.from({ length: 12 }, (_, i) => decade + i).map((y) => (
            <button key={y} type="button" onClick={() => { setView((v) => ({ ...v, y })); setMode("months"); }}
              className={`rounded-lg py-2 text-[12.5px] transition-colors ${y === view.y ? "bg-[var(--color-red)] font-semibold text-white" : y === today.getFullYear() ? "font-semibold text-[var(--color-red-hover)] ring-1 ring-inset ring-[var(--color-red)]" : "text-[var(--color-text)] hover:bg-[var(--color-surface-2)]"}`}>
              {y}
            </button>
          ))}
        </div>
      )}

      {mode === "months" && (
        <div className="grid grid-cols-3 gap-2 py-1">
          {MONTHS_CAL.map((name, i) => (
            <button key={name} type="button" onClick={() => { setView((v) => ({ ...v, m: i })); setMode("days"); }}
              className={`rounded-lg py-2 text-[12.5px] transition-colors ${i === view.m ? "bg-[var(--color-red)] font-semibold text-white" : i === today.getMonth() && view.y === today.getFullYear() ? "font-semibold text-[var(--color-red-hover)] ring-1 ring-inset ring-[var(--color-red)]" : "text-[var(--color-text)] hover:bg-[var(--color-surface-2)]"}`}>
              {name.slice(0, 3)}
            </button>
          ))}
        </div>
      )}

      {mode === "days" && (
        <div className="grid grid-cols-7 gap-y-0.5 text-center">
          {WEEKDAYS_CAL.map((w, i) => (
            <div key={w} className={`pb-1.5 text-[10.5px] font-semibold uppercase tracking-wide ${i >= 5 ? "text-[var(--color-text-faint)]" : "text-[var(--color-text-muted)]"}`}>{w}</div>
          ))}
          {days.map((dt) => {
            const iso = isoOf(dt);
            const inMonth = dt.getMonth() === view.m;
            const isSel = iso === selIso;
            const isToday = iso === todayIso;
            const weekend = dt.getDay() === 0 || dt.getDay() === 6;
            const outOfRange = (min && iso < min) || (max && iso > max);
            const tone = outOfRange
              ? "cursor-not-allowed text-[var(--color-text-faint)] opacity-50"
              : isSel
                ? "bg-[var(--color-red)] font-semibold text-white shadow-sm hover:bg-[var(--color-red-hover)]"
                : isToday
                  ? "font-semibold text-[var(--color-red-hover)] ring-1 ring-inset ring-[var(--color-red)] hover:bg-[var(--color-red-wash)]"
                  : !inMonth
                    ? "text-[var(--color-text-faint)] hover:bg-[var(--color-surface-2)]"
                    : weekend
                      ? "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-2)]"
                      : "text-[var(--color-text)] hover:bg-[var(--color-surface-2)]";
            return (
              <div key={iso} className="flex justify-center py-0.5">
                <button type="button" aria-label={iso} aria-pressed={isSel} disabled={outOfRange} onClick={() => onPick(iso)} className={`flex h-9 w-9 items-center justify-center rounded-lg text-[12.5px] transition-colors ${tone}`}>
                  {dt.getDate()}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-2.5 flex items-center justify-between border-t border-[var(--color-border)] pt-2.5">
        <button type="button" onClick={() => onPick(todayIso)} className="rounded-md px-2.5 py-1 text-[12px] font-semibold text-[var(--color-red-hover)] transition-colors hover:bg-[var(--color-red-wash)]">Today</button>
        <button type="button" onClick={() => onPick("")} disabled={!selIso} className="rounded-md px-2.5 py-1 text-[12px] font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-2)] disabled:opacity-40">Clear</button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Date input that is always dd/mm/yyyy. Typing auto-adds the slashes; the calendar button opens an in-app calendar
 * panel. The value passed to onChange is the ISO yyyy-mm-dd string that Frappe expects.
 */
export function DateField({ label, value, onChange, required, min, max }) {
  const [text, setText] = useState(null); // null = not editing, show the saved value
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const shown = text ?? isoToDmy(value);

  function handleType(e) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 8);
    const masked = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)].filter(Boolean).join("/");
    setText(masked);
    if (!masked) onChange("");
    else if (masked.length === 10) onChange(dmyToIso(masked));
  }

  function pick(iso) {
    setText(null);
    onChange(iso);
    setOpen(false);
  }

  return (
    <div ref={wrapRef} className="block">
      {label && <span className="mb-1.5 block text-[12px] text-[var(--color-text-muted)]">{label}</span>}
      <div className="relative">
        <input
          value={shown}
          onChange={handleType}
          onBlur={() => setText(null)}
          required={required && !value}
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/yyyy"
          maxLength={10}
          className="h-[38px] w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-surface-2)] pl-3 pr-10 text-[13px] text-[var(--color-text)] placeholder:text-[var(--color-text-faint)] outline-none transition-colors focus:border-[var(--color-red)]"
        />
        <button
          type="button"
          aria-label="Open calendar"
          aria-expanded={open}
          title="Pick a date"
          onClick={() => setOpen((o) => !o)}
          className={`absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md transition-colors ${open ? "text-[var(--color-red-hover)]" : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"}`}
        >
          <CalendarDays size={16} />
        </button>
      </div>
      {open && <CalendarPanel anchor={wrapRef} value={value} min={min} max={max} onPick={pick} onClose={() => setOpen(false)} />}
    </div>
  );
}
