// Which approval steps are on for the company the person works in (lib/modules.js STEPS). Everyone else gets their
// company's list with their session (AuthContext); the super admin follows the client chosen in the sidebar.
import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { frappe } from "./api/frappeClient";
import { useClientScope } from "./clientScope";
import { MODULE_SETTINGS, stepsOff, SUPER_ADMIN } from "./modules";

const cache = new Map();

/** Step ids switched off for the current company. */
export function useStepsOff() {
  const { user } = useAuth();
  const client = useClientScope();
  const admin = user?.email === SUPER_ADMIN;
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!admin || !client || cache.has(client)) return undefined;
    let live = true;
    frappe.getList(MODULE_SETTINGS, { filters: [["name", "=", client]], fields: ["disabled_modules"], limit: 1 })
      .then((rows) => stepsOff(rows[0]?.disabled_modules))
      .catch(() => [])
      .then((off) => { cache.set(client, off); if (live) rerender((n) => n + 1); });
    return () => { live = false; };
  }, [admin, client]);
  if (!admin) return stepsOff(user?.disabledModules);
  return (client && cache.get(client)) || [];
}

/** True when the approval step is on for the current company. */
export const useStep = (id) => !useStepsOff().includes(id);

/** Forget the super admin's saved lists after Modules & People changes one. */
export const clearStepsCache = () => cache.clear();
