RevCentric Workday 6.1.3  |  Low-Data UI Refresh

Release and deployment
This is a UI update to the Low-Data build. No SQL migration is needed.
Use the deployment instructions below on a staging copy first. No new
polling, database tables or server permissions are required.

Sign-in compatibility
This package retains the original employee ID lookup and PIN flow. It
does not include the separate Sign-In-and-Access update. If your database
already blocks anonymous lookups, this build may fail at sign-in. Keep
those restrictions in place. Do not deploy this over a secured sign-in
build or open employee records to guests to make the lookup work.
The previous access checks showed some employee and payroll rows were
visible without sign-in. Confirm the current access rules before rollout.

Roster and organization chart
* The badge on the initials shows a green check for active staff and a
  red minus for exited staff. The separate Status and Flags columns are
  removed. Enabled settings are green. Use the person-plus icon to add
  an employee. Existing access controls still apply.
* The chart follows saved manager assignments across all visible levels.
  The primary manager determines the main branch. Other managers show
  a link to that employee. Use the employee editor to set the primary
  manager. Clear filters if a manager is outside the current view.
* The chart marks reporting problems without rewriting any records.
  Review missing, ambiguous or circular assignments in the editor.

My Day and breaks
* The heading date and Today's actions strip are gone. All city clocks
  use the same label color. The shift card shows punch times, active
  time, breaks and elapsed time together.
* The lock screen separates the current break from the day's break
  allowance and shows time remaining or over the limit. Existing PIN,
  device and split-shift rules still apply.

Original Low-Data release notes
--------------------------------

RevCentric Workday 6.1.3  |  Lower data usage and permission-based downloads

Deployment
Keep a backup of your current files. Test this release on a staging site first.
Publish index.html, app.js, styles.css, manifest.json, both root PNGs and the
assets folder together. Keep this guide and the database folder off the web
server. The three application files stay bundled by type. The original CDN
libraries and Supabase connection are still required.

What to check before publishing
1. Run database/03-check-download-access.sql in the Supabase SQL editor.
   This standalone, read-only check lists security settings for 30 tables.
   Check RLS, the policies themselves, and grants. No SQL runs on deployment.
2. In Supabase Publications, check supabase_realtime for leave_requests.
   Include expense_claims and shift_swaps when those features are installed.
   Check system_config for live theme and access updates. Keep existing
   attendance publications. Only enable event feeds after reviewing access.
   Confirm that each test role can SELECT just the appropriate records with
   its own authenticated session. Server policies can silently hide events.
3. In Person Security, verify a saved role_access entry for every staff role,
   including ordinary employees. Missing or invalid rules block optional HR
   reads for non-master accounts. An empty array is valid for a mapped role
   with the default personal features. Set features to Off to remove access.
4. Test the ID lookup, PIN sign-in, department approvals and an employee
   with disabled HR features on staging. Sign out and back in after roster
   changes to refresh the list of employee IDs for live subscriptions.
   If needed, restore the previous bundle as a unit.

Reduced downloads
The app removes the recurring one-minute approval check and five-minute
celebration check. At 60 visible tabs, 3 approvers, 8 hours and 22 workdays
that removes up to 158,400 scheduled checks per month. Event delivery,
sign-in, reconnects, navigation, and intentional refreshes still use data.
Check the actual difference under Organization > Usage in Supabase.

Real-time requests
The inbox applies permitted new and changed rows from Supabase. A new
eligible request raises a dismissible alert. Joining or reconnecting, opening
the inbox and explicit retry reconcile pending items. If an event feed is
unavailable, use the bell to check manually. No timed polling is required.
A disconnected or unpublished feed can delay an alert. Verify live receipt
from a second signed-in browser before rolling out.

Celebrations
The schedule loads on page startup, when entering the signed-in workspace
and when the India calendar day changes. Signed-in sessions can use schedule
updates from system_config. The editor still supports manual refresh. Public
sign-in pages can be reloaded for same-day edits. The app reuses the active
image while it is displayed. A reload may download the image again. Prefer
small WebP or JPEG images to reduce traffic.

Person Security and scope
* The sign-in page looks up a single employee ID. The authenticated workspace
  loads the shared directory and applicable fields. Core attendance uses
  employee or team scope. Approved dates and leave type are needed to avoid
  incorrect absence charges even with the Leave screen off.
* HR features follow section and individual reads. Ordinary users request
  their own records. Authorized team reads use department membership, with
  All Departments applying to permitted team functions. The master account
  retains its existing full access. Company feeds and surveys remain shared.
* Leave, expense and shift approvals are separate permissions. Payroll has
  separate access to calculation inputs. Opening payroll loads additional
  compensation and approved expense data for authorized payroll users.
* The browser clears old HR and production caches and keeps the current
  records in memory. Confirm any pending edits before replacing the app.
  Checklists now use employee_checklists. If a legacy deployment only stored
  checklists in system_config, review and migrate those records before use.
* Application query limits reduce transfers. Supabase RLS, table grants
  and column protections must independently enforce data access. Review
  the anonymous member lookup, settings, directory and payroll fields
  in particular. Keep role and manager mappings administrator-controlled.
  The SQL check shows policy presence only. It cannot validate policy logic.
  No new grants, policies or publications are applied by the app.

Official references
https://supabase.com/docs/guides/realtime/postgres-changes
https://supabase.com/docs/guides/database/postgres/row-level-security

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

Successful approval and attendance sync are separate operations. Review
sync warnings before retrying a decision. Payroll locks still apply.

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

5. For an existing Workday audit table with permission error 42501, the
   previously supplied RevCentric-Audit-Check.sql and RevCentric-Audit-42501.sql
   are included in database for reference. The latter modifies database
   permissions. Review it separately if the audit problem remains. Do not
   run the missing-table script on an existing table.

Tests
Local Chromium tests used synthetic users and simulated Supabase responses.
A 60-person test showed all 58 eligible requests for one Lead, excluding
the Lead and one person in a different department. Separate tests covered
revoked access, PIN entry, session restore, permissions and filters. The new
SQL check was tested locally on PostgreSQL with and without a publication.
No live database was used or changed.
