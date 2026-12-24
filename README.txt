RevCentric Solutions
Employee workspace · Version 6.1.1

Refresh fix

Extract this complete ZIP into a new folder. Open index.html from the
extracted folder to check the version. Close the previous version first.
On a web server, deploy all files together, then reload with Ctrl + F5.
Use your existing HTTPS host for staff access. The application uses online
services for sign-in, data and some scripts. The font and all page styles
are included in this release.

Open the cloud icon → Refresh now. Confirm that Last complete refresh
advances and that the panel shows Up to date. If a read fails, the panel
identifies the affected section and shows a code when available. Use
Retry refresh. For continuing errors, share only the section and code.
Keep credentials, employee details and request headers private.

• No SQL is needed for the reported refresh error. Signing in and refreshing
  no longer request punch_corrections. No database tables were added,
  dropped or modified. The application still reads approved historic hours
  for authorized payroll users so that the existing calculation is retained.
  A failed payroll history read requires a successful retry before review.
• If a read is interrupted, affected attendance, punch and break fields
  retain their previous values in the same session. A successful empty
  result still clears the relevant entries. A read may retry once for a
  temporary connection or service error. These retries only apply to reads.
• The clock uses the Date header from successful application requests
  when the browser exposes it. The separate request to the REST API root
  has been removed. Without a usable header, the local clock continues with
  any previously established offset. The server punch procedure is unchanged.
• The included application was checked using simulated services. No live
  accounts, payroll records or database permissions were changed.

The celebration controls from version 6.1 are included below.

Schedule a celebration

1. Open Settings → Celebrations. To manage access, open Settings → Person
   security → Roles & Module Permissions → Settings → Celebration themes.
   An editor needs write access to Settings and Celebration themes.
2. Enter a title and a start date. Leave the end date blank for one day.
   For an anniversary, choose Repeat every year. Dates are inclusive, using
   India time. A 29 February start recurs only in leap years. An annual
   range ending on 29 February ends on 28 February in other years.
3. Choose Sign-in, Workspace or Both. Upload a JPG, PNG, WebP or animated
   GIF of up to 5 MB, 32 megapixels and 12,000 pixels per side. Use only
   public-safe titles and artwork. Keep employee information out of images.
   Small files load faster. Choose Fill and crop or Show full image.
4. Check the preview and click Schedule theme. The list below shows live,
   upcoming, paused and ended themes. You can edit, pause, resume or delete.
   The app prevents overlapping themes on the same screen. Different themes
   may run on the two screens at the same time.

The theme starts on the selected date. When it ends, the usual sign-in
picture and workspace colours return automatically. The sign-in illustration
rotates daily. In the workspace, an overlay keeps text readable and the
celebration title appears on My day and on the company calendar. A theme
never marks a day as a holiday or changes an attendance or payroll rule.
Visitors can pause animation at sign-in. Employees can pause it in the name
menu. Reduced motion preferences are respected.

Other open tabs check for changes every five minutes while visible, when
they return to the foreground, when connectivity returns and when the
date changes. Reload the page for an immediate check. If no matching
artwork can load, the default background remains available.

Optional offline theme preview from version 6.1

If you have the separate preview, open RevCentric-Preview-v6.1.html in a browser. Use the sample anniversary
or upload your own image. Select Schedule theme, then View sign-in or View
My day. Select ‹ Themes at the top to return. Move Test date to the next day
to see the default background return. The preview uses fictional records
and keeps theme changes only in this tab until you reload or close it.

Installation

Keep a backup of the current release. Extract the complete ZIP to a staging
copy of the existing web host. Serve index.html and keep app.js, workspace.js,
celebrations.js, styles.css, the logos and the assets folder together. Update
the files as one release and clear cached files. Existing service and CDN
settings remain in place.

Database checks for version 6.1

• No schema migration or scheduled database job is included. The app uses
  the existing system_config table with a unique key and a JSON value.
  The small celebration_schedule_v1 record holds the schedule. Each uploaded
  image is stored as a separate celebration_art_<id> JSON record. The app
  fetches the relevant picture when needed. Deleting or replacing a picture
  also requests removal of its old record. Check any cleanup warning.
• Check the server permissions before enabling uploads. Restrict creating,
  updating and deleting the new keys to authorized editors. The app reads
  back saved data and checks the schedule revision before editing. The
  database must enforce access independently of the web interface. Verify
  that your service accepts the encoded file size, roughly 6.7 MB for a
  5 MB image. Smaller hosting limits may require a smaller picture.
• Pre-login display requires unauthenticated read access to the schedule
  and the relevant artwork. Never grant public access to the entire settings
  table. Treat titles, dates and images in this schedule as public, including
  future and workspace-only entries. Selecting a screen controls display.
• Verify in staging with a small image and a private browser window before
  signing in. Confirm that a restricted account cannot write, sign-in still
  works, and pausing the theme restores the usual picture. The release was
  tested using simulated services. Live access policies were not verified.

Daily use

• Use the button beside the RevCentric logo to collapse the navigation.
  Hover over or focus the RC mark to expand it again. The browser remembers
  the desktop choice. On phones, use the bottom navigation and More.
