# HRMS review call, 24 Dec 2026: action list and status

Source: "Call with Madhavi and 2 others" transcript (Shubham Patane's points).

Status key:
- **Done**: built and in the code. "needs Apply Again" means it adds server rules, fields or roles that only exist after Admin › ERPNext Setup › Apply Again.
- **Partly**: part is built; the rest is named in the point.
- **Decision**: built as far as the rules allow; needs an answer (see "Open decisions").
- **Blocked**: needs an outside input (see "Blocked on inputs").
- **Missing**: not built.

Checks: `npm run build` passes. Nothing here has been run in a browser or against the server; server rules are unverified until Apply Again runs.

Principles stated in the call (apply to every item below):
- Roles, not people. Approvals and tasks go to a role (Project Manager, PMO, Accounting, HR, Asset Manager, IT Manager, Line Manager).
- Configuration, not hard-coding. Leave plans, shift plans, holiday plans, grades, dashboard widgets and module settings are set in each module's own settings.
- Use ERPNext's existing modules and APIs; build no new module system.
- Payments happen outside the system. The system tracks the bookkeeping status only.

## 1. Access and landing page
| Point | Status |
|---|---|
| Employee sees only the employee pages | Done. Route guards keep employees out of HR pages (App.jsx, RequirePermission). Checked in code. |
| Punch-in reminder at 11:00; landing widget shows Punch In until punched out | Done (uncommitted). Punch In / Punch Out button in the dashboard header. The reminder existed before. |
| Quick action buttons on the dashboard | Done. Role-based buttons (8e62cf6, pushed) and header quick actions (e924598, committed locally, not pushed). |

## 2. Attendance and shifts
| Point | Status |
|---|---|
| Office hours 11:00 to 15:00 (7 h); late after 12:00 | Decision. Late = company start + grace, so start 11:00 with a 60-minute grace makes 12:00 the cut-off. 11:00 to 15:00 is 4 hours, not 7: confirm the end time. |
| Shift calendar per employee; late judged against the employee's shift | Done. HR › Time & Leave › Shifts (e924598). The late rule already used the Shift Assignment. |
| Shifts differ by country and state (for example a UK shift) | Partly. Works by assignment (each person gets the shift for their location). Not tested with a UK shift. |
| Attendance requests (missed punch out, half-day cancel) | Partly. Missed-punch correction requests exist, and the employee can now withdraw a pending one (uncommitted). Half-day cancel not verified. |
| Auto punch-out | Exists from earlier work. Not re-checked in this pass. |

## 3. Leave and calendar
| Point | Status |
|---|---|
| Leave screen title "Apply Leave"; leave type in the same tab | Done. Title in 2c94b97; the Apply Leave modal checked in code. |
| Leave entitlements (casual, sick, half-day) come from a leave plan, not hard-coded | Done (needs Apply Again). ETHX Leave Plan per employee (Leave › Leave Plans); allocations come from the plan. |
| Leave plans per category and per state holiday plan | Done. Plans are per employee; state holidays come through the Branch or office holiday list. |
| Leave calendar showing leave, birthdays, holidays, events | Done. Checked in code. |
| Team availability based on leave and on punches | Done (uncommitted). The team tab shows working, on leave, and not in yet, from today's punches. |

## 4. Timesheet
| Point | Status |
|---|---|
| Weekly timesheet; project and task from the person's allocations | Done (earlier work). |
| Weekend hours logged; submitted on the next working day; no weekend submission | Done (2c94b97). |
| Approval: first level by Project Manager or line manager, then PMO, then Accounting | Decision. Built: one level (the project's manager approves project hours; the line manager approves hours with no project; HR finalises). PMO and Accounting stages need the roles and rules first. |
| Internal work goes to HR; external work goes to billing | Decision. Routing could follow the project's billing type (Non-Billable = internal). Confirm before building. |

## 5. Expenses and payroll
| Point | Status |
|---|---|
| Claim → manager → HR → Finance → payroll → paid → claim closed | Done (needs Apply Again). HR sign-off, then Finance sign-off, then send to the month's payroll run, then mark paid. The server checks each role and the order. The employee's claim shows Paid. Payroll itself stays outside the system. |
| Finance cycle: monthly run; cut-off date (claims approved by the 25th paid that month) | Done (needs Apply Again). Cut-off day set on the Company (default 25). Decision: confirm the rule (open decision 2). |
| Payslips pulled from the payroll API; dummy PDF until then | Blocked: payroll API token. |

## 6. Benefits and insurance
| Point | Status |
|---|---|
| TPA gives the login; the employee uses the TPA portal directly | Blocked: TPA API documentation and credentials. |
| Employee ID is the match key across bank, finance, HRMS and insurance | Partly. The insurance number and documents sit on the Employee record, keyed by employee ID. The TPA mapping is blocked. |
| Insurance card and policy document shown in the section | Done (needs Apply Again for the fields). HR uploads them on the profile; the employee sees both under Health Insurance. |
| No per-claim tracking in HRMS; only a link to the TPA | Done. Insurance claims are not tracked; the page says they are made with the insurer. Flexible-benefit claims are labelled separately. |

## 7. Documents and policies
| Point | Status |
|---|---|
| HR uploads policies; employees see and download them; preview not required | Done. Policies list and download. |
| Employees upload their own documents | Done. My Documents upload. |
| Smart search on policies and documents by metadata, for HR and employees | Partly. Search by name, type, file name and extension works in the lists and in global search. Metadata and content search need the search service (open decision). |
| Documents stored in a document store with metadata extraction on upload | Blocked: search service choice. File storage exists; extraction does not. |

## 8. Assets
| Point | Status |
|---|---|
| Assets assigned to the employee shown on their page | Done. Assets page shows the person's own assets. |
| Serial number and asset code are mandatory | Done (needs Apply Again). Server rule on new assets. |
| Asset handover and return can be reverted, by Asset Manager or IT Manager only, with a mandatory reason and audit log | Done (needs Apply Again). Revert needs a reason, cancels the movement and writes an audit comment. The Administrator and System Manager can also revert (assumption: confirm). |
| Asset Manager and IT Manager roles | Done (needs Apply Again). Roles created by the assets setup. |

## 9. Help and requests
| Point | Status |
|---|---|
| HR and IT support requests route by department | Partly. Requests now route by category to a role, as an open task for each person in it (needs Apply Again): IT Support to the IT Manager; HR Support, Payroll and Document requests to HR. Routing by department needs a contact per department (decision). |
| Self-service address verification: the employee confirms their address on file | Done (needs Apply Again). |
| Laptop request needs two approvals: project sponsor, then Asset Manager | Decision. No sponsor field exists on projects. Proposal: a sponsor on the project, who approves first, then the Asset Manager. |
| HR templates (salary certificate, experience letter) from master data, emailed as PDF with a status tracker | Missing. Exit letters (relieving, experience) exist in the exit case. A general letter module is not built; decision needed on where the salary figure comes from. |

## 10. Resignation and exit
| Point | Status |
|---|---|
| Resignation captures reporting manager, project and sponsor | Partly. Reporting manager (from the employee record) and project are captured (needs Apply Again). Sponsor: decision (no field yet). |
| Last working day defaults to the notice period; manager may approve or ask for a longer period; HR decides finally | Done (needs Apply Again). Default = notice period, moved to Monday if it falls on a weekend. The reporting manager agrees with the date or asks for a longer one with a note. HR decides and sees the manager's date. |
| Replacement request raised only after an approved resignation | Done (needs Apply Again). Server rule on the requisition; the project comes from the resignation. |
| Exit types: resignation, termination, retirement, contract end | Done. |
| Termination classed as eligible for rehire or blacklisted; rehire flag at re-hire | Done (needs Apply Again). Recorded when the case closes. A blacklisted person can't be added again. |
| Exit steps: asset recovery, project handover confirmed by line manager, notice period, F&F by Accounting, legal formalities; HR coordinates | Done (needs Apply Again). Clearance includes manager handover and legal. The settlement is recorded only by Accounting, checked on the server. Fixed a bug: the exit API didn't define its user and arguments, so the employee's exit decision never loaded. |
| Personal email and address updated in the exit form; work login disabled after exit | Done (needs Apply Again). Contact saved on the Employee record; the work login is switched off before the case closes. |

## 11. Requisition and hiring
| Point | Status |
|---|---|
| Requisition types: new, replacement (shows the person replaced and their project), new project or client | Done (needs Apply Again). The type is stored as a field; a replacement names the employee leaving; the project comes from their resignation. |
| Replacement blocked after offer if the resignation was withdrawn or the role is closed | Done (needs Apply Again). An offer can't be sent, and no employee can be created, when the requisition is closed or the replaced person's resignation was withdrawn or rejected. |
| Internal hiring fills the requisition, closes the opening and records a promotion or transfer | Done. When the candidate already works at ETHX, the hire is recorded on their own record: a promotion if the job title changes, a transfer if the department changes. No second employee is created. |
| External openings published to the ETHX website through its API | Blocked: website access. |
| CV matched to a job opening, with candidate consent recorded | Partly. Consent is recorded. Automatic matching to openings is not built. |

## 12. Employees, grades and hierarchy
| Point | Status |
|---|---|
| Grade chart and promotion rules (up to two grades per promotion) | Done (needs Apply Again for the server rule). A promotion moves up at most two main grades (A0 to D); steps inside a grade (B1.1) don't count; a promotion never moves down. Decision: confirm this counting (open decision 9). |
| Hierarchy by reporting manager; a promotion must not create a reporting loop | Done (needs Apply Again). Rule on Employee: the reporting chain is walked up to 200 levels. |
| Promotion or transfer needs a reason and is recorded in history | Partly. History is recorded (Employee Promotion and Transfer, shown on the profile). A required reason is not verified. |
| Contractors and employees are separate lifecycles, with a type flag | Done. |
| Probation and contract-end lists | Done. |

## 13. Dashboard, settings and navigation
| Point | Status |
|---|---|
| Dashboard widgets configured, not hard-coded | Decision. Widgets are set per role in code. Decision: which widgets each role sees, and whether users choose their own. |
| Each module's settings sit inside that module | Partly. Leave plans, shifts, offices and the expense cut-off are in their pages. Other settings are still in Admin. |
| Context-based search: self-service pages in self-service mode, the workspace in workspace mode | Done (uncommitted). Results rank the area you're in first (HR, employee portal, projects). Access still limits what appears. Not browser-tested. |
| Announcements: company, department or office scope | Done. |
| Locations: company, department, office | Done. Employee company, department and branch. |

## 14. Automated emails
| Point | Status |
|---|---|
| Birthday and reminder emails sent from templates automatically | Done. Daily schedulers: "ETHX - Birthday wishes" and "ETHX - Event reminders". |
| Templates editable by an HR role, not by a developer | Done (needs Apply Again). HR Manager and HR User can edit the birthday and event settings; the AI and email account fields stay with System Manager. |

## Blocked on inputs
- TPA: API documentation and credentials.
- Payroll: API token for payslips.
- ETHX website: access for publishing openings.
- DSQ: definition, metrics and data source for the widget.
- Document search service: which metadata service to connect.

## Open decisions
1. Shift and leave plans: confirm the first scope (one shift and one leave plan per employee category, with state holidays).
2. Expense finance cycle: confirm that a claim approved on or before the cut-off day (default 25) is paid in that month's run.
3. Timesheet approval chain: who holds PMO and Accounting, whether PMO sees internal hours, and whether internal hours stop at HR.
4. Laptop approvals: confirm the project sponsor (no field exists yet) and who approves first.
5. Office hours: confirm the end time (11:00 to 15:00 is 4 hours, not 7).
6. Department routing for HR and IT requests: which HR or IT contact handles each department.
7. HR letters: where the salary figure comes from, and whether a general letter module should be built.
8. Dashboard widgets: which widgets each role sees.
9. Grade counting: confirm the two-grade limit counts main grades (B1 to C1 is two grades; B1.1 to B2 is one).
10. Asset revert: confirm whether the Administrator and System Manager may also revert (they can now).
11. Document search: which metadata and content search service to connect.

## Notes for Apply Again
- Run Admin › ERPNext Setup › Apply Again once. It adds the new fields, roles, permissions and server rules listed as "needs Apply Again" above.
- New server rules: ETHX - Expense run (API), ETHX - Expense approved on, ETHX - Route requests by category, ETHX - Replacement needs an approved resignation, ETHX - Role still open for the offer, ETHX - Role still open for the hire, ETHX - Promotion grade step limit, ETHX - No reporting loops.
- Exit case API fix: ethx_exit_case now defines its user and arguments and has a settle action for Accounting. Before this, the employee's exit decision never loaded.
- Expense sign-offs now go through the ethx_expense_run API, not a DocType event. If an earlier build of this module was installed, remove the server script "ETHX - Expense run sign-offs" by hand.
- Nothing from this pass is committed.
