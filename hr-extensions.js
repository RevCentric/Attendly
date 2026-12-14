/* hr-extensions.js — Drop-in HRIS & Workforce Tracking Upgrade Layer for RevCentric */
(function () {
    const baseFactory = window.attendanceApp;
    if (typeof baseFactory !== 'function') {
        return;
    }

    const logDebug = (...args) => {
        if (window.RCUtils?.logDebug) window.RCUtils.logDebug(...args);
    };

    const genId = () => (window.RCUtils?.generateId ? window.RCUtils.generateId() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 7)));

    const parseTime12or24ToMins = (str) => {
        if (window.RCUtils?.parseTimeToMins) return window.RCUtils.parseTimeToMins(str);
        if (!str) return -1;
        const m = String(str).match(/(\d+):(\d+)(?:\s*(AM|PM))?/i);
        if (!m) return -1;
        let h = parseInt(m[1], 10);
        const mins = parseInt(m[2], 10);
        if (m[3]) {
            const ap = m[3].toUpperCase();
            if (ap === 'PM' && h < 12) h += 12;
            if (ap === 'AM' && h === 12) h = 0;
        }
        return h * 60 + mins;
    };

    const format24To12 = (t) => {
        if (!t) return '';
        if (/AM|PM/i.test(t)) return t;
        const [h, m] = t.split(':');
        const hn = parseInt(h, 10);
        return `${String(hn % 12 || 12).padStart(2, '0')}:${m} ${hn >= 12 ? 'PM' : 'AM'}`;
    };

    const istDateTimeToUTCISO = (dateStr, timeStr) => {
        const mins = parseTime12or24ToMins(timeStr);
        if (!dateStr || mins < 0) return null;
        const [y, mo, d] = dateStr.split('-').map(Number);
        const utcMs = Date.UTC(y, mo - 1, d, Math.floor(mins / 60), mins % 60) - 19800000;
        return new Date(utcMs).toISOString();
    };

    const defaultOnboardingTasks = () => ([
        { id: genId(), phase: 'onboarding', label: '6-Digit Security PIN Registered', done: false },
        { id: genId(), phase: 'onboarding', label: 'Company Policies Acknowledged', done: false },
        { id: genId(), phase: 'onboarding', label: 'Workstation & Access Credentials Issued', done: false },
        { id: genId(), phase: 'onboarding', label: 'Manager Orientation Completed', done: false }
    ]);

    const defaultOffboardingTasks = () => ([
        { id: genId(), phase: 'offboarding', label: 'Exit Interview Conducted', done: false },
        { id: genId(), phase: 'offboarding', label: 'Laptop & Hardware Assets Returned', done: false },
        { id: genId(), phase: 'offboarding', label: 'System & Portal Access Revoked', done: false },
        { id: genId(), phase: 'offboarding', label: 'Final Payroll & Leave Settlement Closed', done: false }
    ]);

    window.attendanceApp = () => {
        const app = baseFactory();

        const orig = {
            syncInitialConfig: app.syncInitialConfig,
            syncUserData: app.syncUserData,
            upsertMemberCloud: app.upsertMemberCloud,
            upsertPunchCloud: app.upsertPunchCloud,
            markAttendance: app.markAttendance,
            commitEditLog: app.commitEditLog,
            adminToggleBreak: app.adminToggleBreak,
            approveLeave: app.approveLeave,
            rejectLeave: app.rejectLeave,
            submitLeave: app.submitLeave,
            resetUserPin: app.resetUserPin,
            handleBreakUnlock: app.handleBreakUnlock,
            checkSecurityFlag: app.checkSecurityFlag,
            addMember: app.addMember,
            savePoliciesNote: app.savePoliciesNote,
            openNewMemberForm: app.openNewMemberForm,
            resetMemberForm: app.resetMemberForm
        };

        const extensions = {
            // ================= NEW REACTIVE STATE =================
            punchCorrections: [],
            showCorrectionModal: false,
            correctionForm: { date: '', inTime: '09:00', outTime: '18:00', reason: '' },

            auditLogs: [],
            auditSearch: '',

            lockedMonths: [],

            compOffRequests: [],
            showCompOffModal: false,
            compOffForm: { date: '', requestKind: 'comp_off', hours: 8, reason: '' },

            trustedOfficeIps: [],
            newOfficeIp: '',

            employeeDocuments: [],
            showDocModal: false,
            docTargetMemberId: '',
            docForm: { title: '', category: 'Offer Letter', fileUrl: '', expiryDate: '' },
            docFileToUpload: null,

            employeeChecklists: {},
            showChecklistModal: false,
            checklistMemberId: '',
            newChecklistTask: { phase: 'onboarding', label: '' },

            kudosFeed: [],
            showKudosModal: false,
            kudosForm: { targetId: '', badge: '🌟 Star Performer', message: '' },

            policyVersion: 'v1',
            policyAcknowledgements: [],

            webhookConfig: {
                url: '',
                enabled: false,
                notifySecurity: true,
                notifyLeaves: true,
                notifyCorrections: true
            },

            // ================= UNIFIED INBOX COUNTER & ALL-AVAILABLE FEED =================
            get totalInboxAlerts() {
                const myPending = (this.myRecentNotifications || []).filter(i => i.status === 'pending').length;
                let count = (this.todayEvents || []).length
                    + (this.expiringDocuments || []).length
                    + myPending
                    + ((this.userSession && !this.isImpersonating && this.policiesNote && !this.hasAcknowledgedPolicy) ? 1 : 0);
                if (this.isAdminAuthenticated || this.isManagerOrLead) {
                    count += (this.pendingLeaveCount || 0)
                        + (this.pendingCorrectionRequests || []).length
                        + (this.pendingCompOffRequests || []).length
                        + (this.offenderAlerts || []).length;
                }
                return count;
            },

            get myRecentNotifications() {
                if (!this.userSession) return [];
                const myId = this.userSession.id;
                const myEmpId = this.userSession.empId;
                const items = [];
                (this.leaveRequests || [])
                    .filter(r => r.empId === myId || r.empId === myEmpId)
                    .forEach(r => items.push({
                        id: 'lv-' + r.id,
                        kind: 'Time-Off',
                        title: (this.statusOptions?.find(s => s.id === r.type)?.label || 'Leave') + ' (' + r.startDate + (r.startDate !== r.endDate ? ' → ' + r.endDate : '') + ')',
                        detail: r.reason || '',
                        status: r.status || 'pending',
                        reviewer: r.reviewedByName || '',
                        ts: r.reviewedAt || r.approvedAt || r.requestedAt || ''
                    }));
                (this.punchCorrections || [])
                    .filter(c => c.memberId === myId || c.empId === myEmpId)
                    .forEach(c => items.push({
                        id: 'pc-' + c.id,
                        kind: 'Punch Fix',
                        title: c.logDate + ' · ' + c.requestedIn + ' → ' + c.requestedOut,
                        detail: c.reason || '',
                        status: c.status || 'pending',
                        reviewer: c.reviewedByName || '',
                        ts: c.reviewedAt || c.requestedAt || ''
                    }));
                (this.compOffRequests || [])
                    .filter(r => r.memberId === myId || r.empId === myEmpId)
                    .forEach(r => items.push({
                        id: 'co-' + r.id,
                        kind: r.requestKind === 'comp_off' ? 'Comp-Off' : 'Overtime',
                        title: r.workDate + ' · ' + r.hours + 'h',
                        detail: r.reason || '',
                        status: r.status || 'pending',
                        reviewer: r.reviewedByName || '',
                        ts: r.reviewedAt || r.requestedAt || ''
                    }));
                return items.sort((a, b) => String(b.ts).localeCompare(String(a.ts))).slice(0, 20);
            },

            get myPunchCorrections() {
                if (!this.userSession) return [];
                return this.punchCorrections.filter(c => c.memberId === this.userSession.id || c.empId === this.userSession.empId);
            },

            get myCompOffRequests() {
                if (!this.userSession) return [];
                return this.compOffRequests.filter(r => r.memberId === this.userSession.id || r.empId === this.userSession.empId);
            },

            // ================= 1. DIRECT MANAGER & ORG CHART =================
            getManagerName(managerId) {
                if (!managerId) return 'Top Level';
                return this.members.find(m => m.id === managerId || m.empId === managerId)?.name || 'Unassigned';
            },

            getDirectReports(memberId) {
                return this.members.filter(m => m.managerId === memberId && (!m.doe || m.doe >= this.initialToday));
            },

            get orgChartRoots() {
                const active = this.filteredMembers.filter(m => !m.doe || m.doe >= this.initialToday);
                const ids = new Set(active.map(m => m.id));
                return active.filter(m => !m.managerId || !ids.has(m.managerId));
            },

            canReviewMemberRequest(targetMember) {
                if (this.isAdminAuthenticated || this.isSuperUser) return true;
                if (!this.isManagerOrLead) return false;
                const actor = this.activeAuthSession;
                if (!actor || !targetMember) return false;
                if (targetMember.managerId) return targetMember.managerId === actor.id;
                return targetMember.dept === actor.dept;
            },

            // ================= 2. TRUSTED OFFICE IP / AUTO-WFH =================
            extractIpOnly(netString) {
                if (!netString) return '';
                return String(netString).split(' | ')[0].replace(/\s*\[🚨.*?\]/, '').trim();
            },

            detectWorkMode(netString) {
                if (!this.trustedOfficeIps || this.trustedOfficeIps.length === 0) return 'Unverified';
                const ip = this.extractIpOnly(netString);
                if (!ip || ip === 'Unknown IP') return 'Unverified';
                const matched = this.trustedOfficeIps.some(prefix => ip === prefix || ip.startsWith(prefix));
                return matched ? 'In-Office' : 'WFH';
            },

            addOfficeIp() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access', 'error');
                const val = (this.newOfficeIp || '').trim();
                if (!val) return;
                if (!this.trustedOfficeIps.includes(val)) {
                    this.trustedOfficeIps = [...this.trustedOfficeIps, val];
                    this.upsertConfigCloud('trusted_office_ips', this.trustedOfficeIps);
                    this.newOfficeIp = '';
                    this.showNote('Trusted Office IP added', 'success');
                }
            },

            removeOfficeIp(ip) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access', 'error');
                this.trustedOfficeIps = this.trustedOfficeIps.filter(x => x !== ip);
                this.upsertConfigCloud('trusted_office_ips', this.trustedOfficeIps);
                this.showNote('Trusted IP removed', 'success');
            },

            // ================= 3. PAYROLL LOCK & PAYABLE DAYS =================
            isDateLocked(dateStr) {
                if (!dateStr || !Array.isArray(this.lockedMonths)) return false;
                return this.lockedMonths.includes(String(dateStr).slice(0, 7));
            },

            async toggleMonthLock(ym) {
                if (!this.hasWriteAccess('summary') && !this.hasWriteAccess('master')) {
                    return this.showNote('Write permission required to lock payroll month', 'error');
                }
                const targetYM = ym || String(this.summaryStartDate || this.initialToday).slice(0, 7);
                const exists = this.lockedMonths.includes(targetYM);
                this.lockedMonths = exists
                    ? this.lockedMonths.filter(m => m !== targetYM)
                    : [...this.lockedMonths, targetYM].sort();
                await this.upsertConfigCloud('locked_months', this.lockedMonths);
                await this.recordAuditLog(
                    exists ? 'PAYROLL_UNLOCK' : 'PAYROLL_LOCK',
                    { id: 'SYSTEM', name: `Month ${targetYM}` },
                    'locked_months',
                    exists ? 'Locked' : 'Open',
                    exists ? 'Open' : 'Locked',
                    targetYM
                );
                this.showNote(`Payroll month ${targetYM} ${exists ? 'unlocked' : 'locked'}`, 'success');
            },

            getRangeCalendarDays() {
                if (!this.summaryStartDate || !this.summaryEndDate) return 30;
                const s = new Date(this.summaryStartDate + 'T00:00:00Z');
                const e = new Date(this.summaryEndDate + 'T00:00:00Z');
                return Math.max(1, Math.round((e - s) / 86400000) + 1);
            },

            getPayableDays(summaryRow) {
                const totalDays = this.getRangeCalendarDays();
                const lop = Number(summaryRow?.lopMTD || 0);
                return Number(Math.max(0, totalDays - lop).toFixed(2));
            },

            get payrollReadiness() {
                const s = this.summaryStartDate, e = this.summaryEndDate;
                let missingOuts = 0;
                Object.keys(this.punchLogs).forEach(dk => {
                    if (dk >= s && dk <= e && dk < this.initialToday) {
                        Object.values(this.punchLogs[dk] || {}).forEach(log => {
                            if (log?.in && !log?.out) missingOuts++;
                        });
                    }
                });
                const pendingLeavesInPeriod = this.leaveRequests.filter(
                    r => r.status === 'pending' && r.startDate <= e && r.endDate >= s
                ).length;
                const pendingCorrInPeriod = this.punchCorrections.filter(
                    c => c.status === 'pending' && c.logDate >= s && c.logDate <= e
                ).length;
                const ym = String(s || this.initialToday).slice(0, 7);
                return {
                    month: ym,
                    isLocked: this.lockedMonths.includes(ym),
                    missingOuts,
                    pendingLeavesInPeriod,
                    pendingCorrInPeriod,
                    isReady: missingOuts === 0 && pendingLeavesInPeriod === 0 && pendingCorrInPeriod === 0
                };
            },

            // ================= 4. IMMUTABLE ADMIN AUDIT TRAIL =================
            async recordAuditLog(action, targetMember, fieldChanged, oldVal, newVal, logDate = '') {
                const actor = this.getLeaveReviewerInfo();
                const entry = {
                    id: genId(),
                    actor_id: actor.empId || this.activeAuthSession?.id || 'ADMIN',
                    actor_name: actor.name,
                    actor_role: actor.role,
                    target_member_id: targetMember?.id || '',
                    target_name: targetMember?.name || '',
                    action,
                    field_changed: fieldChanged || '',
                    old_value: String(oldVal ?? ''),
                    new_value: String(newVal ?? ''),
                    log_date: logDate || this.currentDate || this.initialToday,
                    created_at: new Date().toISOString()
                };
                this.auditLogs = [entry, ...this.auditLogs].slice(0, 300);
                try {
                    const { error } = await this.supabase.from('audit_logs').insert(entry);
                    if (error) throw error;
                } catch (e) {
                    logDebug('audit_logs insert failed:', e?.message);
                }
            },

            get filteredAuditLogs() {
                const q = (this.auditSearch || '').trim().toLowerCase();
                if (!q) return this.auditLogs;
                return this.auditLogs.filter(a =>
                    [a.actor_name, a.target_name, a.action, a.field_changed, a.old_value, a.new_value, a.log_date]
                        .some(v => String(v || '').toLowerCase().includes(q))
                );
            },

            // ================= 5. VISUAL DAILY TIMELINE BAR =================
            getTimelineSegments(row) {
                const log = row?.log;
                if (!log || !log.in) return [];
                const startMin = parseTime12or24ToMins(log.in);
                const endStr = log.out || (row.isActiveDuty ? this.getCurrentTimeIST() : null);
                if (startMin < 0 || !endStr) return [];
                let endMin = parseTime12or24ToMins(endStr);
                if (endMin < startMin) endMin += 1440;
                const span = Math.max(1, endMin - startMin);

                const segs = [{ left: 0, width: 100, color: '#0f4c81', title: `Shift: ${log.in} → ${log.out || 'Active'}` }];

                (log.breaks || []).forEach(b => {
                    let bs = parseTime12or24ToMins(b.start);
                    let be = parseTime12or24ToMins(b.end || endStr);
                    if (bs < 0) return;
                    if (bs < startMin) bs += 1440;
                    if (be < bs) be += 1440;
                    const left = Math.max(0, Math.min(100, ((bs - startMin) / span) * 100));
                    const width = Math.max(2, Math.min(100 - left, ((be - bs) / span) * 100));
                    const color = b.type === 'Penalty' ? '#e11d48' : (b.type === 'Split Shift' ? '#94a3b8' : '#f26522');
                    segs.push({ left, width, color, title: `${b.type || 'Break'}: ${b.start} → ${b.end || 'Live'}` });
                });

                (log.captchas || []).filter(c => c.status !== 'Passed').forEach(c => {
                    let cm = parseTime12or24ToMins(c.time);
                    if (cm < 0) return;
                    if (cm < startMin) cm += 1440;
                    const left = Math.max(0, Math.min(98, ((cm - startMin) / span) * 100));
                    segs.push({ left, width: 2.5, color: '#be123c', title: `Captcha ${c.status} @ ${c.time}` });
                });

                return segs;
            },

            // ================= 6. LEAVE CONFLICT / OVERLAP WARNINGS =================
            getLeaveOverlaps(req) {
                if (!req) return [];
                const reqMember = this.resolveMember(req.empId);
                const dept = reqMember?.dept;
                return this.leaveRequests.filter(other => {
                    if (other.id === req.id || other.status !== 'approved') return false;
                    if (other.empId === req.empId) return false;
                    const om = this.resolveMember(other.empId);
                    if (dept && om?.dept && om.dept !== dept) return false;
                    return other.startDate <= req.endDate && other.endDate >= req.startDate;
                }).map(o => o.name || this.resolveMember(o.empId)?.name || o.empId);
            },

            // ================= 7. PUNCH CORRECTION / REGULARIZATION =================
            openCorrectionModal(dateStr) {
                if (this.isImpersonating) return this.showNote('Exit Staff View to submit requests', 'error');
                const d = dateStr || this.selectedCalDate || this.initialToday;
                if (this.isDateLocked(d)) return this.showNote(`Month ${d.slice(0, 7)} is locked for payroll`, 'error');
                const existing = this.punchLogs[d]?.[this.userSession?.id];
                this.correctionForm = {
                    date: d,
                    inTime: this.getTimeInputVal(existing?.in) || '09:00',
                    outTime: this.getTimeInputVal(existing?.out) || '18:00',
                    reason: ''
                };
                this.showCorrectionModal = true;
            },

            async submitPunchCorrection() {
                if (!this.userSession || this.isImpersonating) return;
                const { date, inTime, outTime, reason } = this.correctionForm;
                if (!date || !inTime || !outTime || !reason.trim()) {
                    return this.showNote('All punch correction fields are required', 'error');
                }
                if (this.isDateLocked(date)) return this.showNote('Cannot request correction for a locked payroll month', 'error');

                const rec = {
                    id: genId(),
                    memberId: this.userSession.id,
                    empId: this.userSession.empId,
                    memberName: this.userSession.name,
                    dept: this.userSession.dept || 'General',
                    logDate: date,
                    requestedIn: format24To12(inTime),
                    requestedOut: format24To12(outTime),
                    reason: reason.trim(),
                    status: 'pending',
                    requestedAt: new Date().toISOString()
                };
                this.punchCorrections = [rec, ...this.punchCorrections];
                this.showCorrectionModal = false;
                try {
                    const { error } = await this.supabase.from('punch_corrections').insert({
                        id: rec.id, member_id: rec.memberId, emp_id: rec.empId,
                        member_name: rec.memberName, dept: rec.dept, log_date: rec.logDate,
                        requested_in: rec.requestedIn, requested_out: rec.requestedOut,
                        reason: rec.reason, status: 'pending', requested_at: rec.requestedAt
                    });
                    if (error) throw error;
                } catch (e) {
                    logDebug('punch_corrections insert failed:', e?.message);
                    this.syncError = true;
                    return this.showNote(`Failed to submit punch correction: ${e?.message || 'Sync error'}`, 'error');
                }

                if (this.webhookConfig?.enabled && this.webhookConfig?.notifyCorrections) {
                    this.sendWebhookAlert('Punch Correction Request', `${rec.memberName} requested ${rec.requestedIn}–${rec.requestedOut} for ${rec.logDate}. Reason: ${rec.reason}`);
                }
                this.showNote('Punch correction submitted for manager review', 'success');
            },

            get pendingCorrectionRequests() {
                return this.punchCorrections.filter(c => {
                    if (c.status !== 'pending') return false;
                    return this.canReviewMemberRequest(this.resolveMember(c.memberId));
                });
            },

            async approvePunchCorrection(id) {
                if (!this.hasWriteAccess('record')) return this.showNote('Write permission required', 'error');
                const c = this.punchCorrections.find(x => x.id === id);
                if (!c) return;
                if (this.isDateLocked(c.logDate)) return this.showNote('Payroll month is locked', 'error');

                const reviewer = this.getLeaveReviewerInfo();
                const oldLog = this.punchLogs[c.logDate]?.[c.memberId] || {};
                const oldStr = `${oldLog.in || '--'} / ${oldLog.out || '--'}`;

                if (!this.punchLogs[c.logDate]) this.punchLogs[c.logDate] = {};
                this.punchLogs[c.logDate][c.memberId] = {
                    ...oldLog,
                    in: c.requestedIn,
                    out: c.requestedOut,
                    breaks: oldLog.breaks || [],
                    captchas: oldLog.captchas || []
                };
                this.punchLogs = { ...this.punchLogs };
                await this.upsertPunchCloud(c.logDate, c.memberId);

                const curStatus = this.attendanceData[c.logDate]?.[c.memberId];
                if (!curStatus || curStatus === 'lop') {
                    await this.markAttendance(c.memberId, 'p', c.logDate);
                }

                c.status = 'approved';
                c.reviewedAt = new Date().toISOString();
                c.reviewedByName = reviewer.name;
                this.punchCorrections = [...this.punchCorrections];

                try {
                    const { error } = await this.supabase.from('punch_corrections').update({
                        status: 'approved', reviewed_at: c.reviewedAt,
                        reviewed_by_name: reviewer.name, reviewed_by_role: reviewer.role
                    }).eq('id', c.id);
                    if (error) throw error;
                } catch (e) {
                    logDebug('approvePunchCorrection sync error:', e);
                    this.syncError = true;
                    this.showNote('Approved locally, but cloud sync failed', 'error');
                }

                await this.recordAuditLog('CORRECTION_APPROVED', { id: c.memberId, name: c.memberName }, 'punch_logs', oldStr, `${c.requestedIn} / ${c.requestedOut}`, c.logDate);
                this.showNote(`Approved punch correction for ${c.memberName}`, 'success');
            },

            async rejectPunchCorrection(id) {
                if (!this.hasWriteAccess('record')) return this.showNote('Write permission required', 'error');
                const c = this.punchCorrections.find(x => x.id === id);
                if (!c) return;
                const reviewer = this.getLeaveReviewerInfo();
                c.status = 'rejected';
                c.reviewedAt = new Date().toISOString();
                c.reviewedByName = reviewer.name;
                this.punchCorrections = [...this.punchCorrections];
                try {
                    const { error } = await this.supabase.from('punch_corrections').update({
                        status: 'rejected', reviewed_at: c.reviewedAt,
                        reviewed_by_name: reviewer.name, reviewed_by_role: reviewer.role
                    }).eq('id', c.id);
                    if (error) throw error;
                } catch (e) {
                    logDebug('rejectPunchCorrection sync error:', e);
                    this.syncError = true;
                    this.showNote('Declined locally, but cloud sync failed', 'error');
                }
                await this.recordAuditLog('CORRECTION_REJECTED', { id: c.memberId, name: c.memberName }, 'punch_corrections', 'pending', 'rejected', c.logDate);
                this.showNote(`Declined punch correction for ${c.memberName}`, 'error');
            },

            // ================= 8. COMP-OFF & OVERTIME REQUESTS =================
            get isHolidayOrWeekOffToday() {
                if (!this.userSession) return false;
                const dStr = this.getActiveShiftDate();
                const [y, m, d] = dStr.split('-').map(Number);
                const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
                const isWeekOff = (this.weekOffDays || [0, 6]).includes(dow);
                const isHoliday = (this.holidayList || []).some(h => h.date === dStr && (h.dept === 'All' || h.dept === this.userSession.dept));
                return isWeekOff || isHoliday;
            },

            openCompOffModal(kind = 'comp_off') {
                if (this.isImpersonating) return this.showNote('Read-only preview mode', 'error');
                this.compOffForm = { date: this.getActiveShiftDate(), requestKind: kind, hours: kind === 'comp_off' ? 8 : 2, reason: '' };
                this.showCompOffModal = true;
            },

            async submitCompOffRequest() {
                if (!this.userSession || this.isImpersonating) return;
                const f = this.compOffForm;
                if (!f.date || !f.reason.trim()) return this.showNote('Date and reason are required', 'error');
                const rec = {
                    id: genId(),
                    memberId: this.userSession.id,
                    empId: this.userSession.empId,
                    memberName: this.userSession.name,
                    dept: this.userSession.dept || 'General',
                    workDate: f.date,
                    requestKind: f.requestKind,
                    hours: Number(f.hours || 0),
                    reason: f.reason.trim(),
                    status: 'pending',
                    requestedAt: new Date().toISOString()
                };
                this.compOffRequests = [rec, ...this.compOffRequests];
                this.showCompOffModal = false;
                try {
                    const { error } = await this.supabase.from('comp_off_requests').insert({
                        id: rec.id, member_id: rec.memberId, emp_id: rec.empId,
                        member_name: rec.memberName, dept: rec.dept, work_date: rec.workDate,
                        request_kind: rec.requestKind, hours: rec.hours, reason: rec.reason,
                        status: 'pending', requested_at: rec.requestedAt
                    });
                    if (error) throw error;
                } catch (e) {
                    logDebug('submitCompOffRequest sync error:', e);
                    this.syncError = true;
                    return this.showNote(`Failed to submit claim: ${e?.message || 'Sync error'}`, 'error');
                }
                this.showNote(`${rec.requestKind === 'comp_off' ? 'Comp-Off' : 'Overtime'} claim submitted`, 'success');
            },

            get pendingCompOffRequests() {
                return this.compOffRequests.filter(r => r.status === 'pending' && this.canReviewMemberRequest(this.resolveMember(r.memberId)));
            },

            async approveCompOffRequest(id) {
                if (!this.hasWriteAccess('record')) return this.showNote('Write permission required', 'error');
                const r = this.compOffRequests.find(x => x.id === id);
                if (!r) return;
                const reviewer = this.getLeaveReviewerInfo();
                r.status = 'approved';
                r.reviewedByName = reviewer.name;
                r.reviewedAt = new Date().toISOString();
                this.compOffRequests = [...this.compOffRequests];
                if (r.requestKind === 'comp_off') {
                    await this.markAttendance(r.memberId, 'co', r.workDate);
                }
                try {
                    const { error } = await this.supabase.from('comp_off_requests').update({
                        status: 'approved', reviewed_by_name: reviewer.name, reviewed_at: r.reviewedAt
                    }).eq('id', r.id);
                    if (error) throw error;
                } catch (e) {
                    logDebug('approveCompOffRequest sync error:', e);
                    this.syncError = true;
                    this.showNote('Approved locally, but cloud sync failed', 'error');
                }
                await this.recordAuditLog('COMPOFF_APPROVED', { id: r.memberId, name: r.memberName }, r.requestKind, 'pending', `approved (${r.hours}h)`, r.workDate);
                this.showNote(`Approved ${r.requestKind === 'comp_off' ? 'Comp-Off' : 'Overtime'} for ${r.memberName}`, 'success');
            },

            async rejectCompOffRequest(id) {
                if (!this.hasWriteAccess('record')) return this.showNote('Write permission required', 'error');
                const r = this.compOffRequests.find(x => x.id === id);
                if (!r) return;
                const reviewer = this.getLeaveReviewerInfo();
                r.status = 'rejected';
                r.reviewedByName = reviewer.name;
                r.reviewedAt = new Date().toISOString();
                this.compOffRequests = [...this.compOffRequests];
                try {
                    const { error } = await this.supabase.from('comp_off_requests').update({
                        status: 'rejected', reviewed_by_name: reviewer.name, reviewed_at: r.reviewedAt
                    }).eq('id', r.id);
                    if (error) throw error;
                } catch (e) {
                    logDebug('rejectCompOffRequest sync error:', e);
                    this.syncError = true;
                    this.showNote('Declined locally, but cloud sync failed', 'error');
                }
                this.showNote(`Declined request for ${r.memberName}`, 'error');
            },

            // ================= 9. DOCUMENT VAULT & EXPIRY ALERTS =================
            openDocModal(memberId) {
                this.docTargetMemberId = memberId || this.userSession?.id || '';
                this.docForm = { title: '', category: 'Offer Letter', fileUrl: '', expiryDate: '' };
                this.docFileToUpload = null;
                this.showDocModal = true;
            },

            async saveEmployeeDocument() {
                if (!this.hasWriteAccess('members') && this.docTargetMemberId !== this.userSession?.id) {
                    return this.showNote('Write permission required', 'error');
                }
                const target = this.resolveMember(this.docTargetMemberId);
                if (!target || !this.docForm.title.trim()) return this.showNote('Document title is required', 'error');

                let finalUrl = (this.docForm.fileUrl || '').trim();
                if (this.docFileToUpload) {
                    try {
                        const path = `${target.id}/${Date.now()}_${this.docFileToUpload.name.replace(/\s+/g, '_')}`;
                        const { error: upErr } = await this.supabase.storage.from('employee-docs').upload(path, this.docFileToUpload);
                        if (upErr) throw upErr;
                        const { data: pub } = this.supabase.storage.from('employee-docs').getPublicUrl(path);
                        finalUrl = pub?.publicUrl || finalUrl;
                    } catch (e) {
                        return this.showNote('Storage upload failed (check employee-docs bucket) or paste a URL instead', 'error');
                    }
                }
                if (!finalUrl) return this.showNote('Provide a file upload or document link', 'error');

                const doc = {
                    id: genId(),
                    memberId: target.id,
                    memberName: target.name,
                    title: this.docForm.title.trim(),
                    category: this.docForm.category || 'General',
                    fileUrl: finalUrl,
                    expiryDate: this.docForm.expiryDate || '',
                    uploadedBy: this.getLeaveReviewerInfo().name,
                    createdAt: new Date().toISOString()
                };
                this.employeeDocuments = [doc, ...this.employeeDocuments];
                this.docForm = { title: '', category: 'Offer Letter', fileUrl: '', expiryDate: '' };
                this.docFileToUpload = null;
                try {
                    const { error } = await this.supabase.from('employee_documents').insert({
                        id: doc.id, member_id: doc.memberId, member_name: doc.memberName,
                        title: doc.title, category: doc.category, file_url: doc.fileUrl,
                        expiry_date: doc.expiryDate || null, uploaded_by: doc.uploadedBy, created_at: doc.createdAt
                    });
                    if (error) throw error;
                } catch (e) {
                    logDebug('saveEmployeeDocument sync error:', e);
                    this.syncError = true;
                    return this.showNote(`Failed to save document metadata: ${e?.message || 'Sync error'}`, 'error');
                }
                this.showNote('Document saved to vault', 'success');
            },

            async deleteEmployeeDocument(docId) {
                if (!this.hasWriteAccess('members')) return this.showNote('Write permission required', 'error');
                this.employeeDocuments = this.employeeDocuments.filter(d => d.id !== docId);
                try {
                    const { error } = await this.supabase.from('employee_documents').delete().eq('id', docId);
                    if (error) throw error;
                } catch (e) {
                    logDebug('deleteEmployeeDocument sync error:', e);
                    this.syncError = true;
                    this.showNote('Document delete failed to sync', 'error');
                }
                this.showNote('Document removed', 'success');
            },

            getDocumentsForMember(memberId) {
                return this.employeeDocuments.filter(d => d.memberId === memberId);
            },

            get expiringDocuments() {
                const today = new Date(this.initialToday + 'T00:00:00Z');
                const cutoff = new Date(today.getTime() + 30 * 86400000);
                return this.employeeDocuments.filter(d => {
                    if (!d.expiryDate) return false;
                    if (!this.isManagerOrLead && this.userSession && d.memberId !== this.userSession.id) return false;
                    const exp = new Date(d.expiryDate + 'T00:00:00Z');
                    return exp <= cutoff;
                }).map(d => {
                    const daysLeft = Math.ceil((new Date(d.expiryDate + 'T00:00:00Z') - today) / 86400000);
                    return { ...d, daysLeft };
                }).sort((a, b) => a.daysLeft - b.daysLeft);
            },

            // ================= 10. ONBOARDING & OFFBOARDING CHECKLISTS =================
            ensureMemberChecklist(member) {
                if (!member?.id) return [];
                let list = this.employeeChecklists[member.id];
                if (!Array.isArray(list) || list.length === 0) {
                    list = defaultOnboardingTasks();
                    if (member.pin) list[0].done = true;
                }
                if (member.doe && !list.some(t => t.phase === 'offboarding')) {
                    list = [...list, ...defaultOffboardingTasks()];
                }
                this.employeeChecklists = { ...this.employeeChecklists, [member.id]: list };
                return list;
            },

            openChecklistModal(memberId) {
                const m = this.resolveMember(memberId);
                if (!m) return;
                this.checklistMemberId = m.id;
                this.ensureMemberChecklist(m);
                this.newChecklistTask = { phase: m.doe ? 'offboarding' : 'onboarding', label: '' };
                this.showChecklistModal = true;
            },

            async saveChecklistCloud(memberId) {
                const tasks = this.employeeChecklists[memberId] || [];
                try {
                    await this.supabase.from('employee_checklists').upsert({
                        member_id: memberId, tasks, updated_at: new Date().toISOString()
                    });
                } catch (e) {
                    this.upsertConfigCloud('employee_checklists', this.employeeChecklists);
                }
            },

            async toggleChecklistItem(memberId, taskId) {
                if (!this.hasWriteAccess('members')) return this.showNote('Write permission required', 'error');
                const tasks = (this.employeeChecklists[memberId] || []).map(t =>
                    t.id === taskId ? { ...t, done: !t.done } : t
                );
                this.employeeChecklists = { ...this.employeeChecklists, [memberId]: tasks };
                await this.saveChecklistCloud(memberId);
            },

            async addChecklistTask(memberId) {
                if (!this.hasWriteAccess('members')) return this.showNote('Write permission required', 'error');
                const label = (this.newChecklistTask.label || '').trim();
                if (!label) return;
                const tasks = [...(this.employeeChecklists[memberId] || []), {
                    id: genId(), phase: this.newChecklistTask.phase || 'onboarding', label, done: false
                }];
                this.employeeChecklists = { ...this.employeeChecklists, [memberId]: tasks };
                this.newChecklistTask.label = '';
                await this.saveChecklistCloud(memberId);
            },

            async deleteChecklistTask(memberId, taskId) {
                if (!this.hasWriteAccess('members')) return this.showNote('Write permission required', 'error');
                const tasks = (this.employeeChecklists[memberId] || []).filter(t => t.id !== taskId);
                this.employeeChecklists = { ...this.employeeChecklists, [memberId]: tasks };
                await this.saveChecklistCloud(memberId);
            },

            getChecklistProgress(memberId) {
                const tasks = this.employeeChecklists[memberId] || [];
                if (!tasks.length) return { done: 0, total: 0, pct: 0 };
                const done = tasks.filter(t => t.done).length;
                return { done, total: tasks.length, pct: Math.round((done / tasks.length) * 100) };
            },

            // ================= 11. PERSISTENT KUDOS (MANAGER/LEAD ONLY) & POLICY SIGN-OFF =================
            async sendKudos() {
                if (!this.userSession || this.isImpersonating) return;
                if (!this.isManagerOrLead && !this.isAdminAuthenticated) {
                    return this.showNote('Only managers or leads can award kudos badges', 'error');
                }
                const target = this.resolveMember(this.kudosForm.targetId);
                const msg = (this.kudosForm.message || '').trim();
                if (!target || !msg) return this.showNote('Select a teammate and write a note', 'error');

                const rec = {
                    id: genId(),
                    fromMemberId: this.userSession.id,
                    fromName: this.userSession.name,
                    toMemberId: target.id,
                    toName: target.name,
                    badge: this.kudosForm.badge || '🌟 Star Performer',
                    message: msg,
                    createdAt: new Date().toISOString()
                };
                this.kudosFeed = [rec, ...this.kudosFeed].slice(0, 50);
                this.showKudosModal = false;
                this.kudosForm = { targetId: '', badge: '🌟 Star Performer', message: '' };
                try {
                    const { error } = await this.supabase.from('kudos_feed').insert({
                        id: rec.id, from_member_id: rec.fromMemberId, from_name: rec.fromName,
                        to_member_id: rec.toMemberId, to_name: rec.toName, badge: rec.badge,
                        message: rec.message, created_at: rec.createdAt
                    });
                    if (error) throw error;
                } catch (e) {
                    logDebug('sendKudos sync error:', e);
                    this.syncError = true;
                    this.showNote('Kudos posted locally, but cloud sync failed', 'error');
                }
                this.showNote(`Kudos sent to ${target.firstName}!`, 'success');
            },

            get hasAcknowledgedPolicy() {
                if (!this.userSession || !this.policiesNote) return true;
                return this.policyAcknowledgements.some(
                    a => a.memberId === this.userSession.id && a.policyVersion === this.policyVersion
                );
            },

            async acknowledgePolicy() {
                if (!this.userSession || this.isImpersonating) return;
                if (this.hasAcknowledgedPolicy) return;
                const rec = {
                    id: `${this.userSession.id}_${this.policyVersion}`,
                    memberId: this.userSession.id,
                    memberName: this.userSession.name,
                    policyVersion: this.policyVersion,
                    acknowledgedAt: new Date().toISOString()
                };
                this.policyAcknowledgements = [rec, ...this.policyAcknowledgements];
                try {
                    const { error } = await this.supabase.from('policy_acknowledgements').upsert({
                        id: rec.id, member_id: rec.memberId, member_name: rec.memberName,
                        policy_version: rec.policyVersion, acknowledged_at: rec.acknowledgedAt
                    });
                    if (error) throw error;
                } catch (e) {
                    logDebug('acknowledgePolicy sync error:', e);
                    this.syncError = true;
                    this.showNote('Policy sign-off failed to sync', 'error');
                }
                this.showNote('Policy acknowledged — thank you!', 'success');
            },

            get policyComplianceStats() {
                const active = this.members.filter(m => !m.doe || m.doe >= this.initialToday);
                const ackIds = new Set(this.policyAcknowledgements.filter(a => a.policyVersion === this.policyVersion).map(a => a.memberId));
                const done = active.filter(m => ackIds.has(m.id)).length;
                return { done, total: active.length, pct: active.length ? Math.round((done / active.length) * 100) : 100 };
            },

            // ================= 12. SLACK / TEAMS WEBHOOK ALERTS =================
            saveWebhookConfig() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access', 'error');
                this.upsertConfigCloud('webhook_config', this.webhookConfig);
                this.showNote('Webhook settings saved', 'success');
            },

            async sendWebhookAlert(title, message, severity = 'info') {
                if (!this.webhookConfig?.enabled || !this.webhookConfig?.url) return false;
                try {
                    const { error } = await this.supabase.functions.invoke('send-webhook-alert', {
                        body: { webhookUrl: this.webhookConfig.url, title, message, severity }
                    });
                    if (error) throw error;
                    return true;
                } catch (e) {
                    logDebug('Webhook Edge Function unavailable:', e?.message);
                    return false;
                }
            },

            async postDailyWhosOutWebhook() {
                if (!this.webhookConfig?.url) return this.showNote('Configure a Slack/Teams webhook URL first', 'error');
                const today = this.getActiveShiftDate();
                const absents = this.filteredMembers.filter(m => ['a', 'lop'].includes(this.attendanceData[today]?.[m.id])).map(m => m.name);
                const onBreak = this.activeTeamOnBreak.map(m => m.name);
                const msg = `Date: ${today}\n• Absent / LOP (${absents.length}): ${absents.join(', ') || 'None'}\n• Currently On Break (${onBreak.length}): ${onBreak.join(', ') || 'None'}\n• Pending Time-Off Approvals: ${this.pendingLeaveCount}`;
                const ok = await this.sendWebhookAlert("Daily Who's Out Summary", msg, 'info');
                this.showNote(ok ? 'Summary posted to Slack/Teams' : 'Deploy send-webhook-alert Edge Function first', ok ? 'success' : 'error');
            },

            // ================= EXTENDED DATA SYNC =================
            async syncExtendedHRData() {
                const safeFetch = async (table, orderCol = null) => {
                    try {
                        let q = this.supabase.from(table).select('*');
                        if (orderCol) q = q.order(orderCol, { ascending: false }).limit(200);
                        const { data, error } = await q;
                        return error ? [] : (data || []);
                    } catch { return []; }
                };

                const [corrs, audits, comps, docs, checks, kudos, acks] = await Promise.all([
                    safeFetch('punch_corrections', 'requested_at'),
                    safeFetch('audit_logs', 'created_at'),
                    safeFetch('comp_off_requests', 'requested_at'),
                    safeFetch('employee_documents', 'created_at'),
                    safeFetch('employee_checklists'),
                    safeFetch('kudos_feed', 'created_at'),
                    safeFetch('policy_acknowledgements', 'acknowledged_at')
                ]);

                this.punchCorrections = corrs.map(c => ({
                    id: c.id, memberId: c.member_id, empId: c.emp_id, memberName: c.member_name,
                    dept: c.dept, logDate: c.log_date, requestedIn: c.requested_in, requestedOut: c.requested_out,
                    reason: c.reason, status: c.status, requestedAt: c.requested_at,
                    reviewedAt: c.reviewed_at, reviewedByName: c.reviewed_by_name
                }));

                this.auditLogs = audits;

                this.compOffRequests = comps.map(r => ({
                    id: r.id, memberId: r.member_id, empId: r.emp_id, memberName: r.member_name,
                    dept: r.dept, workDate: r.work_date, requestKind: r.request_kind, hours: r.hours,
                    reason: r.reason, status: r.status, requestedAt: r.requested_at,
                    reviewedAt: r.reviewed_at, reviewedByName: r.reviewed_by_name
                }));

                this.employeeDocuments = docs.map(d => ({
                    id: d.id, memberId: d.member_id, memberName: d.member_name, title: d.title,
                    category: d.category, fileUrl: d.file_url, expiryDate: d.expiry_date || '',
                    uploadedBy: d.uploaded_by, createdAt: d.created_at
                }));

                if (checks.length) {
                    const map = { ...this.employeeChecklists };
                    checks.forEach(row => { map[row.member_id] = row.tasks || []; });
                    this.employeeChecklists = map;
                }

                this.kudosFeed = kudos.map(k => ({
                    id: k.id, fromMemberId: k.from_member_id, fromName: k.from_name,
                    toMemberId: k.to_member_id, toName: k.to_name, badge: k.badge,
                    message: k.message, createdAt: k.created_at
                }));

                this.policyAcknowledgements = acks.map(a => ({
                    id: a.id, memberId: a.member_id, memberName: a.member_name,
                    policyVersion: a.policy_version, acknowledgedAt: a.acknowledged_at
                }));
            }
        };

        Object.defineProperties(app, Object.getOwnPropertyDescriptors(extensions));

        app.syncInitialConfig = async function () {
            await orig.syncInitialConfig.call(this);
            try {
                const [{ data: cData, error: cErr }, { data: mData, error: mErr }] = await Promise.all([
                    this.supabase
                        .from('system_config')
                        .select('key, value')
                        .in('key', ['locked_months', 'trusted_office_ips', 'webhook_config', 'policy_version', 'employee_checklists']),
                    this.supabase.from('members').select('id, manager_id')
                ]);
                if (cErr) throw cErr;
                if (mErr) throw mErr;
                if (cData) {
                    cData.forEach(row => {
                        if (row.key === 'locked_months' && Array.isArray(row.value)) this.lockedMonths = row.value;
                        if (row.key === 'trusted_office_ips' && Array.isArray(row.value)) this.trustedOfficeIps = row.value;
                        if (row.key === 'webhook_config' && row.value) this.webhookConfig = { ...this.webhookConfig, ...row.value };
                        if (row.key === 'policy_version' && row.value) this.policyVersion = String(row.value);
                        if (row.key === 'employee_checklists' && row.value && Object.keys(this.employeeChecklists).length === 0) {
                            this.employeeChecklists = row.value;
                        }
                    });
                }
                if (mData) {
                    const mgrMap = new Map(mData.map(x => [x.id, x.manager_id || '']));
                    this.members = this.members.map(m => ({ ...m, managerId: mgrMap.get(m.id) || '' }));
                }
            } catch (e) {
                logDebug('Extended config pull error:', e);
                this.syncError = true;
            }
        };

        app.syncUserData = async function (silent = false) {
            await orig.syncUserData.call(this, silent);
            await this.syncExtendedHRData();
            Object.keys(this.punchLogs).forEach(dk => {
                Object.keys(this.punchLogs[dk] || {}).forEach(uid => {
                    const log = this.punchLogs[dk][uid];
                    if (log && log.in_ip && !log.work_mode) {
                        log.work_mode = this.detectWorkMode(log.in_ip);
                    }
                });
            });
        };

        app.upsertMemberCloud = async function (m) {
            await orig.upsertMemberCloud.call(this, m);
            if (m.managerId !== undefined) {
                try {
                    const { error } = await this.supabase.from('members').update({ manager_id: m.managerId || null }).eq('id', m.id);
                    if (error) throw error;
                } catch (e) {
                    logDebug('Manager ID update failed:', e);
                    this.syncError = true;
                }
            }
        };

        app.upsertPunchCloud = async function (date, mId) {
            const log = this.punchLogs[date]?.[mId];
            if (log && log.in_ip) log.work_mode = this.detectWorkMode(log.in_ip);
            await orig.upsertPunchCloud.call(this, date, mId);
            if (log) {
                try {
                    const { error } = await this.supabase.from('punch_logs').update({
                        in_at: istDateTimeToUTCISO(date, log.in),
                        out_at: istDateTimeToUTCISO(date, log.out),
                        work_mode: log.work_mode || null
                    }).match({ date, member_id: mId });
                    if (error) throw error;
                } catch (e) {
                    logDebug('Punch metadata sync failed:', e);
                    this.syncError = true;
                }
            }
        };

        app.markAttendance = function (id, s, dateKey = this.currentDate) {
            if (this.isDateLocked(dateKey)) return this.showNote(`Month ${String(dateKey).slice(0, 7)} is locked for payroll`, 'error');
            const prev = this.attendanceData[dateKey]?.[id] || '';
            orig.markAttendance.call(this, id, s, dateKey);
            if (prev !== s) {
                this.recordAuditLog('ATTENDANCE_EDIT', this.resolveMember(id), 'status', prev || 'none', s || 'cleared', dateKey);
            }
        };

        app.commitEditLog = async function () {
            const id = this.editingLogId;
            const targetDate = this.editingLogDate || this.currentDate;
            if (this.isDateLocked(targetDate)) {
                this.editingLogId = null; this.editingLogDate = null; this.editingLogKey = null;
                return this.showNote(`Month ${String(targetDate).slice(0, 7)} is locked for payroll`, 'error');
            }
            const oldLog = this.punchLogs[targetDate]?.[id] || {};
            const oldSummary = `${oldLog.in || '--'} / ${oldLog.out || '--'}`;
            await orig.commitEditLog.call(this);
            const newLog = this.punchLogs[targetDate]?.[id] || {};
            const newSummary = `${newLog.in || '--'} / ${newLog.out || '--'}`;
            if (oldSummary !== newSummary) {
                this.recordAuditLog('PUNCH_OVERRIDE', this.resolveMember(id), 'punch_time', oldSummary, newSummary, targetDate);
            }
        };

        app.adminToggleBreak = async function (mId, dateKey = this.currentDate) {
            if (this.isDateLocked(dateKey)) return this.showNote('Payroll month is locked', 'error');
            return orig.adminToggleBreak.call(this, mId, dateKey);
        };

        app.approveLeave = function (reqId) {
            const req = this.leaveRequests.find(r => r.id === reqId);
            if (req && this.isDateLocked(req.startDate)) return this.showNote('Cannot approve leave in a locked payroll month', 'error');
            orig.approveLeave.call(this, reqId);
            if (req) this.recordAuditLog('LEAVE_APPROVED', this.resolveMember(req.empId), 'leave_request', 'pending', `${req.type} (${req.startDate}..${req.endDate})`, req.startDate);
        };

        app.rejectLeave = function (reqId) {
            const req = this.leaveRequests.find(r => r.id === reqId);
            orig.rejectLeave.call(this, reqId);
            if (req) this.recordAuditLog('LEAVE_REJECTED', this.resolveMember(req.empId), 'leave_request', 'pending', 'rejected', req.startDate);
        };

        app.submitLeave = function () {
            const beforeLen = this.leaveRequests.length;
            orig.submitLeave.call(this);
            if (this.leaveRequests.length > beforeLen && this.webhookConfig?.enabled && this.webhookConfig?.notifyLeaves) {
                const req = this.leaveRequests[0];
                this.sendWebhookAlert('New Time-Off Request', `${req.name} requested ${req.type.toUpperCase()} (${req.startDate} to ${req.endDate}). Reason: ${req.reason}`);
            }
        };

        app.resetUserPin = async function (id) {
            const m = this.resolveMember(id);
            await orig.resetUserPin.call(this, id);
            if (m) this.recordAuditLog('PIN_RESET', m, 'pin', 'set', 'reset');
        };

        app.handleBreakUnlock = async function () {
            if (this.isImpersonating) return;
            try {
                const { data, error } = await this.supabase.rpc('verify_member_pin', {
                    p_member_id: this.userSession.id,
                    p_pin: this.breakPinInput
                });
                if (!error && typeof data === 'boolean') {
                    if (data) {
                        this.endBreak();
                        this.breakPinInput = '';
                        try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { logDebug('Fullscreen exit skipped:', e); }
                    } else {
                        this.pinErrorShake = true;
                        setTimeout(() => this.pinErrorShake = false, 500);
                        this.showNote('Invalid PIN.', 'error');
                        this.breakPinInput = '';
                    }
                    return;
                }
            } catch (e) { logDebug('verify_member_pin RPC fallback:', e); }
            return orig.handleBreakUnlock.call(this);
        };

        app.checkSecurityFlag = async function (netString, memberName) {
            await orig.checkSecurityFlag.call(this, netString, memberName);
            if (this.webhookConfig?.enabled && this.webhookConfig?.notifySecurity) {
                if (netString && (netString.includes('OS: Android') || netString.includes('[🚨 Outside US:'))) {
                    this.sendWebhookAlert('Security Flag Triggered', `${memberName} clocked activity from flagged device/location: ${netString}`, 'error');
                }
            }
        };

        app.addMember = function () {
            const targetEmpId = this.newMember?.empId;
            orig.addMember.call(this);
            if (targetEmpId) {
                const saved = this.members.find(m => m.empId === targetEmpId);
                if (saved) {
                    this.ensureMemberChecklist(saved);
                    this.saveChecklistCloud(saved.id);
                }
            }
        };

        app.savePoliciesNote = function () {
            orig.savePoliciesNote.call(this);
            this.policyVersion = 'v_' + Date.now();
            this.upsertConfigCloud('policy_version', this.policyVersion);
            this.recordAuditLog('POLICY_UPDATED', { id: 'ALL', name: 'Company Policies' }, 'policies_note', '', this.policyVersion);
        };

        app.openNewMemberForm = function () {
            orig.openNewMemberForm.call(this);
            this.newMember.managerId = '';
        };

        app.resetMemberForm = function () {
            orig.resetMemberForm.call(this);
            this.newMember.managerId = '';
        };

        Object.defineProperty(app, 'pendingLeaveRequests', {
            configurable: true,
            get() {
                return this.leaveRequests.filter(r => {
                    if (r.status !== 'pending') return false;
                    return this.canReviewMemberRequest(this.resolveMember(r.empId));
                });
            }
        });

        return app;
    };
})();
