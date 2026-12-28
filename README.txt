RevCentric Workday 6.1.3  |  Filters, leave approvals and audit history

Deployment
Keep a backup of your current files. Test this release on a staging site first.
Publish index.html, app.js, styles.css, manifest.json, both root PNGs and the
assets folder together. Keep this guide and the database folder off the web
server. The three application files stay bundled by type. The original CDN
libraries and Supabase connection are still required.

Filters
Select several checkboxes in a list, then choose Done. Changes take effect
immediately. Use Clear to remove a restriction. Search narrows the options,
and Select matches adds the matching choices. Within a filter, any selected
value can match. Across filters, all restrictions must match. For example,
select two departments and then pick employees in those departments.
Attendance statuses and exceptions share one list. Click a selected chip
again to remove it. Reports and attendance can save the selection per device.
Date ranges, reporting periods, sort choices and single-value forms retain
their original behavior. A full DB Snapshot remains a full export.

Lead inbox
In Settings > Person Security, confirm Approvals and Leave decisions for LEAD.
Read shows eligible requests. Write also enables the decision buttons.
Leave All departments unchecked for a departmental Lead. The Lead can review
eligible colleagues in that department even when they report to another
manager. Role ranking applies. The app excludes the reviewer's own leave,
unresolved employee references and staff with higher rank. Verify the
department and role rank on employee records if an expected item is missing.
Expense and shift permissions are separate. Preview mode cannot decide leave.

An alert opens the inbox when selected. The bell also opens it. New pending
requests are checked on live updates, when the inbox opens, on returning
to the tab and once a minute while the app is visible. Successful approval
and attendance sync are separate operations. Review sync warnings before
retrying a decision. Payroll locks still apply.

Audit history
Settings > Audit Log loads the 200 most recent visible events. Search or
filter by actor and action. The tab count reflects loaded records. Use
Refresh to reload. If an audit save is unconfirmed, retry it in the same
session before closing or signing out. Failed attempts are held in memory.
The audit trail covers instrumented app actions, including leave decisions,
attendance edits, permissions, personnel changes, production reviews,
holiday changes and configuration saves. It does not reconstruct missing
past events or capture edits made directly in the database.

Supabase checks for your administrator
1. Use an approved test account to save a change. Refresh Audit Log, then
   sign back in to confirm persistence. Test one department request and a
   control request from another department. Check both the decision and
   attendance results.
2. If needed, run database/01-check.sql in the project's SQL editor. It is
   read-only. Check the table, column types, grants, row policies and
   Realtime status. A successful empty read can mean no visible rows.
   The app cannot distinguish a row policy hiding records from an empty table.
3. If public.audit_logs already exists, keep it. Have the database owner
   review mismatched columns, grants and policies against the app. Check
   actor_id and target_member_id for text identifiers. Error 42501 indicates
   permission denial. Missing table errors include PGRST205 and 42P01.
   Do not disable row security. Verify the Lead's permitted reads and
   updates for leave_requests and the corresponding attendance writes.
4. Only if audit_logs is missing, review database/02-create-missing-audit-table.sql
   with your database owner in staging. It uses the matching Workday schema,
   confirmed master account, members.auth_id and system_config.role_access.
   It creates a new table, actor trigger and policies in a single transaction.
   It stops on a name conflict. It does not modify existing policies or
   employee records. Confirm the account mapping, role assignments and
   permissions on the source tables before use. It is never run by the app.

Verification used synthetic employees and simulated Supabase responses in
Chromium at 1440 x 900 and 390 x 844. Database scripts were tested against
a local PostgreSQL test database with simulated Auth. No live records were used.
