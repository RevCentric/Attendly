/* hr-suite-v2.js — Complete Missing HRIS Modules Layer for RevCentric */
(function () {
    const prevFactory = window.attendanceApp;
    if (typeof prevFactory !== 'function') {
        return;
    }

    const logDebug = (...args) => {
        if (window.RCUtils?.logDebug) window.RCUtils.logDebug(...args);
    };

    const toPaise = (rupees) => Math.round(Number(rupees || 0) * 100);
    const fromPaise = (paise) => Math.round(Number(paise || 0) / 100);

    const uid = () => (window.RCUtils?.generateId ? window.RCUtils.generateId() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 7)));
    const currentQuarter = () => {
        const d = new Date();
        return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
    };

    const shiftIsoDate = (dateStr, deltaDays) => {
        if (!dateStr) return '';
        const [y, m, d] = String(dateStr).split('-').map(Number);
        if (!y || !m || !d) return '';
        const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
        return dt.toISOString().slice(0, 10);
    };

    const readLocal = (key, fallback) => {
        try {
            const raw = localStorage.getItem('rc_hrv2_' + key);
            return raw ? JSON.parse(raw) : fallback;
        } catch {
            return fallback;
        }
    };
    const writeLocal = (key, val) => {
        try {
            localStorage.setItem('rc_hrv2_' + key, JSON.stringify(val));
        } catch (e) {
            logDebug('Local storage write skipped:', key, e);
        }
    };

    window.attendanceApp = () => {
        const app = prevFactory();

        // Add "HR Hub" tab right after Portal (controlled via roleAccess in Master Config)
        if (!app.menuItems.some(m => m.id === 'hrsuite')) {
            app.menuItems.splice(1, 0, {
                id: 'hrsuite',
                label: 'HR Hub',
                admin: false,
                color: 'text-[#f26522] hover:text-[#d95318]',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>'
            });
        }

        const prev = {
            syncUserData: app.syncUserData,
            totalInboxAlertsDesc: Object.getOwnPropertyDescriptor(app, 'totalInboxAlerts')
        };

        const suite = {
            hrTab: 'payslips',

            // Configurable Statutory & Company Salary Rules (India FY 2025-26 / 2026-27 defaults)
            statutoryConfig: {
                basicRatio: 0.50,
                hraRatio: 0.20,
                standardDeductionAnnual: 75000,
                rebateCapAnnual: 1200000,
                cessRate: 0.04,
                pfWageCap: 15000,
                pfEmployeeRate: 0.12,
                pfEmployerRate: 0.12,
                esiGrossCeiling: 21000,
                esiEmployeeRate: 0.0075,
                esiEmployerRate: 0.0325,
                ptState: 'DEFAULT',
                ptMonthlyDefault: 200,
                ptGrossThreshold: 15000,
                ptSlabsByState: {
                    DEFAULT: [{ minGross: 15000, amount: 200 }],
                    MAHARASHTRA: [{ minGross: 10000, amount: 200, febAmount: 300 }],
                    KARNATAKA: [{ minGross: 24999, amount: 200 }],
                    TAMIL_NADU: [{ minGross: 21000, amount: 208 }]
                }
            },

            // 1. ESS Profile, Effective-Dated CTC Schedules & Job History
            memberProfiles: readLocal('member_profiles', {}),
            ctcSchedules: readLocal('ctc_schedules', []),
            editingCtcScheduleId: '',
            jobHistory: readLocal('job_history', []),
            selectedProfileMemberId: '',
            profileForm: {
                email: '', phone: '', address: '', employmentType: 'Full-Time', probationEnd: '',
                emergencyName: '', emergencyRelation: '', emergencyPhone: '',
                bankName: '', bankAccountLast4: '', bankIfsc: '', uanNumber: '', taxId: '',
                effectiveFrom: '', effectiveTo: '', revisionLabel: 'Initial / Current CTC',
                baseSalary: 0, currency: 'INR',
                basicPay: 0, hraPay: 0, specialAllowance: 0, otherAllowance: 0, employerContribution: 0,
                pfDeduction: 0, esiDeduction: 0, ptDeduction: 0, tdsDeduction: 0, otherDeduction: 0,
                pfEnabled: true, esiEnabled: true, ptEnabled: true
            },
            jobHistoryForm: {
                memberId: '', changeType: 'Promotion', effectiveDate: '', role: '', dept: '', baseSalary: 0, notes: ''
            },

            // 2. Performance (OKRs & Reviews)
            performanceGoals: readLocal('performance_goals', []),
            performanceReviews: readLocal('performance_reviews', []),
            goalForm: { memberId: '', cycle: currentQuarter(), title: '', description: '', dueDate: '' },
            reviewForm: { memberId: '', cycle: currentQuarter(), selfRating: 4, selfFeedback: '' },
            managerReviewDrafts: {},

            // 3. Expenses
            expenseClaims: readLocal('expense_claims', []),
            expenseForm: { date: '', category: 'Travel', amount: '', currency: 'INR', receiptUrl: '', description: '' },

            // 4. IT Assets
            companyAssets: readLocal('company_assets', []),
            assetForm: {
                assetTag: '', assetType: 'Laptop', model: '', serialNumber: '',
                assignedMemberId: '', assignedDate: '', condition: 'Good', status: 'assigned', notes: ''
            },

            // 5. Recruiting / ATS
            jobOpenings: readLocal('job_openings', []),
            candidates: readLocal('candidates', []),
            jobForm: { title: '', dept: '', role: '', openings: 1, priority: 'Normal' },
            candidateForm: { jobId: '', fullName: '', email: '', phone: '', rating: 3, notes: '' },

            // 6. Training / LMS
            trainingAssignments: readLocal('training_assignments', []),
            trainingForm: { targetScope: 'all', memberId: '', dept: '', courseTitle: '', category: 'Compliance', courseUrl: '', dueDate: '' },

            // 7. Pulse Surveys
            pulseSurveys: readLocal('pulse_surveys', []),
            pulseResponses: readLocal('pulse_responses', []),
            newSurveyQuestion: '',
            pulseVoteForm: { surveyId: '', score: 5, comment: '', isAnonymous: true },

            // 8. HR Helpdesk
            hrTickets: readLocal('hr_tickets', []),
            ticketForm: { category: 'Payroll', priority: 'Normal', subject: '', description: '', isAnonymous: false },
            ticketResolutionDrafts: {},

            // 9. Payslips (Manual Date-Range Data Feeder) & Shift Swaps
            payslips: readLocal('payslips', []),
            payslipMonth: String(app.initialToday || new Date().toISOString().slice(0, 10)).slice(0, 7),
            payslipFeeder: {
                memberId: '',
                startDate: String(app.initialToday || new Date().toISOString().slice(0, 10)).slice(0, 8) + '01',
                endDate: String(app.initialToday || new Date().toISOString().slice(0, 10)),
                effectiveFrom: '',
                effectiveTo: '',
                revisionLabel: 'Increment / Revision',
                saveToCtcHistory: false,
                matchedSlabSummary: '',
                currency: 'INR',
                baseSalary: 0,
                basicPay: 0,
                hraPay: 0,
                specialAllowance: 0,
                otherAllowance: 0,
                employerContribution: 0,
                pfDeduction: 0,
                esiDeduction: 0,
                ptDeduction: 0,
                tdsDeduction: 0,
                otherDeduction: 0,
                totalDays: 30,
                lopDays: 0,
                lopDeduction: 0,
                overtimeHours: 0,
                overtimePay: 0,
                expenseReimbursement: 0
            },
            activePayslipModal: null,
            companyAddress: readLocal('company_address', 'RevCentric Solutions Pvt. Ltd. · Corporate Office'),
            companyAddressDraft: readLocal('company_address', 'RevCentric Solutions Pvt. Ltd. · Corporate Office'),

            shiftSwaps: readLocal('shift_swaps', []),
            swapForm: { targetId: '', swapDate: '', reason: '' },

            hasHRHubAdminAccess() {
                if (this.isAdminAuthenticated || this.isSuperUser) return true;
                return Boolean(this.hasWriteAccess('hrsuite'));
            },

            hasHRWriteAccess(fallbackMenu = 'members') {
                if (this.isAdminAuthenticated || this.isSuperUser) return true;
                return Boolean(this.hasWriteAccess('hrsuite') || (fallbackMenu && this.hasWriteAccess(fallbackMenu)));
            },

            openRosterMemberProfile(memberId, focusSection = 'identity') {
                const m = this.resolveMember(memberId);
                if (!m) return;
                this.view = 'members';
                this.rosterProfileSection = focusSection || 'identity';
                if (this.hasWriteAccess('members')) {
                    this.startEdit(m);
                } else {
                    this.isAddingMember = true;
                    this.isEditing = true;
                    this.newMember = { ...m };
                }
                this.loadProfileForm(m.id);
            },

            // ================= HELPERS (Cloud Table + Automatic system_config Fallback) =================
            _hrTableStateMap: {
                member_profiles: 'memberProfiles',
                ctc_schedules: 'ctcSchedules',
                job_history: 'jobHistory',
                performance_goals: 'performanceGoals',
                performance_reviews: 'performanceReviews',
                expense_claims: 'expenseClaims',
                company_assets: 'companyAssets',
                job_openings: 'jobOpenings',
                candidates: 'candidates',
                training_assignments: 'trainingAssignments',
                pulse_surveys: 'pulseSurveys',
                pulse_responses: 'pulseResponses',
                hr_tickets: 'hrTickets',
                payslips: 'payslips',
                shift_swaps: 'shiftSwaps'
            },

            async saveHRConfigFallback(table) {
                // Deprecated: sensitive HR/payroll arrays must never be written into shared system_config.
                logDebug(`Skipped system_config blob write for ${table}; use dedicated RLS table.`);
                return false;
            },

            // ================= RANGE LOCK & LOP HELPERS =================
            isRangeLocked(startDate, endDate) {
                if (!startDate || !endDate || endDate < startDate) return false;
                const [sy, sm] = String(startDate).slice(0, 7).split('-').map(Number);
                const [ey, em] = String(endDate).slice(0, 7).split('-').map(Number);
                if (!sy || !sm || !ey || !em) return this.isDateLocked(startDate) || this.isDateLocked(endDate);

                let y = sy, m = sm;
                while (y < ey || (y === ey && m <= em)) {
                    const ym = `${y}-${String(m).padStart(2, '0')}`;
                    if (Array.isArray(this.lockedMonths) && this.lockedMonths.includes(ym)) return true;
                    m++;
                    if (m > 12) { m = 1; y++; }
                }
                return false;
            },

            getLopDaysInRange(memberId, startStr, endStr) {
                if (!memberId || !startStr || !endStr || endStr < startStr) return 0;
                let lopDays = 0;
                Object.keys(this.attendanceData || {}).forEach(dk => {
                    if (dk < startStr || dk > endStr) return;
                    const st = this.attendanceData[dk]?.[memberId];
                    if (st === 'lop') lopDays += 1;
                    else if (st === 'loph') lopDays += 0.5;
                    else if (st === 'lop1') lopDays += 0.125;
                    else if (st === 'lop2') lopDays += 0.25;
                });
                return Number(lopDays.toFixed(3));
            },

            // ================= INDIA CURRENCY & PAYROLL HELPERS =================
            formatMoney(amount, currency = 'INR') {
                const n = Number(amount || 0);
                const cur = currency || 'INR';
                if (cur === 'INR') return '₹' + Math.round(n).toLocaleString('en-IN');
                const sym = { USD: '$', EUR: '€', GBP: '£' }[cur] || (cur + ' ');
                return sym + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
            },

            formatLPA(monthlyGross) {
                const annual = Math.max(0, Number(monthlyGross || 0)) * 12;
                if (!annual) return '₹0.00 LPA';
                return '₹' + (annual / 100000).toFixed(2) + ' LPA';
            },

            computeStatePT(monthlyGross, month1to12 = null) {
                const cfg = this.statutoryConfig;
                const mIdx = month1to12 || (Number(String(this.payslipMonth || this.initialToday || '').split('-')[1]) || (new Date().getMonth() + 1));
                const state = String(cfg.ptState || 'DEFAULT').toUpperCase();
                const slabs = cfg.ptSlabsByState?.[state] || cfg.ptSlabsByState?.DEFAULT || [{ minGross: cfg.ptGrossThreshold, amount: cfg.ptMonthlyDefault }];
                const match = slabs.find(s =>
                    monthlyGross > (s.minGross ?? 0) &&
                    (s.maxGross === undefined || monthlyGross <= s.maxGross)
                );
                if (!match) return 0;
                return (mIdx === 2 && match.febAmount !== undefined) ? match.febAmount : match.amount;
            },

            calcIndiaMonthlyTDS(monthlyGross, opts = {}) {
                const cfg = this.statutoryConfig;
                const remainingMonths = Math.max(1, Math.min(12, Number(opts.remainingMonths || 12)));
                const ytdGross = Math.max(0, Number(opts.ytdGross || 0));
                const ytdTaxPaid = Math.max(0, Number(opts.ytdTaxPaid || 0));
                const declaredExemptions = Math.max(0, Number(opts.declaredExemptions || 0));
                const projectedAnnualGross = ytdGross > 0
                    ? (ytdGross + Math.max(0, Number(monthlyGross || 0)) * remainingMonths)
                    : (Math.max(0, Number(monthlyGross || 0)) * 12);

                const taxable = Math.max(0, projectedAnnualGross - cfg.standardDeductionAnnual - declaredExemptions);
                if (taxable <= cfg.rebateCapAnnual) return 0;
                const slabs = [
                    [400000, 0.00], [800000, 0.05], [1200000, 0.10],
                    [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]
                ];
                let tax = 0, prev = 0;
                for (const [limit, rate] of slabs) {
                    if (taxable > prev) {
                        tax += (Math.min(taxable, limit) - prev) * rate;
                        prev = limit;
                    } else break;
                }
                if (taxable - cfg.rebateCapAnnual < tax) tax = taxable - cfg.rebateCapAnnual;
                const totalAnnualTax = Math.round(tax * (1 + cfg.cessRate));
                const remainingTax = Math.max(0, totalAnnualTax - ytdTaxPaid);
                return Math.round(remainingTax / remainingMonths);
            },

            computeIndiaSalary(monthlyGross, opts = {}) {
                const cfg = this.statutoryConfig;
                const grossPaise = Math.max(0, toPaise(monthlyGross));
                const gross = fromPaise(grossPaise);
                const currency = opts.currency || 'INR';
                const pfEnabled = opts.pfEnabled !== false;
                const esiEnabled = opts.esiEnabled !== false;
                const ptEnabled = opts.ptEnabled !== false;

                const basicRatio = Number(opts.basicRatio ?? cfg.basicRatio ?? 0.50);
                const hraRatio = Number(opts.hraRatio ?? cfg.hraRatio ?? 0.20);
                const basicPaise = Math.round(grossPaise * basicRatio);
                const hraPaise = Math.round(grossPaise * hraRatio);
                const specialPaise = Math.max(0, grossPaise - basicPaise - hraPaise);

                const basic = fromPaise(basicPaise);
                const hra = fromPaise(hraPaise);
                const specialAllowance = fromPaise(specialPaise);

                if (currency !== 'INR' || grossPaise <= 0) {
                    return {
                        gross, monthlyCtc: gross, annualCtc: gross * 12,
                        basic, hra, specialAllowance,
                        pf: 0, employerPf: 0, esi: 0, employerEsi: 0, employerContribution: 0,
                        pt: 0, tds: 0, totalDeductions: 0, inHand: gross
                    };
                }

                const pfWage = Math.min(basic, cfg.pfWageCap);
                const pf = pfEnabled ? Math.round(pfWage * cfg.pfEmployeeRate) : 0;
                const employerPf = pfEnabled ? Math.round(pfWage * (cfg.pfEmployerRate ?? cfg.pfEmployeeRate)) : 0;
                const esi = (esiEnabled && gross <= cfg.esiGrossCeiling) ? Math.ceil(gross * cfg.esiEmployeeRate) : 0;
                const employerEsi = (esiEnabled && gross <= cfg.esiGrossCeiling) ? Math.ceil(gross * (cfg.esiEmployerRate ?? 0.0325)) : 0;
                const employerContribution = employerPf + employerEsi;
                const pt = ptEnabled ? this.computeStatePT(gross, opts.month1to12) : 0;
                const tds = opts.overrideTds !== undefined ? Math.round(Number(opts.overrideTds)) : this.calcIndiaMonthlyTDS(gross, opts);
                const totalDeductions = pf + esi + pt + tds;
                const inHand = Math.max(0, gross - totalDeductions);
                const monthlyCtc = gross + employerContribution;
                const annualCtc = monthlyCtc * 12;

                return {
                    gross, monthlyCtc, annualCtc,
                    basic, hra, specialAllowance,
                    pf, employerPf, esi, employerEsi, employerContribution,
                    pt, tds, totalDeductions, inHand
                };
            },

            _stripOptionalIndiaCols(table, row) {
                const copy = { ...row };
                if (table === 'member_profiles') {
                    [
                        'bank_ifsc', 'uan_number', 'pf_enabled', 'esi_enabled', 'pt_enabled',
                        'basic_pay', 'hra_pay', 'special_allowance', 'other_allowance',
                        'employer_contribution', 'pf_deduction', 'esi_deduction',
                        'pt_deduction', 'tds_deduction', 'other_deduction'
                    ].forEach(k => delete copy[k]);
                } else if (table === 'payslips') {
                    [
                        'start_date', 'end_date', 'ctc_effective_from', 'ctc_effective_to', 'matched_slab_summary',
                        'basic_pay', 'hra_pay', 'special_allowance',
                        'other_allowance', 'employer_contribution', 'monthly_ctc', 'annual_ctc',
                        'pf_deduction', 'esi_deduction', 'pt_deduction', 'tds_deduction', 'other_deduction'
                    ].forEach(k => delete copy[k]);
                }
                return copy;
            },

            autoFillProfileBreakdown() {
                const calc = this.computeIndiaSalary(this.profileForm.baseSalary, this.profileForm);
                this.profileForm.basicPay = calc.basic;
                this.profileForm.hraPay = calc.hra;
                this.profileForm.specialAllowance = calc.specialAllowance;
                this.profileForm.employerContribution = calc.employerContribution;
                this.profileForm.pfDeduction = calc.pf;
                this.profileForm.esiDeduction = calc.esi;
                this.profileForm.ptDeduction = calc.pt;
                this.profileForm.tdsDeduction = calc.tds;
            },

            async persistTable(table, row, mode = 'upsert', conflictCol = null) {
                const runWrite = async (payload) => {
                    if (mode === 'insert') return this.supabase.from(table).insert(payload);
                    if (mode === 'upsert') {
                        const opts = conflictCol ? { onConflict: conflictCol } : (table === 'member_profiles' ? { onConflict: 'member_id' } : undefined);
                        return opts ? this.supabase.from(table).upsert(payload, opts) : this.supabase.from(table).upsert(payload);
                    }
                    if (mode === 'delete') return this.supabase.from(table).delete().eq('id', payload);
                    return { error: null };
                };

                try {
                    let res = await runWrite(row);
                    if (res?.error && res.error.code === 'PGRST204' && (table === 'member_profiles' || table === 'payslips')) {
                        res = await runWrite(this._stripOptionalIndiaCols(table, row));
                    }
                    if (res?.error) throw res.error;
                    this.syncError = false;
                    return true;
                } catch (e) {
                    const reason = [e?.code, e?.message].filter(Boolean).join(': ') || 'Unknown error';
                    logDebug(`[HR Hub Supabase Error] ${table} (${mode}):`, reason, e);
                    this.syncError = true;
                    this.showNote(`Supabase save failed (${table}): ${reason}`, 'error');
                    return false;
                }
            },

            async updateTable(table, id, patch, expectedUpdatedAt = null) {
                try {
                    const nextUpdatedAt = new Date().toISOString();
                    let query = this.supabase
                        .from(table)
                        .update({ ...patch, updated_at: nextUpdatedAt })
                        .eq('id', id);
                    if (expectedUpdatedAt) {
                        query = query.eq('updated_at', expectedUpdatedAt);
                    }
                    const { data, error } = await query.select('id');
                    if (error) throw error;
                    if (expectedUpdatedAt && (!data || data.length === 0)) {
                        this.showNote('Save conflict: record was updated by another admin. Refreshing...', 'error');
                        await this.syncHRSuiteV2();
                        return false;
                    }
                    this.syncError = false;
                    return true;
                } catch (e) {
                    const reason = [e?.code, e?.message].filter(Boolean).join(': ') || 'Unknown error';
                    logDebug(`[HR Hub Supabase Error] ${table} (update):`, reason, e);
                    this.syncError = true;
                    this.showNote(`Supabase update failed (${table}): ${reason}`, 'error');
                    return false;
                }
            },

            // ================= 1. ESS PROFILE, EFFECTIVE-DATED CTC SCHEDULES & JOB HISTORY =================
            getMemberCtcSchedules(memberId) {
                const targetId = memberId || this.selectedProfileMemberId || this.userSession?.id || '';
                if (!targetId) return [];
                const explicit = (this.ctcSchedules || []).filter(s => s.memberId === targetId);
                if (explicit.length > 0) {
                    return explicit.slice().sort((a, b) => String(b.effectiveFrom || '').localeCompare(String(a.effectiveFrom || '')));
                }
                const prof = this.memberProfiles[targetId];
                const m = this.resolveMember(targetId);
                if (prof && (Number(prof.baseSalary || 0) > 0 || Number(prof.basicPay || 0) > 0)) {
                    return [{
                        id: `legacy_${targetId}`,
                        memberId: targetId,
                        memberName: m?.name || '',
                        revisionLabel: 'Baseline CTC',
                        effectiveFrom: prof.effectiveFrom || m?.doj || '2026-01-01',
                        effectiveTo: prof.effectiveTo || '',
                        currency: prof.currency || 'INR',
                        baseSalary: Number(prof.baseSalary || 0),
                        basicPay: Number(prof.basicPay || 0),
                        hraPay: Number(prof.hraPay || 0),
                        specialAllowance: Number(prof.specialAllowance || 0),
                        otherAllowance: Number(prof.otherAllowance || 0),
                        employerContribution: Number(prof.employerContribution || 0),
                        pfDeduction: Number(prof.pfDeduction || 0),
                        esiDeduction: Number(prof.esiDeduction || 0),
                        ptDeduction: Number(prof.ptDeduction || 0),
                        tdsDeduction: Number(prof.tdsDeduction || 0),
                        otherDeduction: Number(prof.otherDeduction || 0),
                        pfEnabled: prof.pfEnabled !== false,
                        esiEnabled: prof.esiEnabled !== false,
                        ptEnabled: prof.ptEnabled !== false
                    }];
                }
                return [];
            },

            get visibleCtcSchedules() {
                return this.getMemberCtcSchedules(this.selectedProfileMemberId || this.userSession?.id);
            },

            getActiveCtcSchedule(memberId, asOfDate = null) {
                const refDate = asOfDate || this.initialToday || new Date().toISOString().slice(0, 10);
                const list = this.getMemberCtcSchedules(memberId);
                if (!list.length) return null;
                const matching = list.filter(s =>
                    (!s.effectiveFrom || s.effectiveFrom <= refDate) &&
                    (!s.effectiveTo || s.effectiveTo >= refDate)
                );
                if (matching.length > 0) return matching[0];
                return list[0];
            },

            resolveCtcForDateRange(memberId, startDate, endDate) {
                const list = this.getMemberCtcSchedules(memberId);
                if (!list.length) return null;
                if (!startDate || !endDate || endDate < startDate) return list[0];

                const totalRangeDays = this.getDateRangeDays(startDate, endDate);
                const overlapping = list
                    .filter(s => (!s.effectiveFrom || s.effectiveFrom <= endDate) && (!s.effectiveTo || s.effectiveTo >= startDate))
                    .sort((a, b) => String(a.effectiveFrom || '').localeCompare(String(b.effectiveFrom || '')));

                // Single slab covers the entire date range
                if (overlapping.length === 1) {
                    const s = overlapping[0];
                    return {
                        ...s,
                        matchedSlabSummary: `${s.revisionLabel || 'CTC'} (${s.effectiveFrom || 'Start'} → ${s.effectiveTo || 'Ongoing'})`
                    };
                }

                // Multi-slab mid-period increment proration across date range (payable-day aware when LOP exists)
                if (overlapping.length > 1) {
                    const totalLop = this.getLopDaysInRange(memberId, startDate, endDate);
                    const totalPayable = Math.max(0.125, totalRangeDays - totalLop);
                    let coveredDays = 0;
                    const acc = {
                        baseSalary: 0, basicPay: 0, hraPay: 0, specialAllowance: 0, otherAllowance: 0,
                        employerContribution: 0, pfDeduction: 0, esiDeduction: 0, ptDeduction: 0,
                        tdsDeduction: 0, otherDeduction: 0
                    };
                    const labels = [];

                    overlapping.forEach(s => {
                        const segStart = (s.effectiveFrom && s.effectiveFrom > startDate) ? s.effectiveFrom : startDate;
                        const segEnd = (s.effectiveTo && s.effectiveTo < endDate) ? s.effectiveTo : endDate;
                        if (segEnd < segStart) return;
                        const days = this.getDateRangeDays(segStart, segEnd);
                        const segLop = this.getLopDaysInRange(memberId, segStart, segEnd);
                        const weight = totalLop > 0
                            ? Math.max(0, days - segLop) / totalPayable
                            : days / Math.max(1, totalRangeDays);

                        coveredDays += days;
                        Object.keys(acc).forEach(k => {
                            acc[k] += Number(s[k] || 0) * weight;
                        });
                        labels.push(`${days}d @ ${this.formatMoney(s.baseSalary, s.currency)} (${segStart}..${segEnd})`);
                    });

                    const latest = overlapping[overlapping.length - 1];
                    const isINR = (latest.currency || 'INR') === 'INR';
                    const round = (v) => isINR ? Math.round(v) : Number(v.toFixed(2));
                    const result = {
                        ...latest,
                        effectiveFrom: overlapping[0].effectiveFrom,
                        effectiveTo: latest.effectiveTo,
                        revisionLabel: 'Split-Period Increment',
                        matchedSlabSummary: `Prorated (${coveredDays}/${totalRangeDays}d): ` + labels.join(' + ')
                    };
                    Object.keys(acc).forEach(k => { result[k] = round(acc[k]); });
                    return result;
                }

                // Fallback to closest prior schedule if date range precedes earliest effectiveFrom
                const prior = list.filter(s => !s.effectiveFrom || s.effectiveFrom <= endDate);
                const chosen = prior[0] || list[list.length - 1];
                return {
                    ...chosen,
                    matchedSlabSummary: `${chosen.revisionLabel || 'CTC'} (${chosen.effectiveFrom || 'Start'} → ${chosen.effectiveTo || 'Ongoing'})`
                };
            },

            async saveCtcScheduleEntry(memberId, payload, options = {}) {
                const targetId = memberId || this.selectedProfileMemberId;
                const m = this.resolveMember(targetId);
                if (!m) return null;

                const effFrom = payload.effectiveFrom || this.initialToday;
                const effTo = payload.effectiveTo || '';
                if (effTo && effTo < effFrom) {
                    this.showNote('Termination Date cannot be earlier than Effective Date', 'error');
                    return null;
                }

                const isINR = (payload.currency || 'INR') === 'INR';
                const round = (v) => isINR ? Math.round(Math.max(0, Number(v || 0))) : Number(Math.max(0, Number(v || 0)).toFixed(2));

                // Migrate legacy profile baseline into ctcSchedules before adding a new increment so older data is preserved
                const existingForMember = (this.ctcSchedules || []).filter(s => s.memberId === targetId);
                let workingList = [...(this.ctcSchedules || [])];
                if (existingForMember.length === 0) {
                    const legacyList = this.getMemberCtcSchedules(targetId);
                    if (legacyList.length > 0 && !options.editId) {
                        const baseLegacy = { ...legacyList[0], id: uid() };
                        if (!baseLegacy.effectiveTo && baseLegacy.effectiveFrom < effFrom) {
                            baseLegacy.effectiveTo = shiftIsoDate(effFrom, -1);
                        }
                        workingList.push(baseLegacy);
                    }
                }

                const editId = options.editId || '';
                const scheduleId = editId || uid();

                // Auto-terminate any previous open-ended slab that starts before this new Effective Date
                if (!editId) {
                    workingList = workingList.map(s => {
                        if (s.memberId === targetId && s.id !== scheduleId && !s.effectiveTo && s.effectiveFrom && s.effectiveFrom < effFrom) {
                            return { ...s, effectiveTo: shiftIsoDate(effFrom, -1) };
                        }
                        return s;
                    });
                }

                const newEntry = {
                    id: scheduleId,
                    memberId: targetId,
                    memberName: m.name,
                    revisionLabel: (payload.revisionLabel || (editId ? 'Revised CTC' : 'Increment / Revision')).trim(),
                    effectiveFrom: effFrom,
                    effectiveTo: effTo,
                    currency: payload.currency || 'INR',
                    baseSalary: round(payload.baseSalary),
                    basicPay: round(payload.basicPay),
                    hraPay: round(payload.hraPay),
                    specialAllowance: round(payload.specialAllowance),
                    otherAllowance: round(payload.otherAllowance),
                    employerContribution: round(payload.employerContribution),
                    pfDeduction: round(payload.pfDeduction),
                    esiDeduction: round(payload.esiDeduction),
                    ptDeduction: round(payload.ptDeduction),
                    tdsDeduction: round(payload.tdsDeduction),
                    otherDeduction: round(payload.otherDeduction),
                    pfEnabled: payload.pfEnabled !== false,
                    esiEnabled: payload.esiEnabled !== false,
                    ptEnabled: payload.ptEnabled !== false,
                    updatedAt: new Date().toISOString()
                };

                const idx = workingList.findIndex(s => s.id === scheduleId);
                if (idx > -1) workingList[idx] = newEntry;
                else workingList.unshift(newEntry);

                this.ctcSchedules = workingList;
                writeLocal('ctc_schedules', this.ctcSchedules);

                // Keep memberProfiles[targetId] synced with the currently active CTC schedule
                const activeSlab = this.getActiveCtcSchedule(targetId, this.initialToday) || newEntry;
                const prevProf = this.memberProfiles[targetId] || {};
                const syncedProf = {
                    ...prevProf,
                    effectiveFrom: activeSlab.effectiveFrom,
                    effectiveTo: activeSlab.effectiveTo,
                    baseSalary: activeSlab.baseSalary,
                    currency: activeSlab.currency,
                    basicPay: activeSlab.basicPay,
                    hraPay: activeSlab.hraPay,
                    specialAllowance: activeSlab.specialAllowance,
                    otherAllowance: activeSlab.otherAllowance,
                    employerContribution: activeSlab.employerContribution,
                    pfDeduction: activeSlab.pfDeduction,
                    esiDeduction: activeSlab.esiDeduction,
                    ptDeduction: activeSlab.ptDeduction,
                    tdsDeduction: activeSlab.tdsDeduction,
                    otherDeduction: activeSlab.otherDeduction,
                    pfEnabled: activeSlab.pfEnabled,
                    esiEnabled: activeSlab.esiEnabled,
                    ptEnabled: activeSlab.ptEnabled,
                    updatedAt: new Date().toISOString()
                };
                this.memberProfiles = { ...this.memberProfiles, [targetId]: syncedProf };
                writeLocal('member_profiles', this.memberProfiles);

                await this.persistTable('member_profiles', {
                    member_id: targetId,
                    email: syncedProf.email || '', phone: syncedProf.phone || '', address: syncedProf.address || '',
                    employment_type: syncedProf.employmentType || 'Full-Time', probation_end: syncedProf.probationEnd || null,
                    emergency_name: syncedProf.emergencyName || '', emergency_relation: syncedProf.emergencyRelation || '',
                    emergency_phone: syncedProf.emergencyPhone || '', bank_name: syncedProf.bankName || '',
                    bank_account_last4: syncedProf.bankAccountLast4 || '', bank_ifsc: syncedProf.bankIfsc || '',
                    uan_number: syncedProf.uanNumber || '', tax_id: syncedProf.taxId || '',
                    base_salary: syncedProf.baseSalary, currency: syncedProf.currency,
                    basic_pay: syncedProf.basicPay, hra_pay: syncedProf.hraPay,
                    special_allowance: syncedProf.specialAllowance, other_allowance: syncedProf.otherAllowance,
                    employer_contribution: syncedProf.employerContribution,
                    pf_deduction: syncedProf.pfDeduction, esi_deduction: syncedProf.esiDeduction,
                    pt_deduction: syncedProf.ptDeduction, tds_deduction: syncedProf.tdsDeduction,
                    other_deduction: syncedProf.otherDeduction,
                    pf_enabled: syncedProf.pfEnabled, esi_enabled: syncedProf.esiEnabled, pt_enabled: syncedProf.ptEnabled,
                    updated_at: syncedProf.updatedAt
                });

                const ctcSaved = await this.persistTable('ctc_schedules', {
                    id: newEntry.id, member_id: newEntry.memberId, member_name: newEntry.memberName,
                    revision_label: newEntry.revisionLabel,
                    effective_from: newEntry.effectiveFrom || null,
                    effective_to: newEntry.effectiveTo || null,
                    currency: newEntry.currency, base_salary: newEntry.baseSalary,
                    basic_pay: newEntry.basicPay, hra_pay: newEntry.hraPay,
                    special_allowance: newEntry.specialAllowance, other_allowance: newEntry.otherAllowance,
                    employer_contribution: newEntry.employerContribution,
                    pf_deduction: newEntry.pfDeduction, esi_deduction: newEntry.esiDeduction,
                    pt_deduction: newEntry.ptDeduction, tds_deduction: newEntry.tdsDeduction,
                    other_deduction: newEntry.otherDeduction, updated_at: newEntry.updatedAt
                });
                if (!ctcSaved) return null;

                return newEntry;
            },

            editCtcScheduleInProfile(sched) {
                if (!sched) return;
                this.editingCtcScheduleId = String(sched.id || '').startsWith('legacy_') ? '' : sched.id;
                this.profileForm.effectiveFrom = sched.effectiveFrom || '';
                this.profileForm.effectiveTo = sched.effectiveTo || '';
                this.profileForm.revisionLabel = sched.revisionLabel || 'Revised CTC';
                this.profileForm.currency = sched.currency || 'INR';
                this.profileForm.baseSalary = Number(sched.baseSalary || 0);
                this.profileForm.basicPay = Number(sched.basicPay || 0);
                this.profileForm.hraPay = Number(sched.hraPay || 0);
                this.profileForm.specialAllowance = Number(sched.specialAllowance || 0);
                this.profileForm.otherAllowance = Number(sched.otherAllowance || 0);
                this.profileForm.employerContribution = Number(sched.employerContribution || 0);
                this.profileForm.pfDeduction = Number(sched.pfDeduction || 0);
                this.profileForm.esiDeduction = Number(sched.esiDeduction || 0);
                this.profileForm.ptDeduction = Number(sched.ptDeduction || 0);
                this.profileForm.tdsDeduction = Number(sched.tdsDeduction || 0);
                this.profileForm.otherDeduction = Number(sched.otherDeduction || 0);
                this.showNote(`Loaded CTC slab (${sched.effectiveFrom} → ${sched.effectiveTo || 'Ongoing'}) for editing`, 'success');
            },

            prepareNewIncrementInProfile() {
                this.editingCtcScheduleId = '';
                this.profileForm.effectiveFrom = this.initialToday;
                this.profileForm.effectiveTo = '';
                this.profileForm.revisionLabel = 'Annual Increment';
                this.showNote('Ready to feed new increment with Effective Date & Term Date', 'success');
            },

            async deleteCtcSchedule(schedId) {
                if (!this.hasHRWriteAccess('members')) return this.showNote('HR write access required', 'error');
                if (String(schedId).startsWith('legacy_')) return this.showNote('Baseline record cannot be deleted directly', 'error');
                const deleted = await this.persistTable('ctc_schedules', schedId, 'delete');
                if (!deleted) return;
                this.ctcSchedules = (this.ctcSchedules || []).filter(s => s.id !== schedId);
                writeLocal('ctc_schedules', this.ctcSchedules);
                if (this.editingCtcScheduleId === schedId) this.editingCtcScheduleId = '';
                this.loadProfileForm(this.selectedProfileMemberId);
                this.showNote('CTC schedule removed', 'success');
            },

            loadProfileForm(memberId) {
                const targetId = memberId || this.selectedProfileMemberId || this.userSession?.id || this.members[0]?.id || '';
                if (!targetId) return;
                this.selectedProfileMemberId = targetId;
                this.editingCtcScheduleId = '';
                const existing = this.memberProfiles[targetId] || {};
                const activeCtc = this.getActiveCtcSchedule(targetId, this.initialToday) || existing;
                const m = this.resolveMember(targetId);

                this.profileForm = {
                    email: existing.email || '',
                    phone: existing.phone || '',
                    address: existing.address || '',
                    employmentType: existing.employmentType || 'Full-Time',
                    probationEnd: existing.probationEnd || '',
                    emergencyName: existing.emergencyName || '',
                    emergencyRelation: existing.emergencyRelation || '',
                    emergencyPhone: existing.emergencyPhone || '',
                    bankName: existing.bankName || '',
                    bankAccountLast4: existing.bankAccountLast4 || '',
                    bankIfsc: existing.bankIfsc || '',
                    uanNumber: existing.uanNumber || '',
                    taxId: existing.taxId || '',
                    effectiveFrom: activeCtc.effectiveFrom || m?.doj || this.initialToday,
                    effectiveTo: activeCtc.effectiveTo || '',
                    revisionLabel: activeCtc.revisionLabel || 'Initial / Current CTC',
                    baseSalary: Number(activeCtc.baseSalary || 0),
                    currency: activeCtc.currency || 'INR',
                    basicPay: Number(activeCtc.basicPay || 0),
                    hraPay: Number(activeCtc.hraPay || 0),
                    specialAllowance: Number(activeCtc.specialAllowance || 0),
                    otherAllowance: Number(activeCtc.otherAllowance || 0),
                    employerContribution: Number(activeCtc.employerContribution || 0),
                    pfDeduction: Number(activeCtc.pfDeduction || 0),
                    esiDeduction: Number(activeCtc.esiDeduction || 0),
                    ptDeduction: Number(activeCtc.ptDeduction || 0),
                    tdsDeduction: Number(activeCtc.tdsDeduction || 0),
                    otherDeduction: Number(activeCtc.otherDeduction || 0),
                    pfEnabled: activeCtc.pfEnabled !== false,
                    esiEnabled: activeCtc.esiEnabled !== false,
                    ptEnabled: activeCtc.ptEnabled !== false
                };
            },

            async saveMemberProfile() {
                const targetId = this.selectedProfileMemberId || this.userSession?.id;
                if (!targetId) return;
                const isHR = this.hasHRWriteAccess('members');
                if (!isHR) return this.showNote('Write permission required to edit profile', 'error');

                if (isHR && this.profileForm.effectiveTo && this.profileForm.effectiveFrom && this.profileForm.effectiveTo < this.profileForm.effectiveFrom) {
                    return this.showNote('CTC Termination Date cannot be earlier than Effective Date', 'error');
                }

                const prevProf = this.memberProfiles[targetId] || {};
                const clean = {
                    ...prevProf,
                    email: (this.profileForm.email || '').trim(),
                    phone: (this.profileForm.phone || '').trim(),
                    address: (this.profileForm.address || '').trim(),
                    emergencyName: (this.profileForm.emergencyName || '').trim(),
                    emergencyRelation: (this.profileForm.emergencyRelation || '').trim(),
                    emergencyPhone: (this.profileForm.emergencyPhone || '').trim(),
                    bankName: (this.profileForm.bankName || '').trim(),
                    bankAccountLast4: String(this.profileForm.bankAccountLast4 || '').replace(/\D/g, '').slice(-4),
                    bankIfsc: (this.profileForm.bankIfsc || '').trim().toUpperCase().slice(0, 11),
                    uanNumber: String(this.profileForm.uanNumber || '').replace(/\D/g, '').slice(0, 12),
                    taxId: (this.profileForm.taxId || '').trim().toUpperCase().slice(0, 10),
                    employmentType: isHR ? (this.profileForm.employmentType || 'Full-Time') : (prevProf.employmentType || 'Full-Time'),
                    probationEnd: isHR ? (this.profileForm.probationEnd || '') : (prevProf.probationEnd || ''),
                    updatedAt: new Date().toISOString()
                };

                this.memberProfiles = { ...this.memberProfiles, [targetId]: clean };
                writeLocal('member_profiles', this.memberProfiles);

                if (isHR && (Number(this.profileForm.baseSalary || 0) > 0 || Number(this.profileForm.basicPay || 0) > 0 || this.editingCtcScheduleId)) {
                    const savedSched = await this.saveCtcScheduleEntry(targetId, this.profileForm, {
                        editId: this.editingCtcScheduleId || ''
                    });
                    if (savedSched) {
                        this.editingCtcScheduleId = '';
                        await this.recordAuditLog(
                            'CTC_SCHEDULE_SAVED',
                            this.resolveMember(targetId),
                            'ctc_schedules',
                            prevProf.baseSalary || 0,
                            `${savedSched.baseSalary} (${savedSched.effectiveFrom} → ${savedSched.effectiveTo || 'Ongoing'})`,
                            savedSched.effectiveFrom
                        );
                    }
                } else {
                    await this.persistTable('member_profiles', {
                        member_id: targetId,
                        email: clean.email, phone: clean.phone, address: clean.address,
                        employment_type: clean.employmentType, probation_end: clean.probationEnd || null,
                        emergency_name: clean.emergencyName, emergency_relation: clean.emergencyRelation,
                        emergency_phone: clean.emergencyPhone, bank_name: clean.bankName,
                        bank_account_last4: clean.bankAccountLast4, bank_ifsc: clean.bankIfsc,
                        uan_number: clean.uanNumber, tax_id: clean.taxId,
                        base_salary: prevProf.baseSalary || 0, currency: prevProf.currency || 'INR',
                        updated_at: clean.updatedAt
                    });
                }

                this.showNote('Employee profile & effective-dated CTC saved', 'success');
            },

            async addJobHistoryEntry() {
                if (!this.hasHRWriteAccess('members')) return this.showNote('HR write access required', 'error');
                const targetId = this.jobHistoryForm.memberId || this.selectedProfileMemberId;
                const m = this.resolveMember(targetId);
                if (!m || !this.jobHistoryForm.effectiveDate) return this.showNote('Employee and effective date required', 'error');

                const rec = {
                    id: uid(),
                    memberId: m.id,
                    memberName: m.name,
                    changeType: this.jobHistoryForm.changeType || 'Promotion',
                    effectiveDate: this.jobHistoryForm.effectiveDate,
                    role: this.jobHistoryForm.role || m.role,
                    dept: this.jobHistoryForm.dept || m.dept,
                    baseSalary: Number(this.jobHistoryForm.baseSalary || 0),
                    notes: (this.jobHistoryForm.notes || '').trim(),
                    createdBy: this.getLeaveReviewerInfo().name,
                    createdAt: new Date().toISOString()
                };
                this.jobHistory = [rec, ...this.jobHistory];
                writeLocal('job_history', this.jobHistory);

                if (rec.baseSalary > 0) {
                    const cur = this.memberProfiles[m.id] || {};
                    const updatedProf = { ...cur, baseSalary: rec.baseSalary, updatedAt: new Date().toISOString() };
                    this.memberProfiles = { ...this.memberProfiles, [m.id]: updatedProf };
                    writeLocal('member_profiles', this.memberProfiles);
                    await this.persistTable('member_profiles', {
                        member_id: m.id,
                        email: updatedProf.email || '',
                        phone: updatedProf.phone || '',
                        address: updatedProf.address || '',
                        employment_type: updatedProf.employmentType || 'Full-Time',
                        probation_end: updatedProf.probationEnd || null,
                        emergency_name: updatedProf.emergencyName || '',
                        emergency_relation: updatedProf.emergencyRelation || '',
                        emergency_phone: updatedProf.emergencyPhone || '',
                        bank_name: updatedProf.bankName || '',
                        bank_account_last4: updatedProf.bankAccountLast4 || '',
                        bank_ifsc: updatedProf.bankIfsc || '',
                        uan_number: updatedProf.uanNumber || '',
                        tax_id: updatedProf.taxId || '',
                        base_salary: updatedProf.baseSalary,
                        currency: updatedProf.currency || 'INR',
                        pf_enabled: updatedProf.pfEnabled !== false,
                        esi_enabled: updatedProf.esiEnabled !== false,
                        pt_enabled: updatedProf.ptEnabled !== false,
                        updated_at: updatedProf.updatedAt
                    }, 'upsert', 'member_id');
                }

                const saved = await this.persistTable('job_history', {
                    id: rec.id, member_id: rec.memberId, member_name: rec.memberName,
                    change_type: rec.changeType, effective_date: rec.effectiveDate,
                    role: rec.role, dept: rec.dept, base_salary: rec.baseSalary,
                    notes: rec.notes, created_by: rec.createdBy, created_at: rec.createdAt
                }, 'insert');

                await this.recordAuditLog('JOB_HISTORY_ADDED', m, rec.changeType, `${m.role}/${m.dept}`, `${rec.role}/${rec.dept} (${rec.baseSalary})`, rec.effectiveDate);
                this.jobHistoryForm = { memberId: m.id, changeType: 'Promotion', effectiveDate: '', role: '', dept: '', baseSalary: 0, notes: '' };
                if (saved) this.showNote('Job & compensation milestone recorded', 'success');
            },

            get visibleJobHistory() {
                const targetId = this.selectedProfileMemberId || this.userSession?.id;
                return this.jobHistory.filter(h => h.memberId === targetId)
                    .sort((a, b) => String(b.effectiveDate).localeCompare(String(a.effectiveDate)));
            },

            // ================= 2. PERFORMANCE (OKRs & REVIEWS) =================
            async addPerformanceGoal() {
                const targetId = (this.hasHRHubAdminAccess() && this.goalForm.memberId) ? this.goalForm.memberId : this.userSession?.id;
                const m = this.resolveMember(targetId);
                if (!m || !this.goalForm.title.trim()) return this.showNote('Goal title is required', 'error');

                const rec = {
                    id: uid(),
                    memberId: m.id,
                    memberName: m.name,
                    cycle: this.goalForm.cycle || currentQuarter(),
                    title: this.goalForm.title.trim(),
                    description: (this.goalForm.description || '').trim(),
                    progress: 0,
                    status: 'in_progress',
                    dueDate: this.goalForm.dueDate || '',
                    updatedAt: new Date().toISOString()
                };
                this.performanceGoals = [rec, ...this.performanceGoals];
                writeLocal('performance_goals', this.performanceGoals);

                const saved = await this.persistTable('performance_goals', {
                    id: rec.id, member_id: rec.memberId, member_name: rec.memberName,
                    cycle: rec.cycle, title: rec.title, description: rec.description,
                    progress: rec.progress, status: rec.status, due_date: rec.dueDate || null, updated_at: rec.updatedAt
                }, 'insert');

                this.goalForm = { memberId: '', cycle: currentQuarter(), title: '', description: '', dueDate: '' };
                if (saved) this.showNote('OKR Goal created', 'success');
            },

            async updateGoalProgress(goalId, progressVal) {
                const pct = Math.max(0, Math.min(100, Number(progressVal || 0)));
                const status = pct === 100 ? 'completed' : (pct > 0 ? 'in_progress' : 'not_started');
                this.performanceGoals = this.performanceGoals.map(g =>
                    g.id === goalId ? { ...g, progress: pct, status, updatedAt: new Date().toISOString() } : g
                );
                writeLocal('performance_goals', this.performanceGoals);
                await this.updateTable('performance_goals', goalId, { progress: pct, status, updated_at: new Date().toISOString() });
            },

            get visibleGoals() {
                if (this.hasHRHubAdminAccess()) return this.performanceGoals;
                return this.performanceGoals.filter(g => g.memberId === this.userSession?.id);
            },

            async submitSelfReview() {
                if (!this.userSession || this.isImpersonating) return;
                if (!this.reviewForm.selfFeedback.trim()) return this.showNote('Please write your self-assessment', 'error');

                const rec = {
                    id: uid(),
                    memberId: this.userSession.id,
                    memberName: this.userSession.name,
                    dept: this.userSession.dept || 'General',
                    cycle: this.reviewForm.cycle || currentQuarter(),
                    selfRating: Number(this.reviewForm.selfRating || 3),
                    selfFeedback: this.reviewForm.selfFeedback.trim(),
                    managerRating: 0,
                    managerFeedback: '',
                    reviewerName: '',
                    status: 'manager_pending',
                    updatedAt: new Date().toISOString()
                };
                this.performanceReviews = [rec, ...this.performanceReviews];
                writeLocal('performance_reviews', this.performanceReviews);

                const saved = await this.persistTable('performance_reviews', {
                    id: rec.id, member_id: rec.memberId, member_name: rec.memberName, dept: rec.dept,
                    cycle: rec.cycle, self_rating: rec.selfRating, self_feedback: rec.selfFeedback,
                    manager_rating: 0, manager_feedback: '', status: rec.status, updated_at: rec.updatedAt
                }, 'insert');

                this.reviewForm = { memberId: '', cycle: currentQuarter(), selfRating: 4, selfFeedback: '' };
                if (saved) this.showNote('Self-review submitted to your manager', 'success');
            },

            async completeManagerReview(reviewId) {
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('record')) return this.showNote('HR Hub write permission required', 'error');
                const draft = this.managerReviewDrafts[reviewId] || {};
                if (!draft.feedback?.trim() || !draft.rating) return this.showNote('Enter manager rating (1-5) and feedback', 'error');

                const reviewer = this.getLeaveReviewerInfo().name;
                const now = new Date().toISOString();
                this.performanceReviews = this.performanceReviews.map(r => r.id === reviewId ? {
                    ...r,
                    managerRating: Number(draft.rating),
                    managerFeedback: draft.feedback.trim(),
                    reviewerName: reviewer,
                    status: 'completed',
                    updatedAt: now
                } : r);
                writeLocal('performance_reviews', this.performanceReviews);

                const saved = await this.updateTable('performance_reviews', reviewId, {
                    manager_rating: Number(draft.rating), manager_feedback: draft.feedback.trim(),
                    reviewer_name: reviewer, status: 'completed', updated_at: now
                });
                if (saved) this.showNote('Performance review finalized', 'success');
            },

            get visibleReviews() {
                if (this.hasHRHubAdminAccess()) return this.performanceReviews;
                return this.performanceReviews.filter(r => r.memberId === this.userSession?.id);
            },

            // ================= 3. EXPENSE CLAIMS =================
            async submitExpenseClaim() {
                if (!this.userSession || this.isImpersonating) return;
                const f = this.expenseForm;
                if (!f.date || !Number(f.amount) || !f.description.trim()) {
                    return this.showNote('Date, amount, and description are required', 'error');
                }
                const rec = {
                    id: uid(),
                    memberId: this.userSession.id,
                    empId: this.userSession.empId,
                    memberName: this.userSession.name,
                    dept: this.userSession.dept || 'General',
                    expenseDate: f.date,
                    category: f.category || 'Travel',
                    amount: Number(f.amount),
                    currency: f.currency || 'INR',
                    receiptUrl: (f.receiptUrl || '').trim(),
                    description: f.description.trim(),
                    status: 'pending',
                    reviewedByName: '',
                    reviewedAt: null,
                    createdAt: new Date().toISOString()
                };
                this.expenseClaims = [rec, ...this.expenseClaims];
                writeLocal('expense_claims', this.expenseClaims);

                const saved = await this.persistTable('expense_claims', {
                    id: rec.id, member_id: rec.memberId, emp_id: rec.empId, member_name: rec.memberName,
                    dept: rec.dept, expense_date: rec.expenseDate, category: rec.category, amount: rec.amount,
                    currency: rec.currency, receipt_url: rec.receiptUrl, description: rec.description,
                    status: 'pending', created_at: rec.createdAt
                }, 'insert');

                this.expenseForm = { date: this.initialToday, category: 'Travel', amount: '', currency: 'INR', receiptUrl: '', description: '' };
                if (saved) this.showNote('Expense claim submitted', 'success');
            },

            get pendingExpenseClaims() {
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('record') && !this.hasWriteAccess('members')) return [];
                return this.expenseClaims.filter(e => e.status === 'pending' && this.canReviewMemberRequest(this.resolveMember(e.memberId)));
            },

            get visibleExpenseClaims() {
                if (this.hasHRHubAdminAccess()) return this.expenseClaims;
                return this.expenseClaims.filter(e => e.memberId === this.userSession?.id);
            },

            async reviewExpenseClaim(id, newStatus) {
                if (!this.hasHRWriteAccess('record') && !this.hasWriteAccess('members')) {
                    return this.showNote('Write permission required', 'error');
                }
                const claim = this.expenseClaims.find(c => c.id === id);
                if (!claim) return;
                const reviewer = this.getLeaveReviewerInfo().name;
                const now = new Date().toISOString();

                claim.status = newStatus;
                claim.reviewedByName = reviewer;
                claim.reviewedAt = now;
                this.expenseClaims = [...this.expenseClaims];
                writeLocal('expense_claims', this.expenseClaims);

                const saved = await this.updateTable('expense_claims', id, { status: newStatus, reviewed_by_name: reviewer, reviewed_at: now });
                await this.recordAuditLog(`EXPENSE_${newStatus.toUpperCase()}`, { id: claim.memberId, name: claim.memberName }, 'expense_claims', 'pending', `${newStatus} (${claim.currency} ${claim.amount})`, claim.expenseDate);
                if (saved) this.showNote(`Expense ${newStatus} for ${claim.memberName}`, newStatus === 'approved' ? 'success' : 'error');
            },

            // ================= 4. IT ASSETS & EQUIPMENT =================
            async addCompanyAsset() {
                if (!this.hasHRWriteAccess('members')) return this.showNote('HR/IT write permission required', 'error');
                const f = this.assetForm;
                if (!f.assetTag.trim() || !f.model.trim()) return this.showNote('Asset tag and model are required', 'error');

                const assignedMember = f.assignedMemberId ? this.resolveMember(f.assignedMemberId) : null;
                const rec = {
                    id: uid(),
                    assetTag: f.assetTag.trim().toUpperCase(),
                    assetType: f.assetType || 'Laptop',
                    model: f.model.trim(),
                    serialNumber: (f.serialNumber || '').trim(),
                    assignedMemberId: assignedMember?.id || '',
                    assignedMemberName: assignedMember?.name || '',
                    assignedDate: assignedMember ? (f.assignedDate || this.initialToday) : '',
                    returnDate: '',
                    condition: f.condition || 'Good',
                    status: assignedMember ? 'assigned' : 'available',
                    notes: (f.notes || '').trim(),
                    updatedAt: new Date().toISOString()
                };
                this.companyAssets = [rec, ...this.companyAssets];
                writeLocal('company_assets', this.companyAssets);

                const saved = await this.persistTable('company_assets', {
                    id: rec.id, asset_tag: rec.assetTag, asset_type: rec.assetType, model: rec.model,
                    serial_number: rec.serialNumber, assigned_member_id: rec.assignedMemberId || null,
                    assigned_member_name: rec.assignedMemberName || null, assigned_date: rec.assignedDate || null,
                    condition: rec.condition, status: rec.status, notes: rec.notes, updated_at: rec.updatedAt
                }, 'insert');

                if (assignedMember) {
                    await this.recordAuditLog('ASSET_ASSIGNED', assignedMember, 'company_assets', 'available', `${rec.assetTag} (${rec.model})`);
                }
                this.assetForm = { assetTag: '', assetType: 'Laptop', model: '', serialNumber: '', assignedMemberId: '', assignedDate: '', condition: 'Good', status: 'assigned', notes: '' };
                if (saved) this.showNote('Asset registered', 'success');
            },

            async returnCompanyAsset(assetId) {
                if (!this.hasHRWriteAccess('members')) return this.showNote('Write permission required', 'error');
                const a = this.companyAssets.find(x => x.id === assetId);
                if (!a) return;
                const prevOwner = a.assignedMemberName || 'Unassigned';
                a.assignedMemberId = '';
                a.assignedMemberName = '';
                a.returnDate = this.initialToday;
                a.status = 'available';
                a.updatedAt = new Date().toISOString();
                this.companyAssets = [...this.companyAssets];
                writeLocal('company_assets', this.companyAssets);

                const saved = await this.updateTable('company_assets', assetId, {
                    assigned_member_id: null, assigned_member_name: null,
                    return_date: a.returnDate, status: 'available', updated_at: a.updatedAt
                });
                await this.recordAuditLog('ASSET_RETURNED', { id: assetId, name: a.assetTag }, 'company_assets', prevOwner, 'available');
                if (saved) this.showNote(`Asset ${a.assetTag} marked returned`, 'success');
            },

            get visibleAssets() {
                if (this.hasHRHubAdminAccess() || this.hasWriteAccess('members')) return this.companyAssets;
                return this.companyAssets.filter(a => a.assignedMemberId === this.userSession?.id);
            },

            get unreturnedExitedAssets() {
                return this.companyAssets.filter(a => {
                    if (!a.assignedMemberId || a.status !== 'assigned') return false;
                    const m = this.resolveMember(a.assignedMemberId);
                    return !!(m?.doe && m.doe <= this.initialToday);
                });
            },

            // ================= 5. RECRUITING / ATS =================
            async addJobOpening() {
                if (!this.hasHRWriteAccess('members')) return this.showNote('HR write permission required', 'error');
                const f = this.jobForm;
                if (!f.title.trim()) return this.showNote('Job title is required', 'error');
                const rec = {
                    id: uid(),
                    title: f.title.trim(),
                    dept: f.dept || this.departments[0] || 'General',
                    role: f.role || this.roles[0] || 'Staff',
                    openings: Number(f.openings || 1),
                    priority: f.priority || 'Normal',
                    status: 'open',
                    createdAt: new Date().toISOString()
                };
                this.jobOpenings = [rec, ...this.jobOpenings];
                writeLocal('job_openings', this.jobOpenings);
                const saved = await this.persistTable('job_openings', {
                    id: rec.id, title: rec.title, dept: rec.dept, role: rec.role,
                    openings: rec.openings, priority: rec.priority, status: 'open', created_at: rec.createdAt
                }, 'insert');
                this.jobForm = { title: '', dept: '', role: '', openings: 1, priority: 'Normal' };
                if (saved) this.showNote('Job requisition opened', 'success');
            },

            async addCandidate() {
                if (!this.hasHRWriteAccess('members')) return this.showNote('HR write permission required', 'error');
                const f = this.candidateForm;
                if (!f.fullName.trim() || !f.jobId) return this.showNote('Candidate name and job opening are required', 'error');
                const job = this.jobOpenings.find(j => j.id === f.jobId);
                const rec = {
                    id: uid(),
                    jobId: f.jobId,
                    jobTitle: job?.title || 'General Opening',
                    dept: job?.dept || 'General',
                    role: job?.role || 'Staff',
                    fullName: f.fullName.trim(),
                    email: (f.email || '').trim(),
                    phone: (f.phone || '').trim(),
                    stage: 'applied',
                    rating: Number(f.rating || 3),
                    notes: (f.notes || '').trim(),
                    convertedEmpId: '',
                    createdAt: new Date().toISOString()
                };
                this.candidates = [rec, ...this.candidates];
                writeLocal('candidates', this.candidates);
                const saved = await this.persistTable('candidates', {
                    id: rec.id, job_id: rec.jobId, job_title: rec.jobTitle, dept: rec.dept, role: rec.role,
                    full_name: rec.fullName, email: rec.email, phone: rec.phone,
                    stage: 'applied', rating: rec.rating, notes: rec.notes, created_at: rec.createdAt
                }, 'insert');
                this.candidateForm = { jobId: f.jobId, fullName: '', email: '', phone: '', rating: 3, notes: '' };
                if (saved) this.showNote('Candidate added to pipeline', 'success');
            },

            async updateCandidateStage(candId, stage) {
                if (!this.hasHRWriteAccess('members')) return;
                this.candidates = this.candidates.map(c => c.id === candId ? { ...c, stage } : c);
                writeLocal('candidates', this.candidates);
                const saved = await this.updateTable('candidates', candId, { stage });
                if (saved) this.showNote(`Candidate moved to ${stage}`, 'success');
            },

            convertCandidateToEmployee(cand) {
                if (!this.hasWriteAccess('members')) return this.showNote('Roster write permission required', 'error');
                const parts = (cand.fullName || '').trim().split(/\s+/);
                const firstName = parts[0] || '';
                const lastName = parts.slice(1).join(' ');
                const nextNum = this.members.length + 101;
                const suggestedId = `RC-${nextNum}`;

                this.openNewMemberForm();
                this.newMember = {
                    ...this.newMember,
                    empId: suggestedId,
                    firstName,
                    lastName,
                    dept: cand.dept || this.departments[0] || 'General',
                    role: cand.role || this.roles[0] || 'Staff',
                    doj: this.initialToday
                };
                this.memberProfiles = {
                    ...this.memberProfiles,
                    [suggestedId]: { ...(this.memberProfiles[suggestedId] || {}), email: cand.email || '', phone: cand.phone || '' }
                };
                writeLocal('member_profiles', this.memberProfiles);

                cand.stage = 'hired';
                cand.convertedEmpId = suggestedId;
                this.candidates = [...this.candidates];
                writeLocal('candidates', this.candidates);
                this.updateTable('candidates', cand.id, { stage: 'hired', converted_emp_id: suggestedId });

                this.view = 'members';
                this.isAddingMember = true;
                this.showNote(`Pre-filled onboarding form for ${cand.fullName}`, 'success');
            },

            // ================= 6. TRAINING & COMPLIANCE (LMS) =================
            async assignTraining() {
                if (!this.hasHRWriteAccess('members')) return this.showNote('HR write permission required', 'error');
                const f = this.trainingForm;
                if (!f.courseTitle.trim()) return this.showNote('Course title is required', 'error');

                const activeMembers = this.members.filter(m => !m.doe || m.doe >= this.initialToday);
                let targets = [];
                if (f.targetScope === 'all') targets = activeMembers;
                else if (f.targetScope === 'dept') targets = activeMembers.filter(m => m.dept === f.dept);
                else targets = activeMembers.filter(m => m.id === f.memberId);

                if (!targets.length) return this.showNote('No matching employees selected', 'error');

                const now = new Date().toISOString();
                const newItems = targets.map(m => ({
                    id: uid(),
                    memberId: m.id,
                    memberName: m.name,
                    courseTitle: f.courseTitle.trim(),
                    category: f.category || 'Compliance',
                    courseUrl: (f.courseUrl || '').trim(),
                    dueDate: f.dueDate || '',
                    status: 'assigned',
                    score: null,
                    completedAt: null,
                    createdAt: now
                }));

                this.trainingAssignments = [...newItems, ...this.trainingAssignments];
                writeLocal('training_assignments', this.trainingAssignments);

                let allSaved = true;
                for (const t of newItems) {
                    const ok = await this.persistTable('training_assignments', {
                        id: t.id, member_id: t.memberId, member_name: t.memberName,
                        course_title: t.courseTitle, category: t.category, course_url: t.courseUrl,
                        due_date: t.dueDate || null, status: 'assigned', created_at: t.createdAt
                    }, 'insert');
                    if (!ok) allSaved = false;
                }

                this.trainingForm = { targetScope: 'all', memberId: '', dept: '', courseTitle: '', category: 'Compliance', courseUrl: '', dueDate: '' };
                if (allSaved) this.showNote(`Assigned course to ${newItems.length} employee(s)`, 'success');
            },

            async updateTrainingStatus(id, status) {
                const completedAt = status === 'completed' ? new Date().toISOString() : null;
                this.trainingAssignments = this.trainingAssignments.map(t =>
                    t.id === id ? { ...t, status, completedAt } : t
                );
                writeLocal('training_assignments', this.trainingAssignments);
                const saved = await this.updateTable('training_assignments', id, { status, completed_at: completedAt });
                if (saved) this.showNote(`Training marked ${status.replace('_', ' ')}`, 'success');
            },

            get visibleTrainings() {
                if (this.hasHRHubAdminAccess() || this.hasWriteAccess('members')) return this.trainingAssignments;
                return this.trainingAssignments.filter(t => t.memberId === this.userSession?.id);
            },

            // ================= 7. PULSE SURVEYS =================
            async createPulseSurvey() {
                if (!this.hasHRWriteAccess('master') && !this.hasWriteAccess('members')) {
                    return this.showNote('HR permission required', 'error');
                }
                const q = (this.newSurveyQuestion || '').trim();
                if (!q) return this.showNote('Enter a survey question', 'error');
                const rec = {
                    id: uid(),
                    question: q,
                    active: true,
                    createdBy: this.getLeaveReviewerInfo().name,
                    createdAt: new Date().toISOString()
                };
                this.pulseSurveys = [rec, ...this.pulseSurveys];
                writeLocal('pulse_surveys', this.pulseSurveys);
                const saved = await this.persistTable('pulse_surveys', {
                    id: rec.id, question: rec.question, active: true, created_by: rec.createdBy, created_at: rec.createdAt
                }, 'insert');
                this.newSurveyQuestion = '';
                if (saved) this.showNote('Pulse survey published', 'success');
            },

            async submitPulseVote(surveyId) {
                if (!this.userSession || this.isImpersonating) return;
                const already = this.pulseResponses.some(r => r.surveyId === surveyId && r.memberId === this.userSession.id);
                if (already) return this.showNote('You already responded to this survey', 'error');

                const rec = {
                    id: uid(),
                    surveyId,
                    memberId: this.userSession.id,
                    score: Number(this.pulseVoteForm.score || 5),
                    comment: (this.pulseVoteForm.comment || '').trim(),
                    isAnonymous: !!this.pulseVoteForm.isAnonymous,
                    createdAt: new Date().toISOString()
                };
                this.pulseResponses = [rec, ...this.pulseResponses];
                writeLocal('pulse_responses', this.pulseResponses);
                const saved = await this.persistTable('pulse_responses', {
                    id: rec.id, survey_id: rec.surveyId, member_id: rec.memberId,
                    score: rec.score, comment: rec.comment, is_anonymous: rec.isAnonymous, created_at: rec.createdAt
                }, 'insert');
                this.pulseVoteForm = { surveyId: '', score: 5, comment: '', isAnonymous: true };
                if (saved) this.showNote('Thank you for your feedback!', 'success');
            },

            getSurveyStats(surveyId) {
                const list = this.pulseResponses.filter(r => r.surveyId === surveyId);
                if (!list.length) return { count: 0, avg: '—', responded: false };
                const avg = (list.reduce((s, x) => s + Number(x.score || 0), 0) / list.length).toFixed(1);
                const responded = !!(this.userSession && list.some(r => r.memberId === this.userSession.id));
                return { count: list.length, avg, responded, responses: list };
            },

            // ================= 8. HR HELPDESK & GRIEVANCES =================
            async submitHrTicket() {
                if (!this.userSession || this.isImpersonating) return;
                const f = this.ticketForm;
                if (!f.subject.trim() || !f.description.trim()) return this.showNote('Subject and details are required', 'error');

                const anon = !!f.isAnonymous;
                const now = new Date().toISOString();
                const rec = {
                    id: uid(),
                    memberId: this.userSession.id,
                    memberName: anon ? 'Anonymous Employee' : this.userSession.name,
                    dept: anon ? 'Confidential' : (this.userSession.dept || 'General'),
                    category: f.category || 'Payroll',
                    priority: f.priority || 'Normal',
                    subject: f.subject.trim(),
                    description: f.description.trim(),
                    isAnonymous: anon,
                    status: 'open',
                    resolutionNote: '',
                    resolvedBy: '',
                    createdAt: now,
                    updatedAt: now
                };
                this.hrTickets = [rec, ...this.hrTickets];
                writeLocal('hr_tickets', this.hrTickets);
                const saved = await this.persistTable('hr_tickets', {
                    id: rec.id, member_id: rec.memberId, member_name: rec.memberName, dept: rec.dept,
                    category: rec.category, priority: rec.priority, subject: rec.subject,
                    description: rec.description, is_anonymous: rec.isAnonymous, status: 'open',
                    created_at: now, updated_at: now
                }, 'insert');

                this.ticketForm = { category: 'Payroll', priority: 'Normal', subject: '', description: '', isAnonymous: false };
                if (saved) this.showNote('HR ticket submitted', 'success');
            },

            async updateHrTicket(ticketId, status) {
                if (!this.hasHRHubAdminAccess()) return this.showNote('HR Hub write permission required', 'error');
                const note = (this.ticketResolutionDrafts[ticketId] || '').trim();
                const actor = this.getLeaveReviewerInfo().name;
                const now = new Date().toISOString();

                this.hrTickets = this.hrTickets.map(t => t.id === ticketId ? {
                    ...t,
                    status,
                    resolutionNote: note || t.resolutionNote,
                    resolvedBy: status === 'resolved' ? actor : t.resolvedBy,
                    updatedAt: now
                } : t);
                writeLocal('hr_tickets', this.hrTickets);
                const saved = await this.updateTable('hr_tickets', ticketId, {
                    status, resolution_note: note || undefined, resolved_by: status === 'resolved' ? actor : undefined, updated_at: now
                });
                if (saved) this.showNote(`Ticket marked ${status.replace('_', ' ')}`, 'success');
            },

            get visibleHrTickets() {
                if (this.hasHRHubAdminAccess()) return this.hrTickets;
                return this.hrTickets.filter(t => t.memberId === this.userSession?.id);
            },

            get openHrTicketsCount() {
                if (!this.hasHRHubAdminAccess()) return 0;
                return this.visibleHrTickets.filter(t => t.status !== 'resolved').length;
            },

            // ================= 9. PAYSLIPS (DATE-RANGE DATA FEEDER) & SHIFT SWAPS =================
            getDateRangeDays(startStr, endStr) {
                if (!startStr || !endStr || endStr < startStr) return 0;
                const s = new Date(startStr + 'T00:00:00Z');
                const e = new Date(endStr + 'T00:00:00Z');
                return Math.max(1, Math.floor((e - s) / 86400000) + 1);
            },

            getDateRangeAttendanceMetrics(memberId, startStr, endStr, baseSalary, currency = 'INR', totalDaysOverride = null) {
                const totalDays = Math.max(1, Number(totalDaysOverride || this.getDateRangeDays(startStr, endStr) || 30));
                const isINR = currency === 'INR';

                const lopDays = this.getLopDaysInRange(memberId, startStr, endStr);

                const overtimeHours = this.compOffRequests
                    .filter(r => r.memberId === memberId && r.requestKind === 'overtime' && r.status === 'approved' && r.workDate >= startStr && r.workDate <= endStr)
                    .reduce((s, r) => s + Number(r.hours || 0), 0);

                const expenseReimbursement = this.expenseClaims
                    .filter(e => e.memberId === memberId && e.status === 'approved' && e.expenseDate >= startStr && e.expenseDate <= endStr)
                    .reduce((s, e) => s + Number(e.amount || 0), 0);

                const dailyRate = Number(baseSalary || 0) / totalDays;
                const hourlyRate = dailyRate / 8;
                const lopDeduction = isINR ? Math.round(dailyRate * lopDays) : Number((dailyRate * lopDays).toFixed(2));
                const overtimePay = isINR ? Math.round(hourlyRate * 1.5 * overtimeHours) : Number((hourlyRate * 1.5 * overtimeHours).toFixed(2));

                return {
                    totalDays,
                    lopDays: Number(lopDays.toFixed(2)),
                    lopDeduction,
                    overtimeHours,
                    overtimePay,
                    expenseReimbursement: isINR ? Math.round(expenseReimbursement) : Number(expenseReimbursement.toFixed(2))
                };
            },

            initPayslipFeeder(memberId = null) {
                const targetId = memberId || this.payslipFeeder.memberId || this.filteredMembers[0]?.id || this.members[0]?.id || '';
                const startDate = this.payslipFeeder.startDate || (String(this.initialToday).slice(0, 8) + '01');
                const endDate = this.payslipFeeder.endDate || this.initialToday;
                const resolvedCtc = targetId ? (this.resolveCtcForDateRange(targetId, startDate, endDate) || this.memberProfiles[targetId] || {}) : {};
                const baseSalary = Number(resolvedCtc.baseSalary || 0);
                const currency = resolvedCtc.currency || 'INR';
                const metrics = targetId
                    ? this.getDateRangeAttendanceMetrics(targetId, startDate, endDate, baseSalary, currency)
                    : { totalDays: this.getDateRangeDays(startDate, endDate) || 30, lopDays: 0, lopDeduction: 0, overtimeHours: 0, overtimePay: 0, expenseReimbursement: 0 };

                this.payslipFeeder = {
                    memberId: targetId,
                    startDate,
                    endDate,
                    effectiveFrom: resolvedCtc.effectiveFrom || startDate,
                    effectiveTo: resolvedCtc.effectiveTo || '',
                    revisionLabel: resolvedCtc.revisionLabel || 'Increment / Revision',
                    saveToCtcHistory: false,
                    matchedSlabSummary: resolvedCtc.matchedSlabSummary || '',
                    currency,
                    baseSalary,
                    basicPay: Number(resolvedCtc.basicPay || 0),
                    hraPay: Number(resolvedCtc.hraPay || 0),
                    specialAllowance: Number(resolvedCtc.specialAllowance || 0),
                    otherAllowance: Number(resolvedCtc.otherAllowance || 0),
                    employerContribution: Number(resolvedCtc.employerContribution || 0),
                    pfDeduction: Number(resolvedCtc.pfDeduction || 0),
                    esiDeduction: Number(resolvedCtc.esiDeduction || 0),
                    ptDeduction: Number(resolvedCtc.ptDeduction || 0),
                    tdsDeduction: Number(resolvedCtc.tdsDeduction || 0),
                    otherDeduction: Number(resolvedCtc.otherDeduction || 0),
                    ...metrics
                };
            },

            syncFeederDateMetrics() {
                const f = this.payslipFeeder;
                if (!f.startDate || !f.endDate || f.endDate < f.startDate) return;
                if (f.memberId) {
                    const resolvedCtc = this.resolveCtcForDateRange(f.memberId, f.startDate, f.endDate);
                    if (resolvedCtc) {
                        f.effectiveFrom = resolvedCtc.effectiveFrom || f.startDate;
                        f.effectiveTo = resolvedCtc.effectiveTo || '';
                        f.revisionLabel = resolvedCtc.revisionLabel || f.revisionLabel;
                        f.matchedSlabSummary = resolvedCtc.matchedSlabSummary || '';
                        f.currency = resolvedCtc.currency || f.currency;
                        f.baseSalary = Number(resolvedCtc.baseSalary || 0);
                        f.basicPay = Number(resolvedCtc.basicPay || 0);
                        f.hraPay = Number(resolvedCtc.hraPay || 0);
                        f.specialAllowance = Number(resolvedCtc.specialAllowance || 0);
                        f.otherAllowance = Number(resolvedCtc.otherAllowance || 0);
                        f.employerContribution = Number(resolvedCtc.employerContribution || 0);
                        f.pfDeduction = Number(resolvedCtc.pfDeduction || 0);
                        f.esiDeduction = Number(resolvedCtc.esiDeduction || 0);
                        f.ptDeduction = Number(resolvedCtc.ptDeduction || 0);
                        f.tdsDeduction = Number(resolvedCtc.tdsDeduction || 0);
                        f.otherDeduction = Number(resolvedCtc.otherDeduction || 0);
                    }
                }
                const metrics = f.memberId
                    ? this.getDateRangeAttendanceMetrics(f.memberId, f.startDate, f.endDate, f.baseSalary, f.currency)
                    : { totalDays: this.getDateRangeDays(f.startDate, f.endDate), lopDays: 0, lopDeduction: 0, overtimeHours: 0, overtimePay: 0, expenseReimbursement: 0 };
                Object.assign(this.payslipFeeder, metrics);
            },

            recalcFeederLopAmount() {
                const f = this.payslipFeeder;
                const totalDays = Math.max(1, Number(f.totalDays || 1));
                const dailyRate = Number(f.baseSalary || 0) / totalDays;
                f.lopDeduction = (f.currency || 'INR') === 'INR'
                    ? Math.round(dailyRate * Number(f.lopDays || 0))
                    : Number((dailyRate * Number(f.lopDays || 0)).toFixed(2));
            },

            autoFillFeederFromGross() {
                const f = this.payslipFeeder;
                const prof = this.memberProfiles[f.memberId] || {};
                const calc = this.computeIndiaSalary(f.baseSalary, {
                    currency: f.currency || 'INR',
                    pfEnabled: prof.pfEnabled !== false,
                    esiEnabled: prof.esiEnabled !== false,
                    ptEnabled: prof.ptEnabled !== false
                });
                f.basicPay = calc.basic;
                f.hraPay = calc.hra;
                f.specialAllowance = calc.specialAllowance;
                f.pfDeduction = calc.pf;
                f.esiDeduction = calc.esi;
                f.ptDeduction = calc.pt;
                f.tdsDeduction = calc.tds;
                this.recalcFeederLopAmount();
            },

            loadPayslipIntoFeeder(p) {
                if (!p) return;
                const fallbackStart = `${p.month}-01`;
                const [y, mo] = String(p.month || '').split('-').map(Number);
                const fallbackEnd = (y && mo) ? new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10) : fallbackStart;
                this.payslipFeeder = {
                    memberId: p.memberId,
                    startDate: p.startDate || fallbackStart,
                    endDate: p.endDate || fallbackEnd,
                    effectiveFrom: p.ctcEffectiveFrom || p.startDate || fallbackStart,
                    effectiveTo: p.ctcEffectiveTo || '',
                    revisionLabel: p.revisionLabel || 'Revised CTC',
                    saveToCtcHistory: false,
                    matchedSlabSummary: p.matchedSlabSummary || '',
                    currency: p.currency || 'INR',
                    baseSalary: Number(p.baseSalary || 0),
                    basicPay: Number(p.basicPay || 0),
                    hraPay: Number(p.hraPay || 0),
                    specialAllowance: Number(p.specialAllowance || 0),
                    otherAllowance: Number(p.otherAllowance || 0),
                    employerContribution: Number(p.employerContribution || 0),
                    pfDeduction: Number(p.pfDeduction || 0),
                    esiDeduction: Number(p.esiDeduction || 0),
                    ptDeduction: Number(p.ptDeduction || 0),
                    tdsDeduction: Number(p.tdsDeduction || 0),
                    otherDeduction: Number(p.otherDeduction || 0),
                    totalDays: Number(p.totalDays || 30),
                    lopDays: Number(p.lopDays || 0),
                    lopDeduction: Number(p.lopDeduction || 0),
                    overtimeHours: Number(p.overtimeHours || 0),
                    overtimePay: Number(p.overtimePay || 0),
                    expenseReimbursement: Number(p.expenseReimbursement || 0)
                };
                this.showNote(`Loaded ${p.memberName}'s payslip into data feeder`, 'success');
            },

            get feederSummary() {
                const f = this.payslipFeeder;
                const isINR = (f.currency || 'INR') === 'INR';
                const round = (v) => isINR ? Math.round(Number(v || 0)) : Number(Number(v || 0).toFixed(2));
                const gross = round(f.baseSalary);
                const basic = round(f.basicPay);
                const hra = round(f.hraPay);
                const special = round(f.specialAllowance);
                const otherAllow = round(f.otherAllowance);
                const manualSplitSum = basic + hra + special + otherAllow;
                const earningsBase = manualSplitSum > 0 ? manualSplitSum : gross;
                const otPay = round(f.overtimePay);
                const expReimb = round(f.expenseReimbursement);
                const totalEarnings = earningsBase + otPay;

                const pf = round(f.pfDeduction);
                const esi = round(f.esiDeduction);
                const pt = round(f.ptDeduction);
                const tds = round(f.tdsDeduction);
                const otherDed = round(f.otherDeduction);
                const lopDed = round(f.lopDeduction);
                const totalStatutory = pf + esi + pt + tds + otherDed;
                const totalDeductions = totalStatutory + lopDed;

                const employerContrib = round(f.employerContribution);
                const monthlyCtc = Math.max(gross, earningsBase) + employerContrib;
                const annualCtc = monthlyCtc * 12;
                const netPay = Math.max(0, totalEarnings - totalDeductions + expReimb);
                const payableDays = Number(Math.max(0, Number(f.totalDays || 0) - Number(f.lopDays || 0)).toFixed(2));

                return {
                    gross, basic, hra, special, otherAllow, earningsBase, otPay, expReimb,
                    totalEarnings, pf, esi, pt, tds, otherDed, lopDed,
                    totalStatutory, totalDeductions, employerContrib, monthlyCtc, annualCtc,
                    netPay, payableDays
                };
            },

            async buildAndSavePayslip(m, startDate, endDate, rawData) {
                const isINR = (rawData.currency || 'INR') === 'INR';
                const round = (v) => isINR ? Math.round(Number(v || 0)) : Number(Number(v || 0).toFixed(2));

                const totalDays = Math.max(1, Number(rawData.totalDays || this.getDateRangeDays(startDate, endDate) || 30));
                const lopDays = Number(Number(rawData.lopDays || 0).toFixed(2));
                const payableDays = Number(Math.max(0, totalDays - lopDays).toFixed(2));

                const gross = round(rawData.baseSalary);
                const basicPay = round(rawData.basicPay);
                const hraPay = round(rawData.hraPay);
                const specialAllowance = round(rawData.specialAllowance);
                const otherAllowance = round(rawData.otherAllowance);
                const splitSum = basicPay + hraPay + specialAllowance + otherAllowance;
                const earningsBase = splitSum > 0 ? splitSum : gross;

                const employerContribution = round(rawData.employerContribution);
                const monthlyCtc = Math.max(gross, earningsBase) + employerContribution;
                const annualCtc = monthlyCtc * 12;

                const pfDeduction = round(rawData.pfDeduction);
                const esiDeduction = round(rawData.esiDeduction);
                const ptDeduction = round(rawData.ptDeduction);
                const tdsDeduction = round(rawData.tdsDeduction);
                const otherDeduction = round(rawData.otherDeduction);
                const taxDeduction = round(pfDeduction + esiDeduction + ptDeduction + tdsDeduction + otherDeduction);
                const lopDeduction = round(rawData.lopDeduction);

                const overtimeHours = Number(rawData.overtimeHours || 0);
                const overtimePay = round(rawData.overtimePay);
                const expenseReimbursement = round(rawData.expenseReimbursement);
                const netPay = round(Math.max(0, (earningsBase + overtimePay) - (taxDeduction + lopDeduction) + expenseReimbursement));
                const ym = startDate.slice(0, 7);

                const slip = {
                    id: `${startDate}_${endDate}_${m.id}`,
                    month: ym,
                    startDate,
                    endDate,
                    ctcEffectiveFrom: rawData.effectiveFrom || startDate,
                    ctcEffectiveTo: rawData.effectiveTo || '',
                    matchedSlabSummary: rawData.matchedSlabSummary || '',
                    memberId: m.id,
                    empId: m.empId,
                    memberName: m.name,
                    dept: m.dept || 'General',
                    role: m.role || 'Staff',
                    baseSalary: gross,
                    basicPay,
                    hraPay,
                    specialAllowance,
                    otherAllowance,
                    employerContribution,
                    monthlyCtc,
                    annualCtc,
                    payableDays,
                    totalDays,
                    lopDays,
                    lopDeduction,
                    overtimeHours,
                    overtimePay,
                    expenseReimbursement,
                    pfDeduction,
                    esiDeduction,
                    ptDeduction,
                    tdsDeduction,
                    otherDeduction,
                    taxDeduction,
                    netPay,
                    currency: rawData.currency || 'INR',
                    status: 'published',
                    generatedAt: new Date().toISOString()
                };

                await this.persistTable('payslips', {
                    id: slip.id, month: slip.month, start_date: slip.startDate, end_date: slip.endDate,
                    ctc_effective_from: slip.ctcEffectiveFrom || null, ctc_effective_to: slip.ctcEffectiveTo || null,
                    matched_slab_summary: slip.matchedSlabSummary || null,
                    member_id: slip.memberId, emp_id: slip.empId,
                    member_name: slip.memberName, dept: slip.dept, role: slip.role,
                    base_salary: slip.baseSalary, basic_pay: slip.basicPay, hra_pay: slip.hraPay,
                    special_allowance: slip.specialAllowance, other_allowance: slip.otherAllowance,
                    employer_contribution: slip.employerContribution,
                    monthly_ctc: slip.monthlyCtc, annual_ctc: slip.annualCtc,
                    payable_days: slip.payableDays, total_days: slip.totalDays,
                    lop_days: slip.lopDays, lop_deduction: slip.lopDeduction,
                    overtime_hours: slip.overtimeHours, overtime_pay: slip.overtimePay,
                    expense_reimbursement: slip.expenseReimbursement,
                    pf_deduction: slip.pfDeduction, esi_deduction: slip.esiDeduction,
                    pt_deduction: slip.ptDeduction, tds_deduction: slip.tdsDeduction,
                    other_deduction: slip.otherDeduction, tax_deduction: slip.taxDeduction,
                    net_pay: slip.netPay, currency: slip.currency, status: 'published', generated_at: slip.generatedAt
                });

                return slip;
            },

            async generatePayslipFromFeeder() {
                if (!this.hasHRWriteAccess('summary') && !this.hasWriteAccess('master')) {
                    return this.showNote('Payroll write access required', 'error');
                }
                const f = this.payslipFeeder;
                const m = this.resolveMember(f.memberId);
                if (!m) return this.showNote('Please select an employee in the data feeder', 'error');
                if (!f.startDate || !f.endDate || f.endDate < f.startDate) {
                    return this.showNote('Please select a valid From and To date range', 'error');
                }
                if (this.isRangeLocked(f.startDate, f.endDate)) {
                    return this.showNote('Selected date range overlaps a locked payroll month. Unlock the month first to generate or edit payslips.', 'error');
                }

                const slip = await this.buildAndSavePayslip(m, f.startDate, f.endDate, f);
                const keep = this.payslips.filter(p => p.id !== slip.id);
                this.payslips = [slip, ...keep];
                writeLocal('payslips', this.payslips);

                await this.recordAuditLog(
                    'PAYSLIP_GENERATED',
                    m,
                    'payslips',
                    '',
                    `${f.startDate} to ${f.endDate} · Net ${this.formatMoney(slip.netPay, slip.currency)}`,
                    f.startDate
                );
                this.activePayslipModal = slip;
                this.showNote(`Payslip generated for ${m.name} (${f.startDate} to ${f.endDate})`, 'success');
            },

            async generateBatchPayslipsForRange() {
                if (!this.hasHRWriteAccess('summary') && !this.hasWriteAccess('master')) {
                    return this.showNote('Payroll write access required', 'error');
                }
                const { startDate, endDate } = this.payslipFeeder;
                if (!startDate || !endDate || endDate < startDate) {
                    return this.showNote('Please select a valid From and To date range', 'error');
                }
                if (this.isRangeLocked(startDate, endDate)) {
                    return this.showNote('Selected date range overlaps a locked payroll month. Unlock the month first to batch generate payslips.', 'error');
                }

                const activeMembers = this.filteredMembers.filter(m => !m.doe || m.doe >= startDate);
                if (!activeMembers.length) return this.showNote('No active employees in selected filter', 'error');

                const created = [];
                for (const m of activeMembers) {
                    const resolvedCtc = this.resolveCtcForDateRange(m.id, startDate, endDate) || this.memberProfiles[m.id] || {};
                    const currency = resolvedCtc.currency || 'INR';
                    const baseSalary = Number(resolvedCtc.baseSalary || 0);
                    const metrics = this.getDateRangeAttendanceMetrics(m.id, startDate, endDate, baseSalary, currency);
                    const slip = await this.buildAndSavePayslip(m, startDate, endDate, {
                        currency,
                        effectiveFrom: resolvedCtc.effectiveFrom || startDate,
                        effectiveTo: resolvedCtc.effectiveTo || '',
                        matchedSlabSummary: resolvedCtc.matchedSlabSummary || '',
                        baseSalary,
                        basicPay: Number(resolvedCtc.basicPay || 0),
                        hraPay: Number(resolvedCtc.hraPay || 0),
                        specialAllowance: Number(resolvedCtc.specialAllowance || 0),
                        otherAllowance: Number(resolvedCtc.otherAllowance || 0),
                        employerContribution: Number(resolvedCtc.employerContribution || 0),
                        pfDeduction: Number(resolvedCtc.pfDeduction || 0),
                        esiDeduction: Number(resolvedCtc.esiDeduction || 0),
                        ptDeduction: Number(resolvedCtc.ptDeduction || 0),
                        tdsDeduction: Number(resolvedCtc.tdsDeduction || 0),
                        otherDeduction: Number(resolvedCtc.otherDeduction || 0),
                        ...metrics
                    });
                    created.push(slip);
                }

                const createdIds = new Set(created.map(c => c.id));
                const keep = this.payslips.filter(p => !createdIds.has(p.id));
                this.payslips = [...created, ...keep];
                writeLocal('payslips', this.payslips);

                await this.recordAuditLog('PAYSLIPS_BATCH_GENERATED', { id: 'PAYROLL', name: `${startDate} to ${endDate}` }, 'payslips', '', `${created.length} slips published`, startDate);
                this.showNote(`Generated ${created.length} payslip(s) for ${startDate} to ${endDate}`, 'success');
            },

            get visiblePayslips() {
                const list = (this.hasHRHubAdminAccess() || this.hasWriteAccess('summary') || this.hasWriteAccess('master'))
                    ? this.payslips
                    : this.payslips.filter(p => p.memberId === this.userSession?.id);
                return list.slice().sort((a, b) =>
                    String(b.endDate || b.month).localeCompare(String(a.endDate || a.month)) ||
                    String(a.memberName).localeCompare(String(b.memberName))
                );
            },

            async submitShiftSwap() {
                if (!this.userSession || this.isImpersonating) return;
                const f = this.swapForm;
                const target = this.resolveMember(f.targetId);
                if (!target || !f.swapDate || !f.reason.trim()) return this.showNote('Select teammate, date, and reason', 'error');

                const rec = {
                    id: uid(),
                    requesterId: this.userSession.id,
                    requesterName: this.userSession.name,
                    targetId: target.id,
                    targetName: target.name,
                    dept: this.userSession.dept || 'General',
                    swapDate: f.swapDate,
                    requesterShift: this.userSession.shift || 'Standard',
                    targetShift: target.shift || 'Standard',
                    reason: f.reason.trim(),
                    status: 'pending',
                    reviewedByName: '',
                    reviewedAt: null,
                    createdAt: new Date().toISOString()
                };
                this.shiftSwaps = [rec, ...this.shiftSwaps];
                writeLocal('shift_swaps', this.shiftSwaps);

                const saved = await this.persistTable('shift_swaps', {
                    id: rec.id, requester_id: rec.requesterId, requester_name: rec.requesterName,
                    target_id: rec.targetId, target_name: rec.targetName, dept: rec.dept,
                    swap_date: rec.swapDate, requester_shift: rec.requesterShift, target_shift: rec.targetShift,
                    reason: rec.reason, status: 'pending', created_at: rec.createdAt
                }, 'insert');

                this.swapForm = { targetId: '', swapDate: '', reason: '' };
                if (saved) this.showNote('Shift swap request sent for manager approval', 'success');
            },

            get pendingShiftSwaps() {
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('record') && !this.hasWriteAccess('members')) return [];
                return this.shiftSwaps.filter(s => s.status === 'pending' && this.canReviewMemberRequest(this.resolveMember(s.requesterId)));
            },

            async reviewShiftSwap(id, newStatus) {
                if (!this.hasHRWriteAccess('record')) return this.showNote('Write permission required', 'error');
                const swap = this.shiftSwaps.find(s => s.id === id);
                if (!swap) return;
                const reviewer = this.getLeaveReviewerInfo().name;
                const now = new Date().toISOString();
                swap.status = newStatus;
                swap.reviewedByName = reviewer;
                swap.reviewedAt = now;
                this.shiftSwaps = [...this.shiftSwaps];
                writeLocal('shift_swaps', this.shiftSwaps);

                const saved = await this.updateTable('shift_swaps', id, { status: newStatus, reviewed_by_name: reviewer, reviewed_at: now });
                await this.recordAuditLog(`SHIFT_SWAP_${newStatus.toUpperCase()}`, { id: swap.requesterId, name: swap.requesterName }, 'shift_swaps', swap.requesterShift, `Swapped with ${swap.targetName}`, swap.swapDate);
                if (saved) this.showNote(`Shift swap ${newStatus}`, newStatus === 'approved' ? 'success' : 'error');
            },

            saveCompanyAddress() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const val = String(this.companyAddressDraft || '').trim();
                this.companyAddress = val;
                writeLocal('company_address', val);
                this.upsertConfigCloud('company_address', val);
                this.showNote('Company address updated for payslips', 'success');
            },

            formatPayslipMonthYear(slip) {
                const p = slip || this.activePayslipModal || {};
                const rawYm = String(p.month || (p.startDate || '').slice(0, 7) || (p.endDate || '').slice(0, 7) || this.initialToday.slice(0, 7));
                const [y, m] = rawYm.split('-').map(Number);
                if (y && m >= 1 && m <= 12) {
                    const monthName = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
                    return `${monthName}_${y}`;
                }
                return rawYm.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'Payslip';
            },

            buildPayslipPrintHTML(slip) {
                const p = slip || this.activePayslipModal;
                if (!p) return '';
                const prof = this.memberProfiles[p.memberId] || {};
                const cur = p.currency || 'INR';
                const fmt = (v) => this.formatMoney(v || 0, cur);
                const esc = (str) => String(str ?? '').replace(/[&<>"']/g, (ch) => ({
                    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
                }[ch]));

                const periodText = (p.startDate && p.endDate) ? `${p.startDate} to ${p.endDate}` : (p.month || '');
                const compAddr = (this.companyAddress || 'RevCentric Solutions Pvt. Ltd. · Corporate Office').trim();

                let logoSrc = '';
                try {
                    const imgEl = document.querySelector('img[src*="logo.png"]');
                    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
                        const c = document.createElement('canvas');
                        c.width = imgEl.naturalWidth;
                        c.height = imgEl.naturalHeight;
                        c.getContext('2d').drawImage(imgEl, 0, 0);
                        logoSrc = c.toDataURL('image/png');
                    }
                } catch (e) { logDebug('Logo dataURL conversion skipped:', e); }

                const logoTag = logoSrc
                    ? `<img src="${esc(logoSrc)}" alt="RevCentric Solutions" style="height: 46px; width: auto; object-fit: contain; flex-shrink: 0;" />`
                    : '';

                return `
                    <div style="width: 720px; margin: 0 auto; border: 1.5px solid #cbd5e1; border-radius: 14px; overflow: hidden; background: #ffffff; color: #0f172a; font-family: 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
                        <div style="height: 6px; background: linear-gradient(90deg, #0f4c81 0%, #f26522 100%);"></div>

                        <div style="padding: 20px 24px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; background: #f8fafc;">
                            <div style="display: flex; align-items: center; gap: 14px; max-width: 65%;">
                                ${logoTag}
                                <div>
                                    <div style="font-size: 16px; font-weight: 800; color: #0f4c81; letter-spacing: -0.01em; text-transform: uppercase;">RevCentric Solutions</div>
                                    <div style="font-size: 11px; font-weight: 500; color: #475569; margin-top: 3px; line-height: 1.4; white-space: pre-line;">${esc(compAddr)}</div>
                                </div>
                            </div>
                            <div style="text-align: right;">
                                <div style="display: inline-block; padding: 4px 10px; border-radius: 6px; background: #0f4c81; color: #ffffff; font-size: 10px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;">Salary Payslip</div>
                                <div style="font-size: 11px; font-weight: 700; color: #0f172a; margin-top: 6px;">Period: ${esc(periodText)}</div>
                                <div style="font-size: 10px; font-weight: 600; color: #64748b; margin-top: 2px;">Currency: ${esc(cur)}</div>
                            </div>
                        </div>

                        <div style="padding: 16px 24px; border-bottom: 1px solid #e2e8f0;">
                            <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                                <tr>
                                    <td style="padding: 5px 6px; width: 33.3%;"><span style="display:block; font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Employee Name</span><strong style="font-size:12px; text-transform:uppercase;">${esc(p.memberName)}</strong></td>
                                    <td style="padding: 5px 6px; width: 33.3%;"><span style="display:block; font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Employee ID</span><strong style="font-family:monospace; font-size:12px;">${esc(p.empId)}</strong></td>
                                    <td style="padding: 5px 6px; width: 33.3%;"><span style="display:block; font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Payable Days</span><strong style="font-size:12px;">${esc(p.payableDays || 0)} / ${esc(p.totalDays || 30)} Days</strong></td>
                                </tr>
                                <tr>
                                    <td style="padding: 5px 6px;"><span style="display:block; font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">Department &amp; Role</span><strong>${esc(p.dept || 'General')} · ${esc(p.role || 'Staff')}</strong></td>
                                    <td style="padding: 5px 6px;"><span style="display:block; font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">PAN Number</span><strong style="font-family:monospace;">${esc(prof.taxId || '—')}</strong></td>
                                    <td style="padding: 5px 6px;"><span style="display:block; font-size:9px; font-weight:700; color:#64748b; text-transform:uppercase;">UAN / Bank A/C</span><strong style="font-family:monospace;">${esc(prof.uanNumber || '—')}${prof.bankAccountLast4 ? ' · ••' + esc(prof.bankAccountLast4) : ''}</strong></td>
                                </tr>
                            </table>
                        </div>

                        <div style="padding: 16px 24px; display: flex; gap: 14px;">
                            <div style="flex: 1; border: 1px solid #bbf7d0; border-radius: 10px; overflow: hidden;">
                                <div style="background: #ecfdf5; padding: 7px 12px; font-size: 10px; font-weight: 800; color: #047857; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid #bbf7d0;">Earnings &amp; CTC Components</div>
                                <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                                    <tr><td style="padding: 5px 12px; color:#334155;">Basic Pay</td><td style="padding: 5px 12px; text-align:right; font-weight:700;">${esc(fmt(p.basicPay))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#334155;">House Rent Allowance (HRA)</td><td style="padding: 5px 12px; text-align:right; font-weight:700;">${esc(fmt(p.hraPay))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#334155;">Special Allowance</td><td style="padding: 5px 12px; text-align:right; font-weight:700;">${esc(fmt(p.specialAllowance))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#334155;">Other Allowances</td><td style="padding: 5px 12px; text-align:right; font-weight:700;">${esc(fmt(p.otherAllowance))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#0f4c81;">Employer CTC Contribution</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#0f4c81;">${esc(fmt(p.employerContribution))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#047857;">Overtime (${esc(p.overtimeHours || 0)}h)</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#047857;">+${esc(fmt(p.overtimePay))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#047857;">Expense Reimbursement</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#047857;">+${esc(fmt(p.expenseReimbursement))}</td></tr>
                                </table>
                            </div>

                            <div style="flex: 1; border: 1px solid #fecdd3; border-radius: 10px; overflow: hidden;">
                                <div style="background: #fff1f2; padding: 7px 12px; font-size: 10px; font-weight: 800; color: #be123c; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid #fecdd3;">Statutory &amp; Deductions</div>
                                <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                                    <tr><td style="padding: 5px 12px; color:#be123c;">LOP Deduction (${esc(p.lopDays || 0)}d)</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#be123c;">-${esc(fmt(p.lopDeduction))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#be123c;">EPF (Employee)</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#be123c;">-${esc(fmt(p.pfDeduction))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#be123c;">ESI</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#be123c;">-${esc(fmt(p.esiDeduction))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#be123c;">Professional Tax (PT)</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#be123c;">-${esc(fmt(p.ptDeduction))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#be123c;">Income Tax (TDS)</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#be123c;">-${esc(fmt(p.tdsDeduction))}</td></tr>
                                    <tr><td style="padding: 5px 12px; color:#be123c;">Other Deductions</td><td style="padding: 5px 12px; text-align:right; font-weight:700; color:#be123c;">-${esc(fmt(p.otherDeduction))}</td></tr>
                                </table>
                            </div>
                        </div>

                        <div style="margin: 0 24px 16px 24px; padding: 14px 18px; border-radius: 10px; background: #0f4c81; color: #ffffff; display: flex; justify-content: space-between; align-items: center;">
                            <div>
                                <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #bfdbfe;">Net In-Hand Payable</div>
                                <div style="font-size: 10px; color: #dbeafe; margin-top: 3px;">Monthly Gross: ${esc(fmt(p.baseSalary))} · Monthly CTC: ${esc(fmt(p.monthlyCtc || p.baseSalary))} · Annual CTC: ${esc(fmt(p.annualCtc || ((p.baseSalary || 0) * 12)))}</div>
                            </div>
                            <div style="font-size: 20px; font-weight: 900; letter-spacing: -0.02em;">${esc(fmt(p.netPay))}</div>
                        </div>

                        <div style="padding: 13px 24px; background: #f8fafc; border-top: 1px dashed #cbd5e1; display: flex; justify-content: space-between; align-items: center; gap: 12px;">
                            <div>
                                <div style="font-size: 10px; font-weight: 800; color: #0f4c81; text-transform: uppercase; letter-spacing: 0.06em;">✓ Electronically Signed &amp; System Verified</div>
                                <div style="font-size: 10px; font-weight: 600; color: #475569; margin-top: 2px;">This is a computer-generated payslip and does not require a wet ink signature.</div>
                            </div>
                            <div style="text-align: right; font-size: 9px; font-weight: 700; color: #64748b; text-transform: uppercase;">
                                Authorized Payroll System<br/>RevCentric Solutions
                            </div>
                        </div>
                    </div>
                `;
            },

            printPayslip(slip) {
                const p = slip || this.activePayslipModal;
                if (!p) return;
                const markup = this.buildPayslipPrintHTML(p);
                const safeName = String(p.memberName || p.empId || 'Employee').replace(/[^a-zA-Z0-9_-]+/g, '_');
                const monthYear = this.formatPayslipMonthYear(p);
                const docTitle = `${safeName}_Payslip_${monthYear}`;

                const oldFrame = document.getElementById('rc-payslip-print-frame');
                if (oldFrame) oldFrame.remove();

                const iframe = document.createElement('iframe');
                iframe.id = 'rc-payslip-print-frame';
                iframe.style.position = 'fixed';
                iframe.style.right = '0';
                iframe.style.bottom = '0';
                iframe.style.width = '0';
                iframe.style.height = '0';
                iframe.style.border = '0';
                document.body.appendChild(iframe);

                const idoc = iframe.contentWindow.document;
                idoc.open();
                idoc.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${docTitle}</title>
<style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 14mm 12mm; background: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; }
</style>
</head>
<body>
${markup}
</body>
</html>`);
                idoc.close();

                const prevTitle = document.title;
                document.title = docTitle;
                setTimeout(() => {
                    try {
                        iframe.contentWindow.focus();
                        iframe.contentWindow.print();
                    } finally {
                        setTimeout(() => {
                            document.title = prevTitle;
                            iframe.remove();
                        }, 1000);
                    }
                }, 200);
            },

            async downloadPayslipPDF(slip) {
                const p = slip || this.activePayslipModal;
                if (!p) return;

                if (!window.html2pdf) {
                    this.showNote('Loading PDF generator...', 'success');
                    await new Promise((resolve, reject) => {
                        const existing = document.querySelector('script[src*="html2pdf"]');
                        if (existing) {
                            if (window.html2pdf) return resolve();
                            existing.addEventListener('load', resolve, { once: true });
                            existing.addEventListener('error', reject, { once: true });
                            return;
                        }
                        const s = document.createElement('script');
                        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
                        s.async = true;
                        s.onload = resolve;
                        s.onerror = reject;
                        document.head.appendChild(s);
                    }).catch(() => {});
                }

                if (!window.html2pdf) {
                    return this.showNote('Failed to load PDF engine. Please check your connection.', 'error');
                }

                document.querySelectorAll('.rc-pdf-capture-overlay').forEach(el => el.remove());

                const overlay = document.createElement('div');
                overlay.className = 'rc-pdf-capture-overlay';
                overlay.style.position = 'fixed';
                overlay.style.inset = '0';
                overlay.style.background = 'rgba(15, 23, 42, 0.55)';
                overlay.style.zIndex = '999999';
                overlay.style.display = 'flex';
                overlay.style.alignItems = 'flex-start';
                overlay.style.justifyContent = 'center';
                overlay.style.padding = '16px';
                overlay.style.overflow = 'hidden';

                const wrapper = document.createElement('div');
                wrapper.style.width = '740px';
                wrapper.style.padding = '10px';
                wrapper.style.background = '#ffffff';
                wrapper.innerHTML = this.buildPayslipPrintHTML(p);
                overlay.appendChild(wrapper);
                document.body.appendChild(overlay);

                await new Promise(r => requestAnimationFrame(() => setTimeout(r, 120)));

                try {
                    const safeName = String(p.memberName || p.empId || 'Employee').replace(/[^a-zA-Z0-9_-]+/g, '_');
                    const monthYear = this.formatPayslipMonthYear(p);
                    const fileName = `${safeName}_Payslip_${monthYear}.pdf`;

                    const worker = window.html2pdf().set({
                        margin: [6, 6, 6, 6],
                        filename: fileName,
                        image: { type: 'jpeg', quality: 0.98 },
                        html2canvas: {
                            scale: 2,
                            useCORS: true,
                            logging: false,
                            backgroundColor: '#ffffff'
                        },
                        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
                    }).from(wrapper);

                    await worker.save();
                    this.showNote(`Downloaded ${fileName}`, 'success');
                } catch (err) {
                    logDebug('Payslip PDF generation error:', err);
                    this.showNote('PDF download failed: ' + (err?.message || 'Unknown error'), 'error');
                } finally {
                    overlay.remove();
                }
            },

            // ================= CLOUD SYNC FOR HR SUITE V2 =================
            async syncHRSuiteV2() {
                const isPrivileged = this.hasHRHubAdminAccess() || this.hasWriteAccess('members') || this.hasWriteAccess('summary');
                const myId = this.userSession?.id || '';

                const pull = async (table, orderCol = null, scopeMode = null) => {
                    try {
                        if (!isPrivileged) {
                            if (scopeMode === 'skip') return [];
                            if (scopeMode && !myId) return [];
                        }
                        let q = this.supabase.from(table).select('*');
                        if (!isPrivileged && scopeMode && myId) {
                            if (scopeMode === 'swap') {
                                q = q.or(`requester_id.eq.${myId},target_id.eq.${myId}`);
                            } else {
                                q = q.eq(scopeMode, myId);
                            }
                        }
                        if (orderCol) q = q.order(orderCol, { ascending: false }).limit(200);
                        const { data, error } = await q;
                        return error ? null : (data || []);
                    } catch {
                        return null;
                    }
                };

                const pullConfigFallback = async () => {
                    try {
                        const { data, error } = await this.supabase
                            .from('system_config')
                            .select('key, value')
                            .eq('key', 'company_address');
                        if (error || !data) return {};
                        const map = {};
                        data.forEach(row => { map[row.key] = row.value; });
                        if (typeof map.company_address === 'string') {
                            this.companyAddress = map.company_address;
                            this.companyAddressDraft = map.company_address;
                            writeLocal('company_address', map.company_address);
                        }
                        return map;
                    } catch (e) {
                        logDebug('Company address pull skipped:', e);
                        return {};
                    }
                };

                const [cfgMap, profs, ctcScheds, hist, goals, revs, exps, assets, jobs, cands, trns, survs, resps, tix, slips, swaps] = await Promise.all([
                    pullConfigFallback(),
                    pull('member_profiles', null, 'member_id'),
                    pull('ctc_schedules', 'effective_from', 'member_id'),
                    pull('job_history', 'effective_date', 'member_id'),
                    pull('performance_goals', 'updated_at', 'member_id'),
                    pull('performance_reviews', 'updated_at', 'member_id'),
                    pull('expense_claims', 'created_at', 'member_id'),
                    pull('company_assets', 'updated_at', 'assigned_member_id'),
                    pull('job_openings', 'created_at', 'skip'),
                    pull('candidates', 'created_at', 'skip'),
                    pull('training_assignments', 'created_at', 'member_id'),
                    pull('pulse_surveys', 'created_at'),
                    pull('pulse_responses', 'created_at'),
                    pull('hr_tickets', 'created_at', 'member_id'),
                    pull('payslips', 'generated_at', 'member_id'),
                    pull('shift_swaps', 'created_at', 'swap')
                ]);

                const applyList = (table, prop, dbRows, mapper, scopeFilter = null) => {
                    if (Array.isArray(dbRows) && dbRows.length > 0) {
                        this[prop] = dbRows.map(mapper);
                        writeLocal(table, this[prop]);
                    } else if (Array.isArray(cfgMap[`hrv2_${table}`])) {
                        const raw = cfgMap[`hrv2_${table}`];
                        this[prop] = (!isPrivileged && scopeFilter) ? raw.filter(scopeFilter) : raw;
                        writeLocal(table, this[prop]);
                    } else if (Array.isArray(dbRows)) {
                        this[prop] = [];
                    }
                };

                const cfgProfs = (cfgMap.hrv2_member_profiles && typeof cfgMap.hrv2_member_profiles === 'object') ? cfgMap.hrv2_member_profiles : {};
                if (Array.isArray(profs) && profs.length > 0) {
                    const map = isPrivileged ? { ...this.memberProfiles } : {};
                    profs.forEach(p => {
                        const fb = cfgProfs[p.member_id] || {};
                        map[p.member_id] = {
                            email: p.email || '', phone: p.phone || '', address: p.address || '',
                            employmentType: p.employment_type || 'Full-Time', probationEnd: p.probation_end || '',
                            emergencyName: p.emergency_name || '', emergencyRelation: p.emergency_relation || '',
                            emergencyPhone: p.emergency_phone || '', bankName: p.bank_name || '',
                            bankAccountLast4: p.bank_account_last4 || '',
                            bankIfsc: p.bank_ifsc ?? fb.bankIfsc ?? '',
                            uanNumber: p.uan_number ?? fb.uanNumber ?? '',
                            taxId: p.tax_id || '',
                            baseSalary: Number(p.base_salary || 0), currency: p.currency || 'INR',
                            basicPay: Number(p.basic_pay ?? fb.basicPay ?? 0),
                            hraPay: Number(p.hra_pay ?? fb.hraPay ?? 0),
                            specialAllowance: Number(p.special_allowance ?? fb.specialAllowance ?? 0),
                            otherAllowance: Number(p.other_allowance ?? fb.otherAllowance ?? 0),
                            employerContribution: Number(p.employer_contribution ?? fb.employerContribution ?? 0),
                            pfDeduction: Number(p.pf_deduction ?? fb.pfDeduction ?? 0),
                            esiDeduction: Number(p.esi_deduction ?? fb.esiDeduction ?? 0),
                            ptDeduction: Number(p.pt_deduction ?? fb.ptDeduction ?? 0),
                            tdsDeduction: Number(p.tds_deduction ?? fb.tdsDeduction ?? 0),
                            otherDeduction: Number(p.other_deduction ?? fb.otherDeduction ?? 0),
                            pfEnabled: p.pf_enabled !== undefined ? !!p.pf_enabled : (fb.pfEnabled !== false),
                            esiEnabled: p.esi_enabled !== undefined ? !!p.esi_enabled : (fb.esiEnabled !== false),
                            ptEnabled: p.pt_enabled !== undefined ? !!p.pt_enabled : (fb.ptEnabled !== false)
                        };
                    });
                    this.memberProfiles = map;
                    writeLocal('member_profiles', map);
                } else if (cfgMap.hrv2_member_profiles && typeof cfgMap.hrv2_member_profiles === 'object') {
                    const src = cfgMap.hrv2_member_profiles;
                    const scoped = isPrivileged ? src : (myId && src[myId] ? { [myId]: src[myId] } : {});
                    this.memberProfiles = scoped;
                    writeLocal('member_profiles', scoped);
                }

                applyList('ctc_schedules', 'ctcSchedules', ctcScheds, s => ({
                    id: s.id, memberId: s.member_id, memberName: s.member_name || '',
                    revisionLabel: s.revision_label || 'CTC Schedule',
                    effectiveFrom: s.effective_from || '', effectiveTo: s.effective_to || '',
                    currency: s.currency || 'INR', baseSalary: Number(s.base_salary || 0),
                    basicPay: Number(s.basic_pay || 0), hraPay: Number(s.hra_pay || 0),
                    specialAllowance: Number(s.special_allowance || 0), otherAllowance: Number(s.other_allowance || 0),
                    employerContribution: Number(s.employer_contribution || 0),
                    pfDeduction: Number(s.pf_deduction || 0), esiDeduction: Number(s.esi_deduction || 0),
                    ptDeduction: Number(s.pt_deduction || 0), tdsDeduction: Number(s.tds_deduction || 0),
                    otherDeduction: Number(s.other_deduction || 0),
                    pfEnabled: true, esiEnabled: true, ptEnabled: true
                }), s => s.memberId === myId);

                applyList('job_history', 'jobHistory', hist, h => ({
                    id: h.id, memberId: h.member_id, memberName: h.member_name, changeType: h.change_type,
                    effectiveDate: h.effective_date, role: h.role, dept: h.dept, baseSalary: Number(h.base_salary || 0),
                    notes: h.notes || '', createdBy: h.created_by || ''
                }), h => h.memberId === myId);

                applyList('performance_goals', 'performanceGoals', goals, g => ({
                    id: g.id, memberId: g.member_id, memberName: g.member_name, cycle: g.cycle,
                    title: g.title, description: g.description || '', progress: Number(g.progress || 0),
                    status: g.status, dueDate: g.due_date || ''
                }), g => g.memberId === myId);

                applyList('performance_reviews', 'performanceReviews', revs, r => ({
                    id: r.id, memberId: r.member_id, memberName: r.member_name, dept: r.dept, cycle: r.cycle,
                    selfRating: Number(r.self_rating || 0), selfFeedback: r.self_feedback || '',
                    managerRating: Number(r.manager_rating || 0), managerFeedback: r.manager_feedback || '',
                    reviewerName: r.reviewer_name || '', status: r.status
                }), r => r.memberId === myId);

                applyList('expense_claims', 'expenseClaims', exps, e => ({
                    id: e.id, memberId: e.member_id, empId: e.emp_id, memberName: e.member_name, dept: e.dept,
                    expenseDate: e.expense_date, category: e.category, amount: Number(e.amount || 0),
                    currency: e.currency || 'INR', receiptUrl: e.receipt_url || '', description: e.description || '',
                    status: e.status, reviewedByName: e.reviewed_by_name || '', reviewedAt: e.reviewed_at
                }), e => e.memberId === myId);

                applyList('company_assets', 'companyAssets', assets, a => ({
                    id: a.id, assetTag: a.asset_tag, assetType: a.asset_type, model: a.model,
                    serialNumber: a.serial_number || '', assignedMemberId: a.assigned_member_id || '',
                    assignedMemberName: a.assigned_member_name || '', assignedDate: a.assigned_date || '',
                    returnDate: a.return_date || '', condition: a.condition || 'Good', status: a.status, notes: a.notes || ''
                }), a => a.assignedMemberId === myId);

                applyList('job_openings', 'jobOpenings', jobs, j => ({
                    id: j.id, title: j.title, dept: j.dept, role: j.role,
                    openings: Number(j.openings || 1), priority: j.priority || 'Normal', status: j.status
                }), () => false);

                applyList('candidates', 'candidates', cands, c => ({
                    id: c.id, jobId: c.job_id, jobTitle: c.job_title, dept: c.dept, role: c.role,
                    fullName: c.full_name, email: c.email || '', phone: c.phone || '',
                    stage: c.stage, rating: Number(c.rating || 0), notes: c.notes || '', convertedEmpId: c.converted_emp_id || ''
                }), () => false);

                applyList('training_assignments', 'trainingAssignments', trns, t => ({
                    id: t.id, memberId: t.member_id, memberName: t.member_name, courseTitle: t.course_title,
                    category: t.category, courseUrl: t.course_url || '', dueDate: t.due_date || '',
                    status: t.status, score: t.score, completedAt: t.completed_at
                }), t => t.memberId === myId);

                applyList('pulse_surveys', 'pulseSurveys', survs, s => ({
                    id: s.id, question: s.question, active: s.active, createdBy: s.created_by, createdAt: s.created_at
                }));

                applyList('pulse_responses', 'pulseResponses', resps, r => ({
                    id: r.id, surveyId: r.survey_id, memberId: r.member_id, score: Number(r.score || 0),
                    comment: r.comment || '', isAnonymous: !!r.is_anonymous, createdAt: r.created_at
                }));

                applyList('hr_tickets', 'hrTickets', tix, t => ({
                    id: t.id, memberId: t.member_id, memberName: t.member_name, dept: t.dept,
                    category: t.category, priority: t.priority, subject: t.subject, description: t.description || '',
                    isAnonymous: !!t.is_anonymous, status: t.status, resolutionNote: t.resolution_note || '',
                    resolvedBy: t.resolved_by || '', createdAt: t.created_at
                }), t => t.memberId === myId);

                const cfgSlipById = {};
                if (Array.isArray(cfgMap.hrv2_payslips)) {
                    cfgMap.hrv2_payslips.forEach(s => { cfgSlipById[s.id] = s; });
                }
                applyList('payslips', 'payslips', slips, p => {
                    const fb = cfgSlipById[p.id] || {};
                    const base = Number(p.base_salary || 0);
                    const basic = Number(p.basic_pay ?? fb.basicPay ?? 0);
                    const hra = Number(p.hra_pay ?? fb.hraPay ?? 0);
                    const special = Number(p.special_allowance ?? fb.specialAllowance ?? 0);
                    const otherAllow = Number(p.other_allowance ?? fb.otherAllowance ?? 0);
                    const employerContrib = Number(p.employer_contribution ?? fb.employerContribution ?? 0);
                    const pf = Number(p.pf_deduction ?? fb.pfDeduction ?? 0);
                    const esi = Number(p.esi_deduction ?? fb.esiDeduction ?? 0);
                    const pt = Number(p.pt_deduction ?? fb.ptDeduction ?? 0);
                    const tds = Number(p.tds_deduction ?? fb.tdsDeduction ?? 0);
                    const otherDed = Number(p.other_deduction ?? fb.otherDeduction ?? 0);
                    const totalTax = Number(p.tax_deduction || (pf + esi + pt + tds + otherDed));
                    const monthlyCtc = Number(p.monthly_ctc ?? fb.monthlyCtc ?? (Math.max(base, basic + hra + special + otherAllow) + employerContrib));
                    const annualCtc = Number(p.annual_ctc ?? fb.annualCtc ?? (monthlyCtc * 12));
                    return {
                        id: p.id, month: p.month,
                        startDate: p.start_date || fb.startDate || `${p.month}-01`,
                        endDate: p.end_date || fb.endDate || `${p.month}-28`,
                        ctcEffectiveFrom: p.ctc_effective_from || fb.ctcEffectiveFrom || p.start_date || `${p.month}-01`,
                        ctcEffectiveTo: p.ctc_effective_to || fb.ctcEffectiveTo || '',
                        matchedSlabSummary: p.matched_slab_summary || fb.matchedSlabSummary || '',
                        memberId: p.member_id, empId: p.emp_id, memberName: p.member_name,
                        dept: p.dept, role: p.role, baseSalary: base,
                        basicPay: basic, hraPay: hra, specialAllowance: special, otherAllowance: otherAllow,
                        employerContribution: employerContrib, monthlyCtc, annualCtc,
                        payableDays: Number(p.payable_days || 0), totalDays: Number(p.total_days || 30),
                        lopDays: Number(p.lop_days || 0), lopDeduction: Number(p.lop_deduction || 0),
                        overtimeHours: Number(p.overtime_hours || 0), overtimePay: Number(p.overtime_pay || 0),
                        expenseReimbursement: Number(p.expense_reimbursement || 0),
                        pfDeduction: pf, esiDeduction: esi, ptDeduction: pt, tdsDeduction: tds, otherDeduction: otherDed,
                        taxDeduction: totalTax,
                        netPay: Number(p.net_pay || 0), currency: p.currency || 'INR', status: p.status
                    };
                }, p => p.memberId === myId);

                applyList('shift_swaps', 'shiftSwaps', swaps, s => ({
                    id: s.id, requesterId: s.requester_id, requesterName: s.requester_name,
                    targetId: s.target_id, targetName: s.target_name, dept: s.dept, swapDate: s.swap_date,
                    requesterShift: s.requester_shift, targetShift: s.target_shift, reason: s.reason || '',
                    status: s.status, reviewedByName: s.reviewed_by_name || ''
                }), s => s.requesterId === myId || s.targetId === myId);

                this.loadProfileForm(this.userSession?.id);
                this.initPayslipFeeder(this.userSession?.id);
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('members') && this.hrTab === 'profile') this.hrTab = 'myprofile';
            }
        };

        Object.defineProperties(app, Object.getOwnPropertyDescriptors(suite));

        // Chain syncUserData
        app.syncUserData = async function (silent = false) {
            await prev.syncUserData.call(this, silent);
            await this.syncHRSuiteV2();
        };

        // Extend Inbox alert badge count only for actionable items the user has permission to handle
        Object.defineProperty(app, 'totalInboxAlerts', {
            configurable: true,
            get() {
                const baseCount = prev.totalInboxAlertsDesc?.get ? prev.totalInboxAlertsDesc.get.call(this) : 0;
                let extra = 0;
                if (this.hasHRHubAdminAccess() || this.hasWriteAccess('record') || this.hasWriteAccess('members')) {
                    extra += (this.pendingExpenseClaims || []).length + (this.pendingShiftSwaps || []).length;
                }
                if (this.hasHRHubAdminAccess()) {
                    extra += (this.openHrTicketsCount || 0);
                }
                if (this.hasHRHubAdminAccess() || this.hasWriteAccess('members')) {
                    extra += (this.unreturnedExitedAssets || []).length;
                }
                return baseCount + extra;
            }
        });

        return app;
    };
})();