• My day starts with the date and any actions that need attention. The
  name menu shows an icon for morning, noon, afternoon or evening in India.
  Open the menu for Request leave, Punch out, My profile, payslips and
  other personal services. Exit portal remains separate.
• Punch out shows the shift, times, breaks, production and any potential
  pay impact. The existing desktop rule, production requirement, server
  timestamp and attendance calculation still apply. Cancel leaves the shift
  open. The production progress bar uses the existing weighted quota.
• My attendance contains Overview, Break log and Leave & shifts. The request
  form shows an estimated balance and warns about overlaps with pending or
  approved leave. It prevents an identical request in the loaded or queued
  data. A failed shift swap keeps its details for retry in the open session.
• Company calendar shows Month agenda beside Holidays. Choose a holiday to
  jump to its month. Team kudos sits on My day. Sign-in art rotates through
  five scenes using the Indian calendar date.
• The cloud icon shows the last successful refresh, pending writes and
  retry links. Unconfirmed payroll and shift swap actions require review
  in their original screens. A saved profile stays read-only after a failed
  refresh. Use Refresh on My profile to try again.

Team attendance and reports

The availability strip counts working, on break, approved leave and absent
records. Completed shifts and days off need not appear in those counts.
A range counts employee days. Filters stay on one line. Open Tools for
saved filters, sorting and bulk changes. On small screens, export is also
inside Tools. Selection clears when the filter changes. Only visible,
unlocked records are eligible when you confirm a bulk change.

Attendance and Reports each have one saved filter set per account on this
browser. Save filters stores the search and filter values, including any
entered names, plus sorting. Dates and row selections are excluded. Restore
reapplies that set and Clear removes it. Avoid saving searches on shared
devices. Payroll builds its own eligible roster for the selected period.

Daily punch exemption

In Employee directory, use the clock icon next to Split shift. Confirm the
employee and date. Use the Punch exempt filter to find those employees.
The exemption starts on the current IST date. Turn the switch off to
require punches again from that date. Prior exempt periods are retained.

An exempt shift without a punch gets no automatic punch-in, present mark
or automatic missing-in loss of pay. Existing punches and open shifts
remain in effect. The active shift date determines the rule for overnight
work. Leave, production, split shifts and salary rules remain independent.
For shifts started before the exemption, close the existing shift normally.
Use the separate production setting if the employee also has no quota.

Person security

Open Settings → Person security → Roles & Module Permissions. Select a role
and expand each section to see its features. The master account can edit
all roles. Other administrators require Settings write and Person security
write and cannot edit their own role's permissions. Role creation, renaming
and rank changes retain their existing controls.

Read enables visibility. Write includes Read. Turning off Read also turns
off Write. A section limits all its features. Restoring the section restores
the previous feature choices. A dash is a view-only feature. Choose Save
permissions to commit a role's settings. Reload discards unsaved choices.
All departments grants the existing superuser scope. Keep this limited to
trusted administrators. Team, HR and approval eligibility checks still apply.
Keep production entry enabled for staff required to log work before punch-out.

Payroll

Use Payroll → Run payroll. Choose the period and employee for a single
review, or choose Review team. For earlier periods the app refreshes the
attendance window. Inspect the list for missing salary, incomplete earlier
working days and pending leave. It excludes active overnight shifts from
missing punch warnings. A flag prompts review and does not itself change
the amount. Compare salary, deductions and net pay against the previous
calendar month. The comparison needs one published slip in the same
currency. Different period lengths can affect the comparison.

Choose Publish after checking the figures and any existing slips that will
be replaced. The app rechecks the roster, period, permissions, month lock and
reviewed data before saving. Only confirmed saves update the local register
and publication history. For a partial batch, retry the unconfirmed rows
before leaving the review. After closing the page or losing a connection,
verify the register before starting another run.

Data and rollout

• The application continues to use the existing system_config key/value
  table. Punch rules use punch_exempt_periods with employee id, inclusive
  start date and exclusive end date. An empty end means still active.
  Existing role_access keys are retained. Version 6 adds feature limits
  using v6:<feature>:off and v6:<feature>:read. Older clients ignore these
  limits and the exemption. Upgrade all clients together.
• Feature controls apply to navigation, forms and actions in this web
  client. They do not implement database access policies. Check the existing
  Supabase row-level access rules and any server jobs separately. Restrict
  changes to role_access and punch_exempt_periods to authorized writers.
  Check that authenticated clients can read the configuration they need.
  Verify external attendance jobs respect the exemption before rollout.
• Test one staff account, one manager and one administrator in staging.
  Save a permission, reopen a fresh session and verify the role, including
  a denied action. Check a newly exempt and a required employee. Compare
  one pay period with an approved prior result before publishing. Use
  Refresh or sign in again on an existing session after rule changes.
• The ZIP contains the application and local assets. It does not include
  sample employee records, a database migration or a production deployment.
  Browser tests used simulated data and services. No live payroll, staff
  records, notices or permissions were changed.

The supplied branding is retained. The assets folder contains the Manrope
and Lucide licenses.
