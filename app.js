// A fresh batch belongs to one signed-in user. Only SELECT queries use this helper.
// No raw server messages, request URLs or personal data are kept in the status panel.
function rcReadBatch(model) {
    const owner=model.sessionScope, active=()=>model.sessionScope===owner;
    const issues=new Map();
    const labels={
        rules:'Access settings',leave_requests:'Leave requests',holidays:'Holidays',member_ytd_stats:'Leave balances',
        attendance:'Attendance',punch_logs:'Punch times',break_logs:'Break log',captcha_logs:'Verification history',
        audit_logs:'Audit history',comp_off_requests:'Payroll history',employee_documents:'Employee documents',
        employee_checklists:'Employee checklists',kudos_feed:'Team kudos',policy_acknowledgements:'Policy acknowledgements',
        production_logs:'Production logs',member_profiles:'Employee profiles',ctc_schedules:'Compensation',
        job_history:'Job history',performance_goals:'Goals',performance_reviews:'Performance reviews',
        expense_claims:'Expenses',company_assets:'Equipment',job_openings:'Job openings',candidates:'Candidates',
        training_assignments:'Training',pulse_surveys:'Surveys',pulse_responses:'Survey responses',hr_tickets:'HR tickets',
        payslips:'Payslips',shift_swaps:'Shift swaps',core:'Attendance records',workspace:'Workspace'
    };
    const classify=(error,status)=>{
        const code=String(error?.code||'');
        const http=Number(status||error?.status)||0;
        const ref=/^(?:PGRST\d{3}|[0-9]{2}[A-Z0-9]{3})$/.test(code)?code:http>=400&&http<=599?'HTTP '+http:'';
        let reason='Unable to load',retry=false;
        if(http===401||['PGRST301','PGRST303'].includes(code))reason='Session expired or unauthorized';
        else if(http===403||code==='42501')reason='Access denied';
        else if(http===404||code==='42P01'||code==='PGRST205')reason='Data source unavailable';
        else if(['42703','PGRST204'].includes(code))reason='Field unavailable';
        else if(http===429)reason='Too many requests. Try again shortly';
        else if(http===408||http>=500||status===0||/failed to fetch|networkerror|network request failed|timed out/i.test(error?.message||'')){
            reason=http>=500?'Service unavailable':'Connection interrupted';
            retry=true;
        }
        return {reason,ref,retry};
    };
    const flag=(key,error,status)=>{
        const info=classify(error,status);
        issues.set(key,{section:labels[key]||'Workspace',reason:info.reason,code:info.ref});
    };
    async function read(key,query) {
        for(let attempt=0;attempt<2;attempt++){
            if(!active())return {data:null,error:true};
            let response;
            try{response=await query()}catch(error){response={error}}
            if(!response?.error && Array.isArray(response?.data))return response;
            const error=response?.error||{},status=response?.status;
            if(!attempt&&active()&&navigator.onLine!==false&&classify(error,status).retry){
                await new Promise(resolve=>setTimeout(resolve,350));
                continue;
            }
            flag(key,error,status);
            return {data:null,error};
        }
    }
    return {active,read,flag,problems:()=>Array.from(issues.values()).sort((a,b)=>a.section.localeCompare(b.section))};
}

const FULL_SHIFT_MINS = 480;

const STATUS_RULES = Object.freeze({
    p:    { requiredMins: 480, targetFactor: 1,   breakFactor: 1,   present: 1,   leave: 0,   perm: 0, co: 0, lop: 0,     wfh: 0, holiday: 0, protected: false },
    wfh:  { requiredMins: 480, targetFactor: 1,   breakFactor: 1,   present: 1,   leave: 0,   perm: 0, co: 0, lop: 0,     wfh: 1, holiday: 0, protected: false },
    '1p': { requiredMins: 420, targetFactor: 7/8, breakFactor: 1,   present: 1,   leave: 0,   perm: 1, co: 0, lop: 0,     wfh: 0, holiday: 0, protected: false },
    '2p': { requiredMins: 360, targetFactor: 6/8, breakFactor: 1,   present: 1,   leave: 0,   perm: 2, co: 0, lop: 0,     wfh: 0, holiday: 0, protected: false },
    h:    { requiredMins: 240, targetFactor: 0.5, breakFactor: 0.5, present: 0.5, leave: 0.5, perm: 0, co: 0, lop: 0,     wfh: 0, holiday: 0, protected: false },
    a:    { requiredMins: 0,   targetFactor: 0,   breakFactor: 0,   present: 0,   leave: 1,   perm: 0, co: 0, lop: 0,     wfh: 0, holiday: 0, protected: true  },
    co:   { requiredMins: 0,   targetFactor: 0,   breakFactor: 0,   present: 0,   leave: 0,   perm: 0, co: 1, lop: 0,     wfh: 0, holiday: 0, protected: true  },
    fh:   { requiredMins: 0,   targetFactor: 0,   breakFactor: 0,   present: 0,   leave: 0,   perm: 0, co: 0, lop: 0,     wfh: 0, holiday: 1, protected: true  },
    w:    { requiredMins: 0,   targetFactor: 0,   breakFactor: 0,   present: 0,   leave: 0,   perm: 0, co: 0, lop: 0,     wfh: 0, holiday: 0, protected: true  },
    lop:  { requiredMins: 0,   targetFactor: 0,   breakFactor: 0,   present: 0,   leave: 0,   perm: 0, co: 0, lop: 1,     wfh: 0, holiday: 0, protected: true  },
    loph: { requiredMins: 240, targetFactor: 0.5, breakFactor: 0.5, present: 0.5, leave: 0,   perm: 0, co: 0, lop: 0.5,   wfh: 0, holiday: 0, protected: false },
    lop2: { requiredMins: 360, targetFactor: 6/8, breakFactor: 1,   present: 1,   leave: 0,   perm: 0, co: 0, lop: 0.25,  wfh: 0, holiday: 0, protected: false },
    lop1: { requiredMins: 420, targetFactor: 7/8, breakFactor: 1,   present: 1,   leave: 0,   perm: 0, co: 0, lop: 0.125, wfh: 0, holiday: 0, protected: false }
});

const getStatusRule = (code) => STATUS_RULES[code] || null;
const getRequiredMinsForStatusCode = (code) => (getStatusRule(code) ? getStatusRule(code).requiredMins : FULL_SHIFT_MINS);

const getLopPenaltyFromShortage = (activeMins, status) => {
    const rule = getStatusRule(status) || STATUS_RULES.p;
    if (rule.protected) return null;
    const shortage = rule.requiredMins - Math.max(0, Number(activeMins || 0));
    if (shortage <= 0) return null;
    if (shortage >= 240) return 'lop';
    if (shortage >= 120) return 'loph';
    if (shortage >= 60) return 'lop2';
    return 'lop1';
};

const getLopWarningFromShortage = (activeMins, status) => {
    const rule = getStatusRule(status) || STATUS_RULES.p;
    if (rule.protected) return null;
    const shortage = rule.requiredMins - Math.max(0, Number(activeMins || 0));
    const code = getLopPenaltyFromShortage(activeMins, status);
    if (!code) return null;
    const labels = {
        lop: `Full Day LOP (${shortage}m short of required shift)`,
        loph: `Half Day LOP (${shortage}m short of required shift)`,
        lop2: `2 HR LOP (${shortage}m short of required shift)`,
        lop1: `1 HR LOP (${shortage}m short of required shift)`
    };
    return labels[code];
};

window.attendanceApp = () => {
    let timeDrift = 0;

    // Reusable Intl formatters (avoids constructing 4+ objects every second)
    const fmtISTTimeFull = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    });
    const fmtESTTimeFull = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    });
    const fmtCSTTimeFull = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    });
    const fmtISTDateFull = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata', weekday: 'short', year: 'numeric', month: 'short', day: 'numeric'
    });
    const fmtISTTimeShort = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true
    });

    const YTD_SNAPSHOT_REGEX = /\s*\[\[YTD_AVAIL:([^|\]]*)\|([^\]]*)\]\]\s*$/;

    const parseLeaveSnapshot = (l) => {
        let rawReason = l.reason || '';
        let ytdLeaveAvail = (l.ytd_leave_avail !== undefined && l.ytd_leave_avail !== null && l.ytd_leave_avail !== '')
            ? Number(l.ytd_leave_avail) : null;
        let ytdPermAvail = (l.ytd_perm_avail !== undefined && l.ytd_perm_avail !== null && l.ytd_perm_avail !== '')
            ? Number(l.ytd_perm_avail) : null;

        const match = rawReason.match(YTD_SNAPSHOT_REGEX);
        if (match) {
            if (ytdLeaveAvail === null && match[1] !== '') {
                const parsedLv = Number(match[1]);
                if (!Number.isNaN(parsedLv)) ytdLeaveAvail = parsedLv;
            }
            if (ytdPermAvail === null && match[2] !== '') {
                const parsedPrm = Number(match[2]);
                if (!Number.isNaN(parsedPrm)) ytdPermAvail = parsedPrm;
            }
            rawReason = rawReason.replace(YTD_SNAPSHOT_REGEX, '').trim();
        }
        return { cleanReason: rawReason, ytdLeaveAvail, ytdPermAvail };
    };

    const RC_CONFIG = Object.freeze({
        IST_OFFSET_MS: 19800000,
        IST_TIMEZONE: 'Asia/Kolkata',
        EST_TIMEZONE: 'America/New_York',
        CST_TIMEZONE: 'America/Chicago',
        TRUE_TIME_SYNC_MS: 15 * 60 * 1000,
        LOCKOUT_MS: 30 * 1000,
        IDLE_TIMEOUT_MS: 5 * 60 * 1000,
        CAPTCHA_TIMEOUT_SEC: 120,
        DEBUG: false,
        CDN: Object.freeze({
            CHART_JS: {
                url: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js',
                integrity: ''
            },
            XLSX: {
                url: 'https://cdn.sheetjs.com/xlsx-0.20.1/package/dist/xlsx.full.min.js',
                integrity: ''
            },
            HTML2PDF: {
                url: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
                integrity: ''
            }
        })
    });

    const logDebug = (...args) => {
        if (RC_CONFIG.DEBUG && typeof window !== 'undefined' && window.console) {
            window.console.warn(...args);
        }
    };

    const scriptLoadCache = new Map();
    const loadScriptOnce = (src, integrity = '') => {
        if (scriptLoadCache.has(src)) return scriptLoadCache.get(src);
        const p = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            if (integrity) {
                s.integrity = integrity;
                s.crossOrigin = 'anonymous';
            }
            s.onload = () => resolve(true);
            s.onerror = () => {
                scriptLoadCache.delete(src);
                reject(new Error(`Failed to load ${src}`));
            };
            document.head.appendChild(s);
        });
        scriptLoadCache.set(src, p);
        return p;
    };

    const ensureChartJS = async () => {
        if (!window.Chart) {
            try {
                await loadScriptOnce(RC_CONFIG.CDN.CHART_JS.url, RC_CONFIG.CDN.CHART_JS.integrity);
                if (window.Chart) {
                    Chart.defaults.color = '#64748b';
                    Chart.defaults.font.family = 'Outfit';
                }
            } catch (e) {
                logDebug('Chart.js lazy-load failed:', e);
                return false;
            }
        }
        return !!window.Chart;
    };

    const ensureXLSX = async () => {
        if (!window.XLSX) {
            try {
                await loadScriptOnce(RC_CONFIG.CDN.XLSX.url, RC_CONFIG.CDN.XLSX.integrity);
            } catch (e) {
                logDebug('SheetJS lazy-load failed:', e);
                return false;
            }
        }
        return !!window.XLSX;
    };

    const parseTimeToMins = (str) => {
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

    const _memoCache = new Map();
    let _memoClearScheduled = false;
    const invalidateMemo = () => _memoCache.clear();
    const memoizeFrame = (key, deps, computeFn) => {
        const entry = _memoCache.get(key);
        if (entry && entry.deps.length === deps.length && entry.deps.every((v, i) => v === deps[i])) {
            return entry.value;
        }
        const value = computeFn();
        _memoCache.set(key, { deps, value });
        if (!_memoClearScheduled) {
            _memoClearScheduled = true;
            setTimeout(() => {
                _memoCache.clear();
                _memoClearScheduled = false;
            }, 0);
        }
        return value;
    };

    let _cachedNetInfo = null;
    let _cachedNetInfoAt = 0;

    const SUPABASE_URL_CONST = 'https://lpthzknjzmxwukwpvhii.supabase.co';
    const SUPABASE_KEY_CONST = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxwdGh6a25qem14d3Vrd3B2aGlpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUyMzczMDksImV4cCI6MjA5MDgxMzMwOX0.C3uuAVuw3kQWFYcwAFa37bTYbVGOC3DIAgqYpw2osbs';

    // Sample the server time from an ordinary, successful SDK response. A separate
    // request to the REST API root would require access to the schema endpoint.
    let nextClockSample=0;
    const fetchWithServerClock = async (input,init) => {
        const started=Date.now();
        const response=await globalThis.fetch(input,init);
        if(response.ok && started>=nextClockSample && Date.now()-started<2500){
            try{
                const url=String(response.url||input?.url||input);
                if(url.startsWith(SUPABASE_URL_CONST+'/')){
                    const stamp=Date.parse(response.headers.get('date')||'');
                    if(Number.isFinite(stamp)){
                        timeDrift=stamp-Date.now();
                        nextClockSample=Date.now()+RC_CONFIG.TRUE_TIME_SYNC_MS;
                    }
                }
            }catch{ /* An unreadable Date header must never interrupt a data request. */ }
        }
        return response;
    };

    const getNow = () => new Date(Date.now() + timeDrift);
    const getISTDate = (baseDate = getNow()) => new Date(baseDate.getTime() + 19800000);

    const getISTString = (date = getNow()) => {
        const ist = getISTDate(date);
        return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
    };

    const getISTDateObject = (date = getNow()) => {
        const ist = getISTDate(date);
        return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
    };

    const getISTTime24 = () => {
        const ist = getISTDate();
        return `${String(ist.getUTCHours()).padStart(2, '0')}:${String(ist.getUTCMinutes()).padStart(2, '0')}`;
    };

    const getCurrentTimeIST = () => fmtISTTimeShort.format(getNow());
    const generateSecureId = () => {
        if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        return Date.now().toString(36) + Math.random().toString(36).substring(2, 10);
    };
    if (typeof window !== 'undefined') {
        window.RCUtils = Object.assign(window.RCUtils || {}, {
            generateId: generateSecureId,
            parseTimeToMins,
            loadScriptOnce,
            logDebug,
            config: RC_CONFIG
        });
    }
    const fetchSecureApiTimeIST = async () => getCurrentTimeIST();

    const getGreetingFromDate = (istDate) => {
        const h = istDate.getUTCHours();
        return h < 12 ? 'Good Morning' : (h < 17 ? 'Good Afternoon' : 'Good Evening');
    };

    const initialToday = getISTString();
    const todayObj = getISTDateObject();
    const firstDayStr = getISTString(new Date(Date.UTC(todayObj.getUTCFullYear(), todayObj.getUTCMonth(), 1)));
    const lastDayStr = getISTString(new Date(Date.UTC(todayObj.getUTCFullYear(), todayObj.getUTCMonth() + 1, 0)));

    const isMobileDevice = () => {
        const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        const hasTouchScreen = (navigator.maxTouchPoints > 0) || ('ontouchstart' in window);
        const isSmallScreen = window.screen.width <= 1024;
        const isSpoofedMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
        return uaMobile || isSpoofedMac || (hasTouchScreen && isSmallScreen);
    };

    const clearAuthStorageOnly = () => {
        localStorage.removeItem('rc_admin_authenticated');
        localStorage.removeItem('rc_admin_pin');
        Object.keys(localStorage).forEach(k => {
            if (k.startsWith('sb-') || k.startsWith('rc_hrv2_') || k === 'rc_production_logs') {
                localStorage.removeItem(k);
            }
        });
        sessionStorage.clear();
    };

    return {
        theme: localStorage.getItem('appTheme') || 'light',
        showPortalCharts: true,
        portalDashPeriod: '30d',
        portalChartType: 'bar',
        originalAdminSession: null,
        isImpersonating: false,
        roleAccess: {},
        roleHierarchy: {},

        getRoleRank(roleName) {
            if (!roleName) return 999;
            const map = this.roleHierarchy || {};
            const explicit = Number(map[roleName]);
            if (!Number.isNaN(explicit) && explicit > 0) return explicit;
            const idx = (this.roles || []).findIndex(r => String(r).toLowerCase() === String(roleName).toLowerCase());
            return idx >= 0 ? idx + 1 : 999;
        },

        setRoleRank(roleName, rankVal) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const parsed = Math.max(1, parseInt(rankVal, 10) || 1);
            this.roleHierarchy = {
                ...(this.roleHierarchy || {}),
                [roleName]: parsed
            };
            invalidateMemo();
            this.upsertConfigCloud('role_hierarchy', this.roleHierarchy);
        },

        get rankedRoles() {
            return [...(this.roles || [])].sort((a, b) => {
                const diff = this.getRoleRank(a) - this.getRoleRank(b);
                return diff !== 0 ? diff : String(a).localeCompare(String(b));
            });
        },
        splitShiftEmps: [],
	prodExemptEmps: [],
        weekOffDays: [0, 6],
        leaveExpiryMode: 'year', // 'month' | 'year' (DOJ prorated)
        permExpiryMode: 'year',  // 'month' | 'year' (DOJ prorated)

        setLeaveExpiryMode(mode) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.leaveExpiryMode = mode === 'month' ? 'month' : 'year';
            invalidateMemo();
            this.upsertConfigCloud('leave_expiry_mode', this.leaveExpiryMode);
            this.showNote(`Leave expiry set to ${this.leaveExpiryMode === 'month' ? 'Monthly' : 'Yearly'} (DOJ prorated)`, 'success');
        },

        setPermExpiryMode(mode) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.permExpiryMode = mode === 'month' ? 'month' : 'year';
            invalidateMemo();
            this.upsertConfigCloud('perm_expiry_mode', this.permExpiryMode);
            this.showNote(`Permission expiry set to ${this.permExpiryMode === 'month' ? 'Monthly' : 'Yearly'} (DOJ prorated)`, 'success');
        },

        getMonthsActiveInYear(doj, targetYear, targetMonth1to12) {
            let monthsActiveThisYear = targetMonth1to12;
            if (doj) {
                const dojParts = String(doj).split('-');
                if (dojParts.length === 3) {
                    const dojY = parseInt(dojParts[0], 10);
                    const dojM = parseInt(dojParts[1], 10);
                    if (dojY === targetYear) monthsActiveThisYear = Math.max(1, targetMonth1to12 - dojM + 1);
                    else if (dojY > targetYear) monthsActiveThisYear = 0;
                }
            }
            return monthsActiveThisYear;
        },
        receivedWishes: [],
        systemBroadcastChannel: null,

        // Master Config inline editing states
        editingDept: null,
        editDeptValue: '',
        editingRole: null,
        editRoleValue: '',
        editingShift: null,
        editShiftForm: { name: '', inTime: '', outTime: '' },
        editingHolidayId: null,
        editHolidayForm: { id: '', name: '', date: '', dept: 'All' },

        calMonth: todayObj.getUTCMonth(),
        calYear: todayObj.getUTCFullYear(),
        selectedCalDate: initialToday,
        pinErrorShake: false,

        get monthName() {
            return new Date(Date.UTC(this.calYear, this.calMonth, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
        },

        get calendarDays() {
            return memoizeFrame('calendarDays', [
                this.calYear, this.calMonth, this.userSession?.id,
                this.punchLogs, this.attendanceData, this.members, this.holidayList
            ], () => {
                const year = this.calYear;
                const month = this.calMonth;
                const firstDay = new Date(Date.UTC(year, month, 1)).getUTCDay();
                const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
                const days = [];

                const mEvents = this.monthEvents || [];
                const eventsByDay = new Map();
                for (let i = 0; i < mEvents.length; i++) {
                    const ev = mEvents[i];
                    let entry = eventsByDay.get(ev.day);
                    if (!entry) {
                        entry = { hasBirthday: false, hasAnniversary: false };
                        eventsByDay.set(ev.day, entry);
                    }
                    if (ev.type === 'birthday') entry.hasBirthday = true;
                    else if (ev.type === 'anniversary') entry.hasAnniversary = true;
                }

                const userHolidays = this.individualStats?.holidays || [];
                const holidayDates = new Set(userHolidays.map(h => h.date));
                const uid = this.userSession?.id;
                const ymPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;

                for (let i = 0; i < firstDay; i++) {
                    days.push({ _key: `pad-${ymPrefix}${i}`, isEmpty: true });
                }
                for (let i = 1; i <= daysInMonth; i++) {
                    const dStr = ymPrefix + String(i).padStart(2, '0');
                    const evFlags = eventsByDay.get(i);
                    days.push({
                        _key: dStr,
                        isEmpty: false,
                        day: i,
                        dateStr: dStr,
                        log: uid ? this.punchLogs[dStr]?.[uid] : null,
                        status: uid ? this.attendanceData[dStr]?.[uid] : null,
                        hasBirthday: evFlags ? evFlags.hasBirthday : false,
                        hasAnniversary: evFlags ? evFlags.hasAnniversary : false,
                        hasHoliday: holidayDates.has(dStr)
                    });
                }
                return days;
            });
        },

        get upcomingHolidays() {
            if (!this.holidayList || !this.holidayList.length) return [];
            const tomorrow = getISTDateObject();
            tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
            const tomorrowStr = getISTString(tomorrow);
            const userDept = this.userSession?.dept;
            return this.holidayList.filter(h =>
                h.date === tomorrowStr && (h.dept === 'All' || !userDept || h.dept === userDept)
            );
        },
holidayThemeEnabled: localStorage.getItem('rc_holiday_theme') !== 'false',
holidayBannerDismissed: false,

toggleHolidayTheme() {
  this.holidayThemeEnabled = !this.holidayThemeEnabled;
  localStorage.setItem('rc_holiday_theme', String(this.holidayThemeEnabled));
  this.holidayBannerDismissed = false;
},

get activeHolidayTheme() {
  if (!this.holidayThemeEnabled) return null;

  const todayStr = this.initialToday || getISTString();
  const [, mStr, dStr] = todayStr.split('-');
  const mmdd = `${mStr}-${dStr}`;
  const userDept = this.userSession?.dept;

  // 1) Check exact match in the organization's Holiday Calendar first
  const orgHoliday = (this.holidayList || []).find(
    h => h.date === todayStr && (h.dept === 'All' || !userDept || h.dept === userDept)
  );

  // 2) Theme catalog (matches by keyword in holiday name OR fixed MM-DD dates)
  const themes = [
    {
      id: 'christmas',
      match: (name) => /christmas|xmas/i.test(name) || (mmdd >= '12-20' && mmdd <= '12-26'),
      title: 'Merry Christmas & Happy Holidays!',
      subtitle: 'Wishing you warmth, joy, and a restful holiday season.',
      badge: 'Christmas Theme',
      icon: '🎄',
      decor: '❄️',
      bgLight: 'linear-gradient(135deg, #f0fdf4 0%, #fef2f2 50%, #f8fafc 100%)',
      bgDark: 'linear-gradient(135deg, #071912 0%, #1c0c10 55%, #070b14 100%)',
      bannerClass: 'from-emerald-700 via-red-700 to-rose-700'
    },
    {
      id: 'newyear',
      match: (name) => /new\s*year/i.test(name) || (mmdd >= '12-29' || mmdd <= '01-03'),
      title: 'Happy New Year!',
      subtitle: 'Here is to a bright, productive, and successful year ahead.',
      badge: 'New Year Theme',
      icon: '🎆',
      decor: '✨',
      bgLight: 'linear-gradient(135deg, #eef2ff 0%, #fefce8 55%, #f8fafc 100%)',
      bgDark: 'linear-gradient(135deg, #0c1228 0%, #1a1608 55%, #070b14 100%)',
      bannerClass: 'from-indigo-700 via-violet-700 to-amber-600'
    },
    {
      id: 'diwali',
      match: (name) => /diwali|deepavali/i.test(name),
      title: 'Happy Diwali!',
      subtitle: 'May the festival of lights bring prosperity, peace, and happiness.',
      badge: 'Diwali Theme',
      icon: '🪔',
      decor: '✨',
      bgLight: 'linear-gradient(135deg, #fff7ed 0%, #fef3c7 55%, #faf5ff 100%)',
      bgDark: 'linear-gradient(135deg, #1f1106 0%, #1b0f26 55%, #070b14 100%)',
      bannerClass: 'from-amber-600 via-orange-600 to-purple-700'
    },
    {
      id: 'pongal',
      match: (name) => /pongal|sankranti|makar/i.test(name),
      title: 'Happy Pongal / Sankranti!',
      subtitle: 'Wishing you abundance, harvest joy, and good health.',
      badge: 'Harvest Theme',
      icon: '🌾',
      decor: '☀️',
      bgLight: 'linear-gradient(135deg, #fefce8 0%, #ecfccb 55%, #fff7ed 100%)',
      bgDark: 'linear-gradient(135deg, #1c1705 0%, #101a08 55%, #070b14 100%)',
      bannerClass: 'from-amber-600 via-yellow-600 to-emerald-700'
    },
    {
      id: 'independence',
      match: (name) => /independence|republic|july\s*4|4th of july/i.test(name),
      title: 'Happy National Holiday!',
      subtitle: 'Celebrating unity, pride, and progress together.',
      badge: 'Patriotic Theme',
      icon: '🇮🇳',
      decor: '🎉',
      bgLight: 'linear-gradient(135deg, #fff7ed 0%, #f8fafc 50%, #f0fdf4 100%)',
      bgDark: 'linear-gradient(135deg, #1c1106 0%, #0b1220 50%, #071912 100%)',
      bannerClass: 'from-orange-600 via-slate-700 to-emerald-700'
    }
  ];

  const holidayName = orgHoliday?.name || '';
  const matched = themes.find(t => t.match(holidayName));
  if (matched) {
    return {
      ...matched,
      title: orgHoliday ? `Happy ${orgHoliday.name}!` : matched.title,
      subtitle: orgHoliday
        ? `${orgHoliday.name} • ${orgHoliday.dept === 'All' ? 'All Departments' : orgHoliday.dept} • ${this.formatDate(orgHoliday.date)}`
        : matched.subtitle
    };
  }

  // Fallback for any other custom holiday entered in Master Config today
  if (orgHoliday) {
    return {
      id: 'custom-holiday',
      title: `Happy ${orgHoliday.name}!`,
      subtitle: `${orgHoliday.dept === 'All' ? 'All Departments' : orgHoliday.dept} • ${this.formatDate(orgHoliday.date)}`,
      badge: 'Company Holiday',
      icon: '🎉',
      decor: '🎊',
      bgLight: 'linear-gradient(135deg, #f5f3ff 0%, #fdf4ff 55%, #eef2f7 100%)',
      bgDark: 'linear-gradient(135deg, #150e26 0%, #220e21 55%, #070b14 100%)',
      bannerClass: 'from-violet-600 to-fuchsia-600'
    };
  }

  return null;
},

get activeHolidayBgStyle() {
  if (!this.activeHolidayTheme) return '';
  const bg = this.theme === 'dark' ? this.activeHolidayTheme.bgDark : this.activeHolidayTheme.bgLight;
  return `background-image: ${bg};`;
},

        async syncCalendar() {
            const targetMonthStart = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}-01`;
            if (targetMonthStart < this.scopeStartStr) {
                this.scopeStartStr = targetMonthStart;
            }
            await this.syncUserData(true);
            if(this.refreshFailed)return this.showNote('Incomplete refresh. Check sync status.','error');
            this.showNote(`Data Synced for ${this.monthName} ${this.calYear}`, "success");
        },

        getEventsForDate(dateStr) {
            if (!dateStr) return [];
            const d = Number(dateStr.split('-')[2]);
            const events = [];

            if (this.individualStats?.holidays) {
                this.individualStats.holidays.forEach(h => {
                    if (h.date === dateStr) {
                        events.push({
                            icon: '🏖️',
                            title: 'Holiday: ' + h.name,
                            color: 'text-violet-700 dark:text-violet-400',
                            bg: 'bg-violet-100/50 dark:bg-violet-900/40',
                            border: 'border-violet-200 dark:border-violet-800'
                        });
                    }
                });
            }

            const mEvents = this.monthEvents || [];
            for (let i = 0; i < mEvents.length; i++) {
                const e = mEvents[i];
                if (e.day === d) {
                    events.push({
                        icon: e.icon,
                        title: e.title + ': ' + e.member.name,
                        color: e.color,
                        bg: e.bg,
                        border: e.type === 'birthday' ? 'border-pink-200 dark:border-pink-900' : 'border-emerald-200 dark:border-emerald-900'
                    });
                }
            }

            return events;
        },

        getBreakIcon(type) {
            const icons = { 'Lunch': '🍱', 'Dinner': '🍽️', 'Tea': '☕', 'Bio': '🚻', 'Meeting': '🤝', 'Split Shift': '⏸️', 'Other': '🕒' };
            return icons[type] || '🕒';
        },

        get portalDashboardData() {
            const empty = {
                labels: [], activeSeries: [], breakSeries: [],
                totalActiveMins: 0, avgActiveMins: 0, avgBreakMins: 0,
                loggedDays: 0, compliancePct: 100, attendanceRatePct: 100,
                statusCounts: { present: 0, wfh: 0, perm: 0, leave: 0, holiday: 0, lop: 0 },
                weekdayPattern: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => ({ day, avgActive: 0, avgBreak: 0, days: 0 }))
            };
            if (!this.userSession) return empty;

            return memoizeFrame('portalDashboardData', [
                this.userSession?.id, this.portalDashPeriod, this.calYear, this.calMonth,
                this.punchLogs, this.attendanceData, this.liveMinuteTick
            ], () => {
                const uid = this.userSession.id;
                const period = this.portalDashPeriod || '30d';
                const activeShiftDate = this.getActiveShiftDate();
                const dateEntries = [];

                if (period === '7d' || period === '30d') {
                    const count = period === '7d' ? 7 : 30;
                    for (let i = count - 1; i >= 0; i--) {
                        const d = getISTDateObject();
                        d.setUTCDate(d.getUTCDate() - i);
                        dateEntries.push({
                            dStr: getISTString(d),
                            label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
                            dow: d.getUTCDay()
                        });
                    }
                } else if (period === 'mtd') {
                    const daysInMonth = new Date(Date.UTC(this.calYear, this.calMonth + 1, 0)).getUTCDate();
                    const ymPrefix = `${this.calYear}-${String(this.calMonth + 1).padStart(2, '0')}-`;
                    for (let i = 1; i <= daysInMonth; i++) {
                        const dStr = ymPrefix + String(i).padStart(2, '0');
                        if (dStr > this.initialToday && this.calYear === todayObj.getUTCFullYear() && this.calMonth === todayObj.getUTCMonth()) break;
                        const dt = new Date(Date.UTC(this.calYear, this.calMonth, i));
                        dateEntries.push({
                            dStr,
                            label: String(i),
                            dow: dt.getUTCDay()
                        });
                    }
                } else {
                    const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                    const maxMonth = (this.calYear === todayObj.getUTCFullYear()) ? (todayObj.getUTCMonth() + 1) : 12;
                    for (let m = 1; m <= maxMonth; m++) {
                        const daysInM = new Date(Date.UTC(this.calYear, m, 0)).getUTCDate();
                        const ymPrefix = `${this.calYear}-${String(m).padStart(2, '0')}-`;
                        for (let i = 1; i <= daysInM; i++) {
                            const dStr = ymPrefix + String(i).padStart(2, '0');
                            if (dStr > this.initialToday) break;
                            const dt = new Date(Date.UTC(this.calYear, m - 1, i));
                            dateEntries.push({ dStr, label: monthLabels[m - 1], monthIdx: m - 1, dow: dt.getUTCDay() });
                        }
                    }
                }

                const statusCounts = { present: 0, wfh: 0, perm: 0, leave: 0, holiday: 0, lop: 0 };
                const weekdayBuckets = Array.from({ length: 7 }, () => ({ act: 0, brk: 0, days: 0 }));
                const labels = [];
                const activeSeries = [];
                const breakSeries = [];
                const ytdBuckets = period === 'ytd'
                    ? Array.from({ length: 12 }, () => ({ act: 0, brk: 0, days: 0 }))
                    : null;

                let totalActiveMins = 0;
                let totalBreakMins = 0;
                let loggedDays = 0;
                let compliantBreakDays = 0;
                let recordedAttendanceDays = 0;
                let positiveAttendanceDays = 0;

                for (let i = 0; i < dateEntries.length; i++) {
                    const { dStr, label, dow, monthIdx } = dateEntries[i];
                    const st = this.attendanceData[dStr]?.[uid];
                    if (st) {
                        if (st === 'p') { statusCounts.present++; recordedAttendanceDays++; positiveAttendanceDays++; }
                        else if (st === 'wfh') { statusCounts.wfh++; recordedAttendanceDays++; positiveAttendanceDays++; }
                        else if (st === '1p') { statusCounts.perm += 1; recordedAttendanceDays++; positiveAttendanceDays++; }
                        else if (st === '2p') { statusCounts.perm += 2; recordedAttendanceDays++; positiveAttendanceDays++; }
                        else if (st === 'co') { statusCounts.present++; recordedAttendanceDays++; positiveAttendanceDays++; }
                        else if (st === 'a') { statusCounts.leave++; recordedAttendanceDays++; }
                        else if (st === 'h') { statusCounts.leave += 0.5; statusCounts.present += 0.5; recordedAttendanceDays++; positiveAttendanceDays += 0.5; }
                        else if (st === 'fh') { statusCounts.holiday++; }
                        else if (['lop', 'loph', 'lop1', 'lop2'].includes(st)) {
                            const lopWeight = st === 'lop' ? 1 : (st === 'loph' ? 0.5 : (st === 'lop1' ? 0.125 : 0.25));
                            statusCounts.lop += lopWeight;
                            recordedAttendanceDays++;
                            if (st !== 'lop') positiveAttendanceDays += (1 - lopWeight);
                        }
                    }

                    const log = this.punchLogs[dStr]?.[uid];
                    let actMins = 0;
                    let brkMins = 0;

                    if (log && log.in && (log.out || dStr === activeShiftDate)) {
                        actMins = this.getActiveMinsForLog(log, dStr);
                        brkMins = this.calculateTotalBreakMins(log.breaks);
                        if (actMins > 0) {
                            totalActiveMins += actMins;
                            totalBreakMins += brkMins;
                            loggedDays++;
                            if (brkMins <= 60) compliantBreakDays++;
                            const wdIdx = (dow + 6) % 7;
                            weekdayBuckets[wdIdx].act += actMins;
                            weekdayBuckets[wdIdx].brk += brkMins;
                            weekdayBuckets[wdIdx].days++;
                        }
                        if (ytdBuckets && monthIdx !== undefined && actMins > 0) {
                            ytdBuckets[monthIdx].act += actMins;
                            ytdBuckets[monthIdx].brk += brkMins;
                            ytdBuckets[monthIdx].days++;
                        }
                    }

                    if (period !== 'ytd') {
                        labels.push(label);
                        activeSeries.push(actMins);
                        breakSeries.push(brkMins);
                    }
                }

                if (period === 'ytd' && ytdBuckets) {
                    const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                    const maxMonth = (this.calYear === todayObj.getUTCFullYear()) ? (todayObj.getUTCMonth() + 1) : 12;
                    for (let m = 0; m < maxMonth; m++) {
                        labels.push(monthLabels[m]);
                        const b = ytdBuckets[m];
                        activeSeries.push(b.days ? Math.round(b.act / b.days) : 0);
                        breakSeries.push(b.days ? Math.round(b.brk / b.days) : 0);
                    }
                }

                const avgActiveMins = loggedDays ? Math.round(totalActiveMins / loggedDays) : 0;
                const avgBreakMins = loggedDays ? Math.round(totalBreakMins / loggedDays) : 0;
                const compliancePct = loggedDays ? Math.round((compliantBreakDays / loggedDays) * 100) : 100;
                const attendanceRatePct = recordedAttendanceDays ? Math.round((positiveAttendanceDays / recordedAttendanceDays) * 100) : 100;
                const wdNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
                const weekdayPattern = weekdayBuckets.map((b, idx) => ({
                    day: wdNames[idx],
                    avgActive: b.days ? Math.round(b.act / b.days) : 0,
                    avgBreak: b.days ? Math.round(b.brk / b.days) : 0,
                    days: b.days
                }));

                return {
                    labels,
                    activeSeries,
                    breakSeries,
                    totalActiveMins,
                    avgActiveMins,
                    avgBreakMins,
                    loggedDays,
                    compliancePct,
                    attendanceRatePct,
                    statusCounts: {
                        present: Number(statusCounts.present.toFixed(1)),
                        wfh: statusCounts.wfh,
                        perm: statusCounts.perm,
                        leave: Number(statusCounts.leave.toFixed(1)),
                        holiday: statusCounts.holiday,
                        lop: Number(statusCounts.lop.toFixed(2))
                    },
                    weekdayPattern
                };
            });
        },

        async renderUserCharts() {
            if (this.view !== 'portal' || !this.userSession) return;
            const ready = await ensureChartJS();
            if (!ready || this.view !== 'portal' || !this.userSession) return;

            const dash = this.portalDashboardData;
            const ACTIVE_TARGET = 480;
            const BREAK_LIMIT = 60;
            const chartMode = this.portalChartType === 'line' ? 'line' : 'bar';

            if (window.userPolarChart) { window.userPolarChart.destroy(); window.userPolarChart = null; }
            if (window.userBarChart) { window.userBarChart.destroy(); window.userBarChart = null; }
            if (window.userRadialChart) { window.userRadialChart.destroy(); window.userRadialChart = null; }

            const isDark = this.theme === 'dark';
            const fontColor = isDark ? '#cbd5e1' : '#475569';
            const gridColor = isDark ? 'rgba(51,65,85,0.45)' : 'rgba(203,213,225,0.6)';

            const ctxPolar = document.getElementById('polarChart');
            if (ctxPolar) {
                const sc = dash.statusCounts;
                window.userPolarChart = new Chart(ctxPolar, {
                    type: 'doughnut',
                    data: {
                        labels: ['Present', 'WFH', 'Perm (Hrs)', 'Leave', 'Holiday', 'LOP'],
                        datasets: [{
                            data: [sc.present, sc.wfh, sc.perm, sc.leave, sc.holiday, sc.lop],
                            backgroundColor: ['#0f4c81', '#2c6db2', '#f26522', '#f59e0b', '#8b5cf6', '#e11d48'],
                            borderColor: isDark ? '#121c2d' : '#ffffff',
                            borderWidth: 2
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        cutout: '62%',
                        plugins: {
                            legend: {
                                position: 'right',
                                labels: { color: fontColor, boxWidth: 10, usePointStyle: true, font: { family: 'Outfit', weight: '600', size: 11 } }
                            }
                        }
                    }
                });
            }

            const ctxBar = document.getElementById('barChart');
            if (ctxBar) {
                const labels = dash.labels;
                const activeVals = dash.activeSeries;
                const activeColors = activeVals.map(v => (v > 0 && v < ACTIVE_TARGET) ? '#e11d48' : '#0f4c81');
                const avgArr = Array(labels.length).fill(dash.avgActiveMins);
                const targetArr = Array(labels.length).fill(ACTIVE_TARGET);

                window.userBarChart = new Chart(ctxBar, {
                    type: chartMode,
                    data: {
                        labels,
                        datasets: [
                            {
                                type: chartMode,
                                label: 'Active (m)',
                                data: activeVals,
                                backgroundColor: chartMode === 'line' ? 'rgba(15, 76, 129, 0.14)' : activeColors,
                                borderColor: '#0f4c81',
                                borderWidth: chartMode === 'line' ? 2.5 : 0,
                                tension: 0.35,
                                fill: chartMode === 'line',
                                pointRadius: chartMode === 'line' ? 3 : 0,
                                pointBackgroundColor: activeColors,
                                borderRadius: 4,
                                barPercentage: 0.78,
                                categoryPercentage: 0.86,
                                order: 3
                            },
                            {
                                type: 'line',
                                label: `Avg (${this.formatBreakDisplay(dash.avgActiveMins)})`,
                                data: avgArr,
                                borderColor: '#f26522',
                                borderWidth: 2,
                                borderDash: [6, 4],
                                pointRadius: 0,
                                fill: false,
                                order: 2
                            },
                            {
                                type: 'line',
                                label: 'Target (8h)',
                                data: targetArr,
                                borderColor: '#10b981',
                                borderWidth: 1.75,
                                borderDash: [2, 3],
                                pointRadius: 0,
                                fill: false,
                                order: 1
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: {
                                position: 'bottom',
                                labels: { color: fontColor, boxWidth: 10, usePointStyle: true, font: { family: 'Outfit', weight: '600', size: 11 } }
                            },
                            tooltip: {
                                callbacks: {
                                    label: (ctx) => {
                                        const val = ctx.parsed.y;
                                        const flag = ctx.datasetIndex === 0 && val > 0 && val < ACTIVE_TARGET ? ' — Below Target' : '';
                                        return `${ctx.dataset.label}: ${val}m (${this.formatBreakDisplay(val)})${flag}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: fontColor, maxTicksLimit: 8, maxRotation: 0, font: { family: 'Outfit', size: 10, weight: '600' } } },
                            y: { beginAtZero: true, suggestedMax: Math.max(540, ...activeVals), grid: { color: gridColor }, ticks: { color: fontColor, font: { family: 'Outfit', size: 10 } } }
                        }
                    }
                });
            }

            const ctxRadial = document.getElementById('radialChart');
            if (ctxRadial) {
                const labels = dash.labels;
                const breakVals = dash.breakSeries;
                const breakColors = breakVals.map(v => v > BREAK_LIMIT ? '#e11d48' : '#f26522');
                const avgBreakArr = Array(labels.length).fill(dash.avgBreakMins);
                const limitArr = Array(labels.length).fill(BREAK_LIMIT);

                window.userRadialChart = new Chart(ctxRadial, {
                    type: chartMode,
                    data: {
                        labels,
                        datasets: [
                            {
                                type: chartMode,
                                label: 'Break (m)',
                                data: breakVals,
                                backgroundColor: chartMode === 'line' ? 'rgba(242, 101, 34, 0.14)' : breakColors,
                                borderColor: '#f26522',
                                borderWidth: chartMode === 'line' ? 2.5 : 0,
                                tension: 0.35,
                                fill: chartMode === 'line',
                                pointRadius: chartMode === 'line' ? 3 : 0,
                                pointBackgroundColor: breakColors,
                                borderRadius: 4,
                                barPercentage: 0.78,
                                categoryPercentage: 0.86,
                                order: 3
                            },
                            {
                                type: 'line',
                                label: `Avg (${dash.avgBreakMins}m)`,
                                data: avgBreakArr,
                                borderColor: isDark ? '#38bdf8' : '#0f4c81',
                                borderWidth: 2,
                                borderDash: [6, 4],
                                pointRadius: 0,
                                fill: false,
                                order: 2
                            },
                            {
                                type: 'line',
                                label: `Limit (${BREAK_LIMIT}m)`,
                                data: limitArr,
                                borderColor: '#e11d48',
                                borderWidth: 1.75,
                                borderDash: [2, 3],
                                pointRadius: 0,
                                fill: false,
                                order: 1
                            }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        interaction: { mode: 'index', intersect: false },
                        plugins: {
                            legend: {
                                position: 'bottom',
                                labels: { color: fontColor, boxWidth: 10, usePointStyle: true, font: { family: 'Outfit', weight: '600', size: 11 } }
                            },
                            tooltip: {
                                callbacks: {
                                    label: (ctx) => {
                                        const val = ctx.parsed.y;
                                        const flag = ctx.datasetIndex === 0 && val > BREAK_LIMIT ? ' — Exceeded' : '';
                                        return `${ctx.dataset.label}: ${val}m${flag}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: fontColor, maxTicksLimit: 8, maxRotation: 0, font: { family: 'Outfit', size: 10, weight: '600' } } },
                            y: { beginAtZero: true, suggestedMax: Math.max(80, ...breakVals), grid: { color: gridColor }, ticks: { color: fontColor, font: { family: 'Outfit', size: 10 } } }
                        }
                    }
                });
            }
        },

        async renderDashboardChart() {
            if (this.view !== 'dashboard') return;
            const ready = await ensureChartJS();
            if (!ready || this.view !== 'dashboard') return;
            const ctx = document.getElementById('dashboardChart');
            if (!ctx) return;
            if (window.adminDashboardChart) window.adminDashboardChart.destroy();

            const isDark = this.theme === 'dark';
            const fontColor = isDark ? '#cbd5e1' : '#475569';
            const gridColor = isDark ? 'rgba(51,65,85,0.45)' : 'rgba(226,232,240,0.8)';

            const statsTotals = this.dashboardStats.totals;
            const labels = this.statusOptions.map(s => s.display);
            const values = this.statusOptions.map(s => statsTotals[s.id] || 0);
            const colors = this.statusOptions.map(s => s.hex);

            window.adminDashboardChart = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels,
                    datasets: [{
                        label: 'Records',
                        data: values,
                        backgroundColor: colors,
                        borderRadius: 8,
                        borderSkipped: false,
                        maxBarThickness: 32
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            backgroundColor: '#0f172a',
                            titleFont: { family: 'Outfit', weight: '700' },
                            bodyFont: { family: 'Outfit', weight: '600' },
                            padding: 10,
                            cornerRadius: 10
                        }
                    },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: fontColor, font: { family: 'Outfit', weight: '700', size: 11 } } },
                        y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, color: fontColor, font: { family: 'Outfit', size: 10 } } }
                    }
                }
            });
        },

        get availableBreakTypes() {
            const base = ['Lunch', 'Dinner', 'Tea', 'Bio', 'Meeting', 'Other'];
            if (this.userSession && this.splitShiftEmps && this.splitShiftEmps.includes(this.userSession.id)) {
                base.push('Split Shift');
            }
            return base;
        },

        toggleSplitShiftAccess(mId) {
            if (!mId || !this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
            if (!this.splitShiftEmps) this.splitShiftEmps = [];
            const idx = this.splitShiftEmps.indexOf(mId);
            if (idx > -1) this.splitShiftEmps.splice(idx, 1);
            else this.splitShiftEmps.push(mId);

            this.splitShiftEmps = [...this.splitShiftEmps];
            this.upsertConfigCloud('split_shift_emps', this.splitShiftEmps);
            this.showNote(`Split Shift Access Updated`, "success");
        },

        toggleWeekOffDay(dayIdx) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const set = new Set(this.weekOffDays || [0, 6]);
            if (set.has(dayIdx)) set.delete(dayIdx);
            else set.add(dayIdx);
            this.weekOffDays = Array.from(set).sort((a, b) => a - b);
            this.upsertConfigCloud('week_off_days', this.weekOffDays);
            this.showNote("Week-off schedule updated", "success");
        },

        selectedBreakType: '',
        view: 'portal',
        dashboardPeriod: 'month',
        portalPeriod: 'month',
        rosterFilters:{},
        get filterName(){return this.view==='hrsuite'?'':this.rosterFilters[this.view]?.person||''},
        set filterName(person){this.rosterFilters[this.view]={...this.rosterFilters[this.view],person}},
        get filterDept(){return this.view==='hrsuite'?'':this.rosterFilters[this.view]?.dept||''},
        set filterDept(dept){this.rosterFilters[this.view]={...this.rosterFilters[this.view],dept}},
        initialToday: initialToday,
        currentDate: initialToday,
        logStartDate: initialToday,
        logEndDate: initialToday,
        liveMinuteTick: Math.floor(Date.now() / 60000),

        currentISTTimeWidget: '',
        currentESTTimeWidget: '',
        currentCSTTimeWidget: '',
        currentISTDateWidget: '',
        istGreeting: getGreetingFromDate(getISTDate()),
        liveShiftMins: 0,
        liveActiveMins: 0,
        liveTotalBreakMins: 0,

        isAdminAuthenticated: false,
        adminPinInput: '',

        userSession: null,
        localSessionToken: null,
        userSyncChannel: null,
        loginIdInput: '',
        loginPinInput: '',
        breakPinInput: '',
        loginStep: 'id',
        tempUser: null,

        captchaTimer: null,
        captchaTimeoutTimer: null,
        captchaCountdownInterval: null,
        captchaSecondsRemaining: 120,
        get formattedCaptchaTime() {
            const mins = Math.floor(this.captchaSecondsRemaining / 60).toString().padStart(2, '0');
            const secs = (this.captchaSecondsRemaining % 60).toString().padStart(2, '0');
            return `${mins}:${secs}`;
        },
        titleFlashInterval: null,
        showCaptchaModal: false,
        captchaTargetNumber: '',
        captchaInput: '',
        currentCaptchaTime: null,

        adminFailedAttempts: 0,
        adminLockoutUntil: 0,
        userFailedAttempts: {},
        userLockoutUntil: {},
        idleTimeout: RC_CONFIG.IDLE_TIMEOUT_MS,
        idleInterval: null,
        idleSecondsRemaining: 300,

        summaryStartDate: firstDayStr,
        summaryEndDate: lastDayStr,

        scopeStartStr: '',
        fetchedOldDates: new Set(),

        supabaseUrl: SUPABASE_URL_CONST,
        supabaseKey: SUPABASE_KEY_CONST,
        supabase: null,

        members: [],
        attendanceData: {},
        punchLogs: {},
        ytdStats: {},
        userExceptionHistory: [],
        leaveRequests: [],
        roles: [],
        departments: [],
        shifts: [],
        holidayList: [],
        policiesNote: '',
        policyNoteDraft: '',
        broadcastDept: 'All',
        broadcastMessage: '',
        activeBroadcast: null,
        broadcastDismissed: false,

        newRoleName: '',
        newDeptName: '',
        newShift: { name: '', inTime: '', outTime: '' },
        newHoliday: { name: '', date: '', dept: 'All' },
        isAddingMember: false,
        isEditing: false,
        isEditingLog: false,

        isSyncing: false,
        syncError: false,
        pendingSyncQueue: [],
        get hasUnsyncedChanges() {
            return Boolean(this.syncError || (this.pendingSyncQueue && this.pendingSyncQueue.length > 0));
        },

        showPoliciesModal: false,
        showLeaveModal: false,
        showNotifications: false,
        showLogoutModal: false,
        showPinResetModal: false,
        pinResetTarget: null,
        pinResetMode: 'set',
        pinResetNewPin: '',
        pinResetSubmitting: false,
        logoutTimePreview: '',
        logoutPenaltyWarning: null,
        editingLogId: null,
        editingLogDate: null,
        editingLogKey: null,
        tempPunches: { in: '', out: '', breaks: [] },
        notification: null,

        newMember: { empId: '', firstName: '', lastName: '', dept: 'General', role: 'Staff', shift: 'General Shift', managerId: '', managerIds: [], allowedPL: 0, allowedSL: 0, allowedPerm: 0, doj: '', doe: '', dob: '', captchaEnabled: false },
        newLeave: { type: 'a', startDate: '', endDate: '', startTime: '', endTime: '', reason: '' },

        statusOptions: [
            { id: 'p', display: 'P', label: 'Present', color: 'text-emerald-700', bg: 'bg-emerald-50', ring: 'ring-emerald-500', hex: '#10b981' },
            { id: 'wfh', display: 'WFH', label: 'Work From Home', color: 'text-blue-700', bg: 'bg-blue-50', ring: 'ring-blue-500', hex: '#3b82f6', value: 1 },
            { id: '1p', display: '1P', label: '1HR Perm.', color: 'text-amber-700', bg: 'bg-amber-50', ring: 'ring-amber-500', hex: '#f59e0b', value: 1 },
            { id: '2p', display: '2P', label: '2HRS Perm.', color: 'text-orange-700', bg: 'bg-orange-50', ring: 'ring-orange-500', hex: '#ea580c', value: 2 },
            { id: 'h', display: 'H', label: 'Half Day', color: 'text-sky-700', bg: 'bg-sky-50', ring: 'ring-sky-500', hex: '#0ea5e9', value: 0.5 },
            { id: 'fh', display: 'FH', label: 'Holiday', color: 'text-violet-700', bg: 'bg-violet-50', ring: 'ring-violet-500', hex: '#8b5cf6' },
            { id: 'a', display: 'A', label: 'Absent', color: 'text-red-700', bg: 'bg-red-50', ring: 'ring-red-500', hex: '#ef4444', value: 1 },
            { id: 'lop', display: 'LOP', label: 'Loss of Pay', color: 'text-rose-700', bg: 'bg-rose-50', ring: 'ring-rose-500', hex: '#f43f5e', value: 1 },
            { id: 'lop1', display: 'L1', label: 'LOP-1HR', color: 'text-rose-700', bg: 'bg-rose-50', ring: 'ring-rose-500', hex: '#f43f5e', value: 1 },
            { id: 'lop2', display: 'L2', label: 'LOP-2HR', color: 'text-rose-700', bg: 'bg-rose-50', ring: 'ring-rose-500', hex: '#f43f5e', value: 2 },
            { id: 'loph', display: 'LH', label: 'LOP-Half Day', color: 'text-rose-700', bg: 'bg-rose-50', ring: 'ring-rose-500', hex: '#f43f5e', value: 0.5 },
            { id: 'w', display: 'W', label: 'Weekend', color: 'text-slate-600', bg: 'bg-slate-100', ring: 'ring-slate-400', hex: '#64748b' },
            { id: 'co', display: 'CO', label: 'Comp Off', color: 'text-teal-700', bg: 'bg-teal-50', ring: 'ring-teal-500', hex: '#0f766e', value: 1 }
        ],

        menuItems: [
            {
                id: 'portal',
                label: 'Portal',
                admin: false,
                color: 'text-sky-500 hover:text-sky-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 12 3l9 6.5"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/></svg>'
            },
            {
                id: 'dashboard',
                label: 'Stats',
                admin: true,
                color: 'text-indigo-500 hover:text-indigo-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>'
            },
            {
                id: 'record',
                label: 'Log',
                admin: true,
                color: 'text-emerald-500 hover:text-emerald-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/></svg>'
            },
            {
                id: 'prodreview',
                label: 'Prod Log',
                admin: true,
                color: 'text-cyan-500 hover:text-cyan-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>'
            },
            {
                id: 'members',
                label: 'Roster',
                admin: true,
                color: 'text-violet-500 hover:text-violet-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>'
            },
            {
                id: 'summary',
                label: 'Reports',
                admin: true,
                color: 'text-amber-500 hover:text-amber-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>'
            },
            {
                id: 'master',
                label: 'Master Config',
                admin: true,
                color: 'text-rose-500 hover:text-rose-600',
                icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>'
            }
        ],

        toggleTheme() {
            this.theme = this.theme === 'light' ? 'dark' : 'light';
            localStorage.setItem('appTheme', this.theme);
        },

        togglePortalCharts() {
            this.showPortalCharts = !this.showPortalCharts;
            if (this.showPortalCharts) {
                this.$nextTick(() => {
                    setTimeout(() => this.renderUserCharts(), 50);
                });
            }
        },

        async init() {
            if (this._initialized) return;
            this._initialized = true;

            const todayRef = getISTDateObject();
            const initScopeDate = new Date(todayRef.getTime() - 31 * 86400000);
            this.scopeStartStr = getISTString(initScopeDate);

            if ("Notification" in window && Notification.permission === "default") {
                Notification.requestPermission().catch(e => logDebug("Auto-prompt blocked:", e));
            }

            this.userSession = null;
            this.localSessionToken = null;
            if (!window.__rcSupabaseClient) {
                window.__rcSupabaseClient = supabase.createClient(this.supabaseUrl, this.supabaseKey, {global:{fetch:fetchWithServerClock}});
            }
            this.supabase = window.__rcSupabaseClient;

            this.supabase.auth.onAuthStateChange((event) => {
                if (event === 'SIGNED_OUT' || event === 'USER_DELETED') {
                    this.isAdminAuthenticated = false;
                    this.userSession = null;
                    this.originalAdminSession = null;
                    this.isImpersonating = false;
                    this.localSessionToken = null;
                    clearAuthStorageOnly();
                }
            });

            localStorage.removeItem('rc_admin_pin');

            const [, sessionRes] = await Promise.all([
                this.syncInitialConfig(),
                this.supabase.auth.getSession()
            ]);

            await this.restoreSession(sessionRes);

            this.$watch('currentDate', (newDate) => {
                if (this.scopeStartStr && newDate < this.scopeStartStr && !this.fetchedOldDates.has(newDate)) {
                    this.fetchHistoricalDate(newDate);
                }
            });

            this.$watch('calMonth', () => { setTimeout(() => this.renderUserCharts(), 50); });
            this.$watch('portalDashPeriod', () => { setTimeout(() => this.renderUserCharts(), 50); });
            this.$watch('portalChartType', () => { setTimeout(() => this.renderUserCharts(), 50); });
            this.$watch('dashboardPeriod', () => { setTimeout(() => this.renderDashboardChart(), 50); });
            this.$watch('filterName', () => { setTimeout(() => this.renderDashboardChart(), 50); });
            this.$watch('filterDept', () => { setTimeout(() => this.renderDashboardChart(), 50); });
            this.$watch('theme', () => {
                setTimeout(() => {
                    this.renderUserCharts();
                    this.renderDashboardChart();
                }, 50);
            });
            this.$watch('view', (v) => {
                if (v === 'portal') setTimeout(() => this.renderUserCharts(), 150);
                if (v === 'dashboard') setTimeout(() => this.renderDashboardChart(), 150);
            });

            let lastDateCheck = '';
            const updateTick = () => {
                const now = getNow();
                this.currentISTTimeWidget = fmtISTTimeFull.format(now);
                this.currentESTTimeWidget = fmtESTTimeFull.format(now);
                this.currentCSTTimeWidget = fmtCSTTimeFull.format(now);

                const todayIST = getISTString(now);
                if (this.initialToday !== todayIST) {
                    this.initialToday = todayIST;
                }
                const curMinTick = Math.floor(now.getTime() / 60000);
                if (this.liveMinuteTick !== curMinTick) {
                    this.liveMinuteTick = curMinTick;
                }

                const istDate = getISTDate(now);
                const dateKeyDay = istDate.getUTCDate();
                if (lastDateCheck !== dateKeyDay) {
                    lastDateCheck = dateKeyDay;
                    this.currentISTDateWidget = fmtISTDateFull.format(now);
                }
                const nextGreeting = getGreetingFromDate(istDate);
                if (this.istGreeting !== nextGreeting) this.istGreeting = nextGreeting;

                if (this.userSession) {
                    const dateKey = this.getActiveShiftDate();
                    const log = this.punchLogs[dateKey]?.[this.userSession.id];
                    if (log && log.in) {
                        const outTime = log.out || fmtISTTimeShort.format(now);
                        const grossMins = Math.max(0, this.diffInMins(log.in, outTime));
                        const regularBreakMins = this.calculateTotalBreakMins(log.breaks);
                        const splitShiftMins = this.calculateSplitShiftMins(log.breaks);
                        const allBreaks = regularBreakMins + splitShiftMins;

                        const nextShift = Math.max(0, grossMins - splitShiftMins);
                        const nextActive = Math.max(0, grossMins - allBreaks);
                        if (this.liveShiftMins !== nextShift) this.liveShiftMins = nextShift;
                        if (this.liveActiveMins !== nextActive) this.liveActiveMins = nextActive;
                        if (this.liveTotalBreakMins !== regularBreakMins) this.liveTotalBreakMins = regularBreakMins;
                    } else {
                        if (this.liveShiftMins !== 0) this.liveShiftMins = 0;
                        if (this.liveActiveMins !== 0) this.liveActiveMins = 0;
                        if (this.liveTotalBreakMins !== 0) this.liveTotalBreakMins = 0;
                    }
                }
            };
            updateTick();
            if (window.__rcTickInterval) clearInterval(window.__rcTickInterval);
            window.__rcTickInterval = setInterval(updateTick, 1000);

            ['mousemove', 'keydown', 'mousedown', 'touchstart'].forEach(evt => {
                window.addEventListener(evt, () => this.resetIdleTimer(), { passive: true });
            });

            window.addEventListener('focus', () => this.checkExpiredCaptchas());

            try {
                const bc = new BroadcastChannel('revcentric_captcha');
                bc.onmessage = (e) => {
                    if (e.data?.type === 'CAPTCHA_TRIGGERED' && this.userSession && e.data.userId === this.userSession.id) {
                        try { window.focus(); } catch (err) { logDebug("Window focus blocked:", err); }
                        if (navigator.vibrate) navigator.vibrate([300, 100, 300]);
                    }
                };
            } catch (e) { logDebug("BroadcastChannel unsupported:", e); }
        },

        async restoreSession(preloadedSessionRes = null) {
            try {
                const { data: { session }, error } = preloadedSessionRes || await this.supabase.auth.getSession();

                if (error || !session) {
                    this.isAdminAuthenticated = false;
                    clearAuthStorageOnly();
                    return;
                }

                if (session.user.email === 'master@revcentric.local') {
                    this.isAdminAuthenticated = true;
                    localStorage.setItem('rc_admin_authenticated', 'true');
                    this.setupUserRealtime();
                    await this.syncUserData(true);
                } else {
                    let matchedMember = this.members.find(m => m.auth_id === session.user.id);
                    if (!matchedMember) {
                        const { data: dbMember, error: dbErr } = await this.supabase
                            .from('members')
                            .select('id, emp_id, first_name, last_name, dept, role, shift, doj, doe, dob, allowed_pl, allowed_sl, allowed_perm, captcha_enabled, auth_id, current_session')
                            .eq('auth_id', session.user.id)
                            .maybeSingle();
                        if (!dbErr && dbMember) {
                            matchedMember = {
                                id: dbMember.id, empId: dbMember.emp_id, firstName: dbMember.first_name, lastName: dbMember.last_name,
                                name: `${dbMember.first_name} ${dbMember.last_name || ''}`.trim(),
                                dept: dbMember.dept, role: dbMember.role, shift: dbMember.shift,
                                doj: dbMember.doj, doe: dbMember.doe, dob: dbMember.dob, allowedPL: dbMember.allowed_pl, allowedSL: dbMember.allowed_sl,
                                allowedPerm: dbMember.allowed_perm, captchaEnabled: dbMember.captcha_enabled, auth_id: dbMember.auth_id,
                                current_session: dbMember.current_session
                            };
                        }
                    }

                    if (matchedMember) {
                        const todayStr = getISTString();
                        if (matchedMember.doe && matchedMember.doe < todayStr) {
                            await this.supabase.auth.signOut();
                            clearAuthStorageOnly();
                            return;
                        }
                        this.localSessionToken = matchedMember.current_session;
                        this.userSession = JSON.parse(JSON.stringify(matchedMember));
                        this.setupUserRealtime();
                        await Promise.all([
                            this.syncUserData(true),
                            this.fetchExceptionHistory()
                        ]);
                        this.scheduleNextCaptcha();
                    } else {
                        await this.supabase.auth.signOut();
                        clearAuthStorageOnly();
                    }
                }
            } catch (e) {
                logDebug("Session restore failed", e);
                this.isAdminAuthenticated = false;
                clearAuthStorageOnly();
            }
        },

        killSession() {
            if (this.isAdminAuthenticated) this.logoutAdmin();
            if (this.userSession) this.logoutUser();
        },

        async fetchDeviceAndNetworkInfo() {
            const nowMs = Date.now();
            if (_cachedNetInfo && (nowMs - _cachedNetInfoAt) < 5 * 60 * 1000) {
                return _cachedNetInfo;
            }

            const ua = navigator.userAgent;
            let os = "Unknown OS";

            if (ua.indexOf("Win") !== -1) {
                if (/Windows NT 10.0/.test(ua)) os = "Windows 10/11";
                else if (/Windows NT 6.2/.test(ua)) os = "Windows 8";
                else if (/Windows NT 6.1/.test(ua)) os = "Windows 7";
                else os = "Windows";
            } else if (ua.indexOf("Mac") !== -1) {
                if (/Mac OS X (\d+[._]\d+[._]?\d*)/.test(ua)) {
                    os = "MacOS " + ua.match(/Mac OS X (\d+[._]\d+[._]?\d*)/)[1].replace(/_/g, '.');
                } else os = "MacOS";
            } else if (/Android/.test(ua)) {
                if (/Android (\d+(\.\d+)?)/.test(ua)) {
                    os = "Android " + ua.match(/Android (\d+(\.\d+)?)/)[1];
                } else os = "Android";
            } else if (/iPhone|iPad|iPod/.test(ua)) {
                if (/OS (\d+)_(\d+)_?(\d+)?/.test(ua)) {
                    const match = ua.match(/OS (\d+)_(\d+)_?(\d+)?/);
                    os = `iOS ${match[1]}.${match[2]}`;
                } else os = "iOS";
            } else if (ua.indexOf("Linux") !== -1) {
                os = "Linux";
            }

            const result = `Server-Verified IP | OS: ${os}`;
            _cachedNetInfo = result;
            _cachedNetInfoAt = nowMs;
            return result;
        },

        async checkSecurityFlag(netString, memberName) {
            if (!netString || !memberName) return;
            const isAndroid = netString.includes('OS: Android');
            const isOutsideUS = netString.includes('[🚨 Outside US:');

            if (isAndroid || isOutsideUS) {
                const issues = [];
                if (isOutsideUS) issues.push('Foreign IP');
                if (isAndroid) issues.push('Android Device');
                logDebug(`SECURITY ALERT: ${memberName} detected on ${issues.join(' & ')} at ${this.getCurrentTimeIST()}. Details: ${netString}`);
            }
        },

        setupUserRealtime() {
            if (this.userSyncChannel) {
                this.supabase.removeChannel(this.userSyncChannel);
                this.userSyncChannel = null;
            }

            const actor = this.activeAuthSession;
            if (!actor && !this.isAdminAuthenticated) return;

            if (this.isManagerOrLead || this.isAdminAuthenticated) {
                this.userSyncChannel = this.supabase.channel('admin-tracking')
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance' }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'punch_logs' }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'break_logs' }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'captcha_logs' }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'members' }, p => this.handleRealtimePayload(p))
                    .subscribe();
            } else {
                const myId = actor.id;
                this.userSyncChannel = this.supabase.channel(`user-${myId}-tracking`)
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance', filter: `member_id=eq.${myId}` }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'punch_logs', filter: `member_id=eq.${myId}` }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'break_logs', filter: `member_id=eq.${myId}` }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'captcha_logs', filter: `member_id=eq.${myId}` }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'members', filter: `id=eq.${myId}` }, p => this.handleRealtimePayload(p))
                    .subscribe();
            }

            if (this.systemBroadcastChannel) {
                this.supabase.removeChannel(this.systemBroadcastChannel);
            }

            this.systemBroadcastChannel = this.supabase.channel('public-events')
                .on('postgres_changes', {event:'*',schema:'public',table:'system_config',filter:'key=in.(role_access,punch_exempt_periods)'}, change=>this.applyRuleRow(change.new))
                .on('broadcast', { event: 'send_wish' }, (payload) => {
                    if (this.userSession && payload.payload.targetId === this.userSession.id) {
                        if (!this.receivedWishes.includes(payload.payload.senderName)) {
                            this.receivedWishes.push(payload.payload.senderName);
                            this.showNote(`🎊 You received a wish from ${payload.payload.senderName}!`, "success");
                        }
                    }
                })
                .on('broadcast', { event: 'system_notice' }, (payload) => {
                    this.activeBroadcast = payload.payload;
                    this.broadcastDismissed = false;

                    if (this.userSession && (payload.payload.dept === 'All' || payload.payload.dept === this.userSession.dept)) {
                        this.showNote(`📢 NOTICE: ${payload.payload.message}`, "success");

                        if ("Notification" in window && Notification.permission === "granted") {
                            try {
                                new Notification(`📢 ${payload.payload.sender} (Broadcast)`, {
                                    body: payload.payload.message,
                                    icon: "logo.png",
                                    requireInteraction: true
                                });
                            } catch (e) { logDebug("Broadcast notification failed:", e); }
                        }
                    }
                })
                .on('broadcast', { event: 'clear_notice' }, () => {
                    this.activeBroadcast = null;
                    this.broadcastDismissed = false;
                })
                .subscribe();
        },

        sendWish(targetId) {
            if (!this.userSession || !this.systemBroadcastChannel) return;
            if (targetId === this.userSession.id) return;

            this.systemBroadcastChannel.send({
                type: 'broadcast',
                event: 'send_wish',
                payload: {
                    targetId: targetId,
                    senderName: this.activeAuthSession?.firstName || this.userSession.firstName || this.userSession.name
                }
            });

            this.showNote("Wish sent successfully! ✨", "success");
        },

        sendBroadcast() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            if (!this.broadcastMessage.trim()) {
                return this.showNote("Please enter a message to broadcast.", "error");
            }
            if (!this.systemBroadcastChannel) {
                return this.showNote("Broadcast channel not connected.", "error");
            }

            const actor = this.activeAuthSession;
            const payload = {
                dept: this.broadcastDept,
                message: this.broadcastMessage.trim(),
                sender: actor?.name || 'Admin',
                time: this.getCurrentTimeIST(),
                timestamp: Date.now()
            };

            this.activeBroadcast = payload;
            this.broadcastDismissed = false;
            this.upsertConfigCloud('active_broadcast', payload);

            this.systemBroadcastChannel.send({
                type: 'broadcast',
                event: 'system_notice',
                payload: payload
            });

            this.showNote(`Broadcast sent to ${this.broadcastDept}`, "success");
            this.broadcastMessage = '';
        },

        async clearBroadcast() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.activeBroadcast = null;
            this.broadcastDismissed = false;
            try {
                await this.supabase.from('system_config').delete().eq('key', 'active_broadcast');
            } catch (e) {
                logDebug("Failed to delete broadcast:", e);
            }
            if (this.systemBroadcastChannel) {
                this.systemBroadcastChannel.send({
                    type: 'broadcast',
                    event: 'clear_notice',
                    payload: {}
                });
            }
            this.showNote("Broadcast cleared globally", "success");
        },

        handleRealtimePayload(payload) {
            if (this.isEditingLog || this.isAddingMember) return;

            const { table, eventType, new: newRecord } = payload;

            if (table === 'members' && eventType === 'UPDATE') {
                const actor = this.activeAuthSession;
                if (actor && newRecord.id === actor.id && !this.isImpersonating) {
                    if (newRecord.current_session !== this.localSessionToken) {
                        this.logoutUser();
                        this.showNote("Logged out from another device/session", "error");
                        return;
                    }
                }
            }

            if (table === 'attendance') {
                const record = payload.new || payload.old;
                const inLogRange = record && (record.date === this.currentDate || (record.date >= this.logStartDate && record.date <= this.logEndDate));
                if (inLogRange) {
                    const dk = record.date;
                    if (eventType === 'DELETE') {
                        if (this.attendanceData[dk]) delete this.attendanceData[dk][record.member_id];
                    } else {
                        if (!this.attendanceData[dk]) this.attendanceData[dk] = {};
                        this.attendanceData[dk][record.member_id] = record.status;
                    }
                    this.attendanceData = { ...this.attendanceData };
                    invalidateMemo();
                }
            }

            if (table === 'punch_logs') {
                const record = payload.new || payload.old;
                const dateKey = record?.date;

                if (dateKey) {
                    if (!this.punchLogs[dateKey]) this.punchLogs[dateKey] = {};
                    if (eventType === 'DELETE') {
                        delete this.punchLogs[dateKey][record.member_id];
                    } else {
                        const prev = this.punchLogs[dateKey][record.member_id] || { breaks: [], captchas: [] };
                        this.punchLogs[dateKey][record.member_id] = {
                            ...prev,
                            in: record.in_time || '',
                            out: record.out_time || '',
                            in_ip: record.in_ip || '',
                            out_ip: record.out_ip || ''
                        };
                    }
                    this.punchLogs = { ...this.punchLogs };
                    invalidateMemo();
                }
            }

            if (table === 'break_logs') {
                const record = payload.new || payload.old;
                const dateKey = record?.log_date;

                if (dateKey) {
                    if (!this.punchLogs[dateKey]) this.punchLogs[dateKey] = {};
                    if (!this.punchLogs[dateKey][record.member_id]) {
                        this.punchLogs[dateKey][record.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                    }

                    const prevBreaks = this.punchLogs[dateKey][record.member_id].breaks || [];
                    const breaks = prevBreaks.map(b => ({ ...b }));
                    const idx = breaks.findIndex(b => b.start === record.start_time);
                    if (eventType === 'DELETE') {
                        if (idx > -1) breaks.splice(idx, 1);
                    } else {
                        const bObj = { start: record.start_time, end: record.end_time || '', type: record.type || '' };
                        if (idx > -1) breaks[idx] = bObj;
                        else breaks.push(bObj);
                    }
                    this.punchLogs[dateKey][record.member_id] = {
                        ...this.punchLogs[dateKey][record.member_id],
                        breaks
                    };
                    this.punchLogs = { ...this.punchLogs };
                    invalidateMemo();
                }
            }

            if (table === 'captcha_logs') {
                const record = payload.new || payload.old;

                if (eventType === 'INSERT' && record?.status === 'Pending' && this.userSession && !this.isImpersonating && record.member_id === this.userSession.id) {
                    this.triggerCaptcha(record.check_time);
                }

                const capInRange = record && (record.log_date === this.currentDate || (record.log_date >= this.logStartDate && record.log_date <= this.logEndDate));
                if (capInRange) {
                    const dk = record.log_date;
                    if (!this.punchLogs[dk]) this.punchLogs[dk] = {};
                    if (!this.punchLogs[dk][record.member_id]) {
                        this.punchLogs[dk][record.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                    }

                    const prevCaps = this.punchLogs[dk][record.member_id].captchas || [];
                    const captchas = prevCaps.map(c => ({ ...c }));
                    const idx = captchas.findIndex(c => c.time === record.check_time);
                    if (eventType === 'DELETE') {
                        if (idx > -1) captchas.splice(idx, 1);
                    } else {
                        const cObj = { time: record.check_time, status: record.status, ip: record.ip_address || '' };
                        if (idx > -1) captchas[idx] = cObj;
                        else captchas.push(cObj);
                    }
                    this.punchLogs[dk][record.member_id] = {
                        ...this.punchLogs[dk][record.member_id],
                        captchas
                    };
                    this.punchLogs = { ...this.punchLogs };
                    invalidateMemo();
                }
            }
        },

        _queueLock: Promise.resolve(),
        enqueueFailedWrite(kind, payload) {
            const key = `${kind}:${payload.key || ''}`;
            this._queueLock = this._queueLock.then(() => {
                this.pendingSyncQueue = [
                    ...(this.pendingSyncQueue || []).filter(item => item.key !== key),
                    { key, kind, payload, queuedAt: Date.now() }
                ];
                this.syncError = true;
            });
        },

        async flushPendingSyncQueue() {
            await this._queueLock;
            if (!this.pendingSyncQueue || this.pendingSyncQueue.length === 0) return;
            const queue = [...this.pendingSyncQueue];
            const remaining = [];
            for (const item of queue) {
                try {
                    if (item.kind === 'config') {
                        const ok = await this.upsertConfigCloud(item.payload.key, item.payload.value, true);
                        if (!ok) remaining.push(item);
                    } else if (item.kind === 'member') {
                        const ok = await this.upsertMemberCloud(item.payload.m, true);
                        if (!ok) remaining.push(item);
                    } else if (item.kind === 'attendance') {
                        const ok = await this.upsertAttCloud(item.payload.date, item.payload.mId, item.payload.status, true);
                        if (!ok) remaining.push(item);
                    } else if (item.kind === 'punch') {
                        const ok = await this.upsertPunchCloud(item.payload.date, item.payload.mId, true);
                        if (!ok) remaining.push(item);
                    } else if (item.kind === 'leave') {
                        const ok = await this.upsertLeaveCloud(item.payload.req, true);
                        if (!ok) remaining.push(item);
                    } else if (item.kind === 'holiday') {
                        const ok = await this.upsertHolidayCloud(item.payload.h, true);
                        if (!ok) remaining.push(item);
                    }
                } catch (e) {
                    logDebug('Retry queue item failed:', e);
                    remaining.push(item);
                }
            }
            this.pendingSyncQueue = this.pendingSyncQueue.filter(item=>!queue.includes(item)||remaining.includes(item));
            this.syncError = this.pendingSyncQueue.length>0;
            if(!this.syncError){
                this.showNote('All queued changes synced to cloud', 'success');
            }
        },

        async recordPunchServer(action, status = null) {
            if (!this.userSession || this.isImpersonating) return null;
            const activeDate = this.getActiveShiftDate();
            const uId = this.userSession.id;
            try {
                const { data, error } = await this.supabase.rpc('record_punch', {
                    p_member_id: uId,
                    p_date: activeDate,
                    p_action: action,
                    p_status: status
                });
                if (error) throw error;

                if (!this.punchLogs[activeDate]) this.punchLogs[activeDate] = {};
                const prev = this.punchLogs[activeDate][uId] || { breaks: [], captchas: [] };
                this.punchLogs[activeDate][uId] = {
                    ...prev,
                    in: data?.in_time || prev.in || '',
                    out: data?.out_time || prev.out || '',
                    in_ip: data?.in_ip || prev.in_ip || '',
                    out_ip: data?.out_ip || prev.out_ip || ''
                };
                if (status) {
                    if (!this.attendanceData[activeDate]) this.attendanceData[activeDate] = {};
                    this.attendanceData[activeDate][uId] = status;
                    this.attendanceData = { ...this.attendanceData };
                }
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
                this.syncError = (this.pendingSyncQueue || []).length > 0;
                return data;
            } catch (e) {
                logDebug('Server punch RPC error:', e);
                this.syncError = true;
                this.showNote('Punch sync failed — check connection and retry', 'error');
                return null;
            }
        },

        async upsertConfigCloud(key, value, isRetry = false) {
            try {
                const { error } = await this.supabase.from('system_config').upsert({ key, value }, { onConflict: 'key' });
                if (error) throw error;
                if (!isRetry) this.syncError = (this.pendingSyncQueue || []).length > 0;
                return true;
            } catch (e) {
                logDebug("Config save error:", key, e?.message || e);
                if (!isRetry) {
                    this.enqueueFailedWrite('config', { key, value });
                    this.showNote(`Config "${key}" not synced — queued for retry`, 'error');
                }
                return false;
            }
        },

        async upsertMemberCloud(m, isRetry = false) {
            try {
                const payload = {
                    id: m.id, emp_id: m.empId, first_name: m.firstName, last_name: m.lastName,
                    dept: m.dept, role: m.role, shift: m.shift,
                    doj: m.doj || null, doe: m.doe || null, dob: m.dob || null,
                    allowed_pl: m.allowedPL, allowed_sl: m.allowedSL, allowed_perm: m.allowedPerm,
                    captcha_enabled: m.captchaEnabled
                };
                if (m.auth_id) payload.auth_id = m.auth_id;
                const { error } = await this.supabase.from('members').upsert(payload);
                if (error) throw error;
                if (!isRetry) this.syncError = (this.pendingSyncQueue || []).length > 0;
                return true;
            } catch (e) {
                logDebug("Member save error", e);
                if (!isRetry) {
                    this.enqueueFailedWrite('member', { key: m.id, m });
                    this.showNote("Roster save failed — queued for retry", "error");
                }
                return false;
            }
        },

        async upsertAttCloud(date, mId, status, isRetry = false) {
            try {
                if (!status) {
                    const { error } = await this.supabase.from('attendance').delete().match({ date, member_id: mId });
                    if (error) throw error;
                } else {
                    const { data, error } = await this.supabase.from('attendance')
                        .update({ status })
                        .match({ date, member_id: mId })
                        .select();

                    if (error) throw error;
                    if (!data || data.length === 0) {
                        const { error: insErr } = await this.supabase.from('attendance').insert({ date, member_id: mId, status });
                        if (insErr) throw insErr;
                    }
                }
                if (!isRetry) this.syncError = (this.pendingSyncQueue || []).length > 0;
                return true;
            } catch (e) {
                logDebug("Attendance save error", e);
                if (!isRetry) {
                    this.enqueueFailedWrite('attendance', { key: `${date}_${mId}`, date, mId, status });
                    this.showNote("Attendance not synced — queued for retry", "error");
                }
                return false;
            }
        },

        async bulkUpsertAttCloud(recordsArray) {
            if (!recordsArray || recordsArray.length === 0) return;
            try {
                const BATCH_SIZE = 10;
                for (let i = 0; i < recordsArray.length; i += BATCH_SIZE) {
                    const chunk = recordsArray.slice(i, i + BATCH_SIZE);
                    await Promise.all(chunk.map(async (rec) => {
                        const { data, error } = await this.supabase.from('attendance')
                            .update({ status: rec.status })
                            .match({ date: rec.date, member_id: rec.member_id })
                            .select();

                        if (error) throw error;
                        if (!data || data.length === 0) {
                            const { error: insErr } = await this.supabase.from('attendance').insert(rec);
                            if (insErr) throw insErr;
                        }
                    }));
                }
            } catch (e) {
                logDebug("Bulk Attendance save error", e);
                this.syncError = true;
                this.showNote("Some bulk attendance records failed to sync", "error");
            }
        },

        async upsertPunchCloud(date, mId, isRetry = false) {
            try {
                const log = this.punchLogs[date]?.[mId];
                if (!log) return true;

                const { data, error } = await this.supabase.from('punch_logs')
                    .update({
                        in_time: log.in || null, out_time: log.out || null,
                        breaks: log.breaks || []
                    })
                    .match({ date, member_id: mId })
                    .select();

                if (error) throw error;
                if (!data || data.length === 0) {
                    const { error: insErr } = await this.supabase.from('punch_logs').insert({
                        date, member_id: mId,
                        in_time: log.in || null, out_time: log.out || null,
                        breaks: log.breaks || []
                    });
                    if (insErr) throw insErr;
                }
                if (!isRetry) this.syncError = (this.pendingSyncQueue || []).length > 0;
                return true;
            } catch (e) {
                logDebug("Punch save error", e);
                if (!isRetry) {
                    this.enqueueFailedWrite('punch', { key: `${date}_${mId}`, date, mId });
                    this.showNote("Punch log not synced — queued for retry", "error");
                }
                return false;
            }
        },

        async upsertLeaveCloud(req, isRetry = false) {
            const cleanReason = String(req.reason || '').replace(YTD_SNAPSHOT_REGEX, '').trim();
            const basePayload = {
                id: req.id, emp_id: req.empId, type: req.type, start_date: req.start_date || req.startDate,
                end_date: req.end_date || req.endDate, start_time: req.startTime || null,
                end_time: req.endTime || null, reason: cleanReason, status: req.status,
                requested_at: req.requestedAt || null,
                approved_at: req.approvedAt || null,
                reviewed_at: req.reviewedAt || req.approvedAt || null,
                reviewed_by_name: req.reviewedByName || null,
                reviewed_by_role: req.reviewedByRole || null,
                reviewed_by_emp_id: req.reviewedByEmpId || null
            };
            const extendedPayload = {
                ...basePayload,
                ytd_leave_avail: req.ytdLeaveAvail ?? null,
                ytd_perm_avail: req.ytdPermAvail ?? null
            };
            try {
                const { error } = await this.supabase.from('leave_requests').upsert(extendedPayload);
                if (error) {
                    const hasSnap = (req.ytdLeaveAvail !== null && req.ytdLeaveAvail !== undefined) ||
                                    (req.ytdPermAvail !== null && req.ytdPermAvail !== undefined);
                    const fallbackReason = hasSnap
                        ? `${cleanReason} [[YTD_AVAIL:${req.ytdLeaveAvail ?? ''}|${req.ytdPermAvail ?? ''}]]`.trim()
                        : cleanReason;
                    const { error: fbErr } = await this.supabase.from('leave_requests').upsert({ ...basePayload, reason: fallbackReason });
                    if (fbErr) throw fbErr;
                }
                if (!isRetry) this.syncError = (this.pendingSyncQueue || []).length > 0;
                return true;
            } catch (e) {
                logDebug("Leave save error", e);
                if (!isRetry) {
                    this.enqueueFailedWrite('leave', { key: req.id, req });
                    this.showNote("Leave request not synced — queued for retry", "error");
                }
                return false;
            }
        },

        async upsertHolidayCloud(h, isRetry = false) {
            try {
                const { error } = await this.supabase.from('holidays').upsert({ id: h.id, name: h.name, date: h.date, dept: h.dept });
                if (error) throw error;
                if (!isRetry) this.syncError = (this.pendingSyncQueue || []).length > 0;
                return true;
            } catch (e) {
                logDebug("Holiday save error", e);
                if (!isRetry) {
                    this.enqueueFailedWrite('holiday', { key: h.id, h });
                    this.showNote("Holiday not synced — queued for retry", "error");
                }
                return false;
            }
        },

        async syncInitialConfig() {
            this.isSyncing = true;
            try {
                const [{ data: cData, error: cErr }, { data: mData, error: mErr }] = await Promise.all([
                    this.supabase
                        .from('system_config')
                        .select('key, value')
                        .in('key', [
                            'roles',
                            'departments',
                            'shifts',
                            'split_shift_emps', 'punch_exempt_periods',
			      'prod_exempt_emps', 	
                            'week_off_days',
                            'role_access',
                            'role_hierarchy',
                            'policies_note',
                            'active_broadcast',
                            'leave_expiry_mode',
                            'perm_expiry_mode',
                            'clients',
                            'workstreams',
                            'target_quotas'
                        ]),
                    this.supabase
                        .from('members')
                        .select('id, emp_id, first_name, last_name, dept, role, shift, doj, doe, dob, allowed_pl, allowed_sl, allowed_perm, captcha_enabled, auth_id, current_session')
                ]);

                if (cErr) throw cErr;
                if (mErr) throw mErr;

                if (cData) {
                    cData.forEach(row => {
                        if (row.key === 'roles') this.roles = row.value;
                        if (row.key === 'departments') this.departments = row.value;
                        if (row.key === 'shifts') this.shifts = row.value;
                        if(row.key==='punch_exempt_periods'&&Array.isArray(row.value))this.exemptPeriods=row.value;
                        if (row.key === 'split_shift_emps') this.splitShiftEmps = row.value || [];
                        if (row.key === 'prod_exempt_emps' && Array.isArray(row.value)) this.prodExemptEmps = row.value;
                        if (row.key === 'week_off_days' && Array.isArray(row.value)) this.weekOffDays = row.value;
                        if (row.key === 'leave_expiry_mode' && (row.value === 'month' || row.value === 'year')) this.leaveExpiryMode = row.value;
                        if (row.key === 'perm_expiry_mode' && (row.value === 'month' || row.value === 'year')) this.permExpiryMode = row.value;
                        if (row.key === 'clients' && Array.isArray(row.value)) {
                            this.clients = row.value;
                            try { localStorage.setItem('rc_clients', JSON.stringify(this.clients)); } catch {}
                        }
                        if (row.key === 'workstreams' && Array.isArray(row.value)) {
                            this.workstreams = row.value;
                            try { localStorage.setItem('rc_workstreams', JSON.stringify(this.workstreams)); } catch {}
                        }
                        if (row.key === 'target_quotas' && row.value && typeof row.value === 'object') {
                            this.targetQuotas = row.value;
                            try { localStorage.setItem('rc_target_quotas', JSON.stringify(this.targetQuotas)); } catch {}
                        }
                        if (row.key === 'role_access') this.roleAccess = row.value || {};
                        if (row.key === 'role_hierarchy' && row.value && typeof row.value === 'object') this.roleHierarchy = row.value;
                        if (row.key === 'policies_note') { this.policiesNote = row.value || ''; this.policyNoteDraft = this.policiesNote; }
                        if (row.key === 'active_broadcast' && row.value) {
                            this.activeBroadcast = (Date.now() - row.value.timestamp < 86400000) ? row.value : null;
                        }
                    });
                }

                if (mData) {
                    this.members = mData.map(m => ({
                        id: m.id, empId: m.emp_id, firstName: m.first_name, lastName: m.last_name,
                        name: `${m.first_name} ${m.last_name || ''}`.trim(),
                        dept: m.dept, role: m.role, shift: m.shift,
                        doj: m.doj, doe: m.doe, dob: m.dob, allowedPL: m.allowed_pl, allowedSL: m.allowed_sl,
                        allowedPerm: m.allowed_perm, captchaEnabled: m.captcha_enabled, auth_id: m.auth_id,
                        current_session: m.current_session
                    }));
                    this.members.sort((a, b) => a.empId.localeCompare(b.empId, undefined, { numeric: true, sensitivity: 'base' }));
                }
                invalidateMemo();
                this.syncError = (this.pendingSyncQueue || []).length > 0;
            } catch (e) {
                logDebug("Initial Config Pull Error:", e);
                this.syncError = true;
            } finally {
                this.isSyncing = false;
            }
        },

async fetchExceptionHistory() {
    if (!this.userSession) return;

    const statusMap = new Map(this.statusOptions.map(s => [s.id, s]));
    const exceptionCodes = new Set(['a', 'h', '1p', '2p', 'lop', 'loph', 'lop1', 'lop2', 'co', 'fh']);
    let rows = [];

    try {
        const { data: excData, error } = await this.supabase
            .from('member_exceptions_view')
            .select('date, status')
            .eq('member_id', this.userSession.id)
            .order('date', { ascending: false });

        if (!error && Array.isArray(excData) && excData.length > 0) {
            rows = excData
                .map(log => ({
                    date: log.date,
                    label: this.formatDate(log.date),
                    status: statusMap.get(log.status)
                }))
                .filter(item => item.status);
        }
    } catch (_) {
        // Fall through to attendanceData fallback
    }

    // Fallback when member_exceptions_view is empty, scoped differently, or missing a recent code (like 'h')
    if (rows.length === 0 && this.attendanceData) {
        const byDate = new Map();
        const uid = this.userSession.id;

        Object.entries(this.attendanceData).forEach(([date, map]) => {
            const st = map?.[uid];
            if (st && exceptionCodes.has(st)) {
                byDate.set(date, st);
            }
        });

        (this.leaveRequests || []).forEach(req => {
            if (req.status === 'approved' && this.isSameMemberRef(req.empId) && exceptionCodes.has(req.type)) {
                const start = req.startDate || req.start_date;
                const end = req.endDate || req.end_date || start;
                if (!start) return;
                for (let d = new Date(start + 'T00:00:00Z'); d <= new Date(end + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
                    const ds = d.toISOString().slice(0, 10);
                    if (!byDate.has(ds)) byDate.set(ds, req.type);
                }
            }
        });

        rows = Array.from(byDate.entries())
            .sort((a, b) => b[0].localeCompare(a[0]))
            .map(([date, code]) => ({
                date,
                label: this.formatDate(date),
                status: statusMap.get(code)
            }))
            .filter(item => item.status);
    }

    this.userExceptionHistory = rows;
    invalidateMemo();
},

        async syncUserData(silent = false, batch=rcReadBatch(this)) {
            this.coreReadOK=false;
            await this.refreshAccessRules(batch);
            if(!batch.active())return;
            this.isSyncing = true;
            try {
                const mine=(!this.isAdminAuthenticated&&!this.isManagerOrLead)?this.userSession?.id:null;
                const since=this.scopeStartStr;
                const select=(table,dateColumn,memberScoped=false)=>batch.read(table,()=>{
                    let q=this.supabase.from(table).select('*');
                    if(dateColumn)q=q.gte(dateColumn,since);
                    if(memberScoped&&mine)q=q.eq('member_id',mine);
                    return q;
                });
                const [
                    { data: lData, error: lDataErr6 },
                    { data: hData, error: hDataErr6 },
                    { data: vData, error: vDataErr6 },
                    { data: aData, error: aDataErr6 },
                    { data: pData, error: pDataErr6 },
                    { data: bData, error: bDataErr6 },
                    { data: capData, error: capDataErr6 }
                ] = await Promise.all([
                    select('leave_requests'),select('holidays'),select('member_ytd_stats',null,true),
                    select('attendance','date',true),select('punch_logs','date',true),
                    select('break_logs','log_date',true),select('captcha_logs','log_date',true)
                ]);
                if(!batch.active())return;

                if (lData) {
                    const memberNameMap = new Map();
                    for (let i = 0; i < this.members.length; i++) {
                        const m = this.members[i];
                        memberNameMap.set(m.id, m.name);
                        if (m.empId) memberNameMap.set(m.empId, m.name);
                    }
                    this.leaveRequests = lData.map(l => {
                        const snap = parseLeaveSnapshot(l);
                        return {
                            id: l.id, empId: l.emp_id, type: l.type, startDate: l.start_date,
                            endDate: l.end_date, startTime: l.start_time || '', endTime: l.end_time || '',
                            reason: snap.cleanReason, status: l.status,
                            ytdLeaveAvail: snap.ytdLeaveAvail,
                            ytdPermAvail: snap.ytdPermAvail,
                            requestedAt: l.requested_at || l.created_at || null,
                            approvedAt: l.approved_at || l.reviewed_at || null,
                            reviewedAt: l.reviewed_at || l.approved_at || null,
                            reviewedByName: l.reviewed_by_name || '',
                            reviewedByRole: l.reviewed_by_role || '',
                            reviewedByEmpId: l.reviewed_by_emp_id || '',
                            name: memberNameMap.get(l.emp_id) || ''
                        };
                    });
                }

                if (hData) this.holidayList = hData;

                const newYtdStats = {};
                if (vData) {
                    for (let i = 0; i < vData.length; i++) {
                        const row = vData[i];
                        newYtdStats[row.member_id] = {
                            leaves: row.ytd_leaves || 0,
                            compOffs: row.ytd_comp_off || 0,
                            permHours: row.ytd_perm_hours_used || 0
                        };
                    }
                }
                if(vData)this.ytdStats = newYtdStats;

                const newAtt = {};
                if (aData) {
                    for (let i = 0; i < aData.length; i++) {
                        const r = aData[i];
                        if (!newAtt[r.date]) newAtt[r.date] = {};
                        newAtt[r.date][r.member_id] = r.status;
                    }
                }
                if(aData)this.attendanceData = newAtt;

                const newPunch = {};
                if (pData) {
                    for (let i = 0; i < pData.length; i++) {
                        const r = pData[i];
                        if (!newPunch[r.date]) newPunch[r.date] = {};
                        newPunch[r.date][r.member_id] = {
                            in: r.in_time || '', out: r.out_time || '',
                            in_ip: r.in_ip || '', out_ip: r.out_ip || '',
                            breaks: [], captchas: []
                        };
                    }
                }
                if (bData) {
                    for (let i = 0; i < bData.length; i++) {
                        const b = bData[i];
                        if (!newPunch[b.log_date]) newPunch[b.log_date] = {};
                        if (!newPunch[b.log_date][b.member_id]) newPunch[b.log_date][b.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        newPunch[b.log_date][b.member_id].breaks.push({ start: b.start_time, end: b.end_time || '', type: b.type || '' });
                    }
                }
                if (capData) {
                    for (let i = 0; i < capData.length; i++) {
                        const c = capData[i];
                        if (!newPunch[c.log_date]) newPunch[c.log_date] = {};
                        if (!newPunch[c.log_date][c.member_id]) newPunch[c.log_date][c.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        newPunch[c.log_date][c.member_id].captchas.push({ time: c.check_time, status: c.status, ip: c.ip_address || '' });
                    }
                }
                // The three feeds share a display row. A failed read is different from
                // an empty result. Retain only failed fields from the same account.
                if(pDataErr6||bDataErr6||capDataErr6){
                    for(const [date,prior] of Object.entries(this.punchLogs||{})){
                        for(const [id,row] of Object.entries(prior||{})){
                            if(mine&&String(mine)!==id)continue;
                            const hasPunch=pDataErr6&&(row.in||row.out||row.in_ip||row.out_ip);
                            if(!hasPunch&&!(bDataErr6&&row.breaks?.length)&&!(capDataErr6&&row.captchas?.length))continue;
                            const day=newPunch[date]||(newPunch[date]={});
                            const rec=day[id]||(day[id]={in:'',out:'',in_ip:'',out_ip:'',breaks:[],captchas:[]});
                            if(pDataErr6){
                                const {breaks,captchas,...times}=row;
                                Object.assign(rec,times);
                            }
                            if(bDataErr6)rec.breaks=row.breaks||[];
                            if(capDataErr6)rec.captchas=row.captchas||[];
                        }
                    }
                }
                this.punchLogs = newPunch;
                invalidateMemo();

                if (!capDataErr6 && !pDataErr6 && this.userSession && !this.isImpersonating) {
                    const today = this.getActiveShiftDate();
                    const log = this.punchLogs[today]?.[this.userSession.id];
                    if (log && log.captchas) {
                        const activePending = log.captchas.find(c => c.status === 'Pending');
                        if (activePending && !this.showCaptchaModal) {
                            this.triggerCaptcha(activePending.time);
                        }
                    }
                }

                if(!capDataErr6&&!pDataErr6&&!bDataErr6)this.checkExpiredCaptchas();
                if(!this.ruleReadError&&![lDataErr6,hDataErr6,aDataErr6,pDataErr6].some(Boolean))this.processAutoLopForMissingPunches();
                setTimeout(() => {
                    this.renderUserCharts();
                    this.renderDashboardChart();
                }, 100);

                await this.flushPendingSyncQueue();
                if(!batch.active())return;
                this.syncError = (this.pendingSyncQueue || []).length > 0;
                this.coreReadOK=!this.ruleReadError&&![lDataErr6,hDataErr6,vDataErr6,aDataErr6,pDataErr6,bDataErr6,capDataErr6].some(Boolean);
            } catch (e) {
                batch.flag('core',e);
                logDebug("Cloud Pull Error:", e);
            } finally {
                this.isSyncing = false;
            }
        },

        async fetchHistoricalDate(targetDate) {
            this.isSyncing = true;
            this.fetchedOldDates.add(targetDate);

            try {
                const [
                    { data: aData },
                    { data: pData },
                    { data: bData },
                    { data: capData }
                ] = await Promise.all([
                    this.supabase.from('attendance').select('*').eq('date', targetDate),
                    this.supabase.from('punch_logs').select('*').eq('date', targetDate),
                    this.supabase.from('break_logs').select('*').eq('log_date', targetDate),
                    this.supabase.from('captcha_logs').select('*').eq('log_date', targetDate)
                ]);

                if (aData) {
                    if (!this.attendanceData[targetDate]) this.attendanceData[targetDate] = {};
                    aData.forEach(r => { this.attendanceData[targetDate][r.member_id] = r.status; });
                    this.attendanceData = { ...this.attendanceData };
                }

                if (!this.punchLogs[targetDate]) this.punchLogs[targetDate] = {};

                if (pData) {
                    pData.forEach(r => {
                        this.punchLogs[targetDate][r.member_id] = {
                            in: r.in_time || '', out: r.out_time || '', in_ip: r.in_ip || '', out_ip: r.out_ip || '', breaks: [], captchas: []
                        };
                    });
                }

                if (bData) {
                    bData.forEach(b => {
                        if (!this.punchLogs[targetDate][b.member_id]) this.punchLogs[targetDate][b.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        this.punchLogs[targetDate][b.member_id].breaks.push({ start: b.start_time, end: b.end_time || '', type: b.type || '' });
                    });
                }

                if (capData) {
                    capData.forEach(c => {
                        if (!this.punchLogs[targetDate][c.member_id]) this.punchLogs[targetDate][c.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        if (!this.punchLogs[targetDate][c.member_id].captchas) this.punchLogs[targetDate][c.member_id].captchas = [];
                        this.punchLogs[targetDate][c.member_id].captchas.push({ time: c.check_time, status: c.status, ip: c.ip_address || '' });
                    });
                }

                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
                this.showNote(`Historical log loaded for ${this.formatDate(targetDate)}`, "success");
            } catch (e) {
                logDebug("Historical Pull Error:", e);
                this.fetchedOldDates.delete(targetDate);
                this.showNote("Failed to load historical data", "error");
            } finally {
                this.isSyncing = false;
            }
        },

        toggleMemberVerification(mId) {
            if (!mId || !this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
            const idx = this.members.findIndex(m => m.id === mId);
            if (idx > -1) {
                const current = !!this.members[idx].captchaEnabled;
                this.members[idx].captchaEnabled = !current;

                if (this.userSession && this.userSession.id === mId && !this.isImpersonating) {
                    this.userSession.captchaEnabled = !current;
                    if (this.userSession.captchaEnabled) {
                        if ("Notification" in window && Notification.permission !== "granted") Notification.requestPermission();
                        this.scheduleNextCaptcha();
                    } else {
                        this.clearCaptchaTimers();
                    }
                }

                this.upsertMemberCloud(this.members[idx]);
                invalidateMemo();
                this.showNote(`Verification for ${this.members[idx].firstName} ${!current ? 'Enabled' : 'Disabled'}`, "success");
            }
        },

        startCaptchaTone() {
            this.stopCaptchaTone();
            try {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                const ctx = new AudioCtx();
                const playPulse = () => {
                    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
                    const osc = ctx.createOscillator();
                    const gain = ctx.createGain();
                    osc.type = 'sine';
                    osc.frequency.setValueAtTime(880, ctx.currentTime);
                    osc.frequency.setValueAtTime(660, ctx.currentTime + 0.14);
                    gain.gain.setValueAtTime(0.18, ctx.currentTime);
                    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
                    osc.connect(gain);
                    gain.connect(ctx.destination);
                    osc.start();
                    osc.stop(ctx.currentTime + 0.34);
                };
                playPulse();
                this._captchaToneInterval = setInterval(playPulse, 1800);
                this._captchaAudioCtx = ctx;
                this._unlockAudioHandler = () => {
                    if (this._captchaAudioCtx && this._captchaAudioCtx.state === 'suspended') {
                        this._captchaAudioCtx.resume().catch(() => {});
                    }
                    document.removeEventListener('click', this._unlockAudioHandler);
                    document.removeEventListener('keydown', this._unlockAudioHandler);
                    this._unlockAudioHandler = null;
                };
                document.addEventListener('click', this._unlockAudioHandler, { once: true });
                document.addEventListener('keydown', this._unlockAudioHandler, { once: true });
            } catch (e) { logDebug("AudioContext unavailable:", e); }
        },

        stopCaptchaTone() {
            if (this._captchaToneInterval) {
                clearInterval(this._captchaToneInterval);
                this._captchaToneInterval = null;
            }
            if (this._captchaAudioCtx) {
                try { this._captchaAudioCtx.close(); } catch (e) { logDebug("AudioContext close skipped:", e); }
                this._captchaAudioCtx = null;
            }
            if (this._unlockAudioHandler) {
                document.removeEventListener('click', this._unlockAudioHandler);
                document.removeEventListener('keydown', this._unlockAudioHandler);
                this._unlockAudioHandler = null;
            }
        },

        clearCaptchaTimers() {
            if (this.captchaTimer) { clearTimeout(this.captchaTimer); this.captchaTimer = null; }
            if (this.captchaTimeoutTimer) { clearTimeout(this.captchaTimeoutTimer); this.captchaTimeoutTimer = null; }
            if (this.captchaCountdownInterval) { clearInterval(this.captchaCountdownInterval); this.captchaCountdownInterval = null; }

            this.stopCaptchaTone();

            try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) { logDebug("Vibrate stop skipped:", e); }

            if (this._captchaVisibilityHandler) {
                document.removeEventListener('visibilitychange', this._captchaVisibilityHandler);
                window.removeEventListener('focus', this._captchaVisibilityHandler);
                this._captchaVisibilityHandler = null;
            }

            try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { logDebug("Fullscreen exit skipped:", e); }

            if (this.titleFlashInterval) {
                clearInterval(this.titleFlashInterval);
                this.titleFlashInterval = null;
                document.title = "RevCentric Solutions";
            }
        },

        scheduleNextCaptcha() {
            this.clearCaptchaTimers();
            if (!this.userSession || this.isImpersonating || !this.userSession.captchaEnabled || this.userOnBreak) return;
            const activeDate = this.getActiveShiftDate();
            const log = this.punchLogs[activeDate]?.[this.userSession.id];
            if (!log || !log.in || log.out) return;
            const minMs = 20 * 60 * 1000;
            const maxMs = 35 * 60 * 1000;
            const interval = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
            this.captchaTimer = setTimeout(() => {
                const currentLog = this.punchLogs[this.getActiveShiftDate()]?.[this.userSession?.id];
                if (this.userSession && !this.isImpersonating && this.userSession.captchaEnabled && !this.userOnBreak && currentLog?.in && !currentLog?.out) {
                    this.triggerCaptcha();
                }
            }, interval);
        },

        triggerCaptcha(forceTime = null) {
            if (this.isImpersonating) return;
            if (isMobileDevice()) {
                this.showNote("Verification Failed: Mobile devices are strictly prohibited.", "error");
                this.recordCaptchaResult('Failed');
                this.startBreak(null, 'Penalty');
                return;
            }
            this.clearCaptchaTimers();
            this.checkExpiredCaptchas();

            if (!this.userSession) return;
            if (!forceTime && !this.userSession.captchaEnabled) return;
            if (!forceTime && this.userOnBreak) return;

            const _guardDate = this.getActiveShiftDate();
            const _guardLog = this.punchLogs[_guardDate]?.[this.userSession.id];
            if (!forceTime && (!_guardLog?.in || _guardLog?.out)) return;

            if (this.showCaptchaModal && this.currentCaptchaTime) {
                this.recordCaptchaResult('Passed', this.currentCaptchaTime);
            }

            this.captchaTargetNumber = Math.floor(Math.random() * 10).toString();
            this.captchaInput = '';
            this.showCaptchaModal = true;

            if (forceTime) {
                this.currentCaptchaTime = forceTime;
            } else {
                this.currentCaptchaTime = this.getCurrentTimeIST();
                this.recordCaptchaResult('Pending', this.currentCaptchaTime);
            }

            if ("Notification" in window && Notification.permission === "granted") {
                try {
                    new Notification("🚨 Identity Verification Required", {
                        body: "Return to RevCentric NOW and enter your code. Failure will lock your session.",
                        icon: "logo.png",
                        requireInteraction: true,
                        vibrate: [300, 100, 300, 100, 300],
                        tag: "captcha-alert",
                        renotify: true
                    });
                } catch (e) { logDebug("Captcha notification skipped:", e); }
            }

            try { window.focus(); } catch (e) { logDebug("Window focus skipped:", e); }

            try {
                const el = document.documentElement;
                if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
                else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
            } catch (e) { logDebug("Fullscreen request skipped:", e); }

            this.startCaptchaTone();

            try {
                if (navigator.vibrate) navigator.vibrate([500, 200, 500, 200, 500, 200, 1000]);
            } catch (e) { logDebug("Vibrate skipped:", e); }

            const originalTitle = document.title || "RevCentric Solutions";
            let isFlashing = false;
            this.titleFlashInterval = setInterval(() => {
                document.title = isFlashing ? "🚨 VERIFY NOW 🚨" : originalTitle;
                isFlashing = !isFlashing;
            }, 800);

            try {
                const bc = new BroadcastChannel('revcentric_captcha');
                bc.postMessage({ type: 'CAPTCHA_TRIGGERED', userId: this.userSession?.id });
                bc.close();
            } catch (e) { logDebug("BroadcastChannel post skipped:", e); }

            this._captchaVisibilityHandler = () => {
                if (!document.hidden && this.showCaptchaModal) {
                    try { window.focus(); } catch (e) { logDebug("Focus skipped:", e); }
                    setTimeout(() => {
                        const el = document.querySelector('[x-ref="captchaInputRef"]') || document.getElementById('captcha-input-field');
                        if (el) el.focus();
                    }, 100);
                }
            };
            document.addEventListener('visibilitychange', this._captchaVisibilityHandler);
            window.addEventListener('focus', this._captchaVisibilityHandler);

            this.captchaTimeoutTimer = setTimeout(() => {
                this.handleCaptchaTimeout();
            }, 120000);
            this.captchaSecondsRemaining = 120;
            this.captchaCountdownInterval = setInterval(() => {
                if (this.captchaSecondsRemaining > 0) this.captchaSecondsRemaining--;
                else clearInterval(this.captchaCountdownInterval);
            }, 1000);
        },

        submitCaptcha() {
            if (!this.showCaptchaModal) return;
            this.clearCaptchaTimers();
            this.showCaptchaModal = false;

            const passed = this.captchaInput === this.captchaTargetNumber;
            this.recordCaptchaResult(passed ? 'Passed' : 'Failed');
            this.currentCaptchaTime = null;

            if (passed) {
                this.showNote("Verified Successfully", "success");
                this.scheduleNextCaptcha();
            } else {
                this.showNote("Verification Failed. Auto-initiating break.", "error");
                this.startBreak(null, 'Penalty');
            }
        },

        handleCaptchaTimeout() {
            if (!this.showCaptchaModal) return;
            this.showCaptchaModal = false;
            this.clearCaptchaTimers();

            this.recordCaptchaResult('Missed');
            this.currentCaptchaTime = null;

            this.showNote("Verification Missed. Auto-initiating break.", "error");
            this.startBreak(null, 'Penalty');
        },

        async recordCaptchaResult(status, timeOverride = null) {
            if (!this.userSession || this.isImpersonating) return;
            let secureTime = null;
            if (!timeOverride && !this.currentCaptchaTime) {
                secureTime = await fetchSecureApiTimeIST();
                if (!secureTime) return;
            }
            const activeDate = this.getActiveShiftDate();
            const uId = this.userSession.id;
            const checkTime = timeOverride || this.currentCaptchaTime || secureTime;
            const currentIp = await this.fetchDeviceAndNetworkInfo();

            this.checkSecurityFlag(currentIp, this.userSession.name);

            if (!this.punchLogs[activeDate]) this.punchLogs[activeDate] = {};
            if (!this.punchLogs[activeDate][uId] || !this.punchLogs[activeDate][uId].in) {
                this.punchLogs[activeDate][uId] = { in: secureTime, out: '', in_ip: currentIp, out_ip: '', breaks: [], captchas: [] };
            }
            if (!this.punchLogs[activeDate][uId].captchas) this.punchLogs[activeDate][uId].captchas = [];

            const existingIdx = this.punchLogs[activeDate][uId].captchas.findIndex(c => c.time === checkTime);
            if (existingIdx > -1) {
                this.punchLogs[activeDate][uId].captchas[existingIdx].status = status;
                this.punchLogs[activeDate][uId].captchas[existingIdx].ip = currentIp;
            } else {
                this.punchLogs[activeDate][uId].captchas.push({ time: checkTime, status: status, ip: currentIp });
            }
            this.punchLogs = { ...this.punchLogs };
            invalidateMemo();

            try {
                if (status === 'Pending') {
                    const { error } = await this.supabase.from('captcha_logs').insert({
                        member_id: uId, log_date: activeDate, check_time: checkTime, status: status, ip_address: currentIp
                    });
                    if (error) throw error;
                } else {
                    const { error } = await this.supabase.from('captcha_logs')
                        .update({ status: status, ip_address: currentIp })
                        .match({ member_id: uId, log_date: activeDate, check_time: checkTime });
                    if (error) throw error;
                }
            } catch (e) {
                logDebug("Captcha log error", e);
                this.syncError = true;
            }
        },

        async forceCaptcha(mId) {
            if (!this.hasWriteAccess('record')) return this.showNote("Read-only access for Log", "error");
            const checkTime = this.getCurrentTimeIST();
            const currentIp = await this.fetchDeviceAndNetworkInfo();

            const todayStr = getISTString();
            const yDate = getISTDateObject();
            yDate.setUTCDate(yDate.getUTCDate() - 1);
            const yesterdayStr = getISTString(yDate);

            let dateKey = this.currentDate;

            if (this.punchLogs[yesterdayStr]?.[mId]?.in && !this.punchLogs[yesterdayStr]?.[mId]?.out) {
                dateKey = yesterdayStr;
            } else if (this.punchLogs[todayStr]?.[mId]?.in && !this.punchLogs[todayStr]?.[mId]?.out) {
                dateKey = todayStr;
            }

            if (!this.punchLogs[dateKey]) this.punchLogs[dateKey] = {};
            if (!this.punchLogs[dateKey][mId]) this.punchLogs[dateKey][mId] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
            if (!this.punchLogs[dateKey][mId].captchas) this.punchLogs[dateKey][mId].captchas = [];

            const exists = this.punchLogs[dateKey][mId].captchas.find(c => c.time === checkTime);
            if (!exists) {
                this.punchLogs[dateKey][mId].captchas.push({ time: checkTime, status: 'Pending', ip: currentIp });
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
            }

            try {
                const { error } = await this.supabase.from('captcha_logs').insert({
                    member_id: mId, log_date: dateKey, check_time: checkTime, status: 'Pending', ip_address: currentIp
                });
                if (error) throw error;
                this.showNote(`Verification Forced on ${dateKey} log`, "success");
            } catch (e) {
                logDebug("Force captcha error:", e);
                this.showNote("Failed to force verify", "error");
            }
        },

        get activeAuthSession() {
            return this.originalAdminSession || this.userSession;
        },

        get isManagerOrLead() {
            if (this.isAdminAuthenticated) return true;
            const actor = this.activeAuthSession;
            if (!actor) return false;

            const r = actor.role;
            const allowedMenus = this.roleAccess[r] || [];

            if (Object.keys(this.roleAccess).length > 0) {
                const mgrKeys = ['dashboard', 'record', 'members', 'summary', 'master', 'superuser', 'hrsuite_write'];
                return allowedMenus.some(k => mgrKeys.includes(k) || k.endsWith('_write'));
            }

            const rLower = (r || '').toLowerCase();
            return rLower.includes('manager') || rLower.includes('lead') || rLower.includes('admin') || rLower.includes('hr');
        },

        get isSuperUser() {
            if (this.isAdminAuthenticated) return true;
            const actor = this.activeAuthSession;
            if (!actor || !actor.role) return false;
            const accessList = this.roleAccess[actor.role];
            return Array.isArray(accessList) ? accessList.includes('superuser') : false;
        },

        get formattedIdleTime() {
            const mins = Math.floor(this.idleSecondsRemaining / 60).toString().padStart(2, '0');
            const secs = (this.idleSecondsRemaining % 60).toString().padStart(2, '0');
            return `${mins}:${secs}`;
        },

        get activeTeamOnBreak() {
            if (!this.isManagerOrLead) return [];
            return memoizeFrame('activeTeamOnBreak', [
                this.isManagerOrLead, this.filteredMembers, this.punchLogs,
                this.userSession?.id, this.userSession?.shift, this.shifts
            ], () => {
                const activeDate = this.getActiveShiftDate();
                return this.filteredMembers.filter(m => this.isMemberOnBreak(m.id, activeDate));
            });
        },

        get pendingLeaveRequests() {
            const actor = this.activeAuthSession;
            return this.leaveRequests.filter(r => {
                if (r.status !== 'pending') return false;
                if (this.isManagerOrLead && !this.isSuperUser) {
                    const reqMember = this.resolveMember(r.empId);
                    if (reqMember && reqMember.dept !== actor?.dept) return false;
                }
                return true;
            });
        },
        get pendingLeaveCount() { return this.pendingLeaveRequests.length; },

        get reviewedLeaveRequests() {
            if (!this.isManagerOrLead) return [];
            const actor = this.activeAuthSession;
            return this.leaveRequests
                .filter(r => r.status !== 'pending' && (r.reviewedAt || r.approvedAt))
                .filter(r => {
                    if (this.isSuperUser) return true;
                    const reqMember = this.resolveMember(r.empId);
                    return !reqMember || reqMember.dept === actor?.dept;
                })
                .sort((a, b) => new Date(b.reviewedAt || b.approvedAt || 0) - new Date(a.reviewedAt || a.approvedAt || 0))
                .slice(0, 8);
        },

        get todayEvents() {
            return memoizeFrame('todayEvents', [
                this.isAdminAuthenticated, this.userSession?.id, this.userSession?.dept,
                this.userSession?.role, this.members, this.roleAccess, getISTString()
            ], () => {
                const curObj = getISTDateObject();
                const curM = curObj.getUTCMonth() + 1;
                const curD = curObj.getUTCDate();
                const curY = curObj.getUTCFullYear();
                const events = [];

                let targetMembers = [];
                if (this.isAdminAuthenticated || this.isSuperUser) {
                    targetMembers = this.members;
                } else if (this.userSession && this.userSession.dept) {
                    const myDept = String(this.userSession.dept).trim().toLowerCase();
                    targetMembers = this.members.filter(m => String(m.dept || '').trim().toLowerCase() === myDept);
                }

                for (let i = 0; i < targetMembers.length; i++) {
                    const m = targetMembers[i];
                    if (this.isExitedMember(m)) continue;
                    if (m.dob) {
                        const [, bM, bD] = m.dob.split('-').map(Number);
                        if (bM === curM && bD === curD) events.push({ id: 'bday_' + m.id, type: 'birthday', member: m, title: 'Birthday', icon: '🎂', color: 'text-pink-600', bg: 'bg-pink-100' });
                    }
                    if (m.doj) {
                        const [jY, jM, jD] = m.doj.split('-').map(Number);
                        if (jM === curM && jD === curD) {
                            const yrs = curY - jY;
                            events.push({ id: 'annv_' + m.id, type: 'anniversary', member: m, title: yrs > 0 ? `Anniversary (${yrs} Yr)` : 'Joined Today!', icon: yrs > 0 ? '🎊' : '🎉', color: yrs > 0 ? 'text-emerald-600' : 'text-indigo-600', bg: yrs > 0 ? 'bg-emerald-100' : 'bg-indigo-100' });
                        }
                    }
                }
                return events;
            });
        },

        get monthEvents() {
            return memoizeFrame('monthEvents', [
                this.calMonth, this.calYear, this.members, getISTString()
            ], () => {
                if (!this.members) return [];
                const currentMonth = this.calMonth;
                const currentYear = this.calYear;
                const events = [];
                let eventIdCounter = 1;

                for (let i = 0; i < this.members.length; i++) {
                    const member = this.members[i];
                    if (this.isExitedMember(member)) continue;
                    if (member.dob) {
                        const dobParts = member.dob.split('-');
                        const dobMonth = parseInt(dobParts[1], 10) - 1;
                        const dobDay = parseInt(dobParts[2], 10);

                        if (dobMonth === currentMonth) {
                            events.push({
                                id: eventIdCounter++,
                                type: 'birthday',
                                day: dobDay,
                                member: member,
                                title: 'Birthday',
                                icon: '🎂',
                                bg: 'bg-pink-100 dark:bg-pink-900/40',
                                color: 'text-pink-600 dark:text-pink-400'
                            });
                        }
                    }

                    if (member.doj) {
                        const dojParts = member.doj.split('-');
                        const dojYear = parseInt(dojParts[0], 10);
                        const dojMonth = parseInt(dojParts[1], 10) - 1;
                        const dojDay = parseInt(dojParts[2], 10);

                        if (dojMonth === currentMonth && currentYear > dojYear) {
                            const years = currentYear - dojYear;
                            events.push({
                                id: eventIdCounter++,
                                type: 'anniversary',
                                day: dojDay,
                                member: member,
                                title: `${years}Yr Work Anniversary`,
                                icon: '🎉',
                                bg: 'bg-emerald-100 dark:bg-emerald-900/40',
                                color: 'text-emerald-600 dark:text-emerald-400'
                            });
                        }
                    }
                }

                return events.sort((a, b) => a.day - b.day);
            });
        },

        get notificationGlowClass() {
            const events = this.todayEvents;
            if (events.some(e => e.type === 'birthday')) return 'shadow-[0_0_15px_rgba(236,72,153,0.6)] animate-pulse text-pink-500';
            if (events.some(e => e.type === 'anniversary')) return 'shadow-[0_0_15px_rgba(16,185,129,0.6)] animate-pulse text-emerald-500';
            if ((this.isAdminAuthenticated || this.isManagerOrLead) && this.offenderAlerts.length > 0) return 'shadow-[0_0_15px_rgba(244,63,94,0.6)] animate-pulse text-rose-500';
            if ((this.isAdminAuthenticated || this.isManagerOrLead) && this.pendingLeaveCount > 0) return 'shadow-[0_0_15px_rgba(99,102,241,0.6)] animate-pulse text-indigo-500';
            if (events.length > 0 || this.monthEvents.length > 0) return 'shadow-[0_0_15px_rgba(242,101,34,0.6)] animate-pulse text-[#f26522]';
            return 'text-zinc-400 hover:text-indigo-500';
        },

        get offenderAlerts() {
            return memoizeFrame('offenderAlerts', [
                this.members, this.attendanceData, this.punchLogs,
                this.userSession?.id, this.userSession?.dept, this.userSession?.role,
                this.isAdminAuthenticated, this.roleAccess
            ], () => {
                const alerts = [];
                const todayStr = this.getActiveShiftDate();
                const THRESHOLD = 480;
                const VIOLATION_LIMIT = 3;
                const actor = this.activeAuthSession;

                const [y, m, d] = todayStr.split('-').map(Number);
                const cutoffObj = new Date(Date.UTC(y, m - 1, d - 30));
                const cutoffDateStr = cutoffObj.toISOString().slice(0, 10);
                const punchDates = Object.keys(this.punchLogs).filter(date => date < todayStr && date >= cutoffDateStr);

                for (let i = 0; i < this.members.length; i++) {
                    const member = this.members[i];
                    if (!this.isManagerOrLead && (!this.userSession || this.userSession.id !== member.id)) continue;
                    if (this.isManagerOrLead && !this.isSuperUser && member.dept !== actor?.dept) continue;

                    const isPresentToday = this.attendanceData[todayStr]?.[member.id] === 'p' ||
                                          (this.punchLogs[todayStr]?.[member.id]?.in && !this.punchLogs[todayStr]?.[member.id]?.out);

                    if (isPresentToday) {
                        let violations = 0;
                        for (let j = 0; j < punchDates.length; j++) {
                            const date = punchDates[j];
                            const log = this.punchLogs[date]?.[member.id];
                            if (this.attendanceData[date]?.[member.id] === 'p' && log && log.in && log.out) {
                                const activeMins = this.getActiveMinsForLog(log, date);
                                if (activeMins > 0 && activeMins < THRESHOLD) violations++;
                            }
                        }
                        if (violations >= VIOLATION_LIMIT) {
                            alerts.push({ id: 'ai_' + member.id, member: member, violations: violations, title: 'Flight Risk Detected', message: `${violations} shifts under 8h in last 30 days`, icon: '🤖', color: 'text-rose-600', bg: 'bg-rose-100' });
                        }
                    }
                }
                return alerts.sort((a, b) => b.violations - a.violations);
            });
        },

        get userOnBreak() {
            if (!this.userSession) return false;
            const breaks = this.punchLogs[this.getActiveShiftDate()]?.[this.userSession.id]?.breaks;
            return !!(breaks && breaks.length > 0 && !breaks[breaks.length - 1].end);
        },
        isMemberOnBreak(mId, dateKey) {
            const breaks = this.punchLogs[dateKey]?.[mId]?.breaks;
            return !!(breaks && breaks.length > 0 && !breaks[breaks.length - 1].end);
        },

        resolveMember(idOrEmpId) {
            if (!idOrEmpId) return null;
            return this.members.find(m => m.id === idOrEmpId || m.empId === idOrEmpId) || null;
        },
	
	getApprovedLeaveForDate(session, dateStr) {
    if (!session || !dateStr) return null;
    const norm = (v) => String(v ?? '').trim().toUpperCase().replace(/^0+(?=\d+$)/, '');
    const sid = norm(session.id);
    const semp = norm(session.empId);

    return (this.leaveRequests || []).find((r) => {
        if (r.status !== 'approved') return false;
        const rid = norm(r.empId ?? r.emp_id);
        const matchesUser = (sid && rid === sid) || (semp && rid === semp);
        if (!matchesUser) return false;
        const start = r.startDate || r.start_date;
        const end = r.endDate || r.end_date || start;
        return start && end && dateStr >= start && dateStr <= end;
    }) || null;
},

isSameMemberRef(reqEmpId, session = this.userSession) {
    if (reqEmpId === undefined || reqEmpId === null || !session) return false;
    const norm = (v) => String(v).trim().toUpperCase().replace(/^0+(?=\d+$)/, '');
    const r = norm(reqEmpId);
    const id = norm(session.id || '');
    const empId = norm(session.empId || '');
    return (id && r === id) || (empId && r === empId);
},

getMyLeaveRequestsSorted() {
    if (!this.userSession) return [];
    return (this.leaveRequests || [])
        .filter(req => this.isSameMemberRef(req.empId ?? req.emp_id, this.userSession))
        .slice()
        .sort((a, b) => {
            const aStart = String(a.startDate || a.start_date || '');
            const bStart = String(b.startDate || b.start_date || '');
            if (aStart !== bStart) return bStart.localeCompare(aStart); // newest start date first

            const aEnd = String(a.endDate || a.end_date || '');
            const bEnd = String(b.endDate || b.end_date || '');
            if (aEnd !== bEnd) return bEnd.localeCompare(aEnd);

            const aReq = new Date(a.requestedAt || a.requested_at || a.created_at || 0).getTime() || 0;
            const bReq = new Date(b.requestedAt || b.requested_at || b.created_at || 0).getTime() || 0;
            return bReq - aReq;
        });
},	

        getLeaveDurationDays() {
            if (!this.newLeave?.startDate || !this.newLeave?.endDate) return 0;
            const s = new Date(this.newLeave.startDate + 'T00:00:00Z');
            const e = new Date(this.newLeave.endDate + 'T00:00:00Z');
            if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
            const days = Math.round((e - s) / 86400000) + 1;
            if (this.newLeave.type === 'h' || this.newLeave.type === 'loph') return days * 0.5;
            if (this.newLeave.type === '1p' || this.newLeave.type === 'lop1') return 0.125;
            if (this.newLeave.type === '2p' || this.newLeave.type === 'lop2') return 0.25;
            return days;
        },
        getCorrectionDurationLabel() {
            const mins = this.diffInMins(this.correctionForm?.inTime, this.correctionForm?.outTime);
            return mins > 0 ? this.formatBreakDisplay(mins) : '0m';
        },
        submitLeave() {
            if (this.isImpersonating) return this.showNote("Read-only preview mode. Exit Staff View to submit requests.", "error");
            if (!this.newLeave.type || !this.newLeave.startDate || !this.newLeave.endDate) return this.showNote("Request type and dates are required", "error");
            const timedTypes = ['1p', '2p', 'lop1', 'lop2', 'h', 'loph'];
            const needsTime = timedTypes.includes(this.newLeave.type);
            const startTime = this.newLeave.startTime || '';
            const endTime = this.newLeave.endTime || '';
            if (needsTime) {
                if (!startTime || !endTime) return this.showNote("Start and end times are required", "error");
                if (this.newLeave.startDate !== this.newLeave.endDate) return this.showNote("Timed requests must use the same start and end date", "error");
                const [sh, sm] = startTime.split(':').map(Number);
const [eh, em] = endTime.split(':').map(Number);
const startMins = sh * 60 + sm;
let endMins = eh * 60 + em;
if (endMins <= startMins) endMins += 1440; // overnight wrap (e.g., 11:10 PM -> 02:30 AM)
const duration = endMins - startMins;

if (duration <= 0 || duration > 720) {
    return this.showNote("Invalid time window for half-day / permission request", "error");
}
                const expected = ({ '1p': 60, 'lop1': 60, '2p': 120, 'lop2': 120 })[this.newLeave.type];
                if (expected && duration !== expected) return this.showNote(`This request must be exactly ${expected / 60} hour${expected === 60 ? '' : 's'}`, "error");
            }
            if (this.newLeave.endDate < this.newLeave.startDate) return this.showNote("End date cannot be before start date", "error");

            if(this.leaveImpact.duplicate)return this.showNote('An identical request is already pending or approved.','error');
            const mMetrics = this.individualStats?.metrics;
            const ytdLeaveAvail = (mMetrics && mMetrics.remainingLeavesYTD !== undefined && mMetrics.remainingLeavesYTD !== null)
                ? mMetrics.remainingLeavesYTD : null;
            const ytdPermAvail = (mMetrics && mMetrics.prmAvailYTD !== undefined && mMetrics.prmAvailYTD !== null)
                ? mMetrics.prmAvailYTD : null;

            const req = {
                id: generateSecureId(),
                empId: this.userSession.id,
                name: this.userSession.name,
                type: this.newLeave.type,
                startDate: this.newLeave.startDate,
                endDate: this.newLeave.endDate,
                startTime: needsTime ? startTime : '',
                endTime: needsTime ? endTime : '',
                reason: this.newLeave.reason,
                ytdLeaveAvail,
                ytdPermAvail,
                status: 'pending',
                requestedAt: getNow().toISOString(),
                approvedAt: null,
                reviewedAt: null,
                reviewedByName: '',
                reviewedByRole: '',
                reviewedByEmpId: ''
            };
            this.leaveRequests.unshift(req);
            this.upsertLeaveCloud(req);
            invalidateMemo();
            this.showLeaveModal = false;
            this.newLeave = { type: 'a', startDate: '', endDate: '', startTime: '', endTime: '', reason: '' };
            this.showNote("Leave Request Forwarded", "success");
        },

        getLeaveReviewerInfo() {
            const reviewer = this.activeAuthSession;
            if (reviewer) {
                return {
                    name: reviewer.name || `${reviewer.firstName || ''} ${reviewer.lastName || ''}`.trim() || 'Manager',
                    role: reviewer.role || 'Manager',
                    empId: reviewer.empId || ''
                };
            }
            if (this.isAdminAuthenticated) {
                return { name: 'Master Admin', role: 'Administrator', empId: 'MASTER_ADMIN' };
            }
            return { name: 'Authorized Approver', role: 'Approver', empId: '' };
        },

        recordLeaveReview(req, status) {
            const reviewer = this.getLeaveReviewerInfo();
            const reviewedAt = getNow().toISOString();
            req.status = status;
            req.approvedAt = reviewedAt;
            req.reviewedAt = reviewedAt;
            req.reviewedByName = reviewer.name;
            req.reviewedByRole = reviewer.role;
            req.reviewedByEmpId = reviewer.empId;
            this.upsertLeaveCloud(req);
        },

        approveLeave(reqId) {
            if (!this.hasWriteAccess('record') && !this.hasWriteAccess('members')) {
                return this.showNote("Read-only access: approval requires write permission", "error");
            }
            const req = this.leaveRequests.find(r => r.id === reqId);
            if (!req) return;
            this.recordLeaveReview(req, 'approved');

            const targetMember = this.resolveMember(req.empId);
            const targetId = targetMember ? targetMember.id : req.empId;

            for (let d = new Date(req.startDate + 'T00:00:00Z'); d <= new Date(req.endDate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
                const dStr = d.toISOString().slice(0, 10);
                if (!this.attendanceData[dStr]) this.attendanceData[dStr] = {};
                this.attendanceData[dStr][targetId] = req.type;
                this.upsertAttCloud(dStr, targetId, req.type);
            }
            this.attendanceData = { ...this.attendanceData };
            invalidateMemo();
            this.showNote(`Approved leave for ${req.name}`);
        },

        rejectLeave(reqId) {
            if (!this.hasWriteAccess('record') && !this.hasWriteAccess('members')) {
                return this.showNote("Read-only access: rejection requires write permission", "error");
            }
            const req = this.leaveRequests.find(r => r.id === reqId);
            if (req) {
                this.recordLeaveReview(req, 'rejected');
                invalidateMemo();
                this.showNote(`Rejected leave for ${req.name}`, "error");
            }
        },

        processAutoHolidays() {
            const bulkRecords = [];
            this.holidayList.forEach(h => {
                this.members.forEach(m => {
                    if (h.dept === 'All' || h.dept === m.dept) {
                        if (!this.attendanceData[h.date]?.[m.id]) {
                            if (!this.attendanceData[h.date]) this.attendanceData[h.date] = {};
                            this.attendanceData[h.date][m.id] = 'fh';
                            bulkRecords.push({ date: h.date, member_id: m.id, status: 'fh' });
                        }
                    }
                });
            });
            if (bulkRecords.length > 0) {
                this.attendanceData = { ...this.attendanceData };
                invalidateMemo();
                this.bulkUpsertAttCloud(bulkRecords);
            }
        },

        processAutoLopForMissingPunches() {
            const nowISTMs = getISTDate().getTime();
            const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
            const bulkRecords = [];
            const weekOffSet = new Set(Array.isArray(this.weekOffDays) ? this.weekOffDays : [0, 6]);

            const targetMembers = (this.isAdminAuthenticated || this.isManagerOrLead)
                ? this.members
                : (this.userSession ? [this.userSession] : []);

            const shiftMap = new Map(this.shifts.map(s => [s.name, s]));
            const approvedLeaves = this.leaveRequests.filter(l => l.status === 'approved');

            const datesToCheck = [];
            for (let i = 0; i < 7; i++) {
                const d = getISTDateObject();
                d.setUTCDate(d.getUTCDate() - i);
                const dateStr = getISTString(d);
                const [y, mo, day] = dateStr.split('-').map(Number);
                datesToCheck.push({ dateStr, y, mo, day, dayOfWeek: new Date(Date.UTC(y, mo - 1, day)).getUTCDay() });
            }

            for (let di = 0; di < datesToCheck.length; di++) {
                const { dateStr, y, mo, day, dayOfWeek } = datesToCheck[di];

                for (let mi = 0; mi < targetMembers.length; mi++) {
                    const m = targetMembers[mi];
                    if (m.doj && dateStr < m.doj) continue;
                    if (m.doe && dateStr > m.doe) continue;

                    const shiftObj = shiftMap.get(m.shift);
                    if (!shiftObj || !shiftObj.inTime || !shiftObj.outTime) continue;

                    const [outH, outM] = shiftObj.outTime.split(':').map(Number);
                    const isNightShift = shiftObj.inTime > shiftObj.outTime;

                    let shiftEndMs = Date.UTC(y, mo - 1, day, outH, outM);
                    if (isNightShift) shiftEndMs += 86400000;
                    if (nowISTMs < shiftEndMs + TWELVE_HOURS_MS) continue;

                    if (this.isDateLocked?.(dateStr)) continue;
                    const currentStatus = this.attendanceData[dateStr]?.[m.id];
                    if (currentStatus && getStatusRule(currentStatus)?.protected) continue;

                    const isHoliday = this.holidayList.some(
                        h => h.date === dateStr && (h.dept === 'All' || h.dept === m.dept)
                    );
                    if (isHoliday) continue;

                    const hasApprovedLeave = approvedLeaves.some(
                        l => this.isSameMemberRef(l.empId, m) && l.startDate <= dateStr && l.endDate >= dateStr
                    );
                    if (hasApprovedLeave) continue;

                    const log = this.punchLogs[dateStr]?.[m.id];
                    const isMissingOut = Boolean(log?.in && !log?.out);
                    const isMissingIn = !log?.in && !weekOffSet.has(dayOfWeek) && !this.punchOptional(m.id,dateStr);

                    if (isMissingOut || isMissingIn) {
                        if (!this.attendanceData[dateStr]) this.attendanceData[dateStr] = {};
                        this.attendanceData[dateStr][m.id] = 'lop';
                        bulkRecords.push({ date: dateStr, member_id: m.id, status: 'lop' });
                    }
                }
            }

            if (bulkRecords.length > 0) {
                this.attendanceData = { ...this.attendanceData };
                invalidateMemo();
                this.bulkUpsertAttCloud(bulkRecords);
            }
        },

        addHoliday() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            if (!this.newHoliday.name || !this.newHoliday.date) return this.showNote("Invalid Details", "error");
            const h = { ...this.newHoliday, name: this.newHoliday.name.trim(), id: generateSecureId() };
            this.holidayList.push(h);
            this.holidayList = [...this.holidayList];
            this.upsertHolidayCloud(h);
            invalidateMemo();
            this.newHoliday = { name: '', date: '', dept: 'All' };
            this.showNote("Holiday Processed Successfully");
        },

        startEditHoliday(holiday) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.editingHolidayId = holiday.id;
            this.editHolidayForm = { id: holiday.id, name: holiday.name, date: holiday.date, dept: holiday.dept || 'All' };
        },
        cancelEditHoliday() {
            this.editingHolidayId = null;
            this.editHolidayForm = { id: '', name: '', date: '', dept: 'All' };
        },
        async saveEditHoliday() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const id = this.editingHolidayId;
            const name = (this.editHolidayForm.name || '').trim();
            const date = this.editHolidayForm.date;
            const dept = this.editHolidayForm.dept || 'All';
            if (!id || !name || !date) return this.showNote("Holiday name and date are required", "error");
            const updated = { id, name, date, dept };
            this.holidayList = this.holidayList.map(h => h.id === id ? updated : h);
            await this.upsertHolidayCloud(updated);
            invalidateMemo();
            this.cancelEditHoliday();
            this.showNote("Holiday updated", "success");
        },

        async removeHoliday(id) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const holiday = this.holidayList.find(h => h.id === id);
            if (!holiday) return;
            if (this.isDeleteBlocked(holiday.name, await this.getHolidayUsage(holiday))) return;
            try {
                const { error } = await this.supabase.from('holidays').delete().eq('id', id);
                if (error) throw error;
            } catch (e) {
                logDebug("Holiday delete error:", e);
                this.syncError = true;
                return this.showNote("Holiday delete failed to sync", "error");
            }
            this.holidayList = this.holidayList.filter(h => h.id !== id);
            if (this.editingHolidayId === id) this.cancelEditHoliday();
            invalidateMemo();
            this.showNote("Holiday removed", "success");
        },

        getCurrentTimeIST() {
            return fmtISTTimeShort.format(getNow());
        },
        formatTimeDisplay(time24) {
            if (!time24) return '--:--';
            const [h, m] = time24.split(':');
            const hNum = parseInt(h, 10);
            const ampm = hNum >= 12 ? 'PM' : 'AM';
            return `${(hNum % 12 || 12).toString().padStart(2, '0')}:${m} ${ampm}`;
        },
        formatHoursDecimal(mins) { return (!mins || mins <= 0) ? '0.00 Hrs' : (mins / 60).toFixed(2) + ' Hrs'; },

        getActiveShiftDate() {
            if (!this.userSession) return getISTString();
            const member = this.members.find(m => m.id === this.userSession.id) || this.userSession;
            const shiftName = member.shift || this.userSession.shift || '';
            const shiftObj = this.shifts.find(s => s.name === shiftName) || {};
            const istNow = getISTDate();
            const currentHourIST = istNow.getUTCHours();
            const isNightShift = (shiftObj.inTime && shiftObj.outTime)
                ? (shiftObj.inTime > shiftObj.outTime)
                : (shiftName.toLowerCase().includes('night') || shiftName.toLowerCase().includes('us'));

            if (isNightShift && currentHourIST < 16) {
                const y = getISTDateObject(); y.setUTCDate(y.getUTCDate() - 1); return getISTString(y);
            } else if (!isNightShift && currentHourIST < 5) {
                const y = getISTDateObject(); y.setUTCDate(y.getUTCDate() - 1);
                if (this.punchLogs[getISTString(y)]?.[member.id]?.in && !this.punchLogs[getISTString(y)]?.[member.id]?.out) return getISTString(y);
            }
            return getISTString();
        },

        resetIdleTimer() {
            if (this.idleInterval) {
                clearInterval(this.idleInterval);
                this.idleInterval = null;
            }

            const monitorAdmin = this.isAdminAuthenticated;
            const monitorUser = this.userSession && !this.userSession.captchaEnabled && !this.userOnBreak && !this.isManagerOrLead;
            this.idleSecondsRemaining = this.idleTimeout / 1000;

            if (monitorAdmin || monitorUser) {
                this.idleInterval = setInterval(() => {
                    this.idleSecondsRemaining--;

                    if (this.idleSecondsRemaining <= 0) {
                        clearInterval(this.idleInterval);
                        this.idleInterval = null;

                        if (this.isAdminAuthenticated) {
                            this.logoutAdmin();
                            this.showNote("Vault auto-locked due to inactivity", "error");
                        }
                        if (this.userSession && !this.userSession.captchaEnabled && !this.userOnBreak && !this.isManagerOrLead) {
                            this.logoutUser();
                            this.showNote("Session expired due to inactivity", "error");
                        }
                    }
                }, 1000);
            }
        },

        checkExpiredCaptchas() {
            const now = this.getCurrentTimeIST();
            let updated = false;

            if (this.userSession && !this.isImpersonating) {
                const today = this.getActiveShiftDate();
                const uid = this.userSession.id;
                const log = this.punchLogs[today]?.[uid];

                if (log && log.captchas) {
                    const pendings = log.captchas.filter(c => c.status === 'Pending');
                    for (const cap of pendings) {
                        if (this.diffInMins(cap.time, now) >= 2) {
                            cap.status = 'Missed';
                            updated = true;

                            if (this.showCaptchaModal && this.currentCaptchaTime === cap.time) {
                                this.showCaptchaModal = false;
                                this.clearCaptchaTimers();
                                this.currentCaptchaTime = null;
                            }

                            this.supabase.from('captcha_logs')
                                .update({ status: 'Missed' })
                                .match({ member_id: uid, log_date: today, check_time: cap.time }).then();

                            if (!this.userOnBreak) {
                                this.showNote("Verification Missed (Timeout). Tool Locked.", "error");
                                this.startBreak(null, 'Penalty');
                            }
                        }
                    }
                }
            }

            if (this.isAdminAuthenticated || this.isManagerOrLead) {
                const checkDate = this.currentDate;
                if (this.punchLogs[checkDate]) {
                    for (const mId in this.punchLogs[checkDate]) {
                        if (this.userSession && this.userSession.id === mId) continue;

                        const log = this.punchLogs[checkDate][mId];
                        if (log && log.captchas) {
                            const pendings = log.captchas.filter(c => c.status === 'Pending');
                            for (const cap of pendings) {
                                if (this.diffInMins(cap.time, now) >= 2) {
                                    cap.status = 'Missed';
                                    updated = true;

                                    this.supabase.from('captcha_logs')
                                        .update({ status: 'Missed' })
                                        .match({ member_id: mId, log_date: checkDate, check_time: cap.time }).then();

                                    const breaks = log.breaks || [];
                                    if (breaks.length === 0 || breaks[breaks.length - 1].end !== '') {
                                        breaks.push({ start: cap.time, end: '', type: 'Penalty' });
                                        this.supabase.from('break_logs').insert({
                                            member_id: mId, log_date: checkDate, start_time: cap.time, type: 'Penalty'
                                        }).then();
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (updated) {
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
            }
        },

        async startBreak(timeOverride = null, type = null) {
            if (this.isImpersonating) return this.showNote("Read-only preview mode. Exit Staff View to perform actions.", "error");
            if (isMobileDevice()) {
                this.showNote("Action Denied: Breaks cannot be initiated from a mobile device.", "error");
                return;
            }
            if (!this.userSession) return;

            let breakType = type || this.selectedBreakType;
            if (timeOverride && !breakType) breakType = 'Penalty';

            if (!breakType) {
                this.showNote("Please select a break type first.", "error");
                return;
            }

            this.clearCaptchaTimers();
            const secureTime = await fetchSecureApiTimeIST();
            if (!secureTime) return;

            const activeDate = this.getActiveShiftDate();
            const uId = this.userSession.id;
            const startTime = (typeof timeOverride === 'string') ? timeOverride : secureTime;

            if (!this.punchLogs[activeDate]) this.punchLogs[activeDate] = {};
            if (!this.punchLogs[activeDate][uId]) this.punchLogs[activeDate][uId] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
            if (!this.punchLogs[activeDate][uId].breaks) this.punchLogs[activeDate][uId].breaks = [];

            const breaks = this.punchLogs[activeDate][uId].breaks;

            if (breaks.length > 0 && !breaks[breaks.length - 1].end) {
                if (timeOverride) {
                    breaks[breaks.length - 1].start = startTime;
                    try {
                        const { error } = await this.supabase.from('break_logs').update({ start_time: startTime, type: breakType })
                            .match({ member_id: uId, log_date: activeDate }).is('end_time', null);
                        if (error) throw error;
                    } catch (e) {
                        logDebug("Break update error:", e);
                        this.syncError = true;
                        this.showNote("Break update failed to sync", "error");
                    }
                }
            } else {
                breaks.push({ start: startTime, end: '', type: breakType });
                try {
                    const { error } = await this.supabase.from('break_logs').insert({
                        member_id: uId, log_date: activeDate, start_time: startTime, type: breakType
                    });
                    if (error) throw error;
                } catch (e) {
                    logDebug("Break start error", e);
                    this.syncError = true;
                    this.showNote("Break start failed to sync", "error");
                }
            }

            this.punchLogs = { ...this.punchLogs };
            invalidateMemo();
            this.breakPinInput = '';

            this.showNote(timeOverride ? "Penalty Break Applied" : `${breakType} Break Started`, timeOverride ? "error" : "success");
            try { const elem = document.documentElement; if (elem.requestFullscreen) elem.requestFullscreen().catch(e => e); } catch (e) { logDebug("Fullscreen skipped:", e); }
            setTimeout(() => { const el = document.getElementById('break-pin-input'); if (el) el.focus(); }, 100);
        },

        async handleBreakUnlock() {
            if (this.isImpersonating || !this.userSession) return;
            const candidatePin = String(this.breakPinInput || '').trim();
            if (!candidatePin) return;
            try {
                const { data: verified, error } = await this.supabase.rpc('verify_member_pin', {
                    p_member_id: this.userSession.id,
                    p_pin: candidatePin
                });
                if (error || verified !== true) {
                    this.pinErrorShake = true;
                    setTimeout(() => this.pinErrorShake = false, 500);
                    this.showNote("Invalid PIN.", "error");
                    this.breakPinInput = '';
                    return;
                }
                await this.endBreak();
                this.breakPinInput = '';
                try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(e => e); } catch (e) { logDebug("Fullscreen exit skipped:", e); }
            } catch (e) {
                logDebug("Break unlock RPC error:", e);
                this.showNote("Unable to verify PIN right now.", "error");
                this.breakPinInput = '';
            }
        },

        async endBreak() {
            if (this.isImpersonating) return this.showNote("Read-only preview mode. Exit Staff View to perform actions.", "error");
            if (isMobileDevice()) {
                this.showNote("Action Denied: Breaks cannot be ended from a mobile device.", "error");
                return;
            }
            if (!this.userSession) return;
            const secureTime = await fetchSecureApiTimeIST();
            if (!secureTime) return;
            const activeDate = this.getActiveShiftDate();
            const uId = this.userSession.id;
            const breaks = this.punchLogs[activeDate]?.[uId]?.breaks;
            const endTime = secureTime;

            if (breaks && breaks.length > 0 && !breaks[breaks.length - 1].end) {
                breaks[breaks.length - 1].end = endTime;
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();

                try {
                    const { error } = await this.supabase.from('break_logs')
                        .update({ end_time: endTime })
                        .match({ member_id: uId, log_date: activeDate })
                        .is('end_time', null);
                    if (error) throw error;
                } catch (e) {
                    logDebug("Break end error", e);
                    this.syncError = true;
                    this.showNote("Break end failed to sync", "error");
                }

                this.showNote("Break Ended", "success");
                this.selectedBreakType = '';
                this.scheduleNextCaptcha();
            }
        },

        diffInMins(t1, t2) {
            if (!t1 || !t2) return 0;
            const m1 = parseTimeToMins(t1);
            const m2 = parseTimeToMins(t2);
            if (m1 < 0 || m2 < 0) return 0;
            const diff = m2 - m1;
            return diff < 0 ? diff + 1440 : diff;
        },

        calculateTotalBreakMins(breaks) {
            if (!breaks || !breaks.length) return 0;
            const now = this.getCurrentTimeIST();
            let total = 0;
            for (let i = 0; i < breaks.length; i++) {
                const b = breaks[i];
                if (b.type !== 'Split Shift') total += this.diffInMins(b.start, b.end || now);
            }
            return total;
        },

        calculateSplitShiftMins(breaks) {
            if (!breaks || !breaks.length) return 0;
            const now = this.getCurrentTimeIST();
            let total = 0;
            for (let i = 0; i < breaks.length; i++) {
                const b = breaks[i];
                if (b.type === 'Split Shift') total += this.diffInMins(b.start, b.end || now);
            }
            return total;
        },

        getActiveMinsForLog(log, dateKey) {
            if (!log || !log.in) return 0;
            const isLiveLog = dateKey === this.getActiveShiftDate() || dateKey === getISTString();
            const outTime = log.out || (isLiveLog ? this.getCurrentTimeIST() : null);
            if (!outTime) return 0;
            const gross = this.diffInMins(log.in, outTime);
            let allBreaks = 0;
            if (log.breaks && log.breaks.length) {
                for (let i = 0; i < log.breaks.length; i++) {
                    allBreaks += this.diffInMins(log.breaks[i].start, log.breaks[i].end || outTime);
                }
            }
            return Math.max(0, gross - allBreaks);
        },

        formatBreakDisplay(mins) {
            if (!mins || mins <= 0) return '0m';
            return Math.floor(mins / 60) > 0 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
        },
        formatClockDisplay(mins) {
            if (!mins || mins <= 0) return '00:00';
            const h = Math.floor(mins / 60).toString().padStart(2, '0');
            const m = (mins % 60).toString().padStart(2, '0');
            return `${h}:${m}`;
        },

        get dashboardStats() {
            return memoizeFrame('dashboardStats', [
                this.dashboardPeriod, this.attendanceData, this.filteredMembers, this.leaveRequests
            ], () => {
                const dates = this.getFilteredDatesByPeriod(this.dashboardPeriod);
                const totals = {};
                this.statusOptions.forEach(o => totals[o.id] = 0);
                const members = this.filteredMembers;
                const approvedLeaves = this.leaveRequests.filter(l => l.status === 'approved' && l.type === 'a');

                let grandTotal = 0;
                let approvedLeaveDays = 0;
                let unapprovedAbsentDays = 0;

                for (let i = 0; i < dates.length; i++) {
                    const dk = dates[i];
                    const dayMap = this.attendanceData[dk];
                    if (!dayMap) continue;
                    for (let j = 0; j < members.length; j++) {
                        const m = members[j];
                        const st = dayMap[m.id];
                        if (!st) continue;

                        totals[st] = (totals[st] || 0) + 1;
                        grandTotal++;

                        if (st === 'a') {
                            const isApproved = approvedLeaves.some(l =>
                                (l.empId === m.id || l.empId === m.empId) && l.startDate <= dk && l.endDate >= dk
                            );
                            if (isApproved) approvedLeaveDays++;
                            else unapprovedAbsentDays++;
                        }
                    }
                }

                const presentTotal = (totals.p || 0) + (totals.wfh || 0) + (totals['1p'] || 0) + (totals['2p'] || 0);
                const leaveTotal = approvedLeaveDays + (totals.h || 0) + (totals.co || 0) + (totals.fh || 0);
                const absentAndLopTotal = unapprovedAbsentDays + (totals.lop || 0) + (totals.loph || 0) + (totals.lop1 || 0) + (totals.lop2 || 0);

                return { totals, grandTotal, kpis: { presentTotal, leaveTotal, absentAndLopTotal } };
            });
        },

        get userPatterns() {
            return memoizeFrame('userPatterns', [
                this.dashboardPeriod, this.attendanceData, this.punchLogs, this.filteredMembers
            ], () => {
                const todayStr = getISTString();
                const ist = getISTDateObject();
                const curY = ist.getUTCFullYear();
                const curM = ist.getUTCMonth() + 1;
                const curD = ist.getUTCDate();

                const isInPeriod = (d) => {
                    const [y, m, day] = d.split('-').map(Number);
                    if (this.dashboardPeriod === 'day') return y === curY && m === curM && day === curD;
                    if (this.dashboardPeriod === 'month') return y === curY && m === curM;
                    return y === curY;
                };

                const dates = Array.from(new Set([
                    ...this.getFilteredDatesByPeriod(this.dashboardPeriod),
                    ...Object.keys(this.punchLogs).filter(isInPeriod)
                ]));

                return this.filteredMembers.map(m => {
                    let totalActiveMins = 0;
                    let totalBreakMins = 0;
                    let loggedDays = 0;
                    let breakExceeds = 0;
                    let leaves = 0;

                    for (let i = 0; i < dates.length; i++) {
                        const dk = dates[i];
                        const st = this.attendanceData[dk]?.[m.id];
                        const log = this.punchLogs[dk]?.[m.id];

                        if (st === 'a' || st === 'lop') leaves += 1;
                        else if (st === 'h' || st === 'loph') leaves += 0.5;

                        if (log && log.in) {
                            const brkMins = this.calculateTotalBreakMins(log.breaks);
                            if (brkMins > 60) breakExceeds++;
                            if (log.out || dk === todayStr) {
                                totalActiveMins += this.getActiveMinsForLog(log, dk);
                                totalBreakMins += brkMins;
                                loggedDays++;
                            }
                        }
                    }

                    const avgNetMins = loggedDays > 0 ? Math.round(totalActiveMins / loggedDays) : 0;
                    const avgBreakMins = loggedDays > 0 ? Math.round(totalBreakMins / loggedDays) : 0;
                    const totalFlags = breakExceeds + Math.ceil(leaves);

                    return {
                        id: m.id,
                        empId: m.empId,
                        name: m.name,
                        dept: m.dept || 'General',
                        shift: m.shift || 'Standard',
                        avgNetMins,
                        avgBreakMins,
                        loggedDays,
                        breakExceeds,
                        leaves,
                        totalFlags
                    };
                })
                .filter(u => u.loggedDays > 0 || u.totalFlags > 0)
                .sort((a, b) => b.totalFlags - a.totalFlags || b.avgBreakMins - a.avgBreakMins || a.avgNetMins - b.avgNetMins);
            });
        },

        get individualStats() {
            if (!this.userSession) return null;
            return memoizeFrame('individualStats', [
                this.userSession?.id, this.members, this.calYear, this.calMonth,
                this.shifts, this.attendanceData, this.punchLogs,
                this.userExceptionHistory, this.holidayList,
                this.leaveExpiryMode, this.permExpiryMode
            ], () => {
                const user = this.members.find(m => m.id === this.userSession.id) || this.userSession;

                const curRef = getISTDateObject();
                const curM = curRef.getUTCMonth() + 1;
                const curD = curRef.getUTCDate();

                const calY = this.calYear;
                const calM = this.calMonth + 1;
                const id = user.id;

		const statusMap = new Map(this.statusOptions.map(s => [s.id, s]));
                const stats = { periodTotals: {}, history: [] };
                this.statusOptions.forEach(opt => stats.periodTotals[opt.id] = 0);
                

                const userShift = this.shifts.find(s => s.name === user.shift) || { inTime: '09:00', outTime: '18:00' };
                const totalShiftMins = this.diffInMins(userShift.inTime, userShift.outTime) || 540;
                const allowedBreakMins = 60;
                const baseTargetMins = totalShiftMins - allowedBreakMins;

                const activeDateKey = this.getActiveShiftDate();
                const unrecorded = { id: '-', label: 'Unrecorded', color: 'text-slate-400', bg: 'bg-slate-100/50', display: '-' };

                for (let i = 0; i < 15; i++) {
                    const day = getISTDateObject(); day.setUTCDate(day.getUTCDate() - i);
                    const dk = getISTString(day);
                    const sObj = statusMap.get(this.attendanceData[dk]?.[id]) || unrecorded;
                    stats.history.push({ date: dk, label: day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' }), status: sObj, punch: this.punchLogs[dk]?.[id] || {} });
                }

                const mtd = {
                    p: 0, co: 0, lv: 0, prmHrs: 0, lop: 0, activeMins: 0, breakMins: 0,
                    completedDays: 0, targetActiveMins: 0, targetBreakMins: 0
                };
                const ytd = {
                    lv: 0, prm: 0, co: 0, activeMins: 0, breakMins: 0,
                    completedDays: 0, lop: 0
                };

                const processedDates = new Set();

                const processStatus = (s, dk) => {
                    if (!s) return;
                    const [dy, dm] = dk.split('-').map(Number);

                    if (dy === calY && dm <= calM) {
                        if (s === 'co') ytd.co += 1;
                        else if (s === 'a') ytd.lv += 1;
                        else if (s === 'h') ytd.lv += 0.5;
                        else if (s === '1p') ytd.prm += 1;
                        else if (s === '2p') ytd.prm += 2;
                        else if (s === 'lop') ytd.lop += 1;
                        else if (s === 'loph') ytd.lop += 0.5;
                        else if (s === 'lop1') ytd.lop += 0.125;
                        else if (s === 'lop2') ytd.lop += 0.25;

                        if (dm === calM) {
                            if (s === 'p' || s === 'wfh' || s === '1p' || s === '2p' || s === 'co' || s === 'lop1' || s === 'lop2') mtd.p += 1;
                            else if (s === 'h' || s === 'loph') mtd.p += 0.5;

                            if (s === 'co') mtd.co += 1;
                            if (s === 'h') mtd.lv += 0.5;
                            else if (s === 'a') mtd.lv += 1;

                            if (s === '1p') mtd.prmHrs += 1;
                            else if (s === '2p') mtd.prmHrs += 2;

                            if (s === 'lop') mtd.lop += 1;
                            else if (s === 'loph') mtd.lop += 0.5;
                            else if (s === 'lop1') mtd.lop += 0.125;
                            else if (s === 'lop2') mtd.lop += 0.25;
                        }

                        if (s === 'p' || s === 'wfh' || s === '1p' || s === '2p' || s === 'co' || s === 'h' || s === 'lop1' || s === 'lop2' || s === 'loph') {
                            const log = this.punchLogs[dk]?.[id];
                            const isActiveShift = (dk === activeDateKey && log && log.in && !log.out);

                            if (!isActiveShift) {
                                let dailyActiveTarget = baseTargetMins;
                                if (s === '1p' || s === 'lop1') dailyActiveTarget = (baseTargetMins - 60);
                                else if (s === '2p' || s === 'lop2') dailyActiveTarget = (baseTargetMins - 120);
                                else if (s === 'h' || s === 'loph') dailyActiveTarget = (baseTargetMins / 2);

                                const dailyBreakTarget = (s === 'h' || s === 'loph') ? (allowedBreakMins / 2) : allowedBreakMins;

                                ytd.completedDays++;

                                if (dm === calM) {
                                    mtd.targetActiveMins += dailyActiveTarget;
                                    mtd.targetBreakMins += dailyBreakTarget;
                                    mtd.completedDays++;
                                }
                            }
                        }
                    }
                };

                const attKeys = Object.keys(this.attendanceData);
                for (let i = 0; i < attKeys.length; i++) {
                    const dk = attKeys[i];
                    processedDates.add(dk);
                    processStatus(this.attendanceData[dk][id], dk);
                }

                if (this.userExceptionHistory) {
                    for (let i = 0; i < this.userExceptionHistory.length; i++) {
                        const exc = this.userExceptionHistory[i];
                        if (!processedDates.has(exc.date) && exc.status) {
                            processStatus(exc.status.id, exc.date);
                        }
                    }
                }

                const punchKeys = Object.keys(this.punchLogs);
                for (let i = 0; i < punchKeys.length; i++) {
                    const dk = punchKeys[i];
                    const log = this.punchLogs[dk]?.[id];
                    if (log && log.in && log.out) {
                        const [dy, dm] = dk.split('-').map(Number);
                        if (dy === calY && dm <= calM) {
                            const isActiveShift = (dk === activeDateKey && !log.out);
                            if (!isActiveShift) {
                                const activeMins = this.getActiveMinsForLog(log, dk);
                                const breakMins = this.calculateTotalBreakMins(log.breaks);

                                ytd.activeMins += activeMins;
                                ytd.breakMins += breakMins;

                                if (dm === calM) {
                                    mtd.activeMins += activeMins;
                                    mtd.breakMins += breakMins;
                                }
                            }
                        }
                    }
                }

                const monthsActiveThisYear = this.getMonthsActiveInYear(user.doj, calY, calM);

                const totalYearlyLeaves = (user.allowedPL || 0) + (user.allowedSL || 0);
                const limitPerMonth = totalYearlyLeaves / 12;
                const proratedLimitYTD = limitPerMonth * monthsActiveThisYear;
                const isMonthlyLeave = this.leaveExpiryMode === 'month';
                const leaveQuota = isMonthlyLeave ? limitPerMonth : proratedLimitYTD;
                const leaveUsed = isMonthlyLeave ? mtd.lv : ytd.lv;
                const leaveCo = isMonthlyLeave ? mtd.co : ytd.co;
                const remainingYTD = leaveQuota + leaveCo - leaveUsed;

                const netUsedLeaves = Math.max(0, leaveUsed - leaveCo);
                let leaveMonthUtilizedNum = limitPerMonth > 0 ? Math.ceil(netUsedLeaves / limitPerMonth) : 0;
                if (leaveMonthUtilizedNum > 12) leaveMonthUtilizedNum = 12;
                const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                const leaveMonthStr = leaveMonthUtilizedNum > 0 ? monthNames[leaveMonthUtilizedNum - 1] : "N/A";
                const potentialLeaveLOP = Math.max(0, netUsedLeaves - leaveQuota);

                const permLimitPerMonth = user.allowedPerm || 0;
                const proratedPermLimitYTD = permLimitPerMonth * monthsActiveThisYear;
                const isMonthlyPerm = this.permExpiryMode === 'month';
                const permQuota = isMonthlyPerm ? permLimitPerMonth : proratedPermLimitYTD;
                const permUsed = isMonthlyPerm ? mtd.prmHrs : ytd.prm;
                let permMonthUtilizedNum = permLimitPerMonth > 0 ? Math.ceil(permUsed / permLimitPerMonth) : 0;
                if (permMonthUtilizedNum > 12) permMonthUtilizedNum = 12;
                const permMonthStr = permMonthUtilizedNum > 0 ? monthNames[permMonthUtilizedNum - 1] : "N/A";
                const potentialPermLOP = Math.max(0, permUsed - permQuota);

                return {
                    ...stats,
                    isAnniversary: !this.isExitedMember(user) && user.doj ? (user.doj.split('-').map(Number)[1] === curM && user.doj.split('-').map(Number)[2] === curD) : false,
                    isBirthday: !this.isExitedMember(user) && user.dob ? (user.dob.split('-').map(Number)[1] === curM && user.dob.split('-').map(Number)[2] === curD) : false,
                    holidays: this.holidayList.filter(h => h.dept === 'All' || h.dept === user.dept),
                    metrics: {
                        presentMTD: mtd.p,
                        coMTD: mtd.co,
                        lvMTD: mtd.lv,
                        prmUsedMTD: mtd.prmHrs,
                        lopMTD: mtd.lop,

                        plAllowed: user.allowedPL || 0,
                        slAllowed: user.allowedSL || 0,
                        coEarned: ytd.co,
                        monthlyLeaveLimit: Number(limitPerMonth.toFixed(2)),
                        proratedLeaveLimitYTD: Number(leaveQuota.toFixed(2)),
                        leaveQuotaYTD: Number(leaveQuota.toFixed(2)),
                        permQuotaYTD: permQuota,

                        usedLeavesMTD: mtd.lv,
                        usedLeavesYTD: leaveUsed,
                        remainingLeavesYTD: Number(remainingYTD.toFixed(2)),

                        prmAvailYTD: permQuota - permUsed,
                        prmUsedYTD: permUsed,
                        lopYTD: ytd.lop,

                        leaveMonthUtilized: leaveMonthStr,
                        leaveLOPWarning: Number(potentialLeaveLOP.toFixed(2)),
                        permMonthUtilized: permMonthStr,
                        permLOPWarning: potentialPermLOP,

                        targetActiveMTD: mtd.completedDays > 0 ? Math.round(mtd.targetActiveMins / mtd.completedDays) : baseTargetMins,
                        targetBreakMTD: mtd.completedDays > 0 ? Math.round(mtd.targetBreakMins / mtd.completedDays) : allowedBreakMins,

                        avgActiveMTD: mtd.completedDays > 0 ? Math.round(mtd.activeMins / mtd.completedDays) : 0,
                        avgBreakMTD: mtd.completedDays > 0 ? Math.round(mtd.breakMins / mtd.completedDays) : 0,

                        avgActiveYTD: ytd.completedDays > 0 ? Math.round(ytd.activeMins / ytd.completedDays) : 0,
                        avgBreakYTD: ytd.completedDays > 0 ? Math.round(ytd.breakMins / ytd.completedDays) : 0
                    }
                };
            });
        },

        getAdherenceTier() {
            if (!this.individualStats?.metrics) return 'Silver Tier';

            const m = this.individualStats.metrics;
            const targetMins = m.targetActiveMTD || 480;
            const activePercent = ((m.avgActiveMTD || 0) / Math.max(1, targetMins)) * 100;
            const leavesOver = (m.remainingLeavesYTD < 0);
            const permsOver = (m.prmAvailYTD < 0);
            const breakCompliant = (m.avgBreakMTD || 0) <= (m.targetBreakMTD || 60);

            if (activePercent >= 95 && breakCompliant && !leavesOver && !permsOver) return 'Platinum Tier';
            if (activePercent >= 85 && !leavesOver && !permsOver) return 'Gold Tier';
            if (activePercent >= 75) return 'Silver Tier';
            return 'Action Needed';
        },

        get rangeSummaryData() {
            return memoizeFrame('rangeSummaryData', [
                this.summaryStartDate, this.summaryEndDate, this.filteredMembers,
                this.attendanceData, this.punchLogs, this.ytdStats,
                this.leaveExpiryMode, this.permExpiryMode
            ], () => {
                const sDate = this.summaryStartDate, eDate = this.summaryEndDate;
                const istFallback = getISTDateObject();
                const endY = eDate ? parseInt(eDate.split('-')[0], 10) : istFallback.getUTCFullYear();
                const endM = eDate ? parseInt(eDate.split('-')[1], 10) : (istFallback.getUTCMonth() + 1);

                const attDatesInRange = Object.keys(this.attendanceData).filter(dk => dk >= sDate && dk <= eDate);
                const punchDatesInYear = Object.keys(this.punchLogs).filter(dk => {
                    const y = parseInt(dk.split('-')[0], 10);
                    return y === endY && dk <= eDate;
                });

                return this.filteredMembers.map(m => {
                    const d = {
                        presentMTD: 0, absentMTD: 0, halfMTD: 0, wfhMTD: 0, coMTD: 0,
                        prmHrsMTD: 0, lopMTD: 0, holidayMTD: 0, lvYTD: 0, prmYTDUsed: 0,
                        availLv: 0, availPrm: 0, avgActiveMTD: 0, avgBreakMTD: 0, avgActiveYTD: 0, avgBreakYTD: 0
                    };
                    const ytd = { act: 0, brk: 0, days: 0 };
                    const mtd = { act: 0, brk: 0, days: 0 };

                    for (let i = 0; i < attDatesInRange.length; i++) {
                        const s = this.attendanceData[attDatesInRange[i]]?.[m.id];
                        if (!s) continue;
                        if (s === 'p') d.presentMTD += 1;
                        else if (s === 'wfh') { d.presentMTD += 1; d.wfhMTD += 1; }
                        else if (s === 'a') d.absentMTD += 1;
                        else if (s === 'h') { d.halfMTD += 1; d.presentMTD += 0.5; }
                        else if (s === 'co') d.coMTD += 1;
                        else if (s === '1p') { d.presentMTD += 1; d.prmHrsMTD += 1; }
                        else if (s === '2p') { d.presentMTD += 1; d.prmHrsMTD += 2; }
                        else if (s === 'lop') d.lopMTD += 1;
                        else if (s === 'loph') { d.presentMTD += 0.5; d.lopMTD += 0.5; }
                        else if (s === 'lop1') { d.presentMTD += 1; d.lopMTD += 0.125; }
                        else if (s === 'lop2') { d.presentMTD += 1; d.lopMTD += 0.25; }
                        else if (s === 'fh') d.holidayMTD += 1;
                    }

                    for (let i = 0; i < punchDatesInYear.length; i++) {
                        const dk = punchDatesInYear[i];
                        const log = this.punchLogs[dk]?.[m.id];
                        if (!log || !log.in) continue;
                        const mm = parseInt(dk.split('-')[1], 10);
                        const act = this.getActiveMinsForLog(log, dk);
                        const brk = this.calculateTotalBreakMins(log.breaks);
                        ytd.act += act; ytd.brk += brk; ytd.days++;
                        if (mm === endM) { mtd.act += act; mtd.brk += brk; mtd.days++; }
                    }

                    const dbYTD = this.ytdStats[m.id] || { leaves: 0, compOffs: 0, permHours: 0 };
                    d.lvYTD = dbYTD.leaves;
                    d.prmYTDUsed = dbYTD.permHours;

                    let monthsActiveThisYear = endM;
                    if (m.doj) {
                        const dojParts = m.doj.split('-');
                        if (dojParts.length === 3) {
                            const dojY = parseInt(dojParts[0], 10);
                            const dojM = parseInt(dojParts[1], 10);
                            if (dojY === endY) monthsActiveThisYear = Math.max(1, endM - dojM + 1);
                            else if (dojY > endY) monthsActiveThisYear = 0;
                        }
                    }

                    const totalYearlyLeaves = (m.allowedPL || 0) + (m.allowedSL || 0);
                    const limitPerMonth = totalYearlyLeaves / 12;
                    const proratedLimitYTD = limitPerMonth * monthsActiveThisYear;
                    const remainingYTD = proratedLimitYTD + dbYTD.compOffs - dbYTD.leaves;

                    const leaveQuota = this.leaveExpiryMode === 'month' ? limitPerMonth : proratedLimitYTD;
                    const leaveUsed = this.leaveExpiryMode === 'month' ? (d.absentMTD + d.halfMTD) : dbYTD.leaves;
                    const leaveCo = this.leaveExpiryMode === 'month' ? d.coMTD : dbYTD.compOffs;
                    const permQuota = this.permExpiryMode === 'month' ? (m.allowedPerm || 0) : ((m.allowedPerm || 0) * monthsActiveThisYear);
                    const permUsed = this.permExpiryMode === 'month' ? d.prmHrsMTD : dbYTD.permHours;
                    d.availLv = Number((leaveQuota + leaveCo - leaveUsed).toFixed(2));
                    d.availPrm = permQuota - permUsed;

                    d.avgActiveMTD = mtd.days ? Math.floor(mtd.act / mtd.days) : 0;
                    d.avgBreakMTD = mtd.days ? Math.floor(mtd.brk / mtd.days) : 0;
                    d.avgActiveYTD = ytd.days ? Math.floor(ytd.act / ytd.days) : 0;
                    d.avgBreakYTD = ytd.days ? Math.floor(ytd.brk / ytd.days) : 0;

                    return { ...m, ...d };
                });
            });
        },

        getSortedSummaryData(reportFilter = '', sortField = 'name', sortAsc = true) {
            const q = (reportFilter || '').trim().toLowerCase();
            const rows = this.rangeSummaryData.filter(d =>
                !q ||
                d.name.toLowerCase().includes(q) ||
                d.empId.toLowerCase().includes(q) ||
                (d.dept && d.dept.toLowerCase().includes(q))
            );
            return rows.slice().sort((a, b) => {
                const va = a[sortField];
                const vb = b[sortField];
                if (typeof va === 'number' || typeof vb === 'number') {
                    return sortAsc ? (Number(va || 0) - Number(vb || 0)) : (Number(vb || 0) - Number(va || 0));
                }
                const sa = String(va || '').toLowerCase();
                const sb = String(vb || '').toLowerCase();
                return sortAsc ? sa.localeCompare(sb) : sb.localeCompare(sa);
            });
        },

        isLiveLogForMember(m, log, dateKey) {
            if (!log || !log.in || log.out) return false;
            if (dateKey === this.initialToday) return true;
            const y = getISTDateObject();
            y.setUTCDate(y.getUTCDate() - 1);
            if (dateKey !== getISTString(y)) return false;
            const shiftObj = this.shifts.find(s => s.name === m?.shift);
            const isNight = shiftObj?.inTime && shiftObj?.outTime
                ? (shiftObj.inTime > shiftObj.outTime)
                : (m?.shift || '').toLowerCase().includes('night');
            const curHr = parseInt(getISTTime24().split(':')[0], 10);
            return isNight ? curHr < 14 : curHr < 5;
        },

        isMemberActiveDuty(mId, dateKey = this.currentDate) {
            const m = this.members.find(x => x.id === mId);
            return this.isLiveLogForMember(m, this.punchLogs[dateKey]?.[mId], dateKey);
        },

        getRequiredActiveMinsForStatus(statusId) {
            return getRequiredMinsForStatusCode(statusId);
        },

        getLogDatesInRange() {
            const start = this.logStartDate || this.currentDate;
            const end = this.logEndDate || start;
            const fromStr = start <= end ? start : end;
            const toStr = start <= end ? end : start;
            const dates = [];
            const cur = new Date(toStr + 'T00:00:00Z');
            const min = new Date(fromStr + 'T00:00:00Z');
            let guard = 0;
            while (cur >= min && guard < 31) {
                dates.push(cur.toISOString().slice(0, 10));
                cur.setUTCDate(cur.getUTCDate() - 1);
                guard++;
            }
            return dates;
        },

        getBaseRecordRows(logSearch = '') {
            return memoizeFrame(`logBaseRows_${logSearch}`, [
                this.logStartDate, this.logEndDate, this.filteredMembers,
                this.punchLogs, this.attendanceData, this.liveMinuteTick,
                this.shifts, this.initialToday, logSearch
            ], () => {
                const q = (logSearch || '').trim().toLowerCase();
                const dates = this.getLogDatesInRange();
                const nowStr = this.getCurrentTimeIST();
                const rows = [];

                for (let di = 0; di < dates.length; di++) {
                    const dStr = dates[di];
                    const dayPunches = this.punchLogs[dStr] || {};
                    const dayAtt = this.attendanceData[dStr] || {};

                    for (let mi = 0; mi < this.filteredMembers.length; mi++) {
                        const m = this.filteredMembers[mi];
                        if (m.doe && m.doe < dStr) continue;

                        if (q) {
                            const hit = m.name.toLowerCase().includes(q) ||
                                m.empId.toLowerCase().includes(q) ||
                                (m.dept && m.dept.toLowerCase().includes(q)) ||
                                dStr.includes(q);
                            if (!hit) continue;
                        }

                        const log = dayPunches[m.id] || null;
                        const statusId = dayAtt[m.id] || '';
                        const isLive = this.isLiveLogForMember(m, log, dStr);
                        const onBreak = !!(log?.breaks?.length && !log.breaks[log.breaks.length - 1].end);

                        let elapsedMins = 0;
                        let activeMins = 0;
                        let breakMins = 0;

                        if (log && log.breaks && log.breaks.length) {
                            for (let bi = 0; bi < log.breaks.length; bi++) {
                                const b = log.breaks[bi];
                                if (b.type !== 'Split Shift') {
                                    const bEnd = b.end || (log.out || (isLive ? nowStr : b.start));
                                    breakMins += this.diffInMins(b.start, bEnd);
                                }
                            }
                        }

                        if (log && log.in && (log.out || isLive)) {
                            const effOut = log.out || nowStr;
                            const gross = this.diffInMins(log.in, effOut);
                            let splitMins = 0;
                            let allBreakMins = 0;
                            if (log.breaks && log.breaks.length) {
                                for (let bi = 0; bi < log.breaks.length; bi++) {
                                    const b = log.breaks[bi];
                                    const dur = this.diffInMins(b.start, b.end || effOut);
                                    allBreakMins += dur;
                                    if (b.type === 'Split Shift') splitMins += dur;
                                }
                            }
                            elapsedMins = Math.max(0, gross - splitMins);
                            activeMins = Math.max(0, gross - allBreakMins);
                        }

                        const requiredMins = this.getRequiredActiveMinsForStatus(statusId);
                        const isShortShift = !!(log?.in && log?.out && activeMins > 0 && requiredMins > 0 && activeMins < requiredMins);
                        const isBreakViolation = breakMins > 60;
                        const hasBreaks = !!(log?.breaks?.length);
                        const hasCaptchas = !!(log?.captchas?.length);

                        rows.push({
                            key: `${dStr}|${m.id}`,
                            date: dStr,
                            member: m,
                            log,
                            statusId,
                            isActiveDuty: isLive,
                            onBreak: onBreak && isLive,
                            elapsedMins,
                            activeMins,
                            breakMins,
                            requiredMins,
                            isShortShift,
                            isBreakViolation,
                            hasBreaks,
                            hasCaptchas
                        });
                    }
                }
                return rows;
            });
        },

        getLogQuickCounts(logSearch = '') {
            const rows = this.getBaseRecordRows(logSearch);
            let active = 0, punchedout = 0, onBreak = 0;
            for (let i = 0; i < rows.length; i++) {
                if (rows[i].isActiveDuty) active++;
                if (rows[i].log?.out) punchedout++;
                if (rows[i].onBreak) onBreak++;
            }
            return { all: rows.length, active, punchedout, break: onBreak };
        },

        getVisibleRecordRows(logSearch = '', quickFilter = 'all', sortField = 'name', sortAsc = true) {
            const base = this.getBaseRecordRows(logSearch);
            const list = quickFilter === 'all' ? base : base.filter(r => {
                if (quickFilter === 'active') return r.isActiveDuty;
                if (quickFilter === 'punchedout') return !!r.log?.out;
                if (quickFilter === 'break') return r.onBreak;
                return true;
            });

            if (!sortField) return list;

            const statusLabelMap = new Map(this.statusOptions.map(s => [s.id, s.label]));

            return list.slice().sort((a, b) => {
                if (sortField === 'date') {
                    return (sortAsc ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || a.member.name.localeCompare(b.member.name);
                }
                if (sortField === 'name') {
                    return (sortAsc ? a.member.name.localeCompare(b.member.name) : b.member.name.localeCompare(a.member.name)) || b.date.localeCompare(a.date);
                }
                if (sortField === 'in' || sortField === 'out') {
                    const ta = parseTimeToMins(a.log?.[sortField]);
                    const tb = parseTimeToMins(b.log?.[sortField]);
                    if (ta < 0 && tb < 0) return a.member.name.localeCompare(b.member.name);
                    if (ta < 0) return 1;
                    if (tb < 0) return -1;
                    return (sortAsc ? (ta - tb) : (tb - ta)) || a.member.name.localeCompare(b.member.name);
                }
                if (sortField === 'elapsed' || sortField === 'active') {
                    const hasA = !!(a.log?.in && (a.log?.out || a.isActiveDuty));
                    const hasB = !!(b.log?.in && (b.log?.out || b.isActiveDuty));
                    if (!hasA && !hasB) return a.member.name.localeCompare(b.member.name);
                    if (!hasA) return 1;
                    if (!hasB) return -1;
                    const va = sortField === 'elapsed' ? a.elapsedMins : a.activeMins;
                    const vb = sortField === 'elapsed' ? b.elapsedMins : b.activeMins;
                    return (sortAsc ? (va - vb) : (vb - va)) || a.member.name.localeCompare(b.member.name);
                }
                if (sortField === 'break') {
                    return (sortAsc ? (a.breakMins - b.breakMins) : (b.breakMins - a.breakMins)) || a.member.name.localeCompare(b.member.name);
                }
                if (sortField === 'status') {
                    if (!a.statusId && !b.statusId) return a.member.name.localeCompare(b.member.name);
                    if (!a.statusId) return 1;
                    if (!b.statusId) return -1;
                    const la = statusLabelMap.get(a.statusId) || a.statusId;
                    const lb = statusLabelMap.get(b.statusId) || b.statusId;
                    return (sortAsc ? la.localeCompare(lb) : lb.localeCompare(la)) || a.member.name.localeCompare(b.member.name);
                }
                return 0;
            });
        },

        async loadLogDateRange() {
            if (!this.logStartDate) this.logStartDate = this.initialToday;
            if (!this.logEndDate) this.logEndDate = this.logStartDate;

            if (this.logStartDate > this.logEndDate) {
                this.logEndDate = this.logStartDate;
            }

            const startMs = new Date(this.logStartDate + 'T00:00:00Z').getTime();
            const endMs = new Date(this.logEndDate + 'T00:00:00Z').getTime();
            const spanDays = Math.floor((endMs - startMs) / 86400000) + 1;

            if (spanDays > 31) {
                const clamped = new Date(endMs - 30 * 86400000);
                this.logStartDate = clamped.toISOString().slice(0, 10);
                this.showNote("Log range capped at 31 days. Use Reports for longer periods.", "error");
            }

            this.currentDate = this.logEndDate;
            const dates = this.getLogDatesInRange();
            const needsFetch = dates.some(d => this.scopeStartStr && d < this.scopeStartStr && !this.fetchedOldDates.has(d));

            if (!needsFetch) {
                invalidateMemo();
                return;
            }

            this.isSyncing = true;
            try {
                const [{ data: aData }, { data: pData }, { data: bData }, { data: capData }] = await Promise.all([
                    this.supabase.from('attendance').select('*').gte('date', this.logStartDate).lte('date', this.logEndDate),
                    this.supabase.from('punch_logs').select('*').gte('date', this.logStartDate).lte('date', this.logEndDate),
                    this.supabase.from('break_logs').select('*').gte('log_date', this.logStartDate).lte('log_date', this.logEndDate),
                    this.supabase.from('captcha_logs').select('*').gte('log_date', this.logStartDate).lte('log_date', this.logEndDate)
                ]);

                if (aData) {
                    aData.forEach(r => {
                        if (!this.attendanceData[r.date]) this.attendanceData[r.date] = {};
                        this.attendanceData[r.date][r.member_id] = r.status;
                    });
                    this.attendanceData = { ...this.attendanceData };
                }

                if (pData) {
                    pData.forEach(r => {
                        if (!this.punchLogs[r.date]) this.punchLogs[r.date] = {};
                        if (!this.punchLogs[r.date][r.member_id]) {
                            this.punchLogs[r.date][r.member_id] = { in: r.in_time || '', out: r.out_time || '', in_ip: r.in_ip || '', out_ip: r.out_ip || '', breaks: [], captchas: [] };
                        } else {
                            this.punchLogs[r.date][r.member_id].in = r.in_time || '';
                            this.punchLogs[r.date][r.member_id].out = r.out_time || '';
                            this.punchLogs[r.date][r.member_id].in_ip = r.in_ip || '';
                            this.punchLogs[r.date][r.member_id].out_ip = r.out_ip || '';
                        }
                    });
                }

                if (bData) {
                    bData.forEach(b => {
                        if (!this.punchLogs[b.log_date]) this.punchLogs[b.log_date] = {};
                        if (!this.punchLogs[b.log_date][b.member_id]) this.punchLogs[b.log_date][b.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        const breaks = this.punchLogs[b.log_date][b.member_id].breaks;
                        if (!breaks.find(ex => ex.start === b.start_time)) {
                            breaks.push({ start: b.start_time, end: b.end_time || '', type: b.type || '' });
                        }
                    });
                }

                if (capData) {
                    capData.forEach(c => {
                        if (!this.punchLogs[c.log_date]) this.punchLogs[c.log_date] = {};
                        if (!this.punchLogs[c.log_date][c.member_id]) this.punchLogs[c.log_date][c.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        const caps = this.punchLogs[c.log_date][c.member_id].captchas;
                        if (!caps.find(ex => ex.time === c.check_time)) {
                            caps.push({ time: c.check_time, status: c.status, ip: c.ip_address || '' });
                        }
                    });
                }

                dates.forEach(d => this.fetchedOldDates.add(d));
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
                this.showNote(`Loaded logs for ${this.formatDate(this.logStartDate)} to ${this.formatDate(this.logEndDate)}`, "success");
            } catch (e) {
                logDebug("Log Range Fetch Error:", e);
                this.showNote("Failed to fetch log range", "error");
            } finally {
                this.isSyncing = false;
            }
        },

        shiftLogRange(deltaDays) {
            const shiftStr = (str) => {
                const parts = (str || this.initialToday).split('-').map(Number);
                const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
                dt.setUTCDate(dt.getUTCDate() + deltaDays);
                return dt.toISOString().slice(0, 10);
            };
            this.logStartDate = shiftStr(this.logStartDate);
            this.logEndDate = shiftStr(this.logEndDate);
            this.loadLogDateRange();
        },

        resetLogToToday() {
            this.logStartDate = this.initialToday;
            this.logEndDate = this.initialToday;
            this.currentDate = this.initialToday;
            invalidateMemo();
        },

        async exportCurrentLogView(logSearch = '', quickFilter = 'all', sortField = 'name', sortAsc = true, customRows = null) {
            if (!this.hasAccess('record')) return this.showNote("Access denied", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");

            const rows = Array.isArray(customRows) ? customRows : this.getVisibleRecordRows(logSearch, quickFilter, sortField, sortAsc);
            if (!rows.length) return this.showNote("No log rows to export", "error");

            const statusMap = new Map(this.statusOptions.map(s => [s.id, s.label]));
            const exportRows = rows.map(r => {
                const violations = [];
                if (r.isBreakViolation) violations.push('Break > 60m');
                if (r.isShortShift) violations.push(`Shift < ${Math.round(r.requiredMins / 60)}h`);
                const captchaFails = (r.log?.captchas || []).filter(c => c.status !== 'Passed').length;

                return {
                    'Date': r.date,
                    'Emp ID': r.member.empId,
                    'Name': r.member.name,
                    'Department': r.member.dept || 'General',
                    'Shift': r.member.shift || '',
                    'In Punch': r.log?.in || '',
                    'Out Punch': r.log?.out || (r.isActiveDuty ? 'Active' : ''),
                    'Shift Elapsed': this.formatClockDisplay(r.elapsedMins),
                    'Net Active': this.formatClockDisplay(r.activeMins),
                    'Break (Mins)': r.breakMins,
                    'Status': statusMap.get(r.statusId) || 'Pending',
                    'Violations': violations.length ? violations.join(', ') : 'None',
                    'Captcha Fails': captchaFails,
                    'In IP': r.log?.in_ip || '',
                    'Out IP': r.log?.out_ip || ''
                };
            });

            const wb = XLSX.utils.book_new();
            const ws = XLSX.utils.json_to_sheet(exportRows);
            ws['!cols'] = [
                { wch: 12 }, { wch: 10 }, { wch: 22 }, { wch: 15 }, { wch: 15 },
                { wch: 11 }, { wch: 11 }, { wch: 14 }, { wch: 12 }, { wch: 13 },
                { wch: 15 }, { wch: 24 }, { wch: 14 }, { wch: 32 }, { wch: 32 }
            ];
            XLSX.utils.book_append_sheet(wb, ws, 'Log_View');

            const suffix = this.logStartDate === this.logEndDate
                ? this.logStartDate
                : `${this.logStartDate}_to_${this.logEndDate}`;
            XLSX.writeFile(wb, `Log_View_${suffix}.xlsx`);
            this.showNote(`Exported ${exportRows.length} log rows`, "success");
        },

        getFilteredDatesByPeriod(p) {
            const ist = getISTDateObject();
            const curY = ist.getUTCFullYear(), curM = ist.getUTCMonth() + 1, curD = ist.getUTCDate();
            return Object.keys(this.attendanceData).filter(d => {
                const [y, m, day] = d.split('-').map(Number);
                if (p === 'day') return y === curY && m === curM && day === curD;
                if (p === 'month') return y === curY && m === curM;
                return y === curY;
            });
        },

        get availablePersonnelOptions() {
            const today = getISTString();
            const actor = this.activeAuthSession;
            const activeOnly = this.members.filter(m => !m.doe || m.doe >= today);
            let scoped = activeOnly;

            if (this.isManagerOrLead && !this.isSuperUser) {
                scoped = activeOnly.filter(m => m.dept === actor?.dept);
            }

            return (this.filterDept && this.isSuperUser) ? scoped.filter(m => m.dept === this.filterDept) : scoped;
        },

        get filteredMembers() {
            const actor = this.activeAuthSession;
            return memoizeFrame('filteredMembers', [
                this.members, this.filterName, this.filterDept, this.view,
                this.currentDate, this.logStartDate, this.summaryStartDate,
                this.isManagerOrLead, this.isSuperUser, actor?.dept
            ], () => {
                return this.members.filter(m => {
                    if (this.filterName && m.id !== this.filterName) return false;

                    if (this.isManagerOrLead && !this.isSuperUser) {
                        if (m.dept !== actor?.dept) return false;
                    } else {
                        if (this.filterDept && m.dept !== this.filterDept) return false;
                    }

                    if (this.view === 'record') {
                        if (m.doe && m.doe < (this.logStartDate || this.currentDate)) return false;
                    }
                    if (this.view === 'dashboard') {
                        if (m.doe && m.doe < this.currentDate) return false;
                    }

                    if (this.view === 'summary') {
                        if (m.doe && m.doe < this.summaryStartDate) return false;
                    }

                    return true;
                });
            });
        },

        handleNameFilterChange() { if (this.filterName && this.isSuperUser) this.filterDept = this.members.find(m => m.id === this.filterName)?.dept; },

        markAttendance(id, s, dateKey = this.currentDate) {
            if (!this.hasWriteAccess('record')) return this.showNote("Read-only access for Log", "error");
            if (!this.attendanceData[dateKey]) this.attendanceData[dateKey] = {};
            this.attendanceData[dateKey][id] = s;
            this.attendanceData = { ...this.attendanceData };
            invalidateMemo();
            this.upsertAttCloud(dateKey, id, s);
        },

        isMarked(id, s, dateKey = this.currentDate) { return this.attendanceData[dateKey]?.[id] === s; },
        getTimeInputVal(tStr) {
            if (!tStr || tStr === '--:--') return '';
            if (/^\d{2}:\d{2}$/.test(tStr)) return tStr;
            const m = tStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
            if (!m) return '';
            let h = parseInt(m[1], 10);
            if (m[3].toUpperCase() === 'PM' && h < 12) h += 12;
            if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
            return `${h.toString().padStart(2, '0')}:${m[2]}`;
        },

        async commitEditLog() {
            if (!this.hasWriteAccess('record')) {
                this.editingLogId = null;
                this.editingLogDate = null;
                this.editingLogKey = null;
                return this.showNote("Read-only access for Log", "error");
            }
            if (!this.editingLogId) return;
            const id = this.editingLogId;
            const targetDate = this.editingLogDate || this.currentDate;

            if (!this.punchLogs[targetDate]) this.punchLogs[targetDate] = {};
            if (!this.punchLogs[targetDate][id]) this.punchLogs[targetDate][id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };

            const formatT = (t) => {
                if (!t) return '';
                const [h, m] = t.split(':');
                return `${(parseInt(h, 10) % 12 || 12).toString().padStart(2, '0')}:${m} ${parseInt(h, 10) >= 12 ? 'PM' : 'AM'}`;
            };

            const nextIn = formatT(this.tempPunches.in);
            const nextOut = formatT(this.tempPunches.out);

            if (nextIn && nextOut && this.diffInMins(nextIn, nextOut) > 1080) {
                this.showNote("Warning: Shift exceeds 18h. Verify AM/PM punch order.", "error");
            }

            this.punchLogs[targetDate][id].in = nextIn;
            this.punchLogs[targetDate][id].out = nextOut;

            const newBreaks = this.tempPunches.breaks
                .filter(b => b.start)
                .map(b => ({
                    start: formatT(b.start),
                    end: formatT(b.end),
                    type: b.type || 'Admin Override'
                }));

            this.punchLogs[targetDate][id].breaks = newBreaks;
            this.punchLogs = { ...this.punchLogs };
            invalidateMemo();

            this.upsertPunchCloud(targetDate, id);

            try {
                await this.supabase.from('break_logs')
                    .delete()
                    .match({ member_id: id, log_date: targetDate });

                if (newBreaks.length > 0) {
                    const breakInserts = newBreaks.map(b => ({
                        member_id: id,
                        log_date: targetDate,
                        start_time: b.start,
                        end_time: b.end || null,
                        type: b.type
                    }));
                    await this.supabase.from('break_logs').insert(breakInserts);
                }
            } catch (e) {
                logDebug("Failed to update break_logs", e);
                this.syncError = true;
                this.showNote("Failed to sync break logs", "error");
            }

            this.showNote("Punch and Break Timings Saved", "success");
            this.editingLogId = null;
            this.editingLogDate = null;
            this.editingLogKey = null;
        },

        async adminToggleBreak(mId, dateKey = this.currentDate) {
            if (!this.hasWriteAccess('record')) return this.showNote("Read-only access for Log", "error");
            if (!this.isMemberActiveDuty(mId, dateKey)) {
                return this.showNote("Break Start/Stop is only enabled for active duty members", "error");
            }
            if (!this.punchLogs[dateKey]) this.punchLogs[dateKey] = {};
            if (!this.punchLogs[dateKey][mId]) this.punchLogs[dateKey][mId] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };

            const breaks = this.punchLogs[dateKey][mId].breaks;
            const currentTime = this.getCurrentTimeIST();

            try {
                if (breaks.length > 0 && !breaks[breaks.length - 1].end) {
                    breaks[breaks.length - 1].end = currentTime;
                    await this.supabase.from('break_logs')
                        .update({ end_time: currentTime })
                        .match({ member_id: mId, log_date: dateKey })
                        .is('end_time', null);
                    this.showNote("Break Force-Ended", "success");
                } else {
                    breaks.push({ start: currentTime, end: '', type: 'Admin Override' });
                    await this.supabase.from('break_logs').insert({
                        member_id: mId, log_date: dateKey, start_time: currentTime, type: 'Admin Override'
                    });
                    this.showNote("Break Force-Started", "success");
                }
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
            } catch (e) {
                logDebug("Admin break toggle error", e);
                this.syncError = true;
                this.showNote("Error saving break", "error");
            }
        },

        formatDate(d) {
            if (!d) return '...';
            const parts = d.split('-').map(Number);
            return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
        },
        changeDate(n) {
            const parts = this.currentDate.split('-').map(Number);
            const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
            dt.setUTCDate(dt.getUTCDate() + n);
            this.currentDate = dt.toISOString().slice(0, 10);
        },
        isMarkedPortal(s) { return this.attendanceData[this.getActiveShiftDate()]?.[this.userSession?.id] === s; },

        async markPortalAttendance(s) {
            if(this.noPunchToday)return this.showNote('Daily punch is not required.','info');
            if (this.isImpersonating) return this.showNote("Read-only preview mode. Exit Staff View to perform actions.", "error");
            if (!this.userSession) return;

            const activeDate = this.getActiveShiftDate(), uId = this.userSession.id;
            const currentNet = await this.fetchDeviceAndNetworkInfo();
            this.checkSecurityFlag(currentNet, this.userSession.name);

            const approvedLeave = this.getApprovedLeaveForDate?.(this.userSession, activeDate);
            if (approvedLeave && approvedLeave.type !== s) {
                if (this.attendanceData?.[activeDate]?.[uId] !== approvedLeave.type) {
                    if (!this.attendanceData[activeDate]) this.attendanceData[activeDate] = {};
                    this.attendanceData[activeDate][uId] = approvedLeave.type;
                    this.attendanceData = { ...this.attendanceData };
                    await this.upsertAttCloud(activeDate, uId, approvedLeave.type);
                }
                return this.showNote(`Approved ${approvedLeave.type.toUpperCase()} is active for ${activeDate}; manual override blocked.`, 'error');
            }
            const hasIn = Boolean(this.punchLogs[activeDate]?.[uId]?.in);
            const res = await this.recordPunchServer(hasIn ? 'status' : 'in', s);
            if (!res) return;

            this.showNote("Shift Record Updated", "success");
            this.scheduleNextCaptcha();
        },

        initiateLogout() {
            if(this.noPunchToday)return;
            if (this.isImpersonating) return this.showNote("Read-only preview mode. Exit Staff View to perform actions.", "error");
            if (!this.isProductionInfoComplete) {
                this.showNote(this.punchOutBlockedReason, "error");
                return;
            }
            if (isMobileDevice()) {
                this.showNote("Action Denied: You cannot punch out using a mobile device.", "error");
                return;
            }
            if (!this.userSession) return;

            const activeMins = this.liveActiveMins;
            const activeDate = this.getActiveShiftDate();
            const uId = this.userSession.id;
            const empCode = this.userSession.empId;

            const activeLeave = this.leaveRequests.find(l =>
                (l.empId === uId || l.empId === empCode) &&
                l.status === 'approved' &&
                l.startDate <= activeDate &&
                l.endDate >= activeDate
            );

            const requiredMins = getRequiredMinsForStatusCode(activeLeave?.type || 'p');

            this.logoutPenaltyWarning = null;
            if (activeMins < requiredMins) {
                if (activeMins < 240) this.logoutPenaltyWarning = "Full Day LOP (Less than 4 hours active)";
                else if (activeMins < 360) this.logoutPenaltyWarning = "Half Day LOP (Between 4 - 5h 59m active)";
                else if (activeMins < 420) this.logoutPenaltyWarning = "2 HR LOP (Between 6 - 6h 59m active)";
                else if (activeMins < 480) this.logoutPenaltyWarning = "1 HR LOP (Between 7 - 7h 59m active)";
            }

            this.logoutTimePreview = this.getCurrentTimeIST();
            this.showLogoutModal = true;
        },

        async confirmLogoutPortal() {
            if(this.noPunchToday)return;
            if (this.isImpersonating) {
                this.showLogoutModal = false;
                return this.showNote("Read-only preview mode.", "error");
            }
            if (!this.isProductionInfoComplete) {
                this.showLogoutModal = false;
                return this.showNote(this.punchOutBlockedReason, "error");
            }
            if (isMobileDevice()) {
                this.showLogoutModal = false;
                this.showNote("Action Denied: Mobile punch-out is strictly prohibited.", "error");
                return;
            }
            this.clearCaptchaTimers();
            const activeDate = this.getActiveShiftDate(), uId = this.userSession.id, empCode = this.userSession.empId;
            const currentNet = await this.fetchDeviceAndNetworkInfo();
            this.checkSecurityFlag(currentNet, this.userSession.name);

            const punchRes = await this.recordPunchServer('out');
            if (!punchRes) {
                this.showLogoutModal = false;
                return;
            }
            const serverOutTime = punchRes.out_time || this.getCurrentTimeIST();

            const breaks = this.punchLogs[activeDate]?.[uId]?.breaks;
            if (breaks?.length > 0 && !breaks[breaks.length - 1].end) {
                breaks[breaks.length - 1].end = serverOutTime;
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
                await this.upsertPunchCloud(activeDate, uId);
            }

            const finalActiveMins = this.getActiveMinsForLog(this.punchLogs[activeDate][uId], activeDate);
            const activeLeave = this.leaveRequests.find(l =>
                (l.empId === uId || l.empId === empCode) &&
                l.status === 'approved' &&
                l.startDate <= activeDate &&
                l.endDate >= activeDate
            );

            
            const penaltyStatus = getLopPenaltyFromShortage(finalActiveMins, activeLeave?.type);
            if (penaltyStatus && !this.isDateLocked?.(activeDate) && this.attendanceData?.[activeDate]?.[uId] !== activeLeave?.type) {

                if (penaltyStatus) {
                    if (!this.attendanceData[activeDate]) this.attendanceData[activeDate] = {};
                    this.attendanceData[activeDate][uId] = penaltyStatus;
                    this.attendanceData = { ...this.attendanceData };
                    invalidateMemo();
                    await this.upsertAttCloud(activeDate, uId, penaltyStatus);
                }
            }

            this.showLogoutModal = false;
            this.showNote("Shift Logged Out", "success");
            setTimeout(() => { this.logoutUser(); }, 700);
        },

        toggleEditLog(id, dateKey = this.currentDate) {
            if (!this.hasWriteAccess('record')) return this.showNote("Read-only access for Log", "error");
            const key = `${dateKey}|${id}`;
            if (this.editingLogKey === key) this.commitEditLog();
            else {
                if (this.editingLogKey) this.commitEditLog();
                this.editingLogId = id;
                this.editingLogDate = dateKey;
                this.editingLogKey = key;
                const log = this.punchLogs[dateKey]?.[id];

                this.tempPunches = {
                    in: this.getTimeInputVal(log?.in),
                    out: this.getTimeInputVal(log?.out),
                    breaks: log?.breaks ? log.breaks.map(b => ({
                        start: this.getTimeInputVal(b.start),
                        end: this.getTimeInputVal(b.end),
                        type: b.type
                    })) : []
                };
            }
        },

        startEdit(m) {
            if (!this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
            this.isEditing = true;
            const cloned = JSON.parse(JSON.stringify(m));
            cloned.managerIds = Array.isArray(cloned.managerIds)
                ? [...new Set(cloned.managerIds.filter(Boolean))]
                : (cloned.managerId ? [cloned.managerId] : []);
            cloned.managerId = cloned.managerIds[0] || '';
            this.newMember = cloned;
            this.isAddingMember = true;
        },
        resetMemberForm() { this.isAddingMember = false; this.isEditing = false; this.newMember = { empId: '', firstName: '', lastName: '', dept: 'General', role: 'Staff', shift: 'General Shift', allowedPL: 0, allowedSL: 0, allowedPerm: 0, doj: '', doe: '', dob: '', captchaEnabled: false }; },

        async handlePinVerification() {
            const uid = this.tempUser.id;
            const empId = this.tempUser.empId.toUpperCase();
            const ghostEmail = `${empId}@revcentric.local`;
            const pinPassword = this.loginPinInput;

            if (this.userLockoutUntil[uid] && Date.now() < this.userLockoutUntil[uid]) {
                this.loginPinInput = '';
                return this.showNote(`Account locked. Try again later`, "error");
            }

            const { data: authData, error: authError } = await this.supabase.auth.signInWithPassword({
                email: ghostEmail,
                password: pinPassword
            });

            if (authError) {
                this.pinErrorShake = true;
                setTimeout(() => this.pinErrorShake = false, 500);

                this.userFailedAttempts[uid] = (this.userFailedAttempts[uid] || 0) + 1;
                this.loginPinInput = '';
                if (this.userFailedAttempts[uid] >= 3) {
                    this.userLockoutUntil[uid] = Date.now() + RC_CONFIG.LOCKOUT_MS;
                    this.userFailedAttempts[uid] = 0;
                    this.showNote("Too many failed attempts. Locked for 30s.", "error");
                } else {
                    this.showNote(`Invalid PIN (${3 - this.userFailedAttempts[uid]} attempts left)`, "error");
                }
                return;
            }

            this.userFailedAttempts[uid] = 0;
            this.isImpersonating = false;
            this.originalAdminSession = null;
            this.userSession = JSON.parse(JSON.stringify(this.tempUser));
            this.userSession.auth_id = authData.user.id;

            this.localSessionToken = generateSecureId();
            await this.supabase.from('members')
                .update({ current_session: this.localSessionToken })
                .eq('id', uid);

            this.setupUserRealtime();
            await Promise.all([
                this.syncUserData(true),
                this.fetchExceptionHistory()
            ]);

            const trapDate = this.getActiveShiftDate();
            const todaysCaptchas = this.punchLogs[trapDate]?.[uid]?.captchas || [];
            const pendingCaptchas = todaysCaptchas.filter(c => c.status === 'Pending');

            if (pendingCaptchas.length > 0) {
                this.showNote("Window closed during verification. Penalty applied.", "error");

                let penaltyTime = pendingCaptchas[0].time;
                const currentIp = await this.fetchDeviceAndNetworkInfo();
                this.checkSecurityFlag(currentIp, this.userSession.name);

                for (const cap of pendingCaptchas) {
                    cap.status = 'Missed';
                    await this.supabase.from('captcha_logs')
                        .update({ status: 'Missed', ip_address: currentIp })
                        .match({ member_id: uid, log_date: trapDate, check_time: cap.time });

                    if (cap.time < penaltyTime) penaltyTime = cap.time;
                }
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();

                this.startBreak(null, 'Penalty');
                this.loginStep = 'id'; this.loginIdInput = ''; this.loginPinInput = ''; this.tempUser = null;
                return;
            }

            const reopenLog = this.punchLogs[trapDate]?.[uid];
            const alreadyOnBreak = reopenLog?.breaks?.length > 0 && !reopenLog.breaks[reopenLog.breaks.length - 1].end;
            if (this.userSession.captchaEnabled && reopenLog?.in && !reopenLog?.out && !alreadyOnBreak) {
                const missedTime = this.getCurrentTimeIST();
                const currentIp = await this.fetchDeviceAndNetworkInfo();
                this.checkSecurityFlag(currentIp, this.userSession.name);

                if (!this.punchLogs[trapDate][uid].captchas) this.punchLogs[trapDate][uid].captchas = [];
                this.punchLogs[trapDate][uid].captchas.push({ time: missedTime, status: 'Missed', ip: currentIp });
                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();
                try {
                    const { error } = await this.supabase.from('captcha_logs').insert({
                        member_id: uid, log_date: trapDate, check_time: missedTime, status: 'Missed', ip_address: currentIp
                    });
                    if (error) throw error;
                } catch (e) { logDebug("Session-close captcha log error", e); }

                this.showNote("Session closed during active shift. Break initiated.", "error");
                this.startBreak(missedTime);
                this.loginStep = 'id'; this.loginIdInput = ''; this.loginPinInput = ''; this.tempUser = null;
                return;
            }

            const activeDate = this.getActiveShiftDate(), uId = this.userSession.id;
            const approvedLeave = this.getApprovedLeaveForDate(this.userSession, activeDate);
            const loginStatus = approvedLeave ? approvedLeave.type : 'p';
            if(this.punchOptional(uId,activeDate) && !this.punchLogs[activeDate]?.[uId]?.in){
                this.loginStep='id';this.loginIdInput='';this.loginPinInput='';this.tempUser=null;return;
            }

            if (!this.attendanceData[activeDate]) this.attendanceData[activeDate] = {};
            if (!this.attendanceData[activeDate][uId] || (approvedLeave && this.attendanceData[activeDate][uId] === 'p')) {
                this.attendanceData[activeDate][uId] = loginStatus;
                this.attendanceData = { ...this.attendanceData };
                this.upsertAttCloud(activeDate, uId, loginStatus);
            }
            if (!this.punchLogs[activeDate]) this.punchLogs[activeDate] = {};

            if (!this.punchLogs[activeDate][uId] || !this.punchLogs[activeDate][uId].in) {
                const currentNet = await this.fetchDeviceAndNetworkInfo();
                this.checkSecurityFlag(currentNet, this.userSession.name);
                await this.recordPunchServer('in', loginStatus);
            }
            invalidateMemo();
            this.loginStep = 'id'; this.loginIdInput = ''; this.loginPinInput = ''; this.tempUser = null;
            this.scheduleNextCaptcha();
        },

        async handlePinSetup() {
            if (this.loginPinInput.length !== 6) return this.showNote("PIN must be 6 digits", "error");

            const uid = this.tempUser.id;
            const empId = this.tempUser.empId.toUpperCase();
            const ghostEmail = `${empId}@revcentric.local`;
            const pinPassword = this.loginPinInput;

            if (this.tempUser.auth_id) {
                return this.showNote("Account already exists in Auth. Ask an admin to run PIN reset via Edge Function.", "error");
            }

            const { data: authData, error: authError } = await this.supabase.auth.signUp({
                email: ghostEmail, password: pinPassword
            });

            if (authError) {
                const msg = authError.message.includes("already registered")
                    ? "Auth user already exists. Ask Admin to reset via Edge Function."
                    : "Auth Error: " + authError.message;
                return this.showNote(msg, "error");
            }

            const idx = this.members.findIndex(m => m.id === this.tempUser.id);
            if (idx !== -1) {
                this.members[idx].auth_id = authData.user.id;
                await this.upsertMemberCloud(this.members[idx]);

                this.isImpersonating = false;
                this.originalAdminSession = null;
                this.userSession = JSON.parse(JSON.stringify(this.members[idx]));
                this.userSession.auth_id = authData.user.id;

                this.localSessionToken = generateSecureId();
                await this.supabase.from('members')
                    .update({ current_session: this.localSessionToken })
                    .eq('id', uid);

                this.setupUserRealtime();
                await Promise.all([
                    this.syncUserData(true),
                    this.fetchExceptionHistory()
                ]);

                const setupTrapDate = this.getActiveShiftDate();
                const setupUid = this.userSession.id;
                const setupTodaysCaptchas = this.punchLogs[setupTrapDate]?.[setupUid]?.captchas || [];
                const setupPendingCaptchas = setupTodaysCaptchas.filter(c => c.status === 'Pending');

                if (setupPendingCaptchas.length > 0) {
                    this.showNote("Window closed during verification. Penalty applied.", "error");

                    let penaltyTime = setupPendingCaptchas[0].time;
                    const currentIp = await this.fetchDeviceAndNetworkInfo();
                    this.checkSecurityFlag(currentIp, this.userSession.name);

                    for (const cap of setupPendingCaptchas) {
                        cap.status = 'Missed';
                        await this.supabase.from('captcha_logs')
                            .update({ status: 'Missed', ip_address: currentIp })
                            .match({ member_id: setupUid, log_date: setupTrapDate, check_time: cap.time });

                        if (cap.time < penaltyTime) penaltyTime = cap.time;
                    }
                    this.punchLogs = { ...this.punchLogs };
                    invalidateMemo();

                    this.startBreak(null, 'Penalty');
                    this.loginStep = 'id'; this.loginIdInput = ''; this.loginPinInput = ''; this.tempUser = null;
                    return;
                }

                const activeDate = this.getActiveShiftDate(), uId = this.userSession.id;
                const approvedLeave = this.getApprovedLeaveForDate(this.userSession, activeDate);
                const loginStatus = approvedLeave ? approvedLeave.type : 'p';
            if(this.punchOptional(uId,activeDate) && !this.punchLogs[activeDate]?.[uId]?.in){
                this.loginStep='id';this.loginIdInput='';this.loginPinInput='';this.tempUser=null;return;
            }

                if (!this.attendanceData[activeDate]) this.attendanceData[activeDate] = {};
                if (!this.attendanceData[activeDate][uId] || (approvedLeave && this.attendanceData[activeDate][uId] === 'p')) {
                    this.attendanceData[activeDate][uId] = loginStatus;
                    this.attendanceData = { ...this.attendanceData };
                    this.upsertAttCloud(activeDate, uId, loginStatus);
                }

                if (!this.punchLogs[activeDate]) this.punchLogs[activeDate] = {};
                if (!this.punchLogs[activeDate][uId] || !this.punchLogs[activeDate][uId].in) {
                    const currentNet = await this.fetchDeviceAndNetworkInfo();
                    this.checkSecurityFlag(currentNet, this.userSession.name);
                    await this.recordPunchServer('in', loginStatus);
                }
                invalidateMemo();
                this.loginStep = 'id'; this.loginIdInput = ''; this.loginPinInput = ''; this.tempUser = null;
                this.scheduleNextCaptcha();
                this.showNote("Security Registered", "success");
            }
        },

        async logoutUser() {
            this.clearCaptchaTimers();
            this.currentCaptchaTime = null;
            this.userSession = null;
            this.originalAdminSession = null;
            this.isImpersonating = false;
            this.localSessionToken = null;

            if (this.userSyncChannel) {
                this.supabase.removeChannel(this.userSyncChannel);
                this.userSyncChannel = null;
            }

            this.loginStep = 'id';

            try {
                await this.supabase.auth.signOut();
            } catch (e) {
                logDebug("Supabase signout skipped or failed:", e);
            }

            clearAuthStorageOnly();
            window.location.reload();
        },

        cancelLogin() { this.loginStep = 'id'; this.loginIdInput = ''; this.loginPinInput = ''; this.tempUser = null; },

        async handleIdEntry() {
            if (!this.loginIdInput) return;
            const empIdClean = this.loginIdInput.trim().toUpperCase();
            const matched = this.members.find(m => m.empId.toUpperCase() === empIdClean);

            if (matched) {
                const todayStr = getISTString();
                if (matched.doe && matched.doe < todayStr) {
                    this.loginIdInput = '';
                    return this.showNote("Access Denied: Account Deactivated", "error");
                }
                this.tempUser = JSON.parse(JSON.stringify(matched));
                this.loginStep = !matched.auth_id ? 'setup' : 'pin';
                this.loginIdInput = '';
                if ("Notification" in window && Notification.permission === "default") {
                    Notification.requestPermission().catch(() => {});
                }
                setTimeout(() => {
                    const el = document.getElementById(this.loginStep === 'pin' ? 'login-pin-input' : 'setup-pin-input');
                    if (el) el.focus();
                }, 100);
            } else {
                this.showNote("Employee ID not registered", "error");
            }
        },

        async verifyAdmin() {
            if (Date.now() < this.adminLockoutUntil) {
                this.adminPinInput = '';
                return this.showNote("Vault locked. Try again later.", "error");
            }
            const candidatePin = String(this.adminPinInput || '').trim();
            if (!candidatePin) return;

            try {
                const { data: rpcOk, error: rpcErr } = await this.supabase.rpc('verify_admin_pin', { p_pin: candidatePin });
                if (rpcErr || rpcOk !== true) {
                    throw new Error('Invalid master PIN');
                }

                const { error: authError } = await this.supabase.auth.signInWithPassword({
                    email: 'master@revcentric.local',
                    password: candidatePin
                });

                if (authError) {
                    throw authError;
                }

                this.isAdminAuthenticated = true;
                localStorage.setItem('rc_admin_authenticated', 'true');
                localStorage.removeItem('rc_admin_pin');

                this.adminPinInput = '';
                this.adminFailedAttempts = 0;
                this.resetIdleTimer();
                this.setupUserRealtime();
                await this.syncUserData(true);
            } catch (e) {
                this.adminFailedAttempts++;
                this.adminPinInput = '';
                if (this.adminFailedAttempts >= 3) {
                    this.adminLockoutUntil = Date.now() + RC_CONFIG.LOCKOUT_MS;
                    this.adminFailedAttempts = 0;
                    this.showNote("Vault Lockdown Triggered", "error");
                } else {
                    this.pinErrorShake = true;
                    setTimeout(() => this.pinErrorShake = false, 500);
                    this.showNote("Access Denied", "error");
                }
            }
        },

        async logoutAdmin() {
            this.isAdminAuthenticated = false;
            localStorage.removeItem('rc_admin_authenticated');
            localStorage.removeItem('rc_admin_pin');
            this.view = 'portal';
            if (this.idleInterval) {
                clearInterval(this.idleInterval);
                this.idleInterval = null;
            }

            if (this.userSyncChannel) {
                this.supabase.removeChannel(this.userSyncChannel);
                this.userSyncChannel = null;
            }
            await this.supabase.auth.signOut();
        },

        addMember() {
            if (!this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
            if (!this.newMember.firstName || !this.newMember.empId) return this.showNote("Fields missing", "error");
            const fullName = (this.newMember.firstName + ' ' + (this.newMember.lastName || '')).trim();
            const cleanMember = {
                ...this.newMember,
                id: this.isEditing ? (this.newMember.id || this.newMember.empId) : this.newMember.empId,
                name: fullName,
                allowedPL: Number(this.newMember.allowedPL ?? 0),
                allowedSL: Number(this.newMember.allowedSL ?? 0),
                allowedPerm: Number(this.newMember.allowedPerm ?? 0)
            };

            if (this.isEditing) {
                const idx = this.members.findIndex(m => m.id === cleanMember.id || m.empId === cleanMember.empId);
                if (idx !== -1) this.members[idx] = cleanMember;
            } else {
                if (this.members.find(m => m.empId.toUpperCase() === cleanMember.empId.toUpperCase())) {
                    return this.showNote("ID exists", "error");
                }
                this.members.push(cleanMember);
            }

            this.members.sort((a, b) => a.empId.localeCompare(b.empId, undefined, { numeric: true, sensitivity: 'base' }));
            this.members = [...this.members];
            invalidateMemo();

            this.upsertMemberCloud(cleanMember);
            this.resetMemberForm();
            this.showNote("Personnel profile saved", "success");
        },

        savePoliciesNote() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.policiesNote = String(this.policyNoteDraft || '').trim();
            this.upsertConfigCloud('policies_note', this.policiesNote);
            this.showNote('Policies information updated', 'success');
        },

        formatAuditDateTime(value) {
            if (!value) return '—';
            const d = new Date(value);
            return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        },

        // Master Config delete guard: any record (active, exited or historical) blocks removal.
        isExitedMember(m, today = getISTString()) {
            return Boolean(m?.doe && m.doe <= today);
        },

        // Returns { count, rows }, or null if usage could not be verified.
        async queryUsage(table, column, filter) {
            try {
                const { data, count, error } = await filter(this.supabase.from(table).select(column, { count: 'exact' }));
                if (error) {
                    // Table/column not installed: nothing can be stored there.
                    if (['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code)) return { count: 0, rows: [] };
                    throw error;
                }
                return { count: count ?? (data || []).length, rows: data || [] };
            } catch (e) {
                logDebug('Usage check failed:', table, column, e?.message || e);
                return null;
            }
        },

        async getConfigUsage(type, value) {
            // [label, table, column, in-memory list (covers unsynced rows), in-memory key]
            const sources = {
                role: [
                    ['job history entry', 'job_history', 'role', this.jobHistory, 'role'],
                    ['payslip', 'payslips', 'role', this.payslips, 'role'],
                    ['job opening', 'job_openings', 'role', this.jobOpenings, 'role'],
                    ['candidate', 'candidates', 'role', this.candidates, 'role'],
                    ['leave review', 'leave_requests', 'reviewed_by_role', this.leaveRequests, 'reviewedByRole'],
                    ['punch correction review', 'punch_corrections', 'reviewed_by_role', this.punchCorrections, 'reviewedByRole'],
                    ['comp-off review', 'comp_off_requests', 'reviewed_by_role', this.compOffRequests, 'reviewedByRole'],
                    ['audit log entry', 'audit_logs', 'actor_role', this.auditLogs, 'actor_role']
                ],
                dept: [
                    ['holiday', 'holidays', 'dept', this.holidayList, 'dept'],
                    ['production log', 'production_logs', 'dept', this.productionLogs, 'dept'],
                    ['punch correction', 'punch_corrections', 'dept', this.punchCorrections, 'dept'],
                    ['comp-off claim', 'comp_off_requests', 'dept', this.compOffRequests, 'dept'],
                    ['job history entry', 'job_history', 'dept', this.jobHistory, 'dept'],
                    ['performance review', 'performance_reviews', 'dept', this.performanceReviews, 'dept'],
                    ['expense claim', 'expense_claims', 'dept', this.expenseClaims, 'dept'],
                    ['job opening', 'job_openings', 'dept', this.jobOpenings, 'dept'],
                    ['candidate', 'candidates', 'dept', this.candidates, 'dept'],
                    ['HR ticket', 'hr_tickets', 'dept', this.hrTickets, 'dept'],
                    ['payslip', 'payslips', 'dept', this.payslips, 'dept'],
                    ['shift swap', 'shift_swaps', 'dept', this.shiftSwaps, 'dept']
                ],
                shift: [
                    ['shift swap (as requester)', 'shift_swaps', 'requester_shift', this.shiftSwaps, 'requesterShift'],
                    ['shift swap (as target)', 'shift_swaps', 'target_shift', this.shiftSwaps, 'targetShift']
                ],
                client: [['production log', 'production_logs', 'client_name', this.productionLogs, 'client']],
                workstream: [['production log', 'production_logs', 'workstream', this.productionLogs, 'workstream']]
            }[type];

            const usage = [];
            let verified = true;
            const add = (count, label) => {
                if (count > 0) usage.push(`${count} ${count === 1 ? label : label.replace(/([^aeiou])y$/, '$1ie').replace(/^(\S.*?)( \(.*\))?$/, '$1s$2')}`);
            };

            if (['role', 'dept', 'shift'].includes(type)) {
                const res = await this.queryUsage('members', 'id, doe', q => q.eq(type, value));
                if (!res) verified = false;
                const byId = new Map((res?.rows || []).map(m => [m.id, m]));
                this.members.filter(m => m[type] === value).forEach(m => byId.set(m.id, m));
                const today = getISTString();
                const exited = [...byId.values()].filter(m => this.isExitedMember(m, today)).length;
                add(byId.size - exited, 'active member');
                add(exited, 'exited member');
            }

            const results = await Promise.all(sources.map(([, table, column]) =>
                this.queryUsage(table, column, q => q.eq(column, value).limit(1))));
            results.forEach((res, i) => {
                const [label, , , list, key] = sources[i];
                if (!res) verified = false;
                add(Math.max(res?.count || 0, (list || []).filter(r => r[key] === value).length), label);
            });

            if (type === 'client' || type === 'workstream') {
                const res = await this.queryUsage('system_config', 'value', q => q.eq('key', 'target_quotas'));
                if (!res) verified = false;
                const part = type === 'client' ? 0 : 1;
                const quotas = { ...(res?.rows[0]?.value || {}), ...(this.targetQuotas || {}) };
                // A quota of 0 means "no target", so it does not block.
                add(Object.entries(quotas).filter(([k, v]) => Number(v) > 0 && k.split('::')[part] === value).length, 'target quota');
            }

            return { usage, verified };
        },

        async getHolidayUsage(holiday) {
            const { date, dept } = holiday;
            const scoped = dept && dept !== 'All';
            const usage = [];
            let verified = true;

            let ids = null;
            if (scoped) {
                const res = await this.queryUsage('members', 'id', q => q.eq('dept', dept));
                if (!res) verified = false;
                ids = [...new Set([...(res?.rows || []).map(m => m.id), ...this.members.filter(m => m.dept === dept).map(m => m.id)])];
            }

            let attCount = 0;
            if (!ids || ids.length) {
                const res = await this.queryUsage('attendance', 'member_id', q => {
                    q = q.eq('date', date).eq('status', 'fh');
                    return (ids ? q.in('member_id', ids) : q).limit(1);
                });
                if (!res) verified = false;
                const local = Object.entries(this.attendanceData[date] || {}).filter(([id, st]) => st === 'fh' && (!ids || ids.includes(id))).length;
                attCount = Math.max(res?.count || 0, local);
            }
            if (attCount) usage.push(`${attCount} holiday attendance record${attCount === 1 ? '' : 's'}`);

            const res = await this.queryUsage('comp_off_requests', 'id', q => {
                q = q.eq('work_date', date);
                return (scoped ? q.eq('dept', dept) : q).limit(1);
            });
            if (!res) verified = false;
            const local = (this.compOffRequests || []).filter(r => r.workDate === date && (!scoped || r.dept === dept)).length;
            const compCount = Math.max(res?.count || 0, local);
            if (compCount) usage.push(`${compCount} comp-off/overtime claim${compCount === 1 ? '' : 's'}`);

            return { usage, verified };
        },

        // Shows the reason and returns true when a delete must not proceed.
        isDeleteBlocked(label, { usage, verified }) {
            if (usage.length) {
                this.showNote(`Cannot remove "${label}": used by ${usage.join(', ')}`, 'error', 9000);
                return true;
            }
            if (!verified) {
                this.showNote(`Cannot remove "${label}": usage could not be verified. Check the connection and retry.`, 'error', 9000);
                return true;
            }
            return false;
        },

        // Master Config: Roles CRUD
        addRole() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const name = this.newRoleName.trim();
            if (name && !this.roles.includes(name)) {
                this.roles = [...this.roles, name];
                this.upsertConfigCloud('roles', this.roles);
                this.newRoleName = '';
                this.showNote("Role added", "success");
            }
        },
        startEditRole(role) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.editingRole = role;
            this.editRoleValue = role;
        },
        cancelEditRole() {
            this.editingRole = null;
            this.editRoleValue = '';
        },
        async saveEditRole() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const oldName = this.editingRole;
            const newName = (this.editRoleValue || '').trim();
            if (!oldName || !newName) return this.showNote("Role title cannot be empty", "error");
            if (newName === oldName) { this.cancelEditRole(); return; }
            if (this.roles.some(r => r.toLowerCase() === newName.toLowerCase() && r !== oldName)) {
                return this.showNote("Role already exists", "error");
            }
            this.roles = this.roles.map(r => r === oldName ? newName : r);
            if (this.roleAccess[oldName]) {
                this.roleAccess[newName] = [...this.roleAccess[oldName]];
                delete this.roleAccess[oldName];
                this.roleAccess = { ...this.roleAccess };
                await this.upsertConfigCloud('role_access', this.roleAccess);
            }
            if (this.roleHierarchy && this.roleHierarchy[oldName] !== undefined) {
                this.roleHierarchy[newName] = this.roleHierarchy[oldName];
                delete this.roleHierarchy[oldName];
                this.roleHierarchy = { ...this.roleHierarchy };
                await this.upsertConfigCloud('role_hierarchy', this.roleHierarchy);
            }
            await this.upsertConfigCloud('roles', this.roles);

            const affectedMembers = this.members.filter(m => m.role === oldName);
            for (const m of affectedMembers) {
                m.role = newName;
                this.upsertMemberCloud(m);
            }
            if (affectedMembers.length) this.members = [...this.members];
            if (this.userSession?.role === oldName) this.userSession.role = newName;
            if (this.originalAdminSession?.role === oldName) this.originalAdminSession.role = newName;

            invalidateMemo();
            this.cancelEditRole();
            this.showNote("Role updated", "success");
        },
        async removeRole(role) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            if (this.isDeleteBlocked(role, await this.getConfigUsage('role', role))) return;
            this.roles = this.roles.filter(r => r !== role);
            if (this.roleAccess[role]) {
                delete this.roleAccess[role];
                this.roleAccess = { ...this.roleAccess };
                this.upsertConfigCloud('role_access', this.roleAccess);
            }
            if (this.roleHierarchy && this.roleHierarchy[role] !== undefined) {
                const nextRanks = { ...this.roleHierarchy };
                delete nextRanks[role];
                this.roleHierarchy = nextRanks;
                this.upsertConfigCloud('role_hierarchy', this.roleHierarchy);
            }
            if (this.editingRole === role) this.cancelEditRole();
            invalidateMemo();
            this.upsertConfigCloud('roles', this.roles);
            this.showNote("Role removed", "success");
        },

        // Master Config: Departments CRUD
        addDept() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const name = this.newDeptName.trim();
            if (name && !this.departments.includes(name)) {
                this.departments = [...this.departments, name];
                this.upsertConfigCloud('departments', this.departments);
                this.newDeptName = '';
                this.showNote("Department added", "success");
            }
        },
        startEditDept(dept) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.editingDept = dept;
            this.editDeptValue = dept;
        },
        cancelEditDept() {
            this.editingDept = null;
            this.editDeptValue = '';
        },
        async saveEditDept() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const oldName = this.editingDept;
            const newName = (this.editDeptValue || '').trim();
            if (!oldName || !newName) return this.showNote("Department name cannot be empty", "error");
            if (newName === oldName) { this.cancelEditDept(); return; }
            if (this.departments.some(d => d.toLowerCase() === newName.toLowerCase() && d !== oldName)) {
                return this.showNote("Department already exists", "error");
            }
            this.departments = this.departments.map(d => d === oldName ? newName : d);
            await this.upsertConfigCloud('departments', this.departments);

            const affectedMembers = this.members.filter(m => m.dept === oldName);
            for (const m of affectedMembers) {
                m.dept = newName;
                this.upsertMemberCloud(m);
            }
            if (affectedMembers.length) this.members = [...this.members];

            const affectedHolidays = this.holidayList.filter(h => h.dept === oldName);
            for (const h of affectedHolidays) {
                h.dept = newName;
                this.upsertHolidayCloud(h);
            }
            if (affectedHolidays.length) this.holidayList = [...this.holidayList];

            if (this.userSession?.dept === oldName) this.userSession.dept = newName;
            if (this.originalAdminSession?.dept === oldName) this.originalAdminSession.dept = newName;

            invalidateMemo();
            this.cancelEditDept();
            this.showNote("Department updated", "success");
        },
        async removeDept(dept) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            if (this.isDeleteBlocked(dept, await this.getConfigUsage('dept', dept))) return;
            this.departments = this.departments.filter(d => d !== dept);
            if (this.editingDept === dept) this.cancelEditDept();
            invalidateMemo();
            this.upsertConfigCloud('departments', this.departments);
            this.showNote("Department removed", "success");
        },

        // Master Config: Shifts CRUD
        addShift() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const name = this.newShift.name.trim();
            if (name && !this.shifts.find(s => s.name === name)) {
                this.shifts = [...this.shifts, { name, inTime: this.newShift.inTime || '09:00', outTime: this.newShift.outTime || '18:00' }];
                this.upsertConfigCloud('shifts', this.shifts);
                invalidateMemo();
                this.newShift = { name: '', inTime: '', outTime: '' };
                this.showNote("Shift added", "success");
            }
        },
        startEditShift(shift) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            this.editingShift = shift.name;
            this.editShiftForm = { name: shift.name, inTime: shift.inTime || '09:00', outTime: shift.outTime || '18:00' };
        },
        cancelEditShift() {
            this.editingShift = null;
            this.editShiftForm = { name: '', inTime: '', outTime: '' };
        },
        async saveEditShift() {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const oldName = this.editingShift;
            const newName = (this.editShiftForm.name || '').trim();
            const inTime = this.editShiftForm.inTime || '09:00';
            const outTime = this.editShiftForm.outTime || '18:00';
            if (!oldName || !newName) return this.showNote("Shift title cannot be empty", "error");
            if (this.shifts.some(s => s.name.toLowerCase() === newName.toLowerCase() && s.name !== oldName)) {
                return this.showNote("Shift title already exists", "error");
            }
            this.shifts = this.shifts.map(s => s.name === oldName ? { name: newName, inTime, outTime } : s);
            await this.upsertConfigCloud('shifts', this.shifts);

            if (newName !== oldName) {
                const affectedMembers = this.members.filter(m => m.shift === oldName);
                for (const m of affectedMembers) {
                    m.shift = newName;
                    this.upsertMemberCloud(m);
                }
                if (affectedMembers.length) this.members = [...this.members];
                if (this.userSession?.shift === oldName) this.userSession.shift = newName;
                if (this.originalAdminSession?.shift === oldName) this.originalAdminSession.shift = newName;
            }

            invalidateMemo();
            this.cancelEditShift();
            this.showNote("Shift schedule updated", "success");
        },
        async removeShift(s) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            if (this.isDeleteBlocked(s, await this.getConfigUsage('shift', s))) return;
            this.shifts = this.shifts.filter(x => x.name !== s);
            if (this.editingShift === s) this.cancelEditShift();
            invalidateMemo();
            this.upsertConfigCloud('shifts', this.shifts);
            this.showNote("Shift removed", "success");
        },

        showNote(msg, type = 'success', ms = 4000) { const note = { msg, type }; this.notification = note; clearTimeout(this._noteTimer); this._noteTimer = setTimeout(() => this.notification = null, ms); },

        async exportToPDF() {
            if (!this.hasWriteAccess('summary')) return this.showNote("Read-only access for Reports", "error");
            if (!window.html2pdf) {
                this.showNote("Loading PDF engine...", "success");
                try {
                    await loadScriptOnce(RC_CONFIG.CDN.HTML2PDF.url, RC_CONFIG.CDN.HTML2PDF.integrity);
                } catch (e) {
                    return this.showNote("Failed to load PDF engine", "error");
                }
            }
            const el = document.getElementById('summary-content'), scrollArea = document.getElementById('audit-table-scroll');
            if (scrollArea) scrollArea.classList.remove('max-h-[620px]', 'max-h-[600px]', 'overflow-x-auto');
            try {
                await html2pdf().from(el).set({
                    margin: 10,
                    filename: `Audit_Report_${this.summaryStartDate}_to_${this.summaryEndDate}.pdf`,
                    image: { type: 'jpeg', quality: 0.98 },
                    html2canvas: { scale: 2 },
                    jsPDF: { format: 'a3', orientation: 'landscape' }
                }).save();
                this.showNote("PDF Downloaded", "success");
            } finally {
                if (scrollArea) scrollArea.classList.add('max-h-[620px]', 'overflow-x-auto');
            }
        },

        async fetchReportDataRange() {
            if (!this.summaryStartDate || !this.summaryEndDate) return this.showNote("Please select both dates", "error");
            if (this.summaryStartDate > this.summaryEndDate) return this.showNote("Start date must be before end date", "error");

            this.isSyncing = true;
            this.showNote("Fetching historical report data...", "success");

            try {
                const attQuery = this.supabase.from('attendance').select('*').gte('date', this.summaryStartDate).lte('date', this.summaryEndDate);
                const punchQuery = this.supabase.from('punch_logs').select('*').gte('date', this.summaryStartDate).lte('date', this.summaryEndDate);
                const breakQuery = this.supabase.from('break_logs').select('*').gte('log_date', this.summaryStartDate).lte('log_date', this.summaryEndDate);
                const apiQuery = this.supabase.from('captcha_logs').select('*').gte('log_date', this.summaryStartDate).lte('log_date', this.summaryEndDate);

                const [{ data: aData }, { data: pData }, { data: bData }, { data: capData }] = await Promise.all([
                    attQuery, punchQuery, breakQuery, apiQuery
                ]);

                if (aData) {
                    aData.forEach(r => {
                        if (!this.attendanceData[r.date]) this.attendanceData[r.date] = {};
                        this.attendanceData[r.date][r.member_id] = r.status;
                    });
                    this.attendanceData = { ...this.attendanceData };
                }

                if (pData) {
                    pData.forEach(r => {
                        if (!this.punchLogs[r.date]) this.punchLogs[r.date] = {};
                        if (!this.punchLogs[r.date][r.member_id]) {
                            this.punchLogs[r.date][r.member_id] = { in: r.in_time || '', out: r.out_time || '', in_ip: r.in_ip || '', out_ip: r.out_ip || '', breaks: [], captchas: [] };
                        } else {
                            this.punchLogs[r.date][r.member_id].in = r.in_time || '';
                            this.punchLogs[r.date][r.member_id].out = r.out_time || '';
                            this.punchLogs[r.date][r.member_id].in_ip = r.in_ip || '';
                            this.punchLogs[r.date][r.member_id].out_ip = r.out_ip || '';
                        }
                    });
                }

                if (bData) {
                    bData.forEach(b => {
                        if (!this.punchLogs[b.log_date]) this.punchLogs[b.log_date] = {};
                        if (!this.punchLogs[b.log_date][b.member_id]) this.punchLogs[b.log_date][b.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };

                        const breaks = this.punchLogs[b.log_date][b.member_id].breaks;
                        if (!breaks.find(existing => existing.start === b.start_time)) {
                            breaks.push({ start: b.start_time, end: b.end_time || '', type: b.type || '' });
                        }
                    });
                }

                if (capData) {
                    capData.forEach(c => {
                        if (!this.punchLogs[c.log_date]) this.punchLogs[c.log_date] = {};
                        if (!this.punchLogs[c.log_date][c.member_id]) this.punchLogs[c.log_date][c.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                        if (!this.punchLogs[c.log_date][c.member_id].captchas) this.punchLogs[c.log_date][c.member_id].captchas = [];

                        const captchas = this.punchLogs[c.log_date][c.member_id].captchas;
                        if (!captchas.find(existing => existing.time === c.check_time)) {
                            captchas.push({ time: c.check_time, status: c.status, ip: c.ip_address || '' });
                        }
                    });
                }

                this.punchLogs = { ...this.punchLogs };
                invalidateMemo();

                if (this.summaryStartDate < this.scopeStartStr) {
                    this.scopeStartStr = this.summaryStartDate;
                }

                this.showNote("Report data loaded successfully", "success");
            } catch (e) {
                logDebug("Report Fetch Error:", e);
                this.showNote("Failed to fetch report data", "error");
            } finally {
                this.isSyncing = false;
            }
        },

        async exportDetailedExcel() {
            if (!this.hasWriteAccess('summary')) return this.showNote("Read-only access for Reports", "error");
            if (!this.summaryStartDate || !this.summaryEndDate) return this.showNote("Invalid date range", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");

            const sDate = new Date(this.summaryStartDate + 'T00:00:00Z'), eDate = new Date(this.summaryEndDate + 'T00:00:00Z'), detailedRows = [];
            const statusMap = new Map(this.statusOptions.map(s => [s.id, s.label]));
            this.filteredMembers.forEach(m => {
                for (let d = new Date(sDate); d <= eDate; d.setUTCDate(d.getUTCDate() + 1)) {
                    const dateStr = d.toISOString().slice(0, 10), statusId = this.attendanceData[dateStr]?.[m.id] || '-';
                    const punchLog = this.punchLogs[dateStr]?.[m.id] || { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] };
                    let notes = '';
                    if (statusId === 'fh') { const h = this.holidayList.find(hol => hol.date === dateStr && (hol.dept === 'All' || hol.dept === m.dept)); if (h) notes = `Holiday: ${h.name}`; }
                    else if (['a', 'h', '1p', '2p', 'lop', 'wfh'].includes(statusId)) { const leave = this.leaveRequests.find(l => (l.empId === m.id || l.empId === m.empId) && l.status === 'approved' && l.startDate <= dateStr && l.endDate >= dateStr); if (leave) notes = `Leave: ${leave.reason}`; }
                    detailedRows.push({ 'Date': dateStr, 'Emp ID': m.empId, 'Name': m.name, 'Department': m.dept, 'Shift': m.shift, 'Status': statusMap.get(statusId) || 'Unrecorded', 'Punch In': punchLog.in || '', 'Punch In IP': punchLog.in_ip || '', 'Punch Out': punchLog.out || '', 'Punch Out IP': punchLog.out_ip || '', 'Active (Mins)': this.getActiveMinsForLog(punchLog, dateStr), 'Break (Mins)': this.calculateTotalBreakMins(punchLog.breaks), 'Captcha Fails': punchLog.captchas?.filter(c => c.status !== 'Passed').length || 0, 'Notes': notes });
                }
            });
            if (detailedRows.length === 0) return this.showNote("No data", "error");
            const wb = XLSX.utils.book_new(), ws = XLSX.utils.json_to_sheet(detailedRows);
            ws['!cols'] = [{wch: 12}, {wch: 10}, {wch: 20}, {wch: 15}, {wch: 15}, {wch: 12}, {wch: 10}, {wch: 35}, {wch: 10}, {wch: 35}, {wch: 18}, {wch: 18}, {wch: 15}, {wch: 30}];
            XLSX.utils.book_append_sheet(wb, ws, "Detailed_Logs"); XLSX.writeFile(wb, `Detailed_Log_Report_${this.summaryStartDate}_to_${this.summaryEndDate}.xlsx`); this.showNote("Report Downloaded", "success");
        },

        async exportSecurityAuditExcel() {
            if (!this.hasWriteAccess('summary')) return this.showNote("Read-only access for Reports", "error");
            if (!this.summaryStartDate || !this.summaryEndDate) return this.showNote("Invalid date range", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");

            const sDate = new Date(this.summaryStartDate + 'T00:00:00Z'), eDate = new Date(this.summaryEndDate + 'T00:00:00Z'), auditRows = [];

            const parseNetworkString = (str) => {
                if (!str) return { ip: 'N/A', geo: 'US/Unknown', os: 'N/A' };
                let ip = str.split(' | ')[0] || 'N/A';
                const os = str.split(' | OS: ')[1] || 'N/A';
                let geo = 'US (Assumed)';
                if (ip.includes('[🚨 Outside US:')) {
                    const match = ip.match(/\[🚨 Outside US: (.*?)\]/);
                    if (match) geo = match[1];
                    ip = ip.replace(/ \[🚨 Outside US: .*?\]/, '');
                }
                return { ip: ip.trim(), geo: geo.trim(), os: os.trim() };
            };

            this.filteredMembers.forEach(m => {
                for (let d = new Date(sDate); d <= eDate; d.setUTCDate(d.getUTCDate() + 1)) {
                    const dateStr = d.toISOString().slice(0, 10);
                    const punchLog = this.punchLogs[dateStr]?.[m.id];
                    if (!punchLog) continue;

                    if (punchLog.in && punchLog.in_ip) {
                        const parsedIn = parseNetworkString(punchLog.in_ip);
                        auditRows.push({ 'Date': dateStr, 'Emp ID': m.empId, 'Name': m.name, 'Event': 'Punch In', 'Time': punchLog.in, 'IP Address': parsedIn.ip, 'Location': parsedIn.geo, 'Operating System': parsedIn.os });
                    }
                    if (punchLog.out && punchLog.out_ip) {
                        const parsedOut = parseNetworkString(punchLog.out_ip);
                        auditRows.push({ 'Date': dateStr, 'Emp ID': m.empId, 'Name': m.name, 'Event': 'Punch Out', 'Time': punchLog.out, 'IP Address': parsedOut.ip, 'Location': parsedOut.geo, 'Operating System': parsedOut.os });
                    }
                    if (punchLog.captchas && punchLog.captchas.length > 0) {
                        punchLog.captchas.forEach(cap => {
                            const parsedCap = parseNetworkString(cap.ip);
                            auditRows.push({ 'Date': dateStr, 'Emp ID': m.empId, 'Name': m.name, 'Event': `Captcha (${cap.status})`, 'Time': cap.time, 'IP Address': parsedCap.ip, 'Location': parsedCap.geo, 'Operating System': parsedCap.os });
                        });
                    }
                }
            });

            if (auditRows.length === 0) return this.showNote("No security data found in range", "error");

            const wb = XLSX.utils.book_new(), ws = XLSX.utils.json_to_sheet(auditRows);
            ws['!cols'] = [{wch: 12}, {wch: 10}, {wch: 25}, {wch: 18}, {wch: 12}, {wch: 18}, {wch: 18}, {wch: 25}];
            XLSX.utils.book_append_sheet(wb, ws, "Security_Audit");
            XLSX.writeFile(wb, `Security_Device_Audit_${this.summaryStartDate}_to_${this.summaryEndDate}.xlsx`);
            this.showNote("Security Audit Downloaded", "success");
        },

        async exportRosterExcel() {
            if (!this.hasWriteAccess('summary')) return this.showNote("Read-only access for Reports", "error");
            if (!this.members || this.members.length === 0) return this.showNote("No personnel data", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");

            const detailedRows = this.members.map(m => ({
                'Emp ID': m.empId,
                'Full Name': m.name,
                'Department': m.dept,
                'Role': m.role,
                'Shift': m.shift,
                'PL Allowed': m.allowedPL,
                'SL Allowed': m.allowedSL,
                'Perm (Hrs)': m.allowedPerm,
                'Date of Joining': m.doj || '',
                'Date of Birth': m.dob || '',
                'Verification Required': m.captchaEnabled ? 'Yes' : 'No'
            }));
            const wb = XLSX.utils.book_new(), ws = XLSX.utils.json_to_sheet(detailedRows);
            ws['!cols'] = [{wch: 12}, {wch: 25}, {wch: 18}, {wch: 18}, {wch: 18}, {wch: 12}, {wch: 12}, {wch: 12}, {wch: 15}, {wch: 15}, {wch: 20}];
            XLSX.utils.book_append_sheet(wb, ws, "Roster_Report");
            XLSX.writeFile(wb, `Roster_Report_${getISTString()}.xlsx`);
            this.showNote("Roster Report Downloaded", "success");
        },

        async executeFullSystemExport() {
            if (!this.hasWriteAccess('summary')) return this.showNote("Read-only access for Reports", "error");
            if (!this.members || this.members.length === 0) return this.showNote("No data available to export", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");

            this.showNote("Compiling Database Snapshot...", "success");
            const wb = XLSX.utils.book_new();
            const memberMap = new Map(this.members.map(m => [m.id, m]));

            const personnelRows = this.members.map(m => ({
                'Employee ID': m.empId,
                'Full Name': m.name,
                'Department': m.dept,
                'Role': m.role,
                'Shift Type': m.shift,
                'PL Allowance': m.allowedPL,
                'SL Allowance': m.allowedSL,
                'Perm (Hrs/Mo)': m.allowedPerm,
                'Date of Joining': m.doj,
                'Date of Birth': m.dob || 'N/A',
                'Verification Enforced': m.captchaEnabled ? 'Yes' : 'No'
            }));
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(personnelRows), "Personnel_Master");

            const attendanceRows = [];
            Object.keys(this.attendanceData).sort().forEach(date => {
                Object.keys(this.attendanceData[date]).forEach(memberId => {
                    if (this.attendanceData[date][memberId]) {
                        const m = memberMap.get(memberId);
                        attendanceRows.push({
                            'Date': date,
                            'Emp ID': m?.empId || memberId,
                            'Name': m?.name || 'Unknown',
                            'Status': this.attendanceData[date][memberId].toUpperCase()
                        });
                    }
                });
            });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(attendanceRows), "Attendance_Registry");

            const punchRows = [];
            Object.keys(this.punchLogs).sort().forEach(date => {
                Object.keys(this.punchLogs[date]).forEach(memberId => {
                    const log = this.punchLogs[date][memberId];
                    const m = memberMap.get(memberId);
                    const captchaFails = (log.captchas || []).filter(c => c.status !== 'Passed').length;

                    punchRows.push({
                        'Date': date,
                        'Emp ID': m?.empId || memberId,
                        'Name': m?.name || 'Unknown',
                        'Punch In': log.in || 'Missing',
                        'Punch In IP': log.in_ip || 'N/A',
                        'Punch Out': log.out || 'Missing',
                        'Punch Out IP': log.out_ip || 'N/A',
                        'Active (Mins)': this.getActiveMinsForLog(log, date),
                        'Break (Mins)': this.calculateTotalBreakMins(log.breaks),
                        'Failed Verifications': captchaFails
                    });
                });
            });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(punchRows), "Punch_and_Break_Logs");

            const leaveRows = this.leaveRequests.map(l => ({
                'Request ID': l.id,
                'Emp ID': memberMap.get(l.empId)?.empId || l.empId,
                'Name': l.name,
                'Leave Type': l.type.toUpperCase(),
                'Start Date': l.startDate,
                'End Date': l.endDate,
                'Start Time': l.startTime || '',
                'End Time': l.endTime || '',
                'Reason': l.reason,
                'YTD Leave Avail (At Request)': l.ytdLeaveAvail ?? '',
                'YTD Perm Avail (At Request)': l.ytdPermAvail ?? '',
                'Approval Status': l.status.toUpperCase(),
                'Reviewed By': l.reviewedByName || '',
                'Reviewer Role': l.reviewedByRole || '',
                'Reviewer Emp ID': l.reviewedByEmpId || '',
                'Reviewed At': l.reviewedAt || l.approvedAt || ''
            }));
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leaveRows), "Time_Off_Requests");

            const holidayRows = this.holidayList.map(h => ({
                'Holiday Name': h.name,
                'Date': h.date,
                'Applicable Department': h.dept
            }));
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(holidayRows), "Holiday_Calendar");

            const securityRows = [];
            const parseNetworkString = (str) => {
                if (!str) return { ip: 'N/A', geo: 'US/Unknown', os: 'N/A' };
                let ip = str.split(' | ')[0] || 'N/A';
                const os = str.split(' | OS: ')[1] || 'N/A';
                let geo = 'US (Assumed)';
                if (ip.includes('[🚨 Outside US:')) {
                    const match = ip.match(/\[🚨 Outside US: (.*?)\]/);
                    if (match) geo = match[1];
                    ip = ip.replace(/ \[🚨 Outside US: .*?\]/, '');
                }
                return { ip: ip.trim(), geo: geo.trim(), os: os.trim() };
            };
            Object.keys(this.punchLogs).sort().forEach(date => {
                Object.keys(this.punchLogs[date]).forEach(memberId => {
                    const log = this.punchLogs[date][memberId];
                    const m = memberMap.get(memberId);
                    const mName = m?.name || 'Unknown';
                    const mEmpId = m?.empId || memberId;

                    if (log.in && log.in_ip) {
                        const parsedIn = parseNetworkString(log.in_ip);
                        securityRows.push({ 'Date': date, 'Emp ID': mEmpId, 'Name': mName, 'Event': 'Punch In', 'Time': log.in, 'IP Address': parsedIn.ip, 'Location': parsedIn.geo, 'OS': parsedIn.os });
                    }
                    if (log.out && log.out_ip) {
                        const parsedOut = parseNetworkString(log.out_ip);
                        securityRows.push({ 'Date': date, 'Emp ID': mEmpId, 'Name': mName, 'Event': 'Punch Out', 'Time': log.out, 'IP Address': parsedOut.ip, 'Location': parsedOut.geo, 'OS': parsedOut.os });
                    }
                    if (log.captchas && log.captchas.length > 0) {
                        log.captchas.forEach(cap => {
                            const parsedCap = parseNetworkString(cap.ip);
                            securityRows.push({ 'Date': date, 'Emp ID': mEmpId, 'Name': mName, 'Event': `Captcha (${cap.status})`, 'Time': cap.time, 'IP Address': parsedCap.ip, 'Location': parsedCap.geo, 'OS': parsedCap.os });
                        });
                    }
                });
            });
            XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(securityRows), "Security_Audit");

            const fileName = `RevCentric_DB_Snapshot_${getISTString()}.xlsx`;
            XLSX.writeFile(wb, fileName);
            this.showNote("Snapshot Downloaded Successfully", "success");
        },

        viewAsStaff(mId) {
            if (!this.hasAccess('members')) return;
            const member = this.members.find(m => m.id === mId);
            if (!member) return;

            this.clearCaptchaTimers();
            if (this.userSession && !this.originalAdminSession) {
                this.originalAdminSession = JSON.parse(JSON.stringify(this.userSession));
            }
            this.isImpersonating = true;
            this.userSession = JSON.parse(JSON.stringify(member));
            invalidateMemo();
            this.fetchExceptionHistory();
            this.view = 'portal';
            this.showNote(`Viewing portal as ${member.firstName} (Read-Only)`, "success");
        },

        closeStaffView() {
            this.clearCaptchaTimers();
            this.isImpersonating = false;

            if (this.originalAdminSession) {
                this.userSession = JSON.parse(JSON.stringify(this.originalAdminSession));
                this.originalAdminSession = null;
                invalidateMemo();
                this.fetchExceptionHistory();
                this.scheduleNextCaptcha();
            } else {
                this.userSession = null;
                invalidateMemo();
            }

            this.view = 'members';
            this.showNote("Returned to Admin Roster", "success");
        },

        hasAccess(menuId) {
            if (this.isAdminAuthenticated) return true;
            if (menuId === 'portal' || menuId === 'hrsuite') return true;
            if (menuId === 'prodreview') return this.isAdminAuthenticated || this.isManagerOrLead;
            const actor = this.activeAuthSession;
            if (!actor) return false;

            const userRole = actor.role;
            const allowedMenus = this.roleAccess[userRole] || [];

            if (Object.keys(this.roleAccess).length === 0) {
                const rLower = (userRole || '').toLowerCase();
                if (rLower.includes('manager') || rLower.includes('lead') || rLower.includes('admin') || rLower.includes('hr')) return true;
            }

            return allowedMenus.includes(menuId) || allowedMenus.includes(`${menuId}_write`);
        },

        hasWriteAccess(menuId) {
            if (this.isAdminAuthenticated) return true;
            const actor = this.activeAuthSession;
            if (!actor) return false;

            const userRole = actor.role;
            const allowedMenus = this.roleAccess[userRole] || [];

            if (Object.keys(this.roleAccess).length === 0) {
                const rLower = (userRole || '').toLowerCase();
                if (rLower.includes('manager') || rLower.includes('lead') || rLower.includes('admin') || rLower.includes('hr')) return true;
            }

            return allowedMenus.includes(`${menuId}_write`);
        },

        toggleRoleAccess(role, menuId, isWrite = false) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            if (!this.roleAccess[role]) this.roleAccess[role] = [];
            const accessKey = isWrite ? `${menuId}_write` : menuId;
            const idx = this.roleAccess[role].indexOf(accessKey);

            if (idx > -1) {
                this.roleAccess[role].splice(idx, 1);
                if (!isWrite) {
                    const writeIdx = this.roleAccess[role].indexOf(`${menuId}_write`);
                    if (writeIdx > -1) this.roleAccess[role].splice(writeIdx, 1);
                }
            } else {
                this.roleAccess[role].push(accessKey);
                if (isWrite && !this.roleAccess[role].includes(menuId)) {
                    this.roleAccess[role].push(menuId);
                }
            }

            this.roleAccess = { ...this.roleAccess };
            invalidateMemo();
            this.upsertConfigCloud('role_access', this.roleAccess);
        },

        openNewMemberForm() {
            if (!this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
            this.isAddingMember = true;
            this.isEditing = false;
            this.newMember = { empId: '', firstName: '', lastName: '', dept: 'General', role: 'Staff', shift: 'General Shift', allowedPL: 0, allowedSL: 0, allowedPerm: 0, doj: '', doe: '', dob: '', captchaEnabled: false };
        },

        openPinResetModal(id) {
            if (!this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
            const member = this.members.find(m => m.id === id);
            if (!member) return;
            this.pinResetTarget = JSON.parse(JSON.stringify(member));
            this.pinResetMode = 'set';
            this.pinResetNewPin = '';
            this.pinResetSubmitting = false;
            this.showPinResetModal = true;
        },

        closePinResetModal() {
            this.showPinResetModal = false;
            this.pinResetTarget = null;
            this.pinResetNewPin = '';
            this.pinResetSubmitting = false;
        },

        async submitMemberPinReset() {
            if (!this.hasWriteAccess('members') || !this.pinResetTarget) return;
            const member = this.pinResetTarget;
            const mode = this.pinResetMode === 'clear' ? 'clear' : 'set';
            const cleanPin = String(this.pinResetNewPin || '').replace(/\D/g, '');

            if (mode === 'set' && cleanPin.length !== 6) {
                return this.showNote("Enter a valid 6-digit PIN", "error");
            }

            this.pinResetSubmitting = true;
            try {
                const { data, error } = await this.supabase.functions.invoke('reset-member-pin', {
                    body: {
                        memberId: member.id,
                        authId: member.auth_id || null,
                        mode,
                        newPin: mode === 'set' ? cleanPin : undefined
                    }
                });
                if (error) throw error;
                if (data?.error) throw new Error(data.error);

                const idx = this.members.findIndex(m => m.id === member.id);
                if (idx !== -1) {
                    this.members[idx].auth_id = mode === 'set' ? (data?.authId || this.members[idx].auth_id || 'linked') : null;
                    this.members[idx].current_session = null;
                    this.members = [...this.members];
                    invalidateMemo();
                }

                this.showNote(
                    mode === 'set'
                        ? `New 6-digit PIN assigned for ${member.firstName}`
                        : `Auth cleared for ${member.firstName} — employee can set a new PIN on next login`,
                    "success"
                );
                this.closePinResetModal();
            } catch (e) {
                logDebug("Edge function reset-member-pin failed:", e);
                this.showNote(e?.message || "Failed to update member PIN via Edge Function", "error");
            } finally {
                this.pinResetSubmitting = false;
            }
        },

        async resetUserPin(id) {
            this.openPinResetModal(id);
        }
    };
};

/* --- [2/3] WORKFORCE EXTENSIONS (hr-extensions.js) --- */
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
            // Master Config: Workstream, Client, Target Quota
            workstreams: (() => { try { return JSON.parse(localStorage.getItem('rc_workstreams')) || ['General']; } catch { return ['General']; } })(),
            clients: (() => { try { return JSON.parse(localStorage.getItem('rc_clients')) || ['Default Client']; } catch { return ['Default Client']; } })(),
            targetQuotas: (() => { try { return JSON.parse(localStorage.getItem('rc_target_quotas')) || {}; } catch { return {}; } })(),
            newWorkstreamName: '',
            newClientName: '',
            quotaDraft: { client: '', workstream: '', quota: 0 },

            // Production Log
            productionLogs: (() => { try { return JSON.parse(localStorage.getItem('rc_production_logs')) || []; } catch { return []; } })(),
            productionForm: { date: '', client: '', workstream: '', volume: '', hoursWorked: '', notes: '' },
            prodRangeStart: '',
            prodRangeEnd: '',
            prodReviewFilter: 'all',
            prodReviewSearch: '',
            prodReviewDept: '',
            prodReviewMember: '',
            prodSelectedIds: [],

            toggleProductionExemption(mId) {
                if (!mId || !this.hasWriteAccess('members')) return this.showNote("Read-only access for Roster", "error");
                if (!this.prodExemptEmps) this.prodExemptEmps = [];
                const idx = this.prodExemptEmps.indexOf(mId);
                if (idx > -1) this.prodExemptEmps.splice(idx, 1);
                else this.prodExemptEmps.push(mId);

                this.prodExemptEmps = [...this.prodExemptEmps];
                this.upsertConfigCloud('prod_exempt_emps', this.prodExemptEmps);
                this.showNote("Production Mandate Override Updated", "success");
            },

            isProductionMandatoryForMember(member = this.userSession) {
                if (!member || this.isImpersonating) return false;
                return !(this.prodExemptEmps || []).includes(member.id);
            },

            getActiveProductionLogs() {
                if (!this.userSession) return [];
                const activeDate = this.getActiveShiftDate();
                return (this.productionLogs || []).filter(
                    p => (p.memberId || p.member_id) === this.userSession.id && (p.workDate || p.work_date) === activeDate
                );
            },

            getActiveProductionLog() {
                return this.getActiveProductionLogs()[0] || null;
            },

            getDailyProductionTarget(logsForDay) {
                const rows = Array.isArray(logsForDay) ? logsForDay : [];
                if (!rows.length) return 0;
                const totalHrs = rows.reduce((s, r) => s + Math.max(0, Number(r.hoursWorked || r.hours_worked || 0)), 0);
                if (totalHrs > 0) {
                    return Math.round(
                        rows.reduce((s, r) => {
                            const quota = Number(r.targetQuota ?? this.getTargetQuota(r.client, r.workstream) ?? 0);
                            const hrs = Math.max(0, Number(r.hoursWorked || r.hours_worked || 0));
                            return s + quota * (hrs / totalHrs);
                        }, 0)
                    );
                }
                return Math.round(
                    rows.reduce((s, r) => s + Number(r.targetQuota ?? this.getTargetQuota(r.client, r.workstream) ?? 0), 0) / rows.length
                );
            },

            get isProductionInfoComplete() {
                if (!this.userSession || this.isImpersonating) return true;
                if (!this.isProductionMandatoryForMember(this.userSession)) return true;
                const logs = this.getActiveProductionLogs();
                if (!logs.length) return false;
                const totalVol = logs.reduce((s, r) => s + Number(r.volume || 0), 0);
                return totalVol > 0 && logs.every(r => String(r.client || '').trim() && String(r.workstream || '').trim());
            },

            get punchOutBlockedReason() {
                if (this.isProductionInfoComplete) return '';
                return 'Complete Client, Workstream, and Volume in Production Log before Punch Out.';
            },

            getQuotaKey(client, workstream) {
                return `${String(client || '').trim()}::${String(workstream || '').trim()}`;
            },

            getTargetQuota(client, workstream) {
                const key = this.getQuotaKey(client, workstream);
                return Number(this.targetQuotas?.[key] ?? 0);
            },

            addWorkstream() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const name = (this.newWorkstreamName || '').trim();
                if (!name || this.workstreams.includes(name)) return;
                this.workstreams = [...this.workstreams, name];
                try { localStorage.setItem('rc_workstreams', JSON.stringify(this.workstreams)); } catch {}
                this.upsertConfigCloud('workstreams', this.workstreams);
                this.newWorkstreamName = '';
                this.showNote('Workstream added', 'success');
            },

            async removeWorkstream(name) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                if (this.isDeleteBlocked(name, await this.getConfigUsage('workstream', name))) return;
                this.workstreams = this.workstreams.filter(w => w !== name);
                try { localStorage.setItem('rc_workstreams', JSON.stringify(this.workstreams)); } catch {}
                this.upsertConfigCloud('workstreams', this.workstreams);
                this.showNote('Workstream removed', 'success');
            },

            addClient() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const name = (this.newClientName || '').trim();
                if (!name || this.clients.includes(name)) return;
                this.clients = [...this.clients, name];
                try { localStorage.setItem('rc_clients', JSON.stringify(this.clients)); } catch {}
                this.upsertConfigCloud('clients', this.clients);
                this.newClientName = '';
                this.showNote('Client added', 'success');
            },

            async removeClient(name) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                if (this.isDeleteBlocked(name, await this.getConfigUsage('client', name))) return;
                this.clients = this.clients.filter(c => c !== name);
                try { localStorage.setItem('rc_clients', JSON.stringify(this.clients)); } catch {}
                this.upsertConfigCloud('clients', this.clients);
                this.showNote('Client removed', 'success');
            },

            saveTargetQuota() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const { client, workstream, quota } = this.quotaDraft || {};
                if (!client || !workstream) return this.showNote('Select both Client and Workstream', 'error');
                const key = this.getQuotaKey(client, workstream);
                this.targetQuotas = { ...this.targetQuotas, [key]: Math.max(0, Number(quota || 0)) };
                try { localStorage.setItem('rc_target_quotas', JSON.stringify(this.targetQuotas)); } catch {}
                this.upsertConfigCloud('target_quotas', this.targetQuotas);
                this.showNote('Target quota saved', 'success');
            },

            async submitProductionLog() {
                if (!this.userSession || this.isImpersonating) return;
                const f = this.productionForm || {};
                const workDate = this.getActiveShiftDate();
                this.productionForm.date = workDate;
                const unitsCompleted = Math.round(Number(f.volume));
                if (!f.client || !f.workstream || !Number.isFinite(unitsCompleted) || unitsCompleted <= 0) {
                    return this.showNote('Client, Workstream, and positive Volume are required', 'error');
                }
                const rawQuota = Number(this.getTargetQuota(f.client, f.workstream) || 0);
                const targetUnits = Math.max(1, Math.round(rawQuota));
                const rawAccuracy = rawQuota > 0 ? (unitsCompleted / rawQuota) * 100 : 0;
                const accuracyPct = Number(Math.min(100, Math.max(0, rawAccuracy)).toFixed(2));
                const manualHrs = Number(f.hoursWorked || 0);
                const hoursWorked = manualHrs > 0 ? Number(manualHrs.toFixed(2)) : Number(((this.liveActiveMins || 0) / 60).toFixed(2));
                const existing = (this.productionLogs || []).find(
                    p => (p.memberId || p.member_id) === this.userSession.id &&
                         (p.workDate || p.work_date) === workDate &&
                         String(p.client || '') === String(f.client || '') &&
                         String(p.workstream || '') === String(f.workstream || '')
                );
                const uuidFallback = () => {
                    if (window.RCUtils?.generateId) return window.RCUtils.generateId();
                    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
                    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
                        const r = (Math.random() * 16) | 0;
                        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
                    });
                };
                const id = (existing?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(existing.id))
                    ? existing.id
                    : uuidFallback();
                const createdAt = existing?.createdAt || new Date().toISOString();

                const entry = {
                    id,
                    memberId: this.userSession.id,
                    empId: this.userSession.empId,
                    memberName: this.userSession.name,
                    dept: this.userSession.dept || 'General',
                    workDate,
                    client: f.client,
                    workstream: f.workstream,
                    volume: unitsCompleted,
                    targetQuota: targetUnits,
                    accuracyPct,
                    hoursWorked,
                    notes: (f.notes || '').trim(),
                    status: existing?.status || 'pending',
                    managerRemark: existing?.managerRemark || '',
                    reviewedByName: existing?.reviewedByName || '',
                    reviewedAt: existing?.reviewedAt || '',
                    createdAt
                };

                try {
                    const { error } = await this.supabase.from('production_logs').upsert({
                        id: entry.id,
                        member_id: entry.memberId,
                        emp_id: entry.empId,
                        member_name: entry.memberName,
                        dept: entry.dept,
                        work_date: entry.workDate,
                        workstream: entry.workstream,
                        client_name: entry.client,
                        units_completed: entry.volume,
                        target_units: entry.targetQuota,
                        accuracy_pct: entry.accuracyPct,
                        hours_worked: entry.hoursWorked,
                        notes: entry.notes,
                        created_at: entry.createdAt,
                        status: entry.status
                    }, { onConflict: 'id' });
                    if (error) throw error;

                    this.productionLogs = [
                        entry,
                        ...(this.productionLogs || []).filter(p =>
                            p.id !== entry.id &&
                            !(
                                (p.memberId || p.member_id) === entry.memberId &&
                                (p.workDate || p.work_date) === entry.workDate &&
                                String(p.client || '') === String(entry.client || '') &&
                                String(p.workstream || '') === String(entry.workstream || '')
                            )
                        )
                    ];
                    try { localStorage.setItem('rc_production_logs', JSON.stringify(this.productionLogs)); } catch {}
                    this.syncError = false;
                    this.showNote('Production log saved — Punch Out is now enabled', 'success');
                } catch (e) {
                    logDebug('production_logs upsert failed:', e?.message);
                    this.syncError = true;
                    this.showNote(`Failed to save production log: ${e?.message || 'Check console'}`, 'error');
                }
            },

            async fetchProductionLogs(batch=rcReadBatch(this)) {
                try {
                    const {data,error}=await batch.read('production_logs',()=>{
                        let q = this.supabase
                            .from('production_logs')
                            .select('*')
                            .order('work_date', { ascending: false })
                            .limit(300);

                        if (!this.isAdminAuthenticated && !this.isManagerOrLead && this.userSession) {
                            q = q.eq('member_id', this.userSession.id);
                        }

                        return q;
                    });
                    if(!batch.active())return;
                    if (error) {this.extendedFailed=true;return}
                    this.productionLogs = (data || []).map(p => ({
                        id: p.id,
                        memberId: p.member_id,
                        empId: p.emp_id,
                        memberName: p.member_name,
                        dept: p.dept,
                        workDate: p.work_date,
                        client: p.client_name,
                        workstream: p.workstream,
                        volume: Number(p.units_completed || 0),
                        targetQuota: Number(p.target_units || 0),
                        accuracyPct: Number(p.accuracy_pct || 0),
                        hoursWorked: Number(p.hours_worked || 0),
                        notes: p.notes || '',
                        status: p.status || 'pending',
                        managerRemark: p.manager_remark || '',
                        reviewedByName: p.reviewed_by_name || '',
                        reviewedAt: p.reviewed_at || '',
                        createdAt: p.created_at
                    }));
                    try { localStorage.setItem('rc_production_logs', JSON.stringify(this.productionLogs)); } catch {}
                } catch (e) {
                    this.extendedFailed=true;batch.flag('production_logs',e);logDebug('fetchProductionLogs error:', e?.message);
                }
            },

            get myProductionLogs() {
                if (!this.userSession) return [];
                return (this.productionLogs || [])
                    .filter(p => (p.memberId || p.member_id) === this.userSession.id)
                    .sort((a, b) => String(b.workDate || '').localeCompare(String(a.workDate || '')));
            },

            get teamProductionLogs() {
                const actor = this.activeAuthSession;
                return (this.productionLogs || [])
                    .filter(p => {
                        if (this.isAdminAuthenticated || this.isSuperUser) return true;
                        return p.dept === actor?.dept;
                    })
                    .sort((a, b) => String(b.workDate || '').localeCompare(String(a.workDate || '')));
            },

            get filteredMyProductionLogs() {
                const start = this.prodRangeStart || '';
                const end = this.prodRangeEnd || '';
                return (this.myProductionLogs || []).filter(p => {
                    const d = String(p.workDate || '');
                    if (start && d < start) return false;
                    if (end && d > end) return false;
                    return true;
                });
            },

            get filteredTeamProductionLogs() {
                const start = this.prodRangeStart || '';
                const end = this.prodRangeEnd || '';
                const statusFilter = this.prodReviewFilter || 'all';
                const deptFilter = String(this.prodReviewDept || '').trim();
                const memberFilter = String(this.prodReviewMember || '').trim();
                const q = String(this.prodReviewSearch || '').trim().toLowerCase();
                return (this.teamProductionLogs || []).filter(p => {
                    const d = String(p.workDate || '');
                    if (start && d < start) return false;
                    if (end && d > end) return false;
                    if (deptFilter && String(p.dept || '') !== deptFilter) return false;
                    if (memberFilter && (p.memberId || p.member_id) !== memberFilter) return false;
                    const st = String(p.status || 'pending').toLowerCase();
                    if (statusFilter !== 'all' && st !== statusFilter) return false;
                    if (q) {
                        const hay = [p.memberName, p.empId, p.client, p.workstream, p.notes, p.managerRemark, p.dept]
                            .map(v => String(v || '').toLowerCase())
                            .join(' ');
                        if (!hay.includes(q)) return false;
                    }
                    return true;
                });
            },

            get myProdKpis() {
                const rows = this.filteredMyProductionLogs || [];
                let totalVolume = 0;
                let totalTarget = 0;
                let accSum = 0;
                let accCount = 0;

                for (const p of rows) {
                    const vol = Number(p.volume || 0);
                    const tgt = Number(p.targetQuota || 0);
                    totalVolume += vol;
                    totalTarget += tgt;
                    if (p.accuracyPct !== undefined && p.accuracyPct !== null && !Number.isNaN(Number(p.accuracyPct))) {
                        accSum += Number(p.accuracyPct);
                        accCount++;
                    }
                }

                const avgTargetPct = totalTarget > 0 ? Number(((totalVolume / totalTarget) * 100).toFixed(1)) : 0;
                return {
                    totalLogs: rows.length,
                    totalVolume,
                    totalTarget,
                    avgTargetPct,
                    avgAccuracy: accCount > 0 ? Number((accSum / accCount).toFixed(1)) : 0
                };
            },

            get prodReviewKpis() {
                const rows = this.filteredTeamProductionLogs || [];
                let totalVolume = 0;
                let totalTarget = 0;
                let pendingCount = 0;
                let approvedCount = 0;
                let rejectedCount = 0;
                let accSum = 0;
                let accCount = 0;

                for (const p of rows) {
                    const vol = Number(p.volume || 0);
                    const tgt = Number(p.targetQuota || 0);
                    totalVolume += vol;
                    totalTarget += tgt;
                    const st = String(p.status || 'pending').toLowerCase();
                    if (st === 'approved') approvedCount++;
                    else if (st === 'rejected') rejectedCount++;
                    else pendingCount++;
                    if (p.accuracyPct !== undefined && p.accuracyPct !== null && !Number.isNaN(Number(p.accuracyPct))) {
                        accSum += Number(p.accuracyPct);
                        accCount++;
                    }
                }

                const avgTargetPct = totalTarget > 0 ? Number(((totalVolume / totalTarget) * 100).toFixed(1)) : 0;
                return {
                    totalLogs: rows.length,
                    pendingCount,
                    approvedCount,
                    rejectedCount,
                    totalVolume,
                    totalTarget,
                    avgTargetPct,
                    avgAccuracy: accCount > 0 ? Number((accSum / accCount).toFixed(1)) : 0
                };
            },

	async exportProdLogExcel() {
                const rows = this.filteredTeamProductionLogs || [];
                if (!rows.length) return this.showNote('No production logs to export', 'error');
                if (!(await ensureXLSX())) return this.showNote('Failed to load Excel engine', 'error');
                const exportRows = rows.map(p => ({
                    'Date': p.workDate,
                    'Emp ID': p.empId || '',
                    'Employee': p.memberName || '',
                    'Department': p.dept || '',
                    'Client': p.client || '',
                    'Workstream': p.workstream || '',
                    'Volume': Number(p.volume || 0),
                    'Target': Number(p.targetQuota || 0),
                    'Target %': p.targetQuota ? Number(((Number(p.volume || 0) / Number(p.targetQuota)) * 100).toFixed(1)) : 0,
                    'Accuracy %': Number(p.accuracyPct || 0),
                    'Status': (p.status || 'pending').toUpperCase(),
                    'User Remark': p.notes || '',
                    'Manager Remark': p.managerRemark || ''
                }));
                const wb = XLSX.utils.book_new();
                const ws = XLSX.utils.json_to_sheet(exportRows);
                XLSX.utils.book_append_sheet(wb, ws, 'Prod_Log');
                XLSX.writeFile(wb, `Prod_Log_${this.prodRangeStart || 'all'}_to_${this.prodRangeEnd || 'all'}.xlsx`);
                this.showNote(`Exported ${exportRows.length} production log(s)`, 'success');
            },	

            async bulkReviewProductionLogs(status, managerRemark = '') {
                if (!this.isAdminAuthenticated && !this.isManagerOrLead) {
                    return this.showNote('Manager permission required', 'error');
                }
                const ids = Array.isArray(this.prodSelectedIds) ? [...this.prodSelectedIds] : [];
                if (!ids.length) {
                    return this.showNote('Select at least one production log', 'error');
                }
                const reviewer = this.getLeaveReviewerInfo();
                const reviewedAt = new Date().toISOString();
                const idSet = new Set(ids);

                this.productionLogs = (this.productionLogs || []).map(p =>
                    idSet.has(p.id)
                        ? { ...p, status, managerRemark: managerRemark || p.managerRemark || '', reviewedByName: reviewer.name, reviewedAt }
                        : p
                );
                try { localStorage.setItem('rc_production_logs', JSON.stringify(this.productionLogs)); } catch {}

                try {
                    const patch = {
                        status,
                        reviewed_by_name: reviewer.name,
                        reviewed_at: reviewedAt
                    };
                    if (managerRemark) patch.manager_remark = managerRemark;
                    const { error } = await this.supabase
                        .from('production_logs')
                        .update(patch)
                        .in('id', ids);
                    if (error) throw error;
                    this.prodSelectedIds = [];
                    this.syncError = false;
                    this.showNote(`Bulk ${status} applied to ${ids.length} log(s)`, 'success');
                } catch (e) {
                    logDebug('bulkReviewProductionLogs error:', e?.message);
                    this.syncError = true;
                    this.showNote(`Bulk saved locally, cloud sync failed: ${e?.message || 'check RLS/columns'}`, 'error');
                }
            },

            async reviewProductionLog(logId, status, managerRemark = '') {
                if (!this.isAdminAuthenticated && !this.isManagerOrLead) {
                    return this.showNote('Manager permission required', 'error');
                }
                const reviewer = this.getLeaveReviewerInfo();
                const reviewedAt = new Date().toISOString();

                this.productionLogs = (this.productionLogs || []).map(p =>
                    p.id === logId
                        ? { ...p, status, managerRemark, reviewedByName: reviewer.name, reviewedAt }
                        : p
                );
                try { localStorage.setItem('rc_production_logs', JSON.stringify(this.productionLogs)); } catch {}

                try {
                    const { error } = await this.supabase
                        .from('production_logs')
                        .update({
                            status,
                            manager_remark: managerRemark,
                            reviewed_by_name: reviewer.name,
                            reviewed_at: reviewedAt
                        })
                        .eq('id', logId);
                    if (error) throw error;
                    this.showNote(`Production log ${status}`, 'success');
                } catch (e) {
                    logDebug('reviewProductionLog error:', e?.message);
                    this.syncError = true;
                    this.showNote(`Saved locally, cloud sync failed: ${e?.message || 'check RLS/columns'}`, 'error');
                }
            },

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
            normalizeManagerIds(memberOrId) {
                if (!memberOrId) return [];
                if (Array.isArray(memberOrId)) return [...new Set(memberOrId.filter(Boolean))];
                if (typeof memberOrId === 'object') {
                    if (Array.isArray(memberOrId.managerIds) && memberOrId.managerIds.length) {
                        return [...new Set(memberOrId.managerIds.filter(Boolean))];
                    }
                    return memberOrId.managerId ? [memberOrId.managerId] : [];
                }
                return [memberOrId];
            },

            getManagerNames(memberOrIds) {
                const ids = this.normalizeManagerIds(memberOrIds);
                if (!ids.length) return ['Top Level'];
                return ids.map(id =>
                    this.members.find(m => m.id === id || m.empId === id)?.name || 'Unassigned'
                );
            },

            getManagerName(memberOrIds) {
                return this.getManagerNames(memberOrIds).join(', ');
            },

            getDirectReports(memberId) {
                return this.members
                    .filter(m => (!m.doe || m.doe >= this.initialToday) && this.normalizeManagerIds(m).includes(memberId))
                    .sort((a, b) => {
                        const rankDiff = this.getRoleRank(a.role) - this.getRoleRank(b.role);
                        return rankDiff !== 0 ? rankDiff : String(a.name || '').localeCompare(String(b.name || ''));
                    });
            },

            get orgChartRoots() {
                const active = this.filteredMembers.filter(m => !m.doe || m.doe >= this.initialToday);
                const ids = new Set(active.map(m => m.id));
                return active
                    .filter(m => {
                        const mgrs = this.normalizeManagerIds(m);
                        return mgrs.length === 0 || !mgrs.some(id => ids.has(id));
                    })
                    .sort((a, b) => {
                        const rankDiff = this.getRoleRank(a.role) - this.getRoleRank(b.role);
                        return rankDiff !== 0 ? rankDiff : String(a.name || '').localeCompare(String(b.name || ''));
                    });
            },

            canReviewMemberRequest(targetMember) {
                if (this.isAdminAuthenticated || this.isSuperUser) return true;
                if (!this.isManagerOrLead) return false;
                const actor = this.activeAuthSession;
                if (!actor || !targetMember) return false;
                const actorRank = this.getRoleRank(actor.role);
                const targetRank = this.getRoleRank(targetMember.role);
                if (actorRank > targetRank) return false;
                const mgrs = this.normalizeManagerIds(targetMember);
                if (mgrs.length > 0) return mgrs.includes(actor.id);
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
                if (!date || (!inTime && !outTime) || !reason.trim()) {
                    return this.showNote('Date, at least one punch time (In or Out), and reason are required', 'error');
                }
                if (this.isDateLocked(date)) return this.showNote('Cannot request correction for a locked payroll month', 'error');

                const rec = {
                    id: genId(),
                    memberId: this.userSession.id,
                    empId: this.userSession.empId,
                    memberName: this.userSession.name,
                    dept: this.userSession.dept || 'General',
                    logDate: date,
                    requestedIn: inTime ? format24To12(inTime) : (this.punchLogs[date]?.[this.userSession.id]?.in || '--:--'),
                    requestedOut: outTime ? format24To12(outTime) : (this.punchLogs[date]?.[this.userSession.id]?.out || '--:--'),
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
                const owner=this.sessionScope, draft={...this.docForm}, file=this.docFileToUpload;
                if (!this.hasWriteAccess('members') && this.docTargetMemberId !== this.userSession?.id) {
                    return this.showNote('Write permission required', 'error');
                }
                const target = this.resolveMember(this.docTargetMemberId);
                if (!target || !draft.title.trim()) return this.showNote('Document title is required', 'error');

                let finalUrl = (draft.fileUrl || '').trim();
                if (file) {
                    try {
                        const path = `${target.id}/${Date.now()}_${file.name.replace(/\s+/g, '_')}`;
                        const { error: upErr } = await this.supabase.storage.from('employee-docs').upload(path, file);
                        if (upErr) throw upErr;
                        const { data: pub } = this.supabase.storage.from('employee-docs').getPublicUrl(path);
                        finalUrl = pub?.publicUrl || finalUrl;
                    } catch (e) {
                        return this.showNote('Storage upload failed (check employee-docs bucket) or paste a URL instead', 'error');
                    }
                }
                if(owner!==this.sessionScope || !this.feature('documents',true))return false;
                if (!finalUrl) return this.showNote('Provide a file upload or document link', 'error');

                const doc = {
                    id: genId(),
                    memberId: target.id,
                    memberName: target.name,
                    title: draft.title.trim(),
                    category: draft.category || 'General',
                    fileUrl: finalUrl,
                    expiryDate: draft.expiryDate || '',
                    uploadedBy: this.getLeaveReviewerInfo().name,
                    createdAt: new Date().toISOString()
                };
                try {
                    const { error } = await this.supabase.from('employee_documents').insert({
                        id: doc.id, member_id: doc.memberId, member_name: doc.memberName,
                        title: doc.title, category: doc.category, file_url: doc.fileUrl,
                        expiry_date: doc.expiryDate || null, uploaded_by: doc.uploadedBy, created_at: doc.createdAt
                    });
                    if (error) throw error;
                } catch (e) {
                    if(owner!==this.sessionScope)return false;
                    logDebug('saveEmployeeDocument sync error:', e);
                    this.syncError = true;
                    return this.showNote(`Failed to save document metadata: ${e?.message || 'Sync error'}`, 'error');
                }
                if(owner!==this.sessionScope || !this.feature('documents'))return false;
                this.employeeDocuments = [doc, ...this.employeeDocuments.filter(item=>item.id!==doc.id)];
                if(this.docTargetMemberId===target.id){
                    this.docForm = { title: '', category: 'Offer Letter', fileUrl: '', expiryDate: '' };
                    this.docFileToUpload = null;
                }
                this.showNote('Document saved to vault', 'success');
                return true;
            },

            async deleteEmployeeDocument(docId) {
                if (!this.hasWriteAccess('members')) return this.showNote('Write permission required', 'error');
                const owner=this.sessionScope;
                try {
                    const { error } = await this.supabase.from('employee_documents').delete().eq('id', docId);
                    if (error) throw error;
                } catch (e) {
                    if(owner!==this.sessionScope)return false;
                    logDebug('deleteEmployeeDocument sync error:', e);
                    this.syncError = true;
                    this.showNote('Document delete failed to sync', 'error');
                    return false;
                }
                if(owner!==this.sessionScope)return false;
                this.employeeDocuments = this.employeeDocuments.filter(d => d.id !== docId);
                this.showNote('Document removed', 'success');
                return true;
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
    try {
        const { error } = await this.supabase
            .from('policy_acknowledgements')
            .upsert({
                id: rec.id,
                member_id: rec.memberId,
                member_name: rec.memberName,
                policy_version: rec.policyVersion,
                acknowledged_at: rec.acknowledgedAt
            }, { onConflict: 'id' });
        if (error) throw error;
        this.policyAcknowledgements = [
            rec,
            ...this.policyAcknowledgements.filter(a => a.id !== rec.id)
        ];
        this.syncError = false;
        this.showNote('Policy acknowledged — thank you!', 'success');
    } catch (e) {
        logDebug('acknowledgePolicy sync error:', e);
        this.syncError = true;
        this.showNote(e?.message || 'Policy sign-off failed to sync', 'error');
    }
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
            async syncExtendedHRData(batch=rcReadBatch(this)) {
                this.extendedFailed=false;
                const safeFetch=async(table,orderCol=null,enabled=true)=>{
                    if(!enabled)return [];
                    const {data,error}=await batch.read(table,()=>{
                        let q=this.supabase.from(table).select('*');
                        return orderCol?q.order(orderCol,{ascending:false}).limit(200):q;
                    });
                    if(error&&batch.active())this.extendedFailed=true;
                    return data;
                };

                // The removed correction form has no refresh dependency. Only pay
                // reviewers need the historical approved hours for pay calculations.
                const [audits,comps,docs,checks,kudos,acks]=await Promise.all([
                    safeFetch('audit_logs','created_at',this.feature('audit')),
                    safeFetch('comp_off_requests','requested_at',this.payrollAllowed),
                    safeFetch('employee_documents','created_at',this.feature('documents')),
                    safeFetch('employee_checklists',null,this.feature('checklists')),
                    safeFetch('kudos_feed','created_at',this.feature('recognition')),
                    safeFetch('policy_acknowledgements','acknowledged_at',this.feature('policies'))
                ]);
                if(!batch.active())return;
                if(!this.isImpersonating)this.payHistoryReadError=comps===null;
                if(audits)this.auditLogs=audits;

                if(comps&&!this.isImpersonating)this.compOffRequests = comps.map(r => ({
                    id: r.id, memberId: r.member_id, empId: r.emp_id, memberName: r.member_name,
                    dept: r.dept, workDate: r.work_date, requestKind: r.request_kind, hours: r.hours,
                    reason: r.reason, status: r.status, requestedAt: r.requested_at,
                    reviewedAt: r.reviewed_at, reviewedByName: r.reviewed_by_name
                }));

                if(docs)this.employeeDocuments = docs.map(d => ({
                    id: d.id, memberId: d.member_id, memberName: d.member_name, title: d.title,
                    category: d.category, fileUrl: d.file_url, expiryDate: d.expiry_date || '',
                    uploadedBy: d.uploaded_by, createdAt: d.created_at
                }));

                if (checks?.length) {
                    const map = { ...this.employeeChecklists };
                    checks.forEach(row => { map[row.member_id] = row.tasks || []; });
                    this.employeeChecklists = map;
                }

                if(kudos)this.kudosFeed = kudos.map(k => ({
                    id: k.id, fromMemberId: k.from_member_id, fromName: k.from_name,
                    toMemberId: k.to_member_id, toName: k.to_name, badge: k.badge,
                    message: k.message, createdAt: k.created_at
                }));

                await this.fetchProductionLogs(batch);
                if(!batch.active())return;

                if(acks)this.policyAcknowledgements = acks.map(a => ({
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
                        .in('key', ['locked_months', 'trusted_office_ips', 'webhook_config', 'policy_version', 'employee_checklists', 'member_managers']),
                    this.supabase.from('members').select('id, manager_id')
                ]);
                if (cErr) throw cErr;
                if (mErr) throw mErr;
                let savedMemberManagers = {};
                if (cData) {
                    cData.forEach(row => {
                        if (row.key === 'locked_months' && Array.isArray(row.value)) this.lockedMonths = row.value;
                        if (row.key === 'trusted_office_ips' && Array.isArray(row.value)) this.trustedOfficeIps = row.value;
                        if (row.key === 'webhook_config' && row.value) this.webhookConfig = { ...this.webhookConfig, ...row.value };
                        if (row.key === 'policy_version' && row.value) this.policyVersion = String(row.value);
                        if (row.key === 'employee_checklists' && row.value && Object.keys(this.employeeChecklists).length === 0) {
                            this.employeeChecklists = row.value;
                        }
                        if (row.key === 'member_managers' && row.value && typeof row.value === 'object') {
                            savedMemberManagers = row.value;
                        }
                    });
                }
                if (mData) {
                    const mgrMap = new Map(mData.map(x => {
                        const fromCfg = Array.isArray(savedMemberManagers[x.id]) ? savedMemberManagers[x.id].filter(Boolean) : [];
                        const parsed = fromCfg.length > 0
                            ? fromCfg
                            : (Array.isArray(x.manager_ids)
                                ? x.manager_ids.filter(Boolean)
                                : (x.manager_id ? [x.manager_id] : []));
                        return [x.id, [...new Set(parsed)]];
                    }));
                    this.members = this.members.map(m => {
                        const list = mgrMap.get(m.id) || [];
                        return { ...m, managerIds: list, managerId: list[0] || '' };
                    });
                    if (this.newMember && this.newMember.id && mgrMap.has(this.newMember.id)) {
                        const curList = mgrMap.get(this.newMember.id) || [];
                        this.newMember.managerIds = curList;
                        this.newMember.managerId = curList[0] || '';
                    }
                }
            } catch (e) {
                logDebug('Extended config pull error:', e);
                this.syncError = true;
            }
        };

        app.syncUserData = async function (silent = false,batch=rcReadBatch(this)) {
            await orig.syncUserData.call(this,silent,batch);
            if(!batch.active())return;
            await this.syncExtendedHRData(batch);
            if(!batch.active())return;
            Object.keys(this.punchLogs).forEach(dk => {
                Object.keys(this.punchLogs[dk] || {}).forEach(uid => {
                    const log = this.punchLogs[dk][uid];
                    if (log && log.in_ip && !log.work_mode) {
                        log.work_mode = this.detectWorkMode(log.in_ip);
                    }
                });
            });
        };

        app.upsertMemberCloud = async function (m,isRetry=false) {
            const list = this.normalizeManagerIds(m);
            m.managerIds = list;
            m.managerId = list[0] || '';
            if(!await orig.upsertMemberCloud.call(this, m,isRetry))return false;
            try {
                const { error } = await this.supabase
                    .from('members')
                    .update({ manager_id: list[0] || null })
                    .eq('id', m.id);
                if (error) throw error;

                // Persist full multi-manager list in system_config (`member_managers`) since `public.members` uses single `manager_id`
                const { data: existingCfg,error:readError } = await this.supabase
                    .from('system_config')
                    .select('value')
                    .eq('key', 'member_managers')
                    .maybeSingle();
                if(readError)throw readError;
                const currentMap = (existingCfg?.value && typeof existingCfg.value === 'object') ? { ...existingCfg.value } : {};
                currentMap[m.id] = list;
                const {error:writeError}=await this.supabase.from('system_config').upsert({key:'member_managers',value:currentMap},{onConflict:'key'});
                if(writeError)throw writeError;
                this.members = this.members.map(item =>
                    item.id === m.id ? { ...item, managerIds: [...list], managerId: list[0] || '' } : item
                );
            } catch (e) {
                if(!isRetry)this.enqueueFailedWrite('member',{key:m.id,m});
                logDebug('Manager IDs update failed:', e);
                this.syncError = true;
                return false;
            }
            return true;
        };

        app.upsertPunchCloud = async function (date, mId,isRetry=false) {
            const log = this.punchLogs[date]?.[mId];
            if (log && log.in_ip) log.work_mode = this.detectWorkMode(log.in_ip);
            if(!await orig.upsertPunchCloud.call(this, date, mId,isRetry))return false;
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
                    if(!isRetry)this.enqueueFailedWrite('punch',{key:date+'_'+mId,date,mId});
                    this.syncError=true;
                    return false;
                }
            }
            return true;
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
            if (req && this.isRangeLocked(req.startDate, req.endDate || req.startDate)) {
                return this.showNote('Cannot approve leave in a locked payroll month', 'error');
            }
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
            this.newMember.managerIds = [];
            this.newMember.managerId = '';
        };

        app.resetMemberForm = function () {
            orig.resetMemberForm.call(this);
            this.newMember.managerIds = [];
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
                    const cloned = { ...m };
                    cloned.managerIds = this.normalizeManagerIds(cloned);
                    cloned.managerId = cloned.managerIds[0] || '';
                    this.newMember = cloned;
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
                    if(['member_profiles','ctc_schedules'].includes(table))this.profileSaveFailed=true;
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
                    if(['member_profiles','ctc_schedules'].includes(table))this.profileSaveFailed=true;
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
                this.profileSaveFailed=false;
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

                if (isHR && this.feature('compensation',true) && (Number(this.profileForm.baseSalary || 0) > 0 || Number(this.profileForm.basicPay || 0) > 0 || this.editingCtcScheduleId)) {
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

                if(this.profileSaveFailed){
                    this.memberProfiles={...this.memberProfiles,[targetId]:prevProf};writeLocal('member_profiles',this.memberProfiles);
                    this.showNote('Profile changes were not confirmed. Review your edits and retry.','error');return false;
                }
                this.editingOwn=false;
                this.showNote('Employee profile & effective-dated CTC saved', 'success');return true;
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

            calculatePayslip(m, startDate, endDate, rawData) {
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

                return slip;
            },
            async buildAndSavePayslip(m,startDate,endDate,rawData) {
                const slip=this.calculatePayslip(m,startDate,endDate,rawData);
                const saved=await this.persistTable('payslips', {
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

                return saved?slip:null;
            },

            batchPayInputs(m,startDate,endDate){
                const resolvedCtc = this.resolveCtcForDateRange(m.id, startDate, endDate) || this.memberProfiles[m.id] || {};
                const currency = resolvedCtc.currency || 'INR';
                const baseSalary = Number(resolvedCtc.baseSalary || 0);
                const metrics = this.getDateRangeAttendanceMetrics(m.id, startDate, endDate, baseSalary, currency);
                return {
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
                };
            },
            payReview:null,payBusy:false,payWindowPending:false,
            async selectPayWindow(){
                if(!this.payrollAllowed||this.payWindowPending)return;
                const f=this.payslipFeeder,start=f.startDate;
                if(!start||!f.endDate||f.endDate<start)return;
                if(this.scopeStartStr&&start<this.scopeStartStr){
                    const prior=this.scopeStartStr,owner=this.sessionScope;
                    this.payWindowPending=true;
                    try{
                        if(this._syncInFlight)await this._syncInFlight;
                        if(owner!==this.sessionScope)return;
                        this.scopeStartStr=start;
                        await this.syncUserData(true);
                        if(owner!==this.sessionScope||!this.coreReadOK){
                            this.scopeStartStr=prior;return;
                        }
                    }finally{this.payWindowPending=false}
                }
                this.syncFeederDateMetrics();
            },
            get payrollAllowed(){
                return this.feature('runpay')&&!this.isImpersonating&&(this.hasHRWriteAccess('summary')||this.hasWriteAccess('master'));
            },
            get payRoster(){
                if(!this.payrollAllowed)return [];
                const {startDate,endDate}=this.payslipFeeder;
                return this.members.filter(m=>(this.isSuperUser||m.dept===this.activeAuthSession?.dept)&&(!m.doe||m.doe>=startDate)&&(!m.doj||m.doj<=endDate));
            },
            get payIssue(){
                const {startDate:a,endDate:b}=this.payslipFeeder;
                if(!this.payrollAllowed)return 'Payroll access required.';
                if(!a||!b||b<a||!isFinite(Date.parse(a))||!isFinite(Date.parse(b)))return 'Choose a valid date range.';
                if(this.isRangeLocked(a,b))return 'This period includes a locked month.';
                if(this.payWindowPending||this.fullSync)return 'Waiting for payroll data to refresh.';
                if(this.payHistoryReadError)return 'Refresh payroll history before reviewing.';
                if(this.payReadError||this.refreshFailed&&!this.coreReadOK)return 'Refresh payroll and attendance before reviewing.';
                if(this.scopeStartStr&&a<this.scopeStartStr)return 'Load attendance for this period before reviewing.';
                return '';
            },
            checkPay(m,a,b,input){
                const slip=this.calculatePayslip(m,a,b,input),issues=[];
                if(!(slip.baseSalary>0||slip.basicPay+slip.hraPay+slip.specialAllowance+slip.otherAllowance>0))issues.push('Salary missing');
                const leaves=this.leaveRequests.filter(l=>this.isSameMemberRef(l.empId??l.emp_id,m)&&l.startDate<=b&&(l.endDate||l.startDate)>=a);
                const waiting=leaves.filter(l=>l.status==='pending').length;
                if(waiting)issues.push(waiting+' pending leave request'+(waiting===1?'':'s'));
                const days=[];
                const off=new Set(this.weekOffDays||[0,6]);
                const holidays=new Set(this.holidayList.filter(h=>h.dept==='All'||h.dept===m.dept).map(h=>h.date));
                const first=m.doj&&m.doj>a?m.doj:a,last=m.doe&&m.doe<b?m.doe:b;
                for(let d=new Date(first+'T00:00Z'),end=Math.min(Date.parse(last)+86400000,Date.parse(this.initialToday));+d<end;d.setUTCDate(d.getUTCDate()+1)){
                    const key=d.toISOString().slice(0,10),log=this.punchLogs[key]?.[m.id],code=this.attendanceData[key]?.[m.id];
                    if(log?.in&&log?.out||this.isLiveLogForMember(m,log,key))continue;
                    if(!log?.in&&!log?.out&&(this.punchOptional(m.id,key)||holidays.has(key)||off.has(d.getUTCDay())||
                        ['w','fh','a','lop'].includes(code)||leaves.some(l=>l.status==='approved'&&['a','lop'].includes(l.type)&&l.startDate<=key&&(l.endDate||l.startDate)>=key)))continue;
                    days.push(key);
                }
                if(days.length)issues.push(days.length+' incomplete '+(days.length===1?'day':'days')+' ('+days.slice(0,3).map(x=>x.slice(5)).join(', ')+(days.length>3?'…':'')+')');
                const prev=new Date(Date.parse(a.slice(0,7)+'-01')-86400000).toISOString().slice(0,7);
                const matches=this.payslips.filter(p=>p.memberId===m.id&&(p.month||p.startDate?.slice(0,7))===prev&&p.status==='published'&&p.currency===slip.currency);
                const before=matches.length===1?matches[0]:null,fmt=n=>this.formatMoney(n,slip.currency);
                const compare=get=>{
                    const amount=get(slip),prior=before&&get(before),delta=prior==null?null:Number((amount-prior).toFixed(2));
                    return {now:fmt(amount),prev:prior==null?'—':fmt(prior),change:delta==null?'—':(delta>0?'+':'')+fmt(delta)};
                };
                const comparisons=[compare(s=>s.baseSalary),compare(s=>s.totalDeductions??Number(s.taxDeduction||0)+Number(s.lopDeduction||0)),compare(s=>s.netPay)];
                const existing=this.payslips.find(p=>p.id===slip.id);
                return {id:m.id,slip,issues,comparisons,existing:!!existing,
                    stamp:JSON.stringify([{...slip,generatedAt:null},issues,days,comparisons,existing?.generatedAt])};
            },
            prepareReview(mode){
                const f=this.payslipFeeder,team=mode==='batch'?this.payRoster:this.payRoster.filter(m=>m.id===f.memberId);
                const rows=team.map(m=>this.checkPay(m,f.startDate,f.endDate,mode==='batch'?this.batchPayInputs(m,f.startDate,f.endDate):{...f}));
                return {mode,owner:this.sessionScope,start:f.startDate,end:f.endDate,rows,count:rows.length,roster:team.map(m=>m.id).sort().join('|'),failed:false};
            },
            startReview(mode){
                if(this.payBusy)return;
                if(this.payIssue)return this.showNote(this.payIssue,'error');
                const review=this.prepareReview(mode);
                if(!review.rows.length)return this.showNote(mode==='batch'?'No active employees in this period':'Select an eligible employee','error');
                this.payReview=review;
                requestAnimationFrame(()=>document.querySelector('.v6-review')?.focus());
            },
            generatePayslipFromFeeder(){this.startReview('single')},
            generateBatchPayslipsForRange(){this.startReview('batch')},
            async publishPayReview(){
                const rev=this.payReview;
                if(!rev||this.payBusy||rev.owner!==this.sessionScope||!this.feature('runpay',true)||!this.payrollAllowed)return;
                if(this.payIssue)return this.showNote(this.payIssue,'error');
                const fresh=this.prepareReview(rev.mode);
                if(fresh.roster!==rev.roster||fresh.start!==rev.start||fresh.end!==rev.end||
                    rev.rows.some(r=>fresh.rows.find(x=>r.id===x.id)?.stamp!==r.stamp)){
                    this.payReview=null;
                    return this.showNote('Payroll data changed. Review the current figures again.','error');
                }
                const batch=rev.mode==='batch',done=[],failed=[];
                this.payBusy=true;
                try{
                    for(const row of rev.rows){
                        if(rev.owner!==this.sessionScope||rev!==this.payReview)return;
                        const m=this.payRoster.find(x=>x.id===row.id);
                        if(!m||this.payIssue||!this.feature('runpay',true)){failed.push(row);continue}
                        const input=batch?this.batchPayInputs(m,rev.start,rev.end):{...this.payslipFeeder};
                        if(row.stamp!==this.checkPay(m,rev.start,rev.end,input).stamp){failed.push(row);continue}
                        const slip=await this.buildAndSavePayslip(m,rev.start,rev.end,input);
                        if(rev.owner!==this.sessionScope)return;
                        if(!slip){failed.push(row);continue}
                        done.push(slip);
                        this.payslips=[slip,...this.payslips.filter(p=>p.id!==slip.id)];
                        writeLocal('payslips',this.payslips);
                    }
                    this.payReview=failed.length?{...rev,rows:failed,failed:true}:null;
                    if(done.length){
                        const person=batch?{id:'PAYROLL',name:rev.start+' to '+rev.end}:this.resolveMember(done[0].memberId);
                        await this.recordAuditLog(batch?'PAYSLIPS_BATCH_GENERATED':'PAYSLIP_GENERATED',person,'payslips','',
                            batch?done.length+' slips published':rev.start+' to '+rev.end+' · Net '+this.formatMoney(done[0].netPay,done[0].currency),rev.start);
                        if(!batch&&rev.owner===this.sessionScope)this.activePayslipModal=done[0];
                    }
                    if(failed.length)this.showNote((rev.count-failed.length)+' of '+rev.count+' confirmed. Retry the unconfirmed payslips.','error');
                    else this.showNote(rev.count+' payslip'+(rev.count>1?'s':'')+' published','success');
                }finally{this.payBusy=false}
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

            hrEpoch:0,profileRead:'idle',hrReadError:false,payReadError:false,profileSaveFailed:false,
            lastSyncAttempt:0,syncIssues:[],payHistoryReadError:false,
            reportRefresh(){
                if(this.refreshFailed){
                    const first=this.syncIssues[0];
                    const subject=first?(this.syncIssues.length===1?first.section:this.syncIssues.length+' sections'):'Workspace';
                    return this.showNote(subject+' could not be refreshed. Open Sync status for details.','error');
                }
                if(this.pendingSyncQueue.length)return this.showNote('Data refreshed. Some changes are still waiting to sync.','error');
                this.showNote('Workspace refreshed','success');
            },
            editingOwn:false,extendedFailed:false,coreReadOK:false,fullSync:false,refreshFailed:false,lastSync:0,
            get sessionScope(){
                return [this.isAdminAuthenticated?'admin':'user',this.activeAuthSession?.id||'',this.userSession?.id||'',this.isImpersonating?'preview':'live'].join('|');
            },
            get leaveImpact(){
                const f=this.newLeave,m=this.userSession, blank={duplicate:false,count:0,balance:''};
                if(!m||!f.startDate||!f.endDate||f.endDate<f.startDate)return blank;
                const span=r=>{
                    const timed=['h','loph','1p','2p','lop1','lop2'].includes(r.type);
                    const day=r.startDate||r.start_date,last=r.endDate||r.end_date||day;
                    const time=t=>String(t||'00:00').slice(0,5);
                    const start=Date.parse(day+'T'+time(timed&&(r.startTime||r.start_time))+'Z');
                    let end=Date.parse(last+'T'+time(timed&&(r.endTime||r.end_time))+'Z');
                    if(!timed||end<=start)end+=86400000;
                    return [start,end];
                };
                const [a,b]=span(f),seen=new Set();
                const queued=this.pendingSyncQueue.filter(q=>q.kind==='leave').map(q=>q.payload?.req).filter(r=>r&&this.isSameMemberRef(r.empId??r.emp_id,m));
                for(const r of [...this.getMyLeaveRequestsSorted(),...queued]){
                    if(!['approved','pending'].includes(r.status))continue;
                    const [c,d]=span(r);
                    if(c===a&&d===b&&f.type===r.type)blank.duplicate=true;
                    if(a<d&&c<b)seen.add(r.id||[c,d,r.type].join());
                }
                blank.count=seen.size;
                const hrs=['1p','2p'].includes(f.type),met=this.individualStats?.metrics;
                const balance=hrs?met?.prmAvailYTD:met?.remainingLeavesYTD;
                const amount=hrs?Number(f.type[0]):this.getLeaveDurationDays();
                if(f.type==='wfh'||f.type.startsWith('lop'))blank.balance='No paid leave used';
                else if(balance!=null&&Number.isFinite(+balance))blank.balance='Estimated balance  '+balance+' → '+Number((balance-amount).toFixed(2))+(hrs?' hours':' days');
                else blank.balance='Balance unavailable';
                return blank;
            },
            swapSending:false, swapDraft:null, swapFailure:false,
            async submitShiftSwap(){
                if(this.swapSending||!this.userSession||this.isImpersonating)return;
                const f=this.swapForm,m=this.userSession,target=this.resolveMember(f.targetId),owner=this.sessionScope;
                if(!target||!f.swapDate||!f.reason.trim())return this.showNote('Select teammate, date, and reason','error');
                const key=JSON.stringify([owner,target.id,f.swapDate,f.reason.trim()]);
                const retry=this.swapDraft?.key===key;
                const rec=retry?this.swapDraft.rec:{
                    id:uid(),requesterId:m.id,requesterName:m.name,targetId:target.id,targetName:target.name,
                    dept:m.dept||'General',swapDate:f.swapDate,requesterShift:m.shift||'Standard',targetShift:target.shift||'Standard',
                    reason:f.reason.trim(),status:'pending',reviewedByName:'',reviewedAt:null,createdAt:new Date().toISOString()
                };
                this.swapDraft={key,rec};this.swapSending=true;
                try{
                    let found=this.shiftSwaps.find(x=>x.id===rec.id);
                    if(!found&&retry){
                        try{
                            const {data}=await this.supabase.from('shift_swaps').select('*').eq('id',rec.id).maybeSingle();
                            if(data&&data.requester_id===m.id)found={...rec,status:data.status,reviewedAt:data.reviewed_at,reviewedByName:data.reviewed_by_name};
                        }catch{}
                    }
                    if(this.sessionScope!==owner)return;
                    const ok=found||await this.persistTable('shift_swaps',{
                        id:rec.id,requester_id:rec.requesterId,requester_name:rec.requesterName,
                        target_id:rec.targetId,target_name:rec.targetName,dept:rec.dept,swap_date:rec.swapDate,
                        requester_shift:rec.requesterShift,target_shift:rec.targetShift,reason:rec.reason,status:'pending',created_at:rec.createdAt
                    },'insert');
                    if(this.sessionScope!==owner)return;
                    if(!ok){this.swapFailure=true;return this.showNote('Shift swap unconfirmed. Your details are ready to retry.','error')}
                    this.shiftSwaps=[found||rec,...this.shiftSwaps.filter(r=>r.id!==rec.id)];
                    writeLocal('shift_swaps',this.shiftSwaps);
                    this.swapForm={targetId:'',swapDate:'',reason:''};this.swapDraft=null;this.swapFailure=false;
                    if(!found&&this.webhookConfig?.enabled&&this.webhookConfig?.notifyLeaves)this.sendWebhookAlert('Shift Swap Request',rec.requesterName+' requested to swap shifts with '+rec.targetName+' on '+rec.swapDate+'. Reason: '+rec.reason);
                    this.showNote('Shift swap request confirmed','success');
                }finally{this.swapSending=false}
            },

            applyingBulk:false,ruleReadError:false,exemptPeriods:[],punchSaving:'',securitySaving:false,
            punchOptional(id,date=this.initialToday){
                return !!id && this.exemptPeriods.some(p=>p.id===id && p.start<=date&&(!p.end||date<p.end));
            },
            get noPunchToday(){
                const date=this.getActiveShiftDate(),id=this.userSession?.id;
                return !!id&&!this.punchLogs[date]?.[id]?.in&&this.punchOptional(id,date);
            },
            async toggleDailyPunch(id){
                const member=this.resolveMember(id),today=this.initialToday;
                if(this.ruleReadError)return this.showNote('Refresh your workspace before changing punch rules.','error');
                if(!member||!this.hasWriteAccess('members')||!this.feature('exempt',true)||this.punchSaving||this.isImpersonating)return;
                if(this.isManagerOrLead&&!this.isSuperUser&&member.dept!==this.activeAuthSession?.dept)return;
                const on=this.punchOptional(id,today);
                if(!window.confirm((on?'Require a daily punch for ':'Exempt from daily punch-in for ')+member.name+' from '+today+'? Existing punches will stay in place.'))return;
                this.punchSaving=id;
                try{
                    const next=on?this.exemptPeriods.map(p=>p.id===id&&!p.end?{...p,end:today}:p).filter(p=>p.start!==p.end):[...this.exemptPeriods,{id,start:today,end:''}];
                    if(!await this.upsertConfigCloud('punch_exempt_periods',next,true))return this.showNote('Could not save the punch rule. No change applied.','error');
                    this.exemptPeriods=next;
                    this.showNote(on?'Daily punch required':'Daily punch exemption saved');
                    await this.recordAuditLog('DAILY_PUNCH_RULE',member,'daily_punch',on?'exempt':'required',on?'required':'exempt',today);
                }finally{this.punchSaving=''}
            },
            // The original module keys still determine module grants and department boundaries.
            // Extra v6 entries are restrictions for the section and its individual features.
            permissionGroups:[
                ['attendance','My attendance',[['breaks','Break log',true],['leave','Leave requests'],['swaps','Shift swaps']]],
                ['personal','Production & company',[['entry','Production logs'],['policies','Company policies'],['company','Calendar and wishes'],['recognition','Team kudos']]],
                ['services','Employee services',[['myprofile','My profile'],['documents','Documents'],['expenses','Expenses'],['performance','Performance'],['training','Training'],['assets','Equipment'],['engage','HR helpdesk'],['payslips','Personal payslips',true]]],
                ['record','Team attendance',[['logedit','Attendance and time edits'],['bulk','Bulk changes'],['auditlog','Audit and verification'],['attExport','Attendance export',true]]],
                ['approvals','Approvals',[['leaveApproval','Leave decisions'],['expenseApproval','Expense decisions'],['swapApproval','Shift decisions']]],
                ['members','Employee directory',[['roster','Employee records'],['split','Split shifts'],['exempt','Daily punch exemptions'],['prodRule','Production requirements'],['identity','PIN and verification'],['checklists','Employee checklists'],['compensation','Compensation records']]],
                ['prodreview','Production review',[['reviewWork','Review production logs'],['prodExport','Production export',true]]],
                ['payroll','Payroll',[['runpay','Review and publish payslips'],['register','Payslip register'],['paylock','Month lock']]],
                ['summary','Reports',[['reportExports','Report exports',true]]],
                ['dashboard','Workforce analytics',[]],
                ['hrsuite','HR administration',[['recruiting','Recruitment']]],
                ['master','Settings',[['security','Person security'],['org','Departments'],['schedule','Shifts and holidays'],['celebrations','Celebration themes'],['comms','Communications and security'],['catalog','Production settings'],['audit','Audit history',true]]]
            ],
            permissionLevel(role,id,source=this.roleAccess){
                const grants=source[role]||[], group=this.permissionGroups.find(g=>g[0]===id||g[2].some(f=>f[0]===id));
                if(!group)return 0;
                const key=group[0],legacy=['record','members','master','dashboard','summary','hrsuite'].includes(key);
                const base=!Object.keys(source).length&&/manager|lead|admin|hr/i.test(role);
                const cap=k=>grants.includes('v6:'+k+':off')?0:grants.includes('v6:'+k+':read')?1:2;
                let level=legacy?(base||grants.includes(key+'_write')?2:grants.includes(key)?1:0):2;
                if(key==='prodreview'&&!base&&!grants.some(g=>['record','members','master','summary','dashboard','superuser','prodreview'].includes(g)||g.endsWith('_write')))level=0;
                if(key==='payroll'&&!base&&!grants.some(g=>['hrsuite_write','summary_write','master_write','superuser'].includes(g)))level=0;
                if(key==='approvals'&&!base&&!grants.some(g=>['hrsuite_write','record_write','members_write','superuser'].includes(g)))level=0;
                return Math.min(level,cap(key),cap(id),group[2].find(f=>f[0]===id)?.[2]?1:2);
            },
            feature(id,write=false){
                if(this.isImpersonating&&write)return false;
                if(this.isAdminAuthenticated)return true;
                const actor=this.activeAuthSession;
                if(!actor)return false;
                return this.permissionLevel(actor.role,id)>=(write?2:1);
            },
            pageAllowed(key){
                const item=({time:'attendance',annual:'attendance',requests:'leave',production:'entry',payrun:'runpay',kudos:'recognition',hire:'roster',prodreview:'reviewWork'})[key]||key;
                if(key==='master'&&!this.permissionGroups.find(g=>g[0]==='master')[2].some(f=>this.feature(f[0])))return false;
                if(['day','inbox'].includes(key))return true;
                return this.feature(item,['kudos','hire','entry','leave'].includes(key));
            },
            accessSnapshot(){
                if(Object.keys(this.roleAccess).length)return Object.fromEntries(Object.entries(this.roleAccess).map(([r,list])=>[r,[...list]]));
                const defaults=['record','members','master','dashboard','summary','hrsuite'].flatMap(k=>[k,k+'_write']);
                return Object.fromEntries([...new Set([...this.roles,...this.members.map(m=>m.role),this.activeAuthSession?.role].filter(Boolean))].map(r=>[r,/manager|lead|admin|hr/i.test(r)?[...defaults]:[]]));
            },
            async commitPermissions(role,values){
                if(this.ruleReadError){this.showNote('Refresh your workspace before changing access.','error');return false}
                if(!this.hasWriteAccess('master')||!this.feature('security',true)||this.securitySaving||!this.rankedRoles.includes(role))return false;
                if(!this.isAdminAuthenticated&&role===this.activeAuthSession?.role){this.showNote('Use the master account to change your own settings permissions.','error');return false}
                const next={...this.accessSnapshot(),[role]:[...new Set(values)]};
                this.securitySaving=true;
                try{
                    const ok=await this.upsertConfigCloud('role_access',next,true);
                    if(!ok){this.showNote('Unable to save permissions. Your edits are still open.','error');return false}
                    this.roleAccess=next;
                    this.showNote('Permissions saved for '+role);
                    await this.recordAuditLog('ROLE_ACCESS_UPDATED',{id:role,name:role},'role_access','','Permissions updated',this.initialToday);
                    return true;
                }finally{this.securitySaving=false}
            },
            applyRuleRow(row){
                if(row?.key==='punch_exempt_periods'&&Array.isArray(row.value))this.exemptPeriods=row.value;
                if(row?.key==='role_access'&&row.value&&typeof row.value==='object'&&!Array.isArray(row.value))this.roleAccess=row.value;
            },
            async refreshAccessRules(batch=rcReadBatch(this)){
                const owner=this.sessionScope;
                try{
                    const {data,error}=await batch.read('rules',()=>this.supabase.from('system_config').select('key,value').in('key',['role_access','punch_exempt_periods']));
                    if(error||!Array.isArray(data))throw new Error('Access rules unavailable');
                    if(owner!==this.sessionScope)return;
                    for(const row of data)if(!this.securitySaving&&!this.punchSaving)this.applyRuleRow(row);
                    this.ruleReadError=false;
                }catch{if(batch.active())this.ruleReadError=true}
            },

            get pendingShiftSwaps() {
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('record') && !this.hasWriteAccess('members')) return [];
                return this.shiftSwaps.filter(s => s.status === 'pending' && this.canReviewMemberRequest(this.resolveMember(s.requesterId)));
            },

            get pendingIncomingShiftSwaps() {
                if (!this.userSession) return [];
                return (this.shiftSwaps || []).filter(s => s.status === 'pending' && s.targetId === this.userSession.id);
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
                    <div style="width: 100%; max-width: 720px; margin: 0 auto; border: 1.5px solid #cbd5e1; border-radius: 14px; overflow: hidden; background: #ffffff; color: #0f172a; font-family: 'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;">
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
            async syncHRSuiteV2(batch=rcReadBatch(this)) {
                const owner=this.sessionScope,run=++this.hrEpoch;
                const isPrivileged = this.hasHRHubAdminAccess() || this.hasWriteAccess('members') || this.hasWriteAccess('summary');
                const myId = this.userSession?.id || '';

                const pull = async (table, orderCol = null, scopeMode = null) => {
                    if (!isPrivileged) {
                        if (scopeMode === 'skip') return [];
                        if (scopeMode && !myId) return [];
                    }
                    const {data}=await batch.read(table,()=>{
                        let q = this.supabase.from(table).select('*');
                        if (!isPrivileged && scopeMode && myId) {
                            if (scopeMode === 'swap') {
                                q = q.or(`requester_id.eq.${myId},target_id.eq.${myId}`);
                            } else {
                                q = q.eq(scopeMode, myId);
                            }
                        }
                        if (orderCol) q = q.order(orderCol, { ascending: false }).limit(200);
                        return q;
                    });
                    return data;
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

                if(this.sessionScope!==owner||this.hrEpoch!==run)return;
                this.profileRead=profs===null?'failed':profs.some(p=>p.member_id===myId)?'ready':'missing';
                this.payReadError=[profs,ctcScheds,slips,exps].some(x=>x===null);
                this.hrReadError=this.payReadError||[hist,goals,revs,assets,jobs,cands,trns,survs,resps,tix,swaps].some(x=>x===null);
                if(myId&&this.profileRead==='missing'&&!cfgMap.hrv2_member_profiles?.[myId]){
                    const next={...this.memberProfiles};delete next[myId];this.memberProfiles=next;writeLocal('member_profiles',next);
                }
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

                if(!this.editingOwn)this.loadProfileForm(this.userSession?.id);
                if(this.view!=='hrsuite'||this.hrTab!=='payslips')this.initPayslipFeeder(this.userSession?.id);
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('members') && this.hrTab === 'profile') this.hrTab = 'myprofile';
            }
        };

        Object.defineProperties(app, Object.getOwnPropertyDescriptors(suite));

        // Join a refresh only when it belongs to this account.
        app.syncUserData = async function (silent = false) {
            const owner=this.sessionScope;
            if(this._syncInFlight){
                if(this._syncOwner===owner)return this._syncInFlight;
                await this._syncInFlight;
                if(this.sessionScope!==owner)return;
                return this.syncUserData(silent);
            }
            const epoch=++this._syncEpoch, batch=rcReadBatch(this);
            const account=this.isAdminAuthenticated?'admin':'user-'+(this.activeAuthSession?.id||'');
            if(this._readAccount && this._readAccount!==account){
                // A new login on a shared device cannot reuse the previous user's data.
                this.lastSync=0;this.lastSyncAttempt=0;this.syncIssues=[];
                this.attendanceData={};this.punchLogs={};this.ytdStats={};
                this.leaveRequests=[];this.employeeDocuments=[];this.employeeChecklists={};
                this.policyAcknowledgements=[];this.auditLogs=[];this.kudosFeed=[];
                this.compOffRequests=[];this.productionLogs=[];this.memberProfiles={};
                for(const property of ['ctcSchedules','jobHistory','performanceGoals','performanceReviews',
                    'expenseClaims','companyAssets','jobOpenings','candidates','trainingAssignments',
                    'pulseSurveys','pulseResponses','hrTickets','payslips','shiftSwaps'])this[property]=[];
            }
            this._readAccount=account;
            this._syncOwner=owner;
            this.fullSync=true;
            this._syncInFlight=(async()=>{
                try{
                    await prev.syncUserData.call(this,silent,batch);
                    if(!batch.active()||this._syncEpoch!==epoch)return;
                    await this.syncHRSuiteV2(batch);
                }catch(e){
                    batch.flag('workspace',e);
                    this.coreReadOK=false;
                }finally{
                    if(this._syncEpoch===epoch){
                        this._syncInFlight=null;this.fullSync=false;
                        if(batch.active()){
                            this.syncIssues=batch.problems();
                            this.refreshFailed=!this.coreReadOK||this.hrReadError||this.extendedFailed||this.syncIssues.length>0;
                            this.lastSyncAttempt=Date.now();
                            if(!this.refreshFailed)this.lastSync=this.lastSyncAttempt;
                            if(!silent)this.reportRefresh();
                        }
                    }
                }
            })();
            return this._syncInFlight;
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
                extra += (this.pendingIncomingShiftSwaps || []).length;
                return baseCount + extra;
            }
        });

        return app;
    };
})();

