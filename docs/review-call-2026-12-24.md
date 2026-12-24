# HRMS review call, 24 Dec 2026: action list

Source: "Call with Madhavi and 2 others" transcript (Shubham Patane's points). Status is what I could confirm in the code or from earlier work in this session. "Not checked" means I haven't looked at it yet.

Principles stated in the call (apply to every item below):
- Roles, not people. Approvals and tasks go to a role (Project Manager, PMO, Accounting, HR, Asset Manager, IT Manager, Line Manager).
- Configuration, not hard-coding. Leave plans, shift plans, holiday plans, grades, dashboard widgets and module settings are set in each module's own settings.
- Use ERPNext's existing modules and APIs; build no new module system.
- Payments happen outside the system. The system tracks the bookkeeping status only.

## 1. Access and landing page
| Point | Status |
|---|---|
| Employee sees only the employee pages | Not checked |
| Punch-in reminder at 11:00 by notification, and the landing widget shows Punch In until punched out | Done (uncommitted): Punch In / Punch Out button in the dashboard header, gone after punch out. Reminder existed already |
| Quick action buttons on the dashboard | Partly done. Placement fixed, not committed |

## 2. Attendance and shifts
| Point | Status |
|---|---|
| Office hours 11:00 to 15:00 (7 h); late after 12:00 | Not checked (company grace setting exists) |
| Shift calendar per employee; late judged against the employee's shift, not a fixed time | Partly done: late and reminders already use the employee's Shift Assignment. HR can now create shifts and assign them from a date (HR › Time & Leave › Shifts, uncommitted) |
| Shifts differ by country and state (for example UK shift) | Works by assignment (each person gets the shift for their location). Not verified with a UK shift yet |
| Attendance requests (missed punch out, half-day cancel) | Not checked |
| Auto punch-out | Exists (per earlier work) |

## 3. Leave and calendar
| Point | Status |
|---|---|
| Leave screen title "Apply Leave"; leave type in the same tab | Title done (uncommitted: `2c94b97`). Same-tab layout not checked |
| Leave entitlements (casual 8, sick, half-day) come from a leave plan, not hard-coded | Not checked |
| Leave plans per category (blue collar six-day, white collar) and per state holiday plan | Missing |
| Leave calendar showing leave, birthdays, holidays, events | Not checked |
| Team availability based on leave and on punches | Not checked |

## 4. Timesheet
| Point | Status |
|---|---|
| Weekly timesheet; project and task from the person's allocations | Done (earlier work) |
| Weekend hours logged; submitted on the next working day; no weekend submission | Done (uncommitted: `2c94b97`) |
| Approval: first level by Project Manager or immediate manager, then PMO, then Accounting | Not checked (current flow approves through the project's approver) |
| Internal work goes to HR; external work goes to billing | Not checked |

## 5. Expenses and payroll
| Point | Status |
|---|---|
| Employee claim → manager → HR → Finance approval → payroll → payment done → claim closed | Not checked (approvals exist; finance and payroll stages do not) |
| Finance cycle: monthly run, cut-off date (claims approved by the 25th paid that month) | Missing |
| Payslips pulled from the payroll API (token from the client); dummy PDF until then | Missing (blocked on the payroll API token) |

## 6. Benefits and insurance
| Point | Status |
|---|---|
| TPA gives the login; the employee uses the TPA portal directly | Missing (blocked on TPA API docs and credentials) |
| Employee ID is the match key across bank, finance, HRMS and insurance; the insurance record is mapped by employee ID | Not checked |
| Insurance card and policy PDF shown in the section | Missing |
| No per-claim tracking in HRMS; only a link to the TPA | Not checked |

## 7. Documents and policies
| Point | Status |
|---|---|
| HR uploads policies; employees see and download them; preview not required | Not checked |
| Employees upload their own documents | Not checked |
| Smart search on policies and documents by metadata, for both HR and employees | Missing (search service not yet connected) |
| Documents stored in a document store with metadata extraction on upload | Missing (SeaweedFS storage exists; metadata search does not) |

## 8. Assets
| Point | Status |
|---|---|
| Assets assigned to the employee shown on their page | Not checked |
| Serial number and asset code are mandatory | Not checked |
| Asset handover and return can be reverted, by Asset Manager or IT Manager only, with a mandatory reason and audit log | Missing (decided earlier) |
| Asset Manager and IT Manager roles | Missing |

## 9. Help and requests
| Point | Status |
|---|---|
| HR and IT support requests route by department | Not checked |
| Self-service address verification: the employee confirms their address on file | Not checked |
| Laptop request needs two approvals: project sponsor (budget), then Asset Manager | Missing |
| HR templates (salary certificate, experience letter) are filled from employee master data and emailed as PDF with a status tracker | Missing |

## 10. Resignation and exit
| Point | Status |
|---|---|
| Resignation captures reporting manager, project and sponsor | Not checked (resignation exists) |
| Last working day defaults to the notice period in master data; manager may approve or ask for a longer period; HR decides finally | Not checked |
| Replacement request raised only after an approved resignation | Not checked |
| Exit types: resignation, termination, retirement, contract end | Not checked |
| Termination classed as eligible for rehire or blacklisted; rehire flag at re-hire | Missing |
| Exit steps: asset recovery, project handover confirmed by line manager, notice period, F&F by Accounting, legal formalities; HR coordinates | Not checked |
| Personal email and address updated in the exit form; work login disabled after exit | Not checked |

## 11. Requisition and hiring
| Point | Status |
|---|---|
| Requisition types: new, replacement (shows the person replaced and their project), new project or client | Not checked |
| Replacement blocked after offer if the resignation was withdrawn or the role is closed | Not checked |
| Internal hiring fills the requisition, closes the opening and records a promotion or transfer | Missing (decided earlier) |
| External openings published to the ETHX website through its API | Missing (blocked on website access) |
| CV matched to a job opening, with candidate consent recorded | Not checked |

## 12. Employees, grades and hierarchy
| Point | Status |
|---|---|
| Grade chart and promotion rules set by HR policy (up to two grades per promotion) | Not checked (grade chart exists) |
| Hierarchy by reporting manager; a promotion must not create a reporting loop | Not checked |
| Promotion or transfer needs a reason and is recorded in history | Not checked |
| Contractors and employees are separate lifecycles, with a type flag | Not checked |
| Probation and contract-end lists | Not checked |

## 13. Dashboard, settings and navigation
| Point | Status |
|---|---|
| Dashboard widgets configured, not hard-coded | Missing |
| Each module's settings sit inside that module | Not checked |
| Context-based search: in self-service mode it searches self-service pages; in workspace mode it searches the workspace | Not checked |
| Announcements: company, department or office scope | Not checked |
| Locations: company, department, office (one company, one department, one office) | Not checked |

## 14. Automated emails
| Point | Status |
|---|---|
| Birthday and reminder emails sent from templates automatically | Not checked |
| Templates editable by an HR role, not by a developer | Not checked |

## Blocked on inputs
- TPA: API documentation and credentials.
- Payroll: API token for payslips.
- ETHX website: access for publishing openings.
- DSQ: definition, metrics and data source for the widget.
- Document search service: which metadata service to connect.

## Open decisions for Shubham
1. Shift and leave plans: confirm the first scope (one shift and one leave plan per employee category, with state holidays).
2. Expense finance cycle: confirm the cut-off date rule (approved by the 25th).
3. Approval chain for timesheets: confirm when a manager and when a PM approves.
4. Asset revert and laptop approvals: confirm who approves at each step.
