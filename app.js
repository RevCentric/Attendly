/* RevCentric Workday | 1 of 4 | app.js */
// A fresh batch belongs to one signed-in user. Only SELECT queries use this helper.
// No raw server messages, request URLs or personal data are kept in the status panel.
function rcReadBatch(model) {
    const owner=model.sessionScope;
    let stamp=rcReadKey(model);
    const active=()=>model.sessionScope===owner&&stamp===rcReadKey(model);
    const bindRules=()=>{stamp=rcReadKey(model)};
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
    return {active,bindRules,read,flag,problems:()=>Array.from(issues.values()).sort((a,b)=>a.section.localeCompare(b.section))};
}

// Workday reads use the same permission matrix as navigation. The database
// must separately enforce grants and RLS. An empty scope always skips the read.
const rcApprovals = {
    leave_requests:{feature:'leaveApproval',column:'emp_id',property:'leaveRequests'},
    expense_claims:{feature:'expenseApproval',column:'member_id',property:'expenseClaims'},
    shift_swaps:{feature:'swapApproval',column:'requester_id',property:'shiftSwaps'}
};
const rcClean = value=>String(value??'').trim().toLowerCase();
function rcRoleKey(m,role){
    if(!role)return '';
    if(Array.isArray(m.roleAccess?.[role]))return role;
    const matches=Object.keys(m.roleAccess||{}).filter(k=>rcClean(k)===rcClean(role));
    return matches.length===1?matches[0]:'';
}
function rcScope(model){
    const a=model.activeAuthSession, self=model.userSession, preview=model.isImpersonating;
    const admin=model.isAdminAuthenticated&&!preview, role=a?.role;
    const keyRole=rcRoleKey(model,role);
    const known=admin||!!(keyRole&&!model.ruleReadError);
    const can=key=>known && model.feature(key) && (admin||model.permissionLevel(keyRole,key)>0)
        && (!preview||!!rcRoleKey(model,self?.role)&&model.permissionLevel(rcRoleKey(model,self.role),key)>0);
    const all=known&&!preview&&model.isSuperUser;
    const mine=self?.id!=null?[self.id]:[];
    const people=!known?[]:preview?(self?[self]:[]):all?model.members:model.members.filter(m=>
        m.id===a?.id||!!rcClean(a?.dept)&&rcClean(m.dept)===rcClean(a.dept));
    const ids=people.map(m=>m.id);
    const team=all?null:ids;
    const hr=known&&!preview&&model.hasHRHubAdminAccess()&&(admin||can('hrsuite'));
    const roster=!preview&&can('roster'), payroll=can('runpay')&&model.payrollAllowed;
    const time=!preview&&(can('record')||can('summary')||can('dashboard')||payroll);
    const reviews=table=>{
        if(preview||!can(rcApprovals[table].feature))return [];
        return people.filter(m=>table==='leave_requests'?model.canReviewLeave({empId:m.id}):
            m.id!==a?.id&&model.canReviewMemberRequest(m));
    };
    return {can,admin,known,all,mine,team,people,hr,roster,payroll,reviews,time,
        timeIds:time?team:mine, forFeature:(key,broad=false)=>can(key)?(broad&&!preview?team:mine):[]};
}
function rcLeaveRefs(people){
    const refs=new Set();
    for(const m of people)for(const ref of [m?.id,m?.empId]){
        const str=String(ref??'').trim();
        if(str)for(const v of [str,str.toUpperCase(),str.toLowerCase(),str.replace(/^0+(?=\d+$)/,'')])refs.add(v);
    }
    return [...refs];
}
function rcReadKey(m){
    const a=m.activeAuthSession;
    return JSON.stringify([m.sessionScope,a?.role,a?.dept,m.ruleReadError,m.roleAccess?.[rcRoleKey(m,a?.role)],
        m.isImpersonating?m.roleAccess?.[m.userSession?.role]:null]);
}
function rcFilter(q,column,ids){
    if(ids===null)return q;
    if(!ids?.length)return Promise.resolve({data:[],error:null});
    return ids.length===1?q.eq(column,ids[0]):q.in(column,ids);
}
// Split large ID lists to keep PostgREST URLs bounded. Never retry without a filter.
async function rcScopedRead(m,batch,table,ids,opts={}){
    if(ids!==null&&!ids?.length)return [];
    const {column='member_id',fields='*',order,status,limit=200,since,dateColumn}=opts;
    const normStatus=status?rcClean(status):'';
    const lists=ids===null?[null]:[];
    if(ids)for(let i=0;i<ids.length;i+=80)lists.push(ids.slice(i,i+80));
    const rows=[];
    for(const list of lists){
        const {data,error}=await batch.read(table,async()=>{
            const build=projection=>{
                let q=m.supabase.from(table).select(projection);
                if(normStatus)q=q.eq('status',normStatus);
                if(since&&dateColumn)q=q.gte(dateColumn,since);
                if(order)q=q.order(order,{ascending:false});
                if(limit)q=q.limit(limit);
                return rcFilter(q,column,list);
            };
            const result=await build(fields);
            if(opts.legacyFields&&batch.active()&&['42703','PGRST204'].includes(result?.error?.code))return build(opts.legacyFields);
            return result;
        });
        if(error||!batch.active())return null;
        const allowed=list&&new Set(list.map(String));
        for(const row of data)if((!allowed||allowed.has(String(row[column])))&&(!normStatus||rcClean(row.status)===normStatus))rows.push(row);
    }
    return rows;
}
function rcMergeRows(groups,key='id'){
    if(groups.some(rows=>rows===null))return null;
    const merged=new Map();
    for(const rows of groups)for(const row of rows)merged.set(row[key],{...merged.get(row[key]),...row});
    return [...merged.values()];
}
function rcReviewIds(s,table){
    const people=s.reviews(table);
    return table==='leave_requests'?rcLeaveRefs(people):people.map(m=>m.id);
}
function rcApprovalRow(m,table,r){
    if(table==='leave_requests')return m.parseLeaveRows([r])[0];
    if(table==='expense_claims')return {
        id:r.id,memberId:r.member_id,empId:r.emp_id,memberName:r.member_name,dept:r.dept,
        expenseDate:r.expense_date,category:r.category,amount:Number(r.amount||0),currency:r.currency||'INR',
        receiptUrl:r.receipt_url||'',description:r.description||'',status:rcClean(r.status),
        reviewedByName:r.reviewed_by_name||'',reviewedAt:r.reviewed_at,createdAt:r.created_at
    };
    return {id:r.id,requesterId:r.requester_id,requesterName:r.requester_name,targetId:r.target_id,
        targetName:r.target_name,dept:r.dept,swapDate:r.swap_date,requesterShift:r.requester_shift,
        targetShift:r.target_shift,reason:r.reason||'',status:rcClean(r.status),createdAt:r.created_at,
        reviewedByName:r.reviewed_by_name||'',reviewedAt:r.reviewed_at};
}
function rcEligible(m,table,row){
    if(!row||m.isImpersonating||!m.feature(rcApprovals[table].feature)||m.ruleReadError)return false;
    if(table==='leave_requests')return m.canReviewLeave(row);
    const person=m.resolveMember(table==='expense_claims'?row.memberId:row.requesterId);
    const a=m.activeAuthSession;
    return !!person&&person.id!==a?.id&&(m.isSuperUser||!!rcClean(a?.dept)&&rcClean(person.dept)===rcClean(a.dept))&&m.canReviewMemberRequest(person);
}
function rcLiveApprovals(model){
    let channels=[], identity='',generation=0,check=null;
    const pending=new Map(),down=new Set();
    const issue=m=>{m.liveInboxIssue=down.size?'Live approvals unavailable for '+[...down].join(', ')+'. Open the inbox or retry to check for requests.':''};
    function drain(m){
        if(m.fullSync||m.leaveLoading||m.reviewingLeave.length||m.hrReading)return;
        for(const [key,{table,event,stamp}] of pending){
            pending.delete(key);
            if(stamp!==rcReadKey(m)||!rcScope(m).can(rcApprovals[table].feature)||m.isImpersonating)continue;
            const prop=rcApprovals[table].property;
            const id=event.eventType==='DELETE'?event.old?.id:event.new?.id;
            if(id==null)continue;
            const previous=m[prop].find(r=>r.id===id);
            const row=event.eventType==='DELETE'?null:rcApprovalRow(m,table,event.new);
            const eligible=rcEligible(m,table,row);
            if(!eligible&&(!previous||row&&!rcEligible(m,table,previous)))continue;
            const rest=m[prop].filter(r=>r.id!==id);
            m[prop]=eligible&&(previous||row.status==='pending')?[row,...rest]:rest;
        }
    }
    model.drainApprovals=function(){drain(this)};
    model.stopApprovals=function(){
        identity='';generation++;pending.clear();down.clear();check=null;
        this.liveInboxIssue='';this.leaveLoading=false;this.leaveReadIssue='';
        for(const ch of channels)this.supabase?.removeChannel?.(ch);
        channels=[];
    };
    model.connectApprovals=function(){
        const m=this,s=rcScope(m);
        const next=rcReadKey(m)+JSON.stringify(Object.keys(rcApprovals).map(t=>rcReviewIds(s,t)));
        if(next===identity)return;
        m.stopApprovals();
        if(!s.known||m.isImpersonating||!m.supabase?.channel)return;
        identity=next;
        const epoch=generation,stamp=rcReadKey(m);
        const current=()=>epoch===generation&&stamp===rcReadKey(m);
        for(const [table,{feature,column}] of Object.entries(rcApprovals)){
            if(!s.can(feature))continue;
            const ids=rcReviewIds(s,table).map(String);
            if(!ids.length&&!s.all)continue;
            const valid=ids.filter(id=>/^[a-zA-Z0-9_.@-]+$/.test(id));
            const label=({leave_requests:'leave',expense_claims:'expenses',shift_swaps:'shifts'})[table];
            if(!s.all&&valid.length!==ids.length){down.add(label);issue(m);continue}
            // One channel per feature. A missing optional publication cannot break leave.
            const ch=m.supabase.channel('workday-'+table+'-'+epoch);
            const receive=event=>{
                if(!current())return;
                const id=event.new?.id??event.old?.id;
                if(id==null)return;
                pending.set(table+'|'+id,{table,event,stamp});
                drain(m);
            };
            const config={event:'*',schema:'public',table};
            if(s.all)ch.on('postgres_changes',config,receive);
            else for(let i=0;i<valid.length;i+=80)ch.on('postgres_changes',{...config,filter:column+'=in.('+valid.slice(i,i+80).join(',')+')'},receive);
            channels.push(ch);
            let joined=false;
            ch.subscribe(status=>{
                if(!current())return;
                if(status==='SUBSCRIBED'){
                    const reconnect=joined||down.has(label);
                    joined=true;down.delete(label);issue(m);
                    // Only reconcile on reconnect after a drop; initial login already fetched via syncUserData.
                    if(reconnect)m.refreshApprovalInbox();
                }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){
                    down.add(label);issue(m);
                }
            });
        }
    };
    model.refreshApprovalInbox=function(){
        const m=this;
        if(check)return check;
        if(m.isImpersonating||!m.supabase||m.reviewingLeave.length||!rcScope(m).known)return;
        const stamp=rcReadKey(m),epoch=generation;
        const current=()=>stamp===rcReadKey(m)&&epoch===generation;
        const task=async()=>{
            if(m._syncInFlight)await m._syncInFlight;
            if(!current()||m.reviewingLeave.length)return;
            const s=rcScope(m),batch=rcReadBatch(m),version=m.leaveEpoch;
            m.leaveLoading=true;
            const errors=[];
            await Promise.all(Object.entries(rcApprovals).map(async([table,{column,feature,property}])=>{
                if(!s.can(feature))return;
                const ids=rcReviewIds(s,table);
                const rows=await rcScopedRead(m,batch,table,ids,{column,status:'pending'});
                if(!current()||version!==m.leaveEpoch||m.reviewingLeave.length)return;
                if(rows===null){errors.push(table);return}
                const eligible=rows.map(r=>rcApprovalRow(m,table,r)).filter(r=>rcEligible(m,table,r));
                const keys=new Set(eligible.map(r=>r.id));
                const keep=m[property].filter(r=>!keys.has(r.id)&&(r.status!=='pending'||!rcEligible(m,table,r)));
                m[property]=[...eligible,...keep];
            }));
            if(current())m.leaveReadIssue=errors.length?'Could not refresh all pending requests. Check your access and retry.':'';
        };
        check=task().catch(()=>{if(current())m.leaveReadIssue='Could not refresh requests. Retry when online.'})
            .finally(()=>{if(epoch===generation){m.leaveLoading=false;check=null;drain(m)}});
        return check;
    };
    model.refreshLeaveInbox=model.refreshApprovalInbox;
    model.liveInboxIssue='';
}

// A payroll grant is independent of the personal services section. Pull team
// pay inputs only when payroll is opened, and only fields needed for payroll.
async function rcHRData(m,batch,sections=null){
    const want=key=>!sections||sections.includes(key);
    const s=rcScope(m), {can,team,mine,hr,roster}=s;
    const pay=s.payroll&&m.payInputs;
    const register=can('register')&&!m.isImpersonating&&(m.hasHRWriteAccess('summary')||m.hasWriteAccess('master'));
    const slips=register?team:s.forFeature('payslips');
    const comp=can('compensation')&&!m.isImpersonating;
    const staff=hr||roster&&m.hasWriteAccess('members');
    const read=(table,ids,order,opts={})=>rcScopedRead(m,batch,table,ids,{order,...opts});
    const scoped=(table,key,order,wide,opts)=>read(table,s.forFeature(key,wide),order,opts);
    const combine=async(parts,key)=>rcMergeRows(await Promise.all(parts),key);
    const skip=()=>Promise.resolve(undefined);
    const info='member_id,email,phone,address,employment_type,probation_end,emergency_name,emergency_relation,emergency_phone,bank_name,bank_account_last4,tax_id';
    const history='id,member_id,member_name,change_type,effective_date,role,dept,notes,created_by';
    const amounts='member_id,base_salary,currency';
    const profileParts=[];
    if(want('profiles')){
        if(roster&&comp)profileParts.push(read('member_profiles',team));
        else {
            profileParts.push(read('member_profiles',roster?team:s.forFeature('myprofile'),null,{
                fields:info+',bank_ifsc,uan_number',legacyFields:info
            }));
            if(comp||pay)profileParts.push(read('member_profiles',team,null,{
                fields:amounts+',basic_pay,hra_pay,special_allowance,other_allowance,employer_contribution,pf_deduction,esi_deduction,pt_deduction,tds_deduction,other_deduction,pf_enabled,esi_enabled,pt_enabled',
                legacyFields:amounts
            }));
        }
    }
    const expenses=[];
    if(want('expenses')){
        expenses.push(scoped('expense_claims','expenses','created_at',hr));
        if(can('expenseApproval')&&!(hr&&can('expenses')))expenses.push(read('expense_claims',rcReviewIds(s,'expense_claims'),'created_at',{status:'pending'}));
        if(pay&&!(hr&&can('expenses')))expenses.push(read('expense_claims',team,'created_at',{
            fields:'id,member_id,expense_date,amount,status',status:'approved'
        }));
    }
    const swaps=[];
    if(want('swaps')){
        swaps.push(scoped('shift_swaps','swaps','created_at',hr,{column:'requester_id'}));
        if(can('swaps')&&mine.length&&!hr)swaps.push(read('shift_swaps',mine,'created_at',{column:'target_id'}));
        if(can('swapApproval')&&!(hr&&can('swaps')))swaps.push(read('shift_swaps',rcReviewIds(s,'shift_swaps'),'created_at',{column:'requester_id',status:'pending'}));
    }
    const hiring=hr&&can('recruiting')?(s.all?null:rcClean(m.activeAuthSession?.dept)?[m.activeAuthSession.dept]:[]):[];
    const shared=async()=>{
        if(!want('shared')||m.companyAddress||(slips!==null&&!slips.length&&!pay&&!can('comms')))return {};
        try{
            const {data,error}=await m.supabase.from('system_config').select('key,value').eq('key','company_address');
            const address=data?.find(row=>row.key==='company_address')?.value;
            if(batch.active()&&!error&&typeof address==='string'){
                if(m.companyAddressDraft===m.companyAddress)m.companyAddressDraft=address;
                m.companyAddress=address;
            }
        }catch{}
        return {};
    };
    return Promise.all([
        shared(),
        want('profiles')?combine(profileParts,'member_id'):skip(),
        want('comp')?read('ctc_schedules',comp||pay?team:[],'effective_from'):skip(),
        want('profiles')?read('job_history',roster?team:s.forFeature('myprofile'),'effective_date',{fields:comp?'*':history}):skip(),
        want('performance')?scoped('performance_goals','performance','updated_at',hr):skip(),
        want('performance')?scoped('performance_reviews','performance','updated_at',hr):skip(),
        want('expenses')?combine(expenses):skip(),
        want('assets')?scoped('company_assets','assets','updated_at',staff,{column:'assigned_member_id'}):skip(),
        want('recruiting')?read('job_openings',hiring,'created_at',{column:'dept'}):skip(),
        want('recruiting')?read('candidates',hiring,'created_at',{column:'dept'}):skip(),
        want('training')?scoped('training_assignments','training','created_at',staff):skip(),
        want('engage')?read('pulse_surveys',can('engage')?null:[],'created_at'):skip(),
        want('engage')?scoped('pulse_responses','engage','created_at',hr,{fields:'id,survey_id,member_id,score,is_anonymous,created_at'}):skip(),
        want('engage')?scoped('hr_tickets','engage','created_at',hr):skip(),
        want('payslips')?read('payslips',slips,'generated_at'):skip(),
        want('swaps')?combine(swaps):skip()
    ]);
}
function rcClearPrivate(m){
    m.hrEpoch++;m.leaveEpoch++;m.stopApprovals();m.payInputs=false;
    m._hrLoadedSections=new Set();m.serverRangeSummary=null;
    m.memberProfiles={};m.employeeChecklists={};m.profileRead='failed';m.hrReading=false;
    m.isAddingMember=false;m.showDocModal=false;
    if(!m.userSession&&!m.isAdminAuthenticated){m.attendanceData={};m.punchLogs={};m.ytdStats={}}
    for(const k of [...Object.values(m._hrTableStateMap),'employeeDocuments','compOffRequests','policyAcknowledgements',
        'kudosFeed','productionLogs','leaveRequests','auditLogs','userExceptionHistory'])if(k!=='memberProfiles')m[k]=[];
    m.activePayslipModal=null;m.payReview=null;m.editingOwn=false;m.editingCtcScheduleId='';m.editingProdId=null;
    m.selectedProfileMemberId='';m.profileForm={};m.payReadError=true;m.payHistoryReadError=true;
    m.initPayslipFeeder(m.userSession?.id);
}

async function rcLeaveRead(m,batch,s){
    // Attendance needs approved dates for punch/absence logic, even when
    // personal leave or approval screens are disabled. Omit reasons and balances.
    const own=m.userSession?[m.userSession]:[];
    const reviewers=s.reviews('leave_requests');
    const full=[...reviewers,...(s.can('leave')?own:[])];
    const covered=new Set(full.map(x=>x.id));
    const dates=(s.time?s.people:own).filter(x=>!covered.has(x.id));
    const since=m.scopeStartStr;
    const fullFields='id,emp_id,type,start_date,end_date,start_time,end_time,reason,status,ytd_leave_avail,ytd_perm_avail,requested_at,approved_at,reviewed_at,reviewed_by_name,reviewed_by_role,reviewed_by_emp_id';
    const legacyFullFields='id,emp_id,type,start_date,end_date,start_time,end_time,reason,status,requested_at,approved_at,reviewed_at,reviewed_by_name,reviewed_by_role,reviewed_by_emp_id';
    const fullRefs=rcLeaveRefs(full);
    const data=rcMergeRows(await Promise.all([
        rcScopedRead(m,batch,'leave_requests',fullRefs,{
            column:'emp_id',fields:fullFields,legacyFields:legacyFullFields,
            status:'pending',order:'start_date',limit:200
        }),
        rcScopedRead(m,batch,'leave_requests',fullRefs,{
            column:'emp_id',fields:fullFields,legacyFields:legacyFullFields,
            dateColumn:'end_date',since,order:'start_date',limit:300
        }),
        rcScopedRead(m,batch,'leave_requests',rcLeaveRefs(dates),{
            column:'emp_id',fields:'id,emp_id,type,start_date,end_date,start_time,end_time,status',
            status:'approved',dateColumn:'end_date',since,limit:500
        })
    ]));
    return {data,error:data===null};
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
            ensureXLSX,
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
        serverRangeSummary: null,
        teamTimeChannel: null,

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
                    this.members=[];this.roleAccess={};
                    this.userSession = null;
                    this.originalAdminSession = null;
                    this.isImpersonating = false;
                    this.localSessionToken = null;
                    clearAuthStorageOnly();
                }
            });

            localStorage.removeItem('rc_admin_pin');

            const sessionRes=await this.supabase.auth.getSession();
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
                this.syncTeamTimeChannel(v);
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

            // Expired captcha sweep is handled server-side by pg_cron (rc_expire_captchas).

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

                const master=session.user.email==='master@revcentric.local';
                await this.syncInitialConfig(session.user.id,master);
                if (master) {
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

            // Personal channel: single-session enforcement + forced captcha alerts for this user only.
            if (actor?.id != null) {
                this.userSyncChannel = this.supabase.channel('workday-self-' + actor.id)
                    .on('postgres_changes', {
                        event: 'UPDATE', schema: 'public', table: 'members',
                        filter: 'id=eq.' + actor.id
                    }, p => this.handleRealtimePayload(p))
                    .on('postgres_changes', {
                        event: 'INSERT', schema: 'public', table: 'captcha_logs',
                        filter: 'member_id=eq.' + actor.id
                    }, p => this.handleRealtimePayload(p))
                    .subscribe();
            }

            // Tear down or attach team-wide time streams based on active view.
            if (this.teamTimeChannel) {
                this.supabase.removeChannel(this.teamTimeChannel);
                this.teamTimeChannel = null;
            }
            this.syncTeamTimeChannel(this.view);

            if (this.systemBroadcastChannel) {
                this.supabase.removeChannel(this.systemBroadcastChannel);
            }

            this.systemBroadcastChannel = this.supabase.channel('public-events')
                .on('postgres_changes',{event:'*',schema:'public',table:'system_config',filter:'key=in.(role_access,punch_exempt_periods,celebration_schedule_v1)'},change=>{
                    const row=change.new;
                    if(row?.key==='celebration_schedule_v1'){this.onThemeChange?.(row.value);return}
                    const before=rcReadKey(this);
                    this.applyRuleRow(row);
                    if(before!==rcReadKey(this)){
                        rcClearPrivate(this);
                        this.syncAfterGrantChange();
                    }
                })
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

        syncTeamTimeChannel(activeView = this.view) {
            const needsTeamStream = (activeView === 'record' || activeView === 'dashboard')
                && rcScope(this).time
                && !this.isImpersonating
                && Boolean(this.supabase?.channel);

            if (!needsTeamStream) {
                if (this.teamTimeChannel) {
                    this.supabase.removeChannel(this.teamTimeChannel);
                    this.teamTimeChannel = null;
                }
                return;
            }
            if (this.teamTimeChannel) return;

            const scope = rcScope(this);
            const actor = this.activeAuthSession;
            const stream = this.supabase.channel('workday-team-time-' + (actor?.id || 'admin'));
            const ids = scope.timeIds?.map(String).filter(id => /^[a-zA-Z0-9_.@-]+$/.test(id));
            for (const table of ['attendance', 'punch_logs', 'break_logs', 'captcha_logs']) {
                const spec = { event: '*', schema: 'public', table };
                const receive = p => {
                    const member = p.new?.member_id ?? p.old?.member_id;
                    const allowed = rcScope(this).timeIds;
                    if (!allowed || allowed.some(k => String(k) === String(member))) this.handleRealtimePayload(p);
                };
                if (scope.timeIds === null) {
                    stream.on('postgres_changes', spec, receive);
                } else if (ids?.length) {
                    for (let i = 0; i < ids.length; i += 80) {
                        const list = ids.slice(i, i + 80);
                        stream.on('postgres_changes', {
                            ...spec,
                            filter: 'member_id=' + (list.length === 1 ? 'eq.' + list[0] : 'in.(' + list.join(',') + ')')
                        }, receive);
                    }
                }
            }
            this.teamTimeChannel = stream.subscribe();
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
            const { table, eventType, new: newRecord } = payload;
            if (table!=='members'&&(this.isEditingLog||this.isAddingMember))return;

            if (table === 'members' && eventType === 'UPDATE') {
                const actor = this.activeAuthSession;
                if (actor && newRecord.id === actor.id && !this.isImpersonating) {
                    if (newRecord.current_session !== this.localSessionToken ||
                        ('role' in newRecord&&newRecord.role!==actor.role)||('dept' in newRecord&&newRecord.dept!==actor.dept)) {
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
            const owner=this.sessionScope;
            try {
                const { error } = await this.supabase.from('system_config').upsert({ key, value }, { onConflict: 'key' });
                if (error) throw error;
                const actions={
                    'departments':'DEPARTMENTS_UPDATED','roles':'ROLES_UPDATED','role_hierarchy':'ROLE_RANK_UPDATED',
                    'shifts':'SHIFTS_UPDATED','week_off_days':'WEEK_OFF_UPDATED','leave_expiry_mode':'LEAVE_RULE_UPDATED',
                    'perm_expiry_mode':'PERMISSION_RULE_UPDATED','clients':'CLIENTS_UPDATED','workstreams':'WORKSTREAMS_UPDATED',
                    'target_quotas':'QUOTAS_UPDATED','prod_exempt_emps':'PRODUCTION_EXEMPTIONS_UPDATED',
                    'split_shift_emps':'SPLIT_SHIFT_UPDATED','active_broadcast':'BROADCAST_SENT','trusted_office_ips':'OFFICE_NETWORK_UPDATED',
                    'webhook_config':'WEBHOOK_SETTINGS_UPDATED','policies_note':'POLICY_UPDATED','company_address':'COMPANY_ADDRESS_UPDATED'
                };
                const action=actions[key]||(!isRetry&&key==='role_access'?'ROLE_ACCESS_UPDATED':'');
                if(owner===this.sessionScope&&action&&(this.isAdminAuthenticated||this.activeAuthSession)){
                    await this.recordAuditLog(action,{id:'SYSTEM',name:key.replaceAll('_',' ')},key,'','Updated');
                }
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
                    const { error } = await this.supabase
                        .from('attendance')
                        .upsert({ date, member_id: mId, status }, { onConflict: 'date,member_id' });
                    if (error) throw error;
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
            if (!recordsArray || recordsArray.length === 0) return true;
            try {
                const CHUNK = 500;
                for (let i = 0; i < recordsArray.length; i += CHUNK) {
                    const { error } = await this.supabase
                        .from('attendance')
                        .upsert(recordsArray.slice(i, i + CHUNK), { onConflict: 'date,member_id' });
                    if (error) throw error;
                }
                return true;
            } catch (e) {
                logDebug("Bulk Attendance save error", e);
                this.syncError = true;
                this.showNote("Some bulk attendance records failed to sync", "error");
                return false;
            }
        },

        async upsertPunchCloud(date, mId, isRetry = false) {
            try {
                const log = this.punchLogs[date]?.[mId];
                if (!log) return true;
                // Breaks are stored in break_logs; omit redundant JSONB write on punch_logs.
                const { error } = await this.supabase
                    .from('punch_logs')
                    .upsert(
                        { date, member_id: mId, in_time: log.in || null, out_time: log.out || null },
                        { onConflict: 'date,member_id' }
                    );
                if (error) throw error;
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

        async syncInitialConfig(authId,master=false,setupId=null) {
            this.isSyncing = true;
            try {
                const [{ data: cData, error: cErr }, { data: own, error: mErr }] = await Promise.all([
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
                    master?{data:[]}:this.supabase.from('members')
                        .select('id,emp_id,first_name,last_name,dept,role,shift,doj,doe,dob,allowed_pl,allowed_sl,allowed_perm,captcha_enabled,auth_id,current_session')
                        .eq(setupId!=null?'id':'auth_id',setupId??authId).limit(2)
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

                if(!master&&(!Array.isArray(own)||own.length!==1))throw new Error('Account mapping unavailable');
                const current=own?.[0],role=current?.role;
                const assigned=Array.isArray(this.roleAccess?.[role]);
                const allowed=k=>master||assigned&&this.permissionLevel(role,k)>0;
                const all=master||assigned&&this.roleAccess[role].includes('superuser');
                const directory=allowed('roster');
                const time=allowed('record')||allowed('dashboard')||allowed('summary')||allowed('runpay');
                const basic='id,emp_id,first_name,last_name,dept,role,shift,doj,doe';
                const fields=basic+(allowed('company')?',dob':'');
                const detail=directory?'dob,allowed_pl,allowed_sl,allowed_perm,captcha_enabled,auth_id':'allowed_pl,allowed_sl,allowed_perm,captcha_enabled';
                const extended=directory||time;
                const result=await this.supabase.from('members').select(extended&&all?basic+','+detail+(directory||!allowed('company')?'':',dob'):fields);
                if(result.error||!Array.isArray(result.data))throw result.error||new Error('Directory unavailable');
                const mData=result.data;
                const extra=new Map();
                if(extended&&!all&&current?.dept){
                    const dept=await this.supabase.from('members').select('id,'+detail).eq('dept',current.dept);
                    if(dept.error||!Array.isArray(dept.data))throw dept.error||new Error('Department unavailable');
                    for(const row of dept.data)extra.set(row.id,row);
                }
                if(current)extra.set(current.id,current);
                if (mData) {
                    for(const m of mData)if(extra.has(m.id))Object.assign(m,extra.get(m.id));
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
                this.directoryLoaded=true;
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
            const before=rcReadKey(this);
            await this.refreshAccessRules(batch);
            if(before!==rcReadKey(this)&&!this.ruleReadError&&this._syncOwner===this.sessionScope){
                rcClearPrivate(this);
                if(this.supabase?.channel)this.setupUserRealtime();
            }
            batch.bindRules();
            if(!batch.active())return;
            this.isSyncing = true;
            try {
                const scope=rcScope(this),allowed=scope.timeIds;
                this.connectApprovals();
                const since=this.scopeStartStr,leaveEpoch=this.leaveEpoch;
                const punchCols=this.trustedOfficeIps?.length?'date,member_id,in_time,out_time,in_ip':'date,member_id,in_time,out_time';
                const select=(table,cols,dateColumn,memberScoped=false)=>batch.read(table,()=>{
                    let q=this.supabase.from(table).select(cols);
                    if(dateColumn)q=q.gte(dateColumn,since);
                    if(memberScoped)return rcFilter(q,'member_id',allowed);
                    return q;
                });
                const holidaysPromise=this.holidayList?.length
                    ? Promise.resolve({data:this.holidayList,error:null})
                    : select('holidays','id,name,date,dept');
                const [
                    { data: lData, error: lDataErr6 },
                    { data: hData, error: hDataErr6 },
                    { data: vData, error: vDataErr6 },
                    { data: aData, error: aDataErr6 },
                    { data: pData, error: pDataErr6 },
                    { data: bData, error: bDataErr6 },
                    { data: capData, error: capDataErr6 }
                ] = await Promise.all([
                    rcLeaveRead(this,batch,scope),
                    holidaysPromise,
                    select('member_ytd_stats','member_id,ytd_leaves,ytd_comp_off,ytd_perm_hours_used',null,true),
                    select('attendance','date,member_id,status','date',true),
                    select('punch_logs',punchCols,'date',true),
                    select('break_logs','log_date,member_id,start_time,end_time,type','log_date',true),
                    select('captcha_logs','log_date,member_id,check_time,status','log_date',true)
                ]);
                if(!batch.active())return;

                if (lData && leaveEpoch===this.leaveEpoch && !this.reviewingLeave.length) {
                    this.leaveRequests=this.parseLeaveRows(lData);
                    this.leaveReadIssue='';
                }else if(lDataErr6)this.leaveReadIssue='Leave requests could not be loaded. Please refresh.';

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
                            if(allowed&&!allowed.some(k=>String(k)===id))continue;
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

                // Expired captchas & auto-LOP are handled server-side by pg_cron.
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
                    rcFilter(this.supabase.from('attendance').select('date,member_id,status').eq('date', targetDate),'member_id',rcScope(this).timeIds),
                    rcFilter(this.supabase.from('punch_logs').select(this.trustedOfficeIps?.length?'date,member_id,in_time,out_time,in_ip':'date,member_id,in_time,out_time').eq('date', targetDate),'member_id',rcScope(this).timeIds),
                    rcFilter(this.supabase.from('break_logs').select('log_date,member_id,start_time,end_time,type').eq('log_date', targetDate),'member_id',rcScope(this).timeIds),
                    rcFilter(this.supabase.from('captcha_logs').select('log_date,member_id,check_time,status').eq('log_date', targetDate),'member_id',rcScope(this).timeIds)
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

        // Leave has its own permission. Do not reuse generic HR/roster write access.
        leaveOwner(ref) {
            const norm=v=>String(v??'').trim().toUpperCase();
            if(!norm(ref))return null;
            const exact=this.members.filter(m=>norm(m.id)===norm(ref)||norm(m.empId)===norm(ref));
            const candidates=exact.length ? exact : this.members.filter(m=>this.isSameMemberRef(ref,m));
            return candidates.length===1?candidates[0]:null;
        },
        canReviewLeave(req,write=false) {
            if(!req || this.isImpersonating || !this.feature('leaveApproval',write))return false;
            if(write&&(this.ruleReadError||String(req.status).toLowerCase()!=='pending'))return false;
            const person=this.leaveOwner(req.empId??req.emp_id),actor=this.activeAuthSession;
            if(!person || (actor && (this.isSameMemberRef(person.id,actor)||this.isSameMemberRef(person.empId,actor))))return false;
            if(this.isSuperUser)return true;
            if(!actor?.role || !person.role)return false;
            const norm=s=>String(s||'').trim().toLowerCase();
            if(!norm(actor.dept)||norm(actor.dept)!==norm(person.dept))return false;
            if(this.getRoleRank(actor.role)>this.getRoleRank(person.role))return false;
            // A departmental Lead can review eligible staff even with another line manager.
            if(/(^|[\s_-])lead$/i.test(actor.role.trim()))return true;
            const assigned=this.normalizeManagerIds(person);
            return !assigned.length || assigned.some(id=>this.isSameMemberRef(id,actor));
        },
        get pendingLeaveRequests() {
            if(!this.feature('leaveApproval')||this.ruleReadError||this.isImpersonating)return [];
            return this.leaveRequests.filter(r=>String(r.status).toLowerCase()==='pending'&&this.canReviewLeave(r));
        },
        reviewingLeave:[],leaveLoading:false,leaveReadIssue:'',leaveEpoch:0,
        parseLeaveRows(rows) {
            const names=new Map();
            for(const m of this.members){
                names.set(m.id,m.name);
                if(m.empId)names.set(m.empId,m.name);
            }
            return rows.map(l=>{
                const snap=parseLeaveSnapshot(l);
                return {id:l.id,empId:l.emp_id,type:l.type,startDate:l.start_date,endDate:l.end_date||l.start_date,
                    startTime:l.start_time||'',endTime:l.end_time||'',reason:snap.cleanReason,
                    status:String(l.status||'').trim().toLowerCase(),rawStatus:l.status,
                    ytdLeaveAvail:snap.ytdLeaveAvail,ytdPermAvail:snap.ytdPermAvail,
                    requestedAt:l.requested_at||l.created_at||null,approvedAt:l.approved_at||l.reviewed_at||null,
                    reviewedAt:l.reviewed_at||l.approved_at||null,reviewedByName:l.reviewed_by_name||'',
                    reviewedByRole:l.reviewed_by_role||'',reviewedByEmpId:l.reviewed_by_emp_id||'',
                    name:names.get(l.emp_id)||this.leaveOwner(l.emp_id)?.name||''};
            });
        },
        get approvalKeys(){
            return [...this.pendingLeaveRequests.map(r=>'leave:'+r.id),
                ...this.pendingExpenseClaims.map(r=>'expense:'+r.id),
                ...this.pendingShiftSwaps.map(r=>'shift:'+r.id)];
        },
        get approvalCount(){return this.approvalKeys.length},
        get approvalLabel(){
            const n=this.approvalCount;
            return n+(n===this.pendingLeaveCount?' pending leave request':' pending request')+(n===1?'':'s');
        },
        async syncAfterGrantChange(){
            const owner=this.sessionScope;
            if(this._syncInFlight)await this._syncInFlight;
            if(owner!==this.sessionScope||(!this.isAdminAuthenticated&&!this.userSession)||this.isImpersonating)return;
            this.setupUserRealtime();
            return this.syncUserData(true);
        },
        get pendingLeaveCount() { return this.pendingLeaveRequests.length; },

        get reviewedLeaveRequests() {
            return this.leaveRequests.filter(r=>r.status!=='pending'&&(r.reviewedAt||r.approvedAt)&&this.canReviewLeave(r))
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

        async decideLeave(reqId,status) {
            if(!['approved','rejected'].includes(status)||this.reviewingLeave.includes(reqId))return;
            const req=this.leaveRequests.find(r=>r.id===reqId);
            if(!this.canReviewLeave(req,true))return this.showNote('This request is unavailable or read-only. Refresh the inbox.','error');
            const target=this.leaveOwner(req.empId), end=req.endDate||req.startDate;
            if(!req.startDate||end<req.startDate)return this.showNote('Invalid request dates.','error');
            if(status==='approved'&&this.isRangeLocked(req.startDate,end))return this.showNote('Cannot approve leave in a locked payroll month','error');
            const reviewer=this.getLeaveReviewerInfo(), at=getNow().toISOString(),owner=this.sessionScope;
            const patch={status,approved_at:at,reviewed_at:at,reviewed_by_name:reviewer.name,reviewed_by_role:reviewer.role,reviewed_by_emp_id:reviewer.empId||null};
            this.reviewingLeave.push(reqId);
            this.leaveEpoch++;
            try{
                // A concurrent decision or a refused write must never result in attendance changes.
                const {error,data}=await this.supabase.from('leave_requests').update(patch)
                    .eq('id',reqId).eq('emp_id',req.empId).eq('status',req.rawStatus||req.status)
                    .eq('start_date',req.startDate).eq('type',req.type).select('id,status');
                if(owner!==this.sessionScope)return;
                if(error||data?.length!==1||data[0].status!==status||String(data[0].id)!==String(reqId)){
                    this.showNote('Decision not confirmed. Check the request and your access, then refresh.','error');
                    return false;
                }
                this.leaveRequests=this.leaveRequests.map(r=>r.id!==reqId?r:{...r,status,rawStatus:status,approvedAt:at,reviewedAt:at,
                    reviewedByName:reviewer.name,reviewedByRole:reviewer.role,reviewedByEmpId:reviewer.empId});
                invalidateMemo();
                const log=this.recordAuditLog('LEAVE_'+status.toUpperCase(),target,'leave_request','pending',req.type+' ('+req.startDate+' to '+end+')',req.startDate);
                let synced=true;
                if(status==='approved'){
                    const bulkRows=[];
                    for(let d=new Date(req.startDate+'T00:00:00Z');d<=new Date(end+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1)){
                        const day=d.toISOString().slice(0,10);
                        this.attendanceData[day]={...this.attendanceData[day],[target.id]:req.type};
                        bulkRows.push({date:day,member_id:target.id,status:req.type});
                    }
                    this.attendanceData={...this.attendanceData};invalidateMemo();
                    if(bulkRows.length)synced=await this.bulkUpsertAttCloud(bulkRows);
                    if(owner!==this.sessionScope)return;
                }
                const logged=await log;
                if(owner===this.sessionScope)this.showNote('Leave '+status+' for '+target.name+(!synced?'. Attendance sync pending.':'')+(!logged?'. Audit save unconfirmed.':''),synced&&logged?'success':'error');
                return true;
            }catch{
                if(owner===this.sessionScope)this.showNote('Could not confirm all changes. Refresh before trying again.','error');
                return false;
            }finally{
                if(owner===this.sessionScope){this.leaveEpoch++;this.reviewingLeave=this.reviewingLeave.filter(id=>id!==reqId);this.drainApprovals()}
            }
        },
        approveLeave(id){return this.decideLeave(id,'approved')},
        rejectLeave(id){return this.decideLeave(id,'rejected')},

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

            const scope=rcScope(this);
            const targetMembers=scope.time?scope.people:(this.userSession?[this.userSession]:[]);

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
            const owner=this.sessionScope;
            this.upsertHolidayCloud(h).then(ok=>{if(ok&&owner===this.sessionScope)this.recordAuditLog('HOLIDAY_ADDED',h,'schedule','',h.date,h.date)});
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
            if(!await this.upsertHolidayCloud(updated))return;
            await this.recordAuditLog('HOLIDAY_UPDATED',updated,'schedule','',date,date);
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
            await this.recordAuditLog('HOLIDAY_REMOVED',holiday,'schedule',holiday.date,'',holiday.date);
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

        breakBusy:false,
        breakMessage:'',
        get breaksDesktopOnly(){return isMobileDevice()},
        async handleBreakUnlock() {
            if(this.breakBusy||this.isImpersonating||!this.userSession||!this.userOnBreak||isMobileDevice())return;
            const pin=String(this.breakPinInput||'');
            const input=document.getElementById('break-pin-input');
            if(!/^\d{6}$/.test(pin)){
                this.breakMessage='Enter all six digits.';input?.focus();return;
            }
            const date=this.getActiveShiftDate(), uid=this.userSession.id;
            const start=this.punchLogs[date]?.[uid]?.breaks?.at(-1)?.start;
            const current=()=>this.userSession?.id===uid&&this.userOnBreak&&!this.isImpersonating&&
                this.getActiveShiftDate()===date&&this.punchLogs[date]?.[uid]?.breaks?.at(-1)?.start===start;
            this.breakBusy=true;this.breakMessage='';
            try{
                const {data,error}=await this.supabase.rpc('verify_member_pin',{p_member_id:uid,p_pin:pin});
                if(!current())return;
                if(error||typeof data!=='boolean')throw Error('Verification unavailable');
                if(data!==true){
                    this.breakMessage='Incorrect PIN. Please try again.';
                    this.pinErrorShake=true;setTimeout(()=>this.pinErrorShake=false,500);
                    return;
                }
                await this.endBreak();
                if(this.userOnBreak){this.breakMessage='Could not end the break. Please try again.';return}
                if(document.fullscreenElement&&document.exitFullscreen)await document.exitFullscreen().catch(()=>{});
            }catch{
                if(current())this.breakMessage='Unable to verify your PIN. Please try again.';
            }finally{
                this.breakPinInput='';this.breakBusy=false;
                if(current())this.$nextTick(()=>input?.focus());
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
                    this.showNote("Break ended locally. Check the connection and verify the break log.", "error");
                }

                if(!this.syncError)this.showNote("Break Ended", "success");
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
                this.leaveExpiryMode, this.permExpiryMode, this.serverRangeSummary
            ], () => {
                const sDate = this.summaryStartDate, eDate = this.summaryEndDate;
                const istFallback = getISTDateObject();
                const endY = eDate ? parseInt(eDate.split('-')[0], 10) : istFallback.getUTCFullYear();
                const endM = eDate ? parseInt(eDate.split('-')[1], 10) : (istFallback.getUTCMonth() + 1);

                const srv = this.serverRangeSummary;
                if (srv && srv.start === sDate && srv.end === eDate) {
                    return this.filteredMembers.map(m => {
                        const r = srv.rows[m.id] || {};
                        const monthsActive = this.getMonthsActiveInYear(m.doj, endY, endM);
                        const limitPerMonth = ((m.allowedPL || 0) + (m.allowedSL || 0)) / 12;
                        const leaveQuota = this.leaveExpiryMode === 'month' ? limitPerMonth : (limitPerMonth * monthsActive);
                        const leaveUsed = this.leaveExpiryMode === 'month'
                            ? (Number(r.absent_mtd || 0) + Number(r.half_mtd || 0) * 0.5)
                            : Number(r.ytd_leaves || 0);
                        const leaveCo = this.leaveExpiryMode === 'month' ? Number(r.co_mtd || 0) : Number(r.ytd_comp_off || 0);
                        const permQuota = this.permExpiryMode === 'month' ? (m.allowedPerm || 0) : ((m.allowedPerm || 0) * monthsActive);
                        const permUsed = this.permExpiryMode === 'month' ? Number(r.prm_hrs_mtd || 0) : Number(r.ytd_perm_hours || 0);

                        return {
                            ...m,
                            presentMTD: Number(r.present_mtd || 0),
                            absentMTD: Number(r.absent_mtd || 0),
                            halfMTD: Number(r.half_mtd || 0),
                            wfhMTD: Number(r.wfh_mtd || 0),
                            coMTD: Number(r.co_mtd || 0),
                            prmHrsMTD: Number(r.prm_hrs_mtd || 0),
                            lopMTD: Number(r.lop_mtd || 0),
                            holidayMTD: Number(r.holiday_mtd || 0),
                            lvYTD: Number(r.ytd_leaves || 0),
                            prmYTDUsed: Number(r.ytd_perm_hours || 0),
                            availLv: Number((leaveQuota + leaveCo - leaveUsed).toFixed(2)),
                            availPrm: permQuota - permUsed,
                            avgActiveMTD: Number(r.avg_active_mtd || 0),
                            avgBreakMTD: Number(r.avg_break_mtd || 0),
                            avgActiveYTD: Number(r.avg_active_ytd || 0),
                            avgBreakYTD: Number(r.avg_break_ytd || 0)
                        };
                    });
                }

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
            const list = quickFilter === 'all' ? base : base.filter(r =>
                (rcIncludes(quickFilter,'active') && r.isActiveDuty) ||
                (rcIncludes(quickFilter,'punchedout') && !!r.log?.out) ||
                (rcIncludes(quickFilter,'break') && r.onBreak)
            );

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
                const logPunchCols = this.trustedOfficeIps?.length ? 'date,member_id,in_time,out_time,in_ip' : 'date,member_id,in_time,out_time';
                const [{ data: aData }, { data: pData }, { data: bData }, { data: capData }] = await Promise.all([
                    rcFilter(this.supabase.from('attendance').select('date,member_id,status').gte('date', this.logStartDate).lte('date', this.logEndDate),'member_id',rcScope(this).timeIds),
                    rcFilter(this.supabase.from('punch_logs').select(logPunchCols).gte('date', this.logStartDate).lte('date', this.logEndDate),'member_id',rcScope(this).timeIds),
                    rcFilter(this.supabase.from('break_logs').select('log_date,member_id,start_time,end_time,type').gte('log_date', this.logStartDate).lte('log_date', this.logEndDate),'member_id',rcScope(this).timeIds),
                    rcFilter(this.supabase.from('captcha_logs').select('log_date,member_id,check_time,status').gte('log_date', this.logStartDate).lte('log_date', this.logEndDate),'member_id',rcScope(this).timeIds)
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

            return (this.filterDept && this.isSuperUser) ? scoped.filter(m => rcMatch(this.filterDept,m.dept)) : scoped;
        },

        get filteredMembers() {
            const actor = this.activeAuthSession;
            return memoizeFrame('filteredMembers', [
                this.members, this.filterName, this.filterDept, this.view,
                this.currentDate, this.logStartDate, this.summaryStartDate,
                this.isManagerOrLead, this.isSuperUser, actor?.dept
            ], () => {
                return this.members.filter(m => {
                    if (!rcMatch(this.filterName,m.id)) return false;

                    if (this.isManagerOrLead && !this.isSuperUser) {
                        if (m.dept !== actor?.dept) return false;
                    } else {
                        if (!rcMatch(this.filterDept,m.dept)) return false;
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

        markAttendance(id, s, dateKey = this.currentDate) {
            if (!this.hasWriteAccess('record')) return this.showNote("Read-only access for Log", "error");
            if (!this.attendanceData[dateKey]) this.attendanceData[dateKey] = {};
            this.attendanceData[dateKey][id] = s;
            this.attendanceData = { ...this.attendanceData };
            invalidateMemo();
            return this.upsertAttCloud(dateKey, id, s);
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
            await this.syncInitialConfig(authData.user.id);
            const authenticated=this.members.find(m=>m.id===uid&&m.auth_id===authData.user.id);
            if(!authenticated||authenticated.doe&&authenticated.doe<getISTString()){
                await this.supabase.auth.signOut();
                this.cancelLogin();
                return this.showNote('Unable to confirm active employee access. Check the account link.','error');
            }
            this.userSession = JSON.parse(JSON.stringify(authenticated));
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

            if(!authData?.user?.id||!authData.session){
                this.cancelLogin();return this.showNote('Complete account confirmation before signing in.','error');
            }
            await this.syncInitialConfig(authData.user.id,false,uid);
            const idx=this.members.findIndex(m=>m.id===uid&&(!m.auth_id||m.auth_id===authData.user.id));
            if(idx<0){
                await this.supabase.auth.signOut();this.cancelLogin();
                return this.showNote('Account link unavailable. Ask an administrator to check your record.','error');
            }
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
            this.stopApprovals();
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
            if (this.teamTimeChannel) {
                this.supabase.removeChannel(this.teamTimeChannel);
                this.teamTimeChannel = null;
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
            if(!empIdClean||this.idLookupBusy||this.userSession||this.isAdminAuthenticated)return;
            this.idLookupBusy=true;
            let matched;
            try{
                if(empIdClean.includes('*'))return this.showNote('Enter the complete employee ID.','error');
                const {data,error}=await this.supabase.from('members')
                    .select('id,emp_id,first_name,last_name,doe,auth_id').eq('emp_id',empIdClean).limit(2);
                if(error||!Array.isArray(data))throw error||Error('Employee lookup failed');
                if(this.loginStep!=='id'||this.loginIdInput.trim().toUpperCase()!==empIdClean)return;
                const person=data.length===1?data[0]:null;
                if(person&&String(person.emp_id).trim().toUpperCase()===empIdClean){
                    matched={id:person.id,empId:person.emp_id,firstName:person.first_name,doe:person.doe,
                        name:[person.first_name,person.last_name].filter(Boolean).join(' '),auth_id:person.auth_id};
                }
            }catch{
                return this.showNote('Employee lookup failed. Check the connection and access, then retry.','error');
            }finally{this.idLookupBusy=false}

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

                await this.syncInitialConfig(null,true);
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
            if (this.teamTimeChannel) {
                this.supabase.removeChannel(this.teamTimeChannel);
                this.teamTimeChannel = null;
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

            const action=this.isEditing?'MEMBER_UPDATED':'MEMBER_ADDED', owner=this.sessionScope;
            this.upsertMemberCloud(cleanMember).then(ok=>{
                if(ok&&owner===this.sessionScope)this.recordAuditLog(action,cleanMember,'roster','','Saved');
            });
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
            try {
                const { data, error } = await this.supabase.rpc('rc_get_config_usage', {
                    p_type: type,
                    p_value: value
                });
                if (error) throw error;
                return { usage: data?.usage || [], verified: Boolean(data?.verified) };
            } catch (e) {
                logDebug('rc_get_config_usage failed:', e);
                return { usage: [], verified: false };
            }
        },

        async getHolidayUsage(holiday) {
            try {
                const { data, error } = await this.supabase.rpc('rc_get_holiday_usage', {
                    p_date: holiday.date,
                    p_dept: holiday.dept || 'All'
                });
                if (error) throw error;
                return { usage: data?.usage || [], verified: Boolean(data?.verified) };
            } catch (e) {
                logDebug('rc_get_holiday_usage failed:', e);
                return { usage: [], verified: false };
            }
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

            const { error: roleUpdErr } = await this.supabase.from('members').update({ role: newName }).eq('role', oldName);
            if (roleUpdErr) this.syncError = true;
            this.members = this.members.map(m => m.role === oldName ? { ...m, role: newName } : m);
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

            if (this.targetQuotas && typeof this.targetQuotas === 'object') {
                let qChanged = false;
                const nextQuotas = {};
                for (const [k, v] of Object.entries(this.targetQuotas)) {
                    if (k.startsWith(oldName + '::')) {
                        nextQuotas[newName + k.slice(oldName.length)] = v;
                        qChanged = true;
                    } else {
                        nextQuotas[k] = v;
                    }
                }
                if (qChanged) {
                    this.targetQuotas = nextQuotas;
                    try { localStorage.setItem('rc_target_quotas', JSON.stringify(this.targetQuotas)); } catch {}
                    await this.upsertConfigCloud('target_quotas', this.targetQuotas);
                }
            }

            const [{ error: mDeptErr }, { error: hDeptErr }] = await Promise.all([
                this.supabase.from('members').update({ dept: newName }).eq('dept', oldName),
                this.supabase.from('holidays').update({ dept: newName }).eq('dept', oldName)
            ]);
            if (mDeptErr || hDeptErr) this.syncError = true;
            this.members = this.members.map(m => m.dept === oldName ? { ...m, dept: newName } : m);
            this.holidayList = this.holidayList.map(h => h.dept === oldName ? { ...h, dept: newName } : h);

            if (this.userSession?.dept === oldName) this.userSession.dept = newName;
            if (this.originalAdminSession?.dept === oldName) this.originalAdminSession.dept = newName;

            invalidateMemo();
            this.cancelEditDept();
            this.showNote("Department updated", "success");
        },
        async removeDept(dept) {
            if (!this.hasWriteAccess('master')) return this.showNote("Read-only access for Master Config", "error");
            const mappedQuotas = this.getDeptQuotaEntries?.(dept) || [];
            if (mappedQuotas.length > 0) {
                return this.showNote(`Cannot remove "${dept}": used by ${mappedQuotas.length} target quota(s)`, "error", 7000);
            }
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
                const { error: shiftUpdErr } = await this.supabase.from('members').update({ shift: newName }).eq('shift', oldName);
                if (shiftUpdErr) this.syncError = true;
                this.members = this.members.map(m => m.shift === oldName ? { ...m, shift: newName } : m);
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
            try {
                const ids = rcScope(this).timeIds;
                const { data, error } = await this.supabase.rpc('rc_get_attendance_summary', {
                    p_start: this.summaryStartDate,
                    p_end: this.summaryEndDate,
                    p_member_ids: ids
                });
                if (error) throw error;

                const map = {};
                for (const r of (data || [])) {
                    map[r.member_id] = r;
                }
                this.serverRangeSummary = { start: this.summaryStartDate, end: this.summaryEndDate, rows: map };
                invalidateMemo();
                this.showNote("Report summary loaded", "success");
            } catch (e) {
                logDebug("Report RPC Error:", e);
                this.showNote("Failed to fetch report summary", "error");
            } finally {
                this.isSyncing = false;
            }
        },

        async ensureRawRangeForExport(includeIps = false) {
            const ids = rcScope(this).timeIds;
            const punchCols = includeIps ? 'date,member_id,in_time,out_time,in_ip,out_ip' : 'date,member_id,in_time,out_time';
            const capCols = includeIps ? 'log_date,member_id,check_time,status,ip_address' : 'log_date,member_id,check_time,status';
            const [{ data: aData }, { data: pData }, { data: bData }, { data: capData }] = await Promise.all([
                rcFilter(this.supabase.from('attendance').select('date,member_id,status').gte('date', this.summaryStartDate).lte('date', this.summaryEndDate), 'member_id', ids),
                rcFilter(this.supabase.from('punch_logs').select(punchCols).gte('date', this.summaryStartDate).lte('date', this.summaryEndDate), 'member_id', ids),
                rcFilter(this.supabase.from('break_logs').select('log_date,member_id,start_time,end_time,type').gte('log_date', this.summaryStartDate).lte('log_date', this.summaryEndDate), 'member_id', ids),
                rcFilter(this.supabase.from('captcha_logs').select(capCols).gte('log_date', this.summaryStartDate).lte('log_date', this.summaryEndDate), 'member_id', ids)
            ]);

            if (aData) {
                for (const r of aData) {
                    if (!this.attendanceData[r.date]) this.attendanceData[r.date] = {};
                    this.attendanceData[r.date][r.member_id] = r.status;
                }
                this.attendanceData = { ...this.attendanceData };
            }
            if (pData) {
                for (const r of pData) {
                    if (!this.punchLogs[r.date]) this.punchLogs[r.date] = {};
                    const prev = this.punchLogs[r.date][r.member_id] || { breaks: [], captchas: [] };
                    this.punchLogs[r.date][r.member_id] = {
                        ...prev,
                        in: r.in_time || '', out: r.out_time || '',
                        in_ip: r.in_ip ?? prev.in_ip ?? '', out_ip: r.out_ip ?? prev.out_ip ?? ''
                    };
                }
            }
            if (bData) {
                for (const b of bData) {
                    if (!this.punchLogs[b.log_date]) this.punchLogs[b.log_date] = {};
                    const row = this.punchLogs[b.log_date][b.member_id] || (this.punchLogs[b.log_date][b.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] });
                    if (!row.breaks.some(x => x.start === b.start_time)) {
                        row.breaks.push({ start: b.start_time, end: b.end_time || '', type: b.type || '' });
                    }
                }
            }
            if (capData) {
                for (const c of capData) {
                    if (!this.punchLogs[c.log_date]) this.punchLogs[c.log_date] = {};
                    const row = this.punchLogs[c.log_date][c.member_id] || (this.punchLogs[c.log_date][c.member_id] = { in: '', out: '', in_ip: '', out_ip: '', breaks: [], captchas: [] });
                    if (!row.captchas.some(x => x.time === c.check_time)) {
                        row.captchas.push({ time: c.check_time, status: c.status, ip: c.ip_address || '' });
                    }
                }
            }
            this.punchLogs = { ...this.punchLogs };
            invalidateMemo();
        },

        async exportDetailedExcel() {
            if (!this.hasWriteAccess('summary')) return this.showNote("Read-only access for Reports", "error");
            if (!this.summaryStartDate || !this.summaryEndDate) return this.showNote("Invalid date range", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");
            await this.ensureRawRangeForExport(true);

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
            await this.ensureRawRangeForExport(true);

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
            if (!this.filteredMembers.length) return this.showNote("No personnel match the filters", "error");
            if (!(await ensureXLSX())) return this.showNote("Failed to load Excel engine", "error");

            const detailedRows = this.filteredMembers.map(m => ({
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
                await this.recordAuditLog(mode==='set'?'PIN_RESET':'AUTH_CLEARED',member,'authentication','','Updated');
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
            checkSecurityFlag: app.checkSecurityFlag,
            addMember: app.addMember,
            savePoliciesNote: app.savePoliciesNote,
            openNewMemberForm: app.openNewMemberForm,
            resetMemberForm: app.resetMemberForm
        };

        const extensions = {
            // ================= NEW REACTIVE STATE =================
            // Master Config: Clients, Workstreams (global), Target Quotas (Dept + Client + Workstream)
            workstreams: (() => { try { return JSON.parse(localStorage.getItem('rc_workstreams')) || ['General']; } catch { return ['General']; } })(),
            clients: (() => { try { return JSON.parse(localStorage.getItem('rc_clients')) || ['Default Client']; } catch { return ['Default Client']; } })(),
            targetQuotas: (() => { try { return JSON.parse(localStorage.getItem('rc_target_quotas')) || {}; } catch { return {}; } })(),
            newWorkstreamName: '',
            newClientName: '',
            editingQuotaKey: '',
            quotaDraft: { dept: '', client: '', workstream: '', quota: 0 },

            // Production Log
            productionLogs: [],
            editingProdId: null,
            prodBusy: false,
            productionForm: { date: '', dept: '', client: '', workstream: '', volume: '', hoursPart: '', minsPart: '', notes: '' },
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

            // --- 1. Employee Roster department + Target Quota driven Sys Config lookups ---
            getEmployeeRosterDept(member = this.userSession) {
                if (!member) return '';
                const rosterRec = (this.members || []).find(
                    m => m.id === member.id || (member.empId && m.empId === member.empId)
                );
                return String(rosterRec?.dept || member.dept || '').trim();
            },

            getDeptQuotaEntries(dept) {
                const target = String(dept || '').trim().toLowerCase();
                if (!target) return [];
                const rows = [];
                for (const [key, val] of Object.entries(this.targetQuotas || {})) {
                    const parts = String(key || '').split('::');
                    if (parts.length === 3 && parts[0].trim().toLowerCase() === target) {
                        rows.push({
                            key,
                            dept: parts[0].trim(),
                            client: parts[1].trim(),
                            workstream: parts[2].trim(),
                            quota: Math.max(0, Number(val || 0))
                        });
                    }
                }
                return rows;
            },

            getClientsForDept(dept) {
                const seen = new Set();
                const list = [];
                for (const row of this.getDeptQuotaEntries(dept)) {
                    if (row.client && !seen.has(row.client)) {
                        seen.add(row.client);
                        list.push(row.client);
                    }
                }
                return list.sort((a, b) => a.localeCompare(b));
            },

            getWorkstreamsForDept(dept, client = '') {
                const clientNorm = String(client || '').trim().toLowerCase();
                const seen = new Set();
                const list = [];
                for (const row of this.getDeptQuotaEntries(dept)) {
                    if (clientNorm && row.client.toLowerCase() !== clientNorm) continue;
                    if (row.workstream && !seen.has(row.workstream)) {
                        seen.add(row.workstream);
                        list.push(row.workstream);
                    }
                }
                return list.sort((a, b) => a.localeCompare(b));
            },

            getProdFormClientOptions() {
                const list = this.getClientsForDept(this.productionForm?.dept);
                const cur = String(this.productionForm?.client || '').trim();
                if (this.editingProdId && cur && !list.includes(cur)) {
                    return [cur, ...list];
                }
                return list;
            },

            getProdFormWorkstreamOptions() {
                const list = this.getWorkstreamsForDept(this.productionForm?.dept, this.productionForm?.client);
                const cur = String(this.productionForm?.workstream || '').trim();
                if (this.editingProdId && cur && !list.includes(cur)) {
                    return [cur, ...list];
                }
                return list;
            },

            onProdDeptChange(autoPickSingle = true) {
                const f = this.productionForm;
                if (!f) return;
                const allowedClients = this.getClientsForDept(f.dept);
                if (f.client && !allowedClients.includes(f.client)) {
                    f.client = '';
                }
                if (autoPickSingle && !this.editingProdId && !f.client && allowedClients.length === 1) {
                    f.client = allowedClients[0];
                }
                this.onProdClientChange(autoPickSingle);
            },

            onProdClientChange(autoPickSingle = true) {
                const f = this.productionForm;
                if (!f) return;
                const allowedWs = this.getWorkstreamsForDept(f.dept, f.client);
                if (f.workstream && !allowedWs.includes(f.workstream)) {
                    f.workstream = '';
                }
                if (autoPickSingle && !this.editingProdId && !f.workstream && f.client && allowedWs.length === 1) {
                    f.workstream = allowedWs[0];
                }
            },

            syncProdFormFromRoster() {
                if (this.editingProdId || !this.userSession) return;
                const rosterDept = this.getEmployeeRosterDept(this.userSession);
                if (!this.productionForm.date) {
                    this.productionForm.date = this.getActiveShiftDate();
                }
                if (!this.productionForm.dept && rosterDept) {
                    this.productionForm.dept = rosterDept;
                }
                if (this.productionForm.dept) {
                    const allowedClients = this.getClientsForDept(this.productionForm.dept);
                    if (!this.productionForm.client && allowedClients.length === 1) {
                        this.productionForm.client = allowedClients[0];
                    }
                    if (this.productionForm.client) {
                        const allowedWs = this.getWorkstreamsForDept(this.productionForm.dept, this.productionForm.client);
                        if (!this.productionForm.workstream && allowedWs.length === 1) {
                            this.productionForm.workstream = allowedWs[0];
                        }
                    }
                }
            },

            // --- 2 & 4. Shift punch-out & approved/rejected lock rules ---
            get isActiveShiftPunchedOut() {
                if (!this.userSession) return false;
                const activeDate = this.getActiveShiftDate();
                return Boolean(this.punchLogs?.[activeDate]?.[this.userSession.id]?.out);
            },

            canEditProductionLog(log) {
                if (!log || !this.userSession || this.isImpersonating) return false;
                if ((log.memberId || log.member_id) !== this.userSession.id) return false;
                const status = String(log.status || 'pending').toLowerCase();
                if (status === 'approved') return false;
                const workDate = log.workDate || log.work_date;
                if (this.isDateLocked?.(workDate)) return false;
                if (status === 'rejected') return true;
                return workDate === this.getActiveShiftDate() && !this.isActiveShiftPunchedOut;
            },

            // --- 3. Optional Hours + Mins (no auto-fill, no 0.5 step) ---
            getFormHoursDecimal() {
                const f = this.productionForm || {};
                const hStr = String(f.hoursPart ?? '').trim();
                const mStr = String(f.minsPart ?? '').trim();
                if (!hStr && !mStr) return 0;
                const hrs = hStr ? Number(hStr) : 0;
                const mins = mStr ? Number(mStr) : 0;
                if (!Number.isFinite(hrs) || !Number.isFinite(mins) || hrs < 0 || mins < 0) return 0;
                const totalMins = Math.round(hrs * 60 + mins);
                return totalMins > 0 ? Number((totalMins / 60).toFixed(4)) : 0;
            },

            formatHoursMins(decimalHrs) {
                const totalMins = Math.round(Number(decimalHrs || 0) * 60);
                if (totalMins <= 0) return '—';
                const h = Math.floor(totalMins / 60);
                const m = totalMins % 60;
                if (h > 0 && m > 0) return `${h}h ${m}m`;
                if (h > 0) return `${h}h`;
                return `${m}m`;
            },

            // --- 5. Partial-shift target pro-rating ---
            getShiftTargetContext(memberOrId = this.userSession, workDate = this.getActiveShiftDate()) {
                const member = typeof memberOrId === 'object' ? memberOrId : this.resolveMember?.(memberOrId);
                const mId = member?.id || (typeof memberOrId === 'string' ? memberOrId : this.userSession?.id);
                const attCode = mId && workDate ? this.attendanceData?.[workDate]?.[mId] : null;
                const leaveCode = member && workDate ? this.getApprovedLeaveForDate?.(member, workDate)?.type : null;

                const partialCodes = new Set(['1p', '2p', 'h', 'loph', 'lop1', 'lop2']);
                let effectiveCode = attCode || leaveCode || 'p';
                if (partialCodes.has(attCode) && partialCodes.has(leaveCode)) {
                    const rA = getStatusRule(attCode)?.requiredMins ?? FULL_SHIFT_MINS;
                    const rL = getStatusRule(leaveCode)?.requiredMins ?? FULL_SHIFT_MINS;
                    effectiveCode = rL < rA ? leaveCode : attCode;
                } else if (partialCodes.has(attCode)) {
                    effectiveCode = attCode;
                } else if (partialCodes.has(leaveCode)) {
                    effectiveCode = leaveCode;
                }

                const rule = getStatusRule(effectiveCode) || STATUS_RULES.p;
                const isPartial = rule.requiredMins > 0 && rule.requiredMins < FULL_SHIFT_MINS;
                const factor = isPartial ? rule.targetFactor : 1;
                const requiredMins = isPartial ? rule.requiredMins : FULL_SHIFT_MINS;
                const statusLabel = this.statusOptions?.find(s => s.id === effectiveCode)?.label || 'Full Shift';

                return {
                    code: effectiveCode,
                    label: statusLabel,
                    isPartial,
                    factor,
                    requiredMins,
                    requiredHours: Number((requiredMins / 60).toFixed(2))
                };
            },

            getEffectiveTargetQuota(client, workstream, dept = '', memberOrId = this.userSession, workDate = this.getActiveShiftDate()) {
                const base = this.getTargetQuota(client, workstream, dept);
                if (base <= 0) return 0;
                const { factor } = this.getShiftTargetContext(memberOrId, workDate);
                return Math.max(1, Math.round(base * factor));
            },

            // --- 6. Hours-first Target % calculation ---
            getProductionRowBasis(row) {
                return Number(row?.hoursWorked || row?.hours_worked || 0) > 0 ? 'hours' : 'qty';
            },

            getProductionRowTargetPct(row) {
                if (!row) return 0;
                const hrs = Number(row.hoursWorked || row.hours_worked || 0);
                if (hrs > 0) {
                    const { requiredHours } = this.getShiftTargetContext(
                        row.memberId || row.member_id,
                        row.workDate || row.work_date
                    );
                    return requiredHours > 0 ? Number(((hrs / requiredHours) * 100).toFixed(1)) : 0;
                }
                const target = Number(row.targetQuota ?? row.target_units ?? 0);
                const vol = Number(row.volume ?? row.units_completed ?? 0);
                return target > 0 ? Number(((vol / target) * 100).toFixed(1)) : 0;
            },

            get prodFormPreviewPct() {
                const f = this.productionForm || {};
                const workDate = f.date || this.getActiveShiftDate();
                const hrs = this.getFormHoursDecimal();
                if (hrs > 0) {
                    const { requiredHours } = this.getShiftTargetContext(this.userSession, workDate);
                    return {
                        basis: 'hours',
                        pct: requiredHours > 0 ? Number(((hrs / requiredHours) * 100).toFixed(1)) : 0,
                        detail: `${this.formatHoursMins(hrs)} / ${requiredHours}h`
                    };
                }
                const effQuota = this.getEffectiveTargetQuota(f.client, f.workstream, f.dept, this.userSession, workDate);
                const vol = Number(f.volume || 0);
                if (effQuota > 0 && vol > 0) {
                    return {
                        basis: 'qty',
                        pct: Number(((vol / effQuota) * 100).toFixed(1)),
                        detail: `${vol} / ${effQuota} units`
                    };
                }
                return null;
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
                const qtyRows = rows.filter(r => this.getProductionRowBasis(r) === 'qty' && Number(r.targetQuota || 0) > 0);
                if (!qtyRows.length) return 0;
                return Math.round(qtyRows.reduce((s, r) => s + Number(r.targetQuota || 0), 0) / qtyRows.length);
            },

            get isProductionInfoComplete() {
                if (!this.userSession || this.isImpersonating) return true;
                if (!this.isProductionMandatoryForMember(this.userSession)) return true;
                const logs = this.getActiveProductionLogs();
                if (!logs.length) return false;
                const hasOutput = logs.some(r => Number(r.volume || 0) > 0 || Number(r.hoursWorked || 0) > 0);
                return hasOutput && logs.every(r => String(r.client || '').trim() && String(r.workstream || '').trim());
            },

            get punchOutBlockedReason() {
                if (this.isProductionInfoComplete) return '';
                return 'Complete Dept, Client, Workstream, and Volume (or Hours + Remark) in Production Log before Punch Out.';
            },

            getQuotaKey(client, workstream, dept = '') {
                const c = String(client || '').trim();
                const w = String(workstream || '').trim();
                const d = String(dept || '').trim();
                return d ? `${d}::${c}::${w}` : `${c}::${w}`;
            },

            getTargetQuota(client, workstream, dept = '') {
                const c = String(client || '').trim();
                const w = String(workstream || '').trim();
                const d = String(dept || '').trim();
                if (!c || !w) return 0;
                if (d) {
                    const deptKey = `${d}::${c}::${w}`;
                    if (this.targetQuotas && Object.prototype.hasOwnProperty.call(this.targetQuotas, deptKey)) {
                        return Number(this.targetQuotas[deptKey] ?? 0);
                    }
                    // Case-insensitive match fallback
                    const targetLow = deptKey.toLowerCase();
                    for (const [k, v] of Object.entries(this.targetQuotas || {})) {
                        if (String(k).toLowerCase() === targetLow) return Number(v ?? 0);
                    }
                }
                const legacyKey = `${c}::${w}`;
                return Number(this.targetQuotas?.[legacyKey] ?? 0);
            },

            formatQuotaKeyLabel(key) {
                const parts = String(key || '').split('::');
                return parts.length === 3 ? `[${parts[0]}] ${parts[1]} · ${parts[2]}` : parts.join(' · ');
            },

            isLegacyQuotaKey(key) {
                return String(key || '').split('::').length !== 3;
            },

            addWorkstream() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const name = String(this.newWorkstreamName || '').trim();
                if (!name) return this.showNote('Enter a workstream name', 'error');
                if (this.workstreams.some(w => w.toLowerCase() === name.toLowerCase())) {
                    return this.showNote('Workstream already exists', 'error');
                }
                this.workstreams = [...this.workstreams, name];
                try { localStorage.setItem('rc_workstreams', JSON.stringify(this.workstreams)); } catch {}
                this.upsertConfigCloud('workstreams', this.workstreams);
                this.newWorkstreamName = '';
                this.showNote('Workstream added', 'success');
            },

            async removeWorkstream(name) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const inQuotas = Object.keys(this.targetQuotas || {}).some(k => {
                    const parts = k.split('::');
                    const ws = parts.length === 3 ? parts[2] : parts[1];
                    return ws === name;
                });
                if (inQuotas) {
                    return this.showNote(`Cannot remove "${name}": used in Target Quotas. Remove those quotas first.`, 'error', 7000);
                }
                if (this.isDeleteBlocked(name, await this.getConfigUsage('workstream', name))) return;
                this.workstreams = this.workstreams.filter(w => w !== name);
                try { localStorage.setItem('rc_workstreams', JSON.stringify(this.workstreams)); } catch {}
                this.upsertConfigCloud('workstreams', this.workstreams);
                this.showNote('Workstream removed', 'success');
            },

            addClient() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const name = (this.newClientName || '').trim();
                if (!name || this.clients.some(c => c.toLowerCase() === name.toLowerCase())) return;
                this.clients = [...this.clients, name];
                try { localStorage.setItem('rc_clients', JSON.stringify(this.clients)); } catch {}
                this.upsertConfigCloud('clients', this.clients);
                this.newClientName = '';
                this.showNote('Client added', 'success');
            },

            async removeClient(name) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const inQuotas = Object.keys(this.targetQuotas || {}).some(k => {
                    const parts = k.split('::');
                    const cl = parts.length === 3 ? parts[1] : parts[0];
                    return cl === name;
                });
                if (inQuotas) {
                    return this.showNote(`Cannot remove "${name}": used in Target Quotas. Remove those quotas first.`, 'error', 7000);
                }
                if (this.isDeleteBlocked(name, await this.getConfigUsage('client', name))) return;
                this.clients = this.clients.filter(c => c !== name);
                try { localStorage.setItem('rc_clients', JSON.stringify(this.clients)); } catch {}
                this.upsertConfigCloud('clients', this.clients);
                this.showNote('Client removed', 'success');
            },

            editTargetQuota(key, val) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const parts = String(key || '').split('::');
                this.editingQuotaKey = key;
                if (parts.length === 3) {
                    this.quotaDraft = { dept: parts[0], client: parts[1], workstream: parts[2], quota: Number(val || 0) };
                } else {
                    this.quotaDraft = { dept: '', client: parts[0] || '', workstream: parts[1] || '', quota: Number(val || 0) };
                }
            },

            cancelEditTargetQuota() {
                this.editingQuotaKey = '';
                this.quotaDraft = { dept: '', client: '', workstream: '', quota: 0 };
            },

            saveTargetQuota() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const { dept, client, workstream, quota } = this.quotaDraft || {};
                if (!dept) return this.showNote('Select a Department', 'error');
                if (!client || !workstream) return this.showNote('Select both Client and Workstream', 'error');
                const key = this.getQuotaKey(client, workstream, dept);
                const next = { ...(this.targetQuotas || {}) };
                if (this.editingQuotaKey && this.editingQuotaKey !== key) {
                    delete next[this.editingQuotaKey];
                }
                next[key] = Math.max(0, Number(quota || 0));
                this.targetQuotas = next;
                this.editingQuotaKey = '';
                this.quotaDraft = { dept, client, workstream: '', quota: 0 };
                try { localStorage.setItem('rc_target_quotas', JSON.stringify(this.targetQuotas)); } catch {}
                this.upsertConfigCloud('target_quotas', this.targetQuotas);
                this.showNote('Target quota saved', 'success');
            },

            removeTargetQuota(key) {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                if (!key || !Object.prototype.hasOwnProperty.call(this.targetQuotas || {}, key)) return;
                const next = { ...(this.targetQuotas || {}) };
                delete next[key];
                this.targetQuotas = next;
                if (this.editingQuotaKey === key) this.cancelEditTargetQuota();
                try { localStorage.setItem('rc_target_quotas', JSON.stringify(this.targetQuotas)); } catch {}
                this.upsertConfigCloud('target_quotas', this.targetQuotas);
                this.showNote('Target quota removed', 'success');
            },

            resetProductionForm() {
                this.editingProdId = null;
                const rosterDept = this.getEmployeeRosterDept(this.userSession);
                this.productionForm = {
                    date: this.getActiveShiftDate(),
                    dept: rosterDept,
                    client: '',
                    workstream: '',
                    volume: '',
                    hoursPart: '',
                    minsPart: '',
                    notes: ''
                };
                if (rosterDept) this.onProdDeptChange(true);
            },

            startEditProductionLog(log) {
                if (!this.canEditProductionLog(log)) {
                    const st = String(log?.status || '').toLowerCase();
                    if (st === 'approved') return this.showNote('Approved logs are locked and cannot be edited.', 'error');
                    if (this.isActiveShiftPunchedOut) return this.showNote('Shift already punched out — logs can no longer be edited.', 'error');
                    return this.showNote('This production log cannot be edited.', 'error');
                }
                const totalMins = Math.round(Number(log.hoursWorked || 0) * 60);
                this.editingProdId = log.id;
                this.productionForm = {
                    date: log.workDate || this.getActiveShiftDate(),
                    dept: log.dept || this.getEmployeeRosterDept(this.userSession),
                    client: log.client || '',
                    workstream: log.workstream || '',
                    volume: log.volume ?? '',
                    hoursPart: totalMins > 0 ? Math.floor(totalMins / 60) : '',
                    minsPart: totalMins > 0 ? (totalMins % 60) : '',
                    notes: log.notes || ''
                };
                if (typeof this.go === 'function' && this.workPane !== 'day') this.go('entry');
                setTimeout(() => document.getElementById('entry')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
            },

            cancelEditProductionLog() {
                this.resetProductionForm();
            },

            async deleteProductionLog(logId) {
                const target = (this.productionLogs || []).find(p => p.id === logId);
                if (!this.canEditProductionLog(target) || String(target?.status || '').toLowerCase() === 'rejected') {
                    return this.showNote('This production log cannot be deleted.', 'error');
                }
                if (this.prodBusy) return;
                this.prodBusy = true;
                try {
                    const { error } = await this.supabase
                        .from('production_logs')
                        .delete()
                        .eq('id', logId)
                        .eq('member_id', this.userSession.id)
                        .neq('status', 'approved');
                    if (error) throw error;
                    this.productionLogs = (this.productionLogs || []).filter(p => p.id !== logId);
                    if (this.editingProdId === logId) this.resetProductionForm();
                    this.showNote('Production log removed', 'success');
                } catch (e) {
                    logDebug('production_logs delete failed:', e?.message);
                    this.showNote(`Failed to delete log: ${e?.message || 'Try again'}`, 'error');
                } finally {
                    this.prodBusy = false;
                }
            },

            async submitProductionLog() {
                if (!this.userSession || this.isImpersonating || this.prodBusy) return;
                const f = this.productionForm || {};
                const editingRow = this.editingProdId
                    ? (this.productionLogs || []).find(p => p.id === this.editingProdId)
                    : null;
                const workDate = editingRow?.workDate || this.getActiveShiftDate();
                const isRejectedResubmit = String(editingRow?.status || '').toLowerCase() === 'rejected';

                if (this.isDateLocked?.(workDate)) {
                    return this.showNote('Payroll month is locked — production logs cannot be modified.', 'error');
                }
                if (workDate === this.getActiveShiftDate() && this.isActiveShiftPunchedOut && !isRejectedResubmit) {
                    return this.showNote('Shift already punched out — production logs can only be edited prior to punch out.', 'error');
                }

                const chosenDept = String(f.dept || '').trim();
                const chosenClient = String(f.client || '').trim();
                const chosenWorkstream = String(f.workstream || '').trim();
                const notes = String(f.notes || '').trim();

                if (!chosenDept || !chosenClient || !chosenWorkstream) {
                    return this.showNote('Department, Client, and Workstream are required.', 'error');
                }
                const allowedWs = this.getWorkstreamsForDept(chosenDept, chosenClient);
                const matchesEditingCombo = Boolean(
                    editingRow &&
                    String(editingRow.dept || '') === chosenDept &&
                    String(editingRow.client || '') === chosenClient &&
                    String(editingRow.workstream || '') === chosenWorkstream
                );
                if (!matchesEditingCombo && !allowedWs.includes(chosenWorkstream)) {
                    return this.showNote('Selected Client & Workstream is not configured for this department in Target Quotas.', 'error');
                }

                // Req 3: Optional Hours (0-24) and Mins (0-59), no auto-fill, no 0.5 step
                const hStr = String(f.hoursPart ?? '').trim();
                const mStr = String(f.minsPart ?? '').trim();
                const rawHrs = hStr === '' ? 0 : Number(hStr);
                const rawMins = mStr === '' ? 0 : Number(mStr);
                if (!Number.isInteger(rawHrs) || rawHrs < 0 || rawHrs > 24 || !Number.isInteger(rawMins) || rawMins < 0 || rawMins > 59) {
                    return this.showNote('Enter whole Hours (0–24) and Mins (0–59).', 'error');
                }
                const totalEnteredMins = rawHrs * 60 + rawMins;
                if (totalEnteredMins > 1440) {
                    return this.showNote('Total time spent cannot exceed 24 hours.', 'error');
                }
                const hoursWorked = totalEnteredMins > 0 ? Number((totalEnteredMins / 60).toFixed(4)) : 0;

                // Req 6: Hours provided -> remark mandatory, volume optional (>= 0); else volume must be > 0
                const vStr = String(f.volume ?? '').trim();
                const rawVol = vStr === '' ? 0 : Math.round(Number(vStr));
                if (!Number.isFinite(rawVol) || rawVol < 0) {
                    return this.showNote('Volume cannot be negative.', 'error');
                }
                if (hoursWorked > 0) {
                    if (!notes) {
                        return this.showNote('Remark is required whenever Hours / Mins spent is entered.', 'error');
                    }
                } else if (rawVol <= 0) {
                    return this.showNote('Enter a positive Volume, or enter Hours / Mins spent with a Remark.', 'error');
                }

                const matchingPair = (this.productionLogs || []).find(
                    p => (p.memberId || p.member_id) === this.userSession.id &&
                         (p.workDate || p.work_date) === workDate &&
                         String(p.dept || '') === chosenDept &&
                         String(p.client || '') === chosenClient &&
                         String(p.workstream || '') === chosenWorkstream
                );
                if (editingRow && matchingPair && matchingPair.id !== editingRow.id) {
                    return this.showNote('An entry for this Dept, Client & Workstream already exists today. Edit that entry directly.', 'error');
                }
                const existing = editingRow || matchingPair || null;

                // Req 4: Lock approved rows; reset rejected rows to pending on resubmit
                const prevStatus = String(existing?.status || '').toLowerCase();
                if (prevStatus === 'approved') {
                    return this.showNote('Approved production logs are locked and cannot be edited.', 'error');
                }
                const nextStatus = 'pending';

                // Req 5 & 6: Partial-shift pro-rated quota + hours-first %
                const effQuota = this.getEffectiveTargetQuota(chosenClient, chosenWorkstream, chosenDept, this.userSession, workDate);
                const shiftCtx = this.getShiftTargetContext(this.userSession, workDate);
                const rawPct = hoursWorked > 0
                    ? (shiftCtx.requiredHours > 0 ? (hoursWorked / shiftCtx.requiredHours) * 100 : 0)
                    : (effQuota > 0 ? (rawVol / effQuota) * 100 : 0);
                const accuracyPct = Number(Math.min(100, Math.max(0, rawPct)).toFixed(2));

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
                    dept: chosenDept,
                    workDate,
                    client: chosenClient,
                    workstream: chosenWorkstream,
                    volume: rawVol,
                    targetQuota: effQuota,
                    accuracyPct,
                    hoursWorked,
                    notes,
                    status: nextStatus,
                    managerRemark: '',
                    reviewedByName: '',
                    reviewedAt: '',
                    createdAt
                };

                this.prodBusy = true;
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
                        status: entry.status,
                        manager_remark: null,
                        reviewed_by_name: null,
                        reviewed_at: null
                    }, { onConflict: 'id' });
                    if (error) throw error;

                    this.productionLogs = [
                        entry,
                        ...(this.productionLogs || []).filter(p => p.id !== entry.id)
                    ];
                    this.resetProductionForm();
                    this.syncError = false;
                    this.showNote(
                        prevStatus === 'rejected'
                            ? 'Production log resubmitted for manager review'
                            : (existing ? 'Production log updated' : 'Production log saved'),
                        'success'
                    );
                } catch (e) {
                    logDebug('production_logs upsert failed:', e?.message);
                    this.syncError = true;
                    this.showNote(`Failed to save production log: ${e?.message || 'Check console'}`, 'error');
                } finally {
                    this.prodBusy = false;
                }
            },

            async fetchProductionLogs(batch = rcReadBatch(this)) {
                try {
                    const s = rcScope(this);
                    const ids = s.can('reviewWork') && !this.isImpersonating ? s.team : s.forFeature('entry');
                    const data = await rcScopedRead(this, batch, 'production_logs', ids, { order: 'work_date', limit: 300 });
                    const error = data === null;
                    if (!batch.active()) return;
                    if (error) { this.extendedFailed = true; return; }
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
                } catch (e) {
                    this.extendedFailed = true;
                    batch.flag('production_logs', e);
                    logDebug('fetchProductionLogs error:', e?.message);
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
                        const homeDept = this.resolveMember?.(p.memberId)?.dept;
                        return p.dept === actor?.dept || homeDept === actor?.dept;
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

            get productionPeople() {
                return this.members.filter(m => this.isSuperUser ? rcMatch(this.prodReviewDept, m.dept) : m.dept === this.activeAuthSession?.dept);
            },

            get filteredTeamProductionLogs() {
                const start = this.prodRangeStart || '';
                const end = this.prodRangeEnd || '';
                const statusFilter = this.prodReviewFilter || 'all';
                const deptFilter = this.isSuperUser ? this.prodReviewDept : '';
                const memberFilter = this.prodReviewMember;
                const q = String(this.prodReviewSearch || '').trim().toLowerCase();
                return (this.teamProductionLogs || []).filter(p => {
                    const d = String(p.workDate || '');
                    if (start && d < start) return false;
                    if (end && d > end) return false;
                    if (!rcMatch(deptFilter, p.dept)) return false;
                    if (!rcMatch(memberFilter, p.memberId || p.member_id)) return false;
                    const st = String(p.status || 'pending').toLowerCase();
                    if (!rcMatch(statusFilter, st)) return false;
                    if (q) {
                        const hay = [p.memberName, p.empId, p.client, p.workstream, p.notes, p.managerRemark, p.dept]
                            .map(v => String(v || '').toLowerCase())
                            .join(' ');
                        if (!hay.includes(q)) return false;
                    }
                    return true;
                });
            },

            _computeProdKpis(rows) {
                let totalVolume = 0;
                let totalTarget = 0;
                let totalHours = 0;
                let pendingCount = 0;
                let approvedCount = 0;
                let rejectedCount = 0;
                const dayTotals = new Map();

                for (const p of rows) {
                    totalVolume += Number(p.volume || 0);
                    totalTarget += Number(p.targetQuota || 0);
                    totalHours += Number(p.hoursWorked || 0);

                    const st = String(p.status || 'pending').toLowerCase();
                    if (st === 'approved') approvedCount++;
                    else if (st === 'rejected') rejectedCount++;
                    else pendingCount++;

                    const pct = this.getProductionRowTargetPct(p);
                    const dayKey = `${p.memberId || p.member_id}|${p.workDate || p.work_date}`;
                    dayTotals.set(dayKey, (dayTotals.get(dayKey) || 0) + pct);
                }

                const dayPcts = [...dayTotals.values()];
                const avgTargetPct = dayPcts.length
                    ? Number((dayPcts.reduce((a, b) => a + b, 0) / dayPcts.length).toFixed(1))
                    : 0;

                return {
                    totalLogs: rows.length,
                    pendingCount,
                    approvedCount,
                    rejectedCount,
                    totalVolume,
                    totalTarget,
                    totalHours: Number(totalHours.toFixed(4)),
                    avgTargetPct,
                    avgAccuracy: avgTargetPct
                };
            },

            get myProdKpis() {
                return this._computeProdKpis(this.filteredMyProductionLogs || []);
            },

            get prodReviewKpis() {
                return this._computeProdKpis(this.filteredTeamProductionLogs || []);
            },

            async exportProdLogExcel() {
                const rows = this.filteredTeamProductionLogs || [];
                if (!rows.length) return this.showNote('No production logs to export', 'error');
                const xlsxReady = window.RCUtils?.ensureXLSX ? await window.RCUtils.ensureXLSX() : !!window.XLSX;
                if (!xlsxReady) return this.showNote('Failed to load Excel engine', 'error');
                const exportRows = rows.map(p => ({
                    'Date': p.workDate,
                    'Emp ID': p.empId || '',
                    'Employee': p.memberName || '',
                    'Department': p.dept || '',
                    'Client': p.client || '',
                    'Workstream': p.workstream || '',
                    'Volume': Number(p.volume || 0),
                    'Target': Number(p.targetQuota || 0),
                    'Time Spent': this.formatHoursMins(p.hoursWorked),
                    'Basis': this.getProductionRowBasis(p) === 'hours' ? 'Hours' : 'Qty',
                    'Target %': this.getProductionRowTargetPct(p),
                    'Status': (p.status || 'pending').toUpperCase(),
                    'User Remark': p.notes || '',
                    'Manager Remark': p.managerRemark || '',
                    'Reviewed By': p.reviewedByName || ''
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
                const actorId = this.activeAuthSession?.id;
                const eligible = (this.filteredTeamProductionLogs || []).filter(p =>
                    this.prodSelectedIds.includes(p.id) &&
                    !this.isDateLocked?.(p.workDate) &&
                    (this.isAdminAuthenticated || p.memberId !== actorId)
                );
                const ids = eligible.map(p => p.id);
                if (!ids.length) {
                    return this.showNote('No eligible (unlocked / non-self) logs selected', 'error');
                }
                const reviewer = this.getLeaveReviewerInfo();
                const reviewedAt = new Date().toISOString();
                const idSet = new Set(ids);

                try {
                    const patch = { status, reviewed_by_name: reviewer.name, reviewed_at: reviewedAt };
                    if (managerRemark) patch.manager_remark = managerRemark;
                    const { error } = await this.supabase.from('production_logs').update(patch).in('id', ids);
                    if (error) throw error;

                    this.productionLogs = (this.productionLogs || []).map(p =>
                        idSet.has(p.id)
                            ? { ...p, status, managerRemark: managerRemark || p.managerRemark || '', reviewedByName: reviewer.name, reviewedAt }
                            : p
                    );
                    await this.recordAuditLog('PRODUCTION_BULK_REVIEW', { id: 'PRODUCTION', name: ids.length + ' production logs' }, 'status', '', status);
                    this.prodSelectedIds = [];
                    this.syncError = false;
                    this.showNote(`Bulk ${status} applied to ${ids.length} log(s)`, 'success');
                } catch (e) {
                    logDebug('bulkReviewProductionLogs error:', e?.message);
                    this.syncError = true;
                    this.showNote(`Cloud sync failed: ${e?.message || 'check RLS/columns'}`, 'error');
                }
            },

            async reviewProductionLog(logId, status, managerRemark = '') {
                if (!this.isAdminAuthenticated && !this.isManagerOrLead) {
                    return this.showNote('Manager permission required', 'error');
                }
                const row = (this.productionLogs || []).find(p => p.id === logId);
                if (!row) return;
                if (!this.isAdminAuthenticated && row.memberId === this.activeAuthSession?.id) {
                    return this.showNote('You cannot approve or reject your own production log.', 'error');
                }
                if (this.isDateLocked?.(row.workDate)) {
                    return this.showNote('Cannot review logs in a locked payroll month.', 'error');
                }
                const reviewer = this.getLeaveReviewerInfo();
                const reviewedAt = new Date().toISOString();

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

                    this.productionLogs = (this.productionLogs || []).map(p =>
                        p.id === logId
                            ? { ...p, status, managerRemark, reviewedByName: reviewer.name, reviewedAt }
                            : p
                    );
                    await this.recordAuditLog('PRODUCTION_REVIEW', { id: row.memberId || logId, name: row.memberName || 'Production log' }, 'status', '', status, row.workDate);
                    this.showNote(`Production log ${status}`, 'success');
                } catch (e) {
                    logDebug('reviewProductionLog error:', e?.message);
                    this.syncError = true;
                    this.showNote(`Cloud sync failed: ${e?.message || 'check RLS/columns'}`, 'error');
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
                return ids.map(id=>{
                    const key=rcClean(id);
                    const matches=this.members.filter(m=>key&&(rcClean(m.id)===key||rcClean(m.empId)===key));
                    return matches.length===1?matches[0].name:'Unassigned';
                });
            },

            getManagerName(memberOrIds) {
                return this.getManagerNames(memberOrIds).join(', ');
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
                if(!await this.upsertConfigCloud('locked_months',this.lockedMonths))return;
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
            auditBusy:false,auditReadIssue:'',auditFailures:[],auditActions:'',auditActors:'',auditVersion:0,auditReadToken:0,
            resetAuditState(keepFailures=false){
                this.auditVersion++;this.auditReadToken++;this.auditBusy=false;
                this.auditLogs=[];this.auditReadIssue='';if(!keepFailures)this.auditFailures=[];
                this.auditActions='';this.auditActors='';this.auditSearch='';
            },
            get mayReadAudit(){return !this.isImpersonating&&rcScope(this).can('audit')},
            auditMessage(error){
                const code=String(error?.code||'');
                const reason=({
                    '42501':'Access denied. Check database permissions for audit_logs.',
                    'PGRST205':'The audit_logs table is unavailable.',
                    '42P01':'The audit_logs table is unavailable.',
                    'PGRST204':'The audit_logs columns do not match this app.',
                    '42703':'The audit_logs columns do not match this app.',
                    '22P02':'An audit field has the wrong database type.',
                    '23502':'A required audit field is missing.',
                    '23503':'An audit reference was rejected.',
                    '23505':'An entry already exists. Refresh to verify it.'
                })[code]||'Check the connection and audit table settings.';
                return reason+(/^(?:[0-9A-Z]{5}|PGRST\d+)$/.test(code)?' ('+code+')':'');
            },
            async refreshAudit(batch=rcReadBatch(this)){
                if(!this.mayReadAudit){this.resetAuditState(true);return true}
                const token=++this.auditReadToken,version=this.auditVersion;
                this.auditBusy=true;
                try{
                    const {data,error}=await batch.read('audit_logs',()=>this.supabase.from('audit_logs').select('*').order('created_at',{ascending:false}).limit(200));
                    if(!batch.active()||token!==this.auditReadToken||!this.mayReadAudit)return false;
                    if(error||!Array.isArray(data)){
                        this.auditReadIssue='Unable to load audit history. '+this.auditMessage(error);
                        return false;
                    }
                    // A slower list response must not overwrite a newer confirmed insert.
                    if(version!==this.auditVersion)return this.refreshAudit(batch);
                    this.auditReadIssue=!data.length&&this.auditLogs.length?'Previously saved entries are no longer visible. Check audit read permissions.':'';
                    this.auditLogs=data;
                    const ids=new Set(data.map(row=>String(row.id)));
                    this.auditFailures=this.auditFailures.filter(f=>!ids.has(String(f.entry.id)));
                    return true;
                }finally{if(token===this.auditReadToken)this.auditBusy=false}
            },
            async recordAuditLog(action,targetMember,fieldChanged,oldVal,newVal,logDate=''){
                if(this.isImpersonating||(!this.activeAuthSession&&!this.isAdminAuthenticated))return false;
                const actor=this.getLeaveReviewerInfo();
                let day=logDate||this.currentDate||this.initialToday;
                if(/^\d{4}-\d{2}$/.test(day))day+='-01';
                const entry={
                    id:genId(),actor_id:actor.empId||this.activeAuthSession?.id||'ADMIN',
                    actor_name:actor.name,actor_role:actor.role,target_member_id:targetMember?.id||'',
                    target_name:targetMember?.name||'',action,field_changed:fieldChanged||'',
                    old_value:String(oldVal??''),new_value:String(newVal??''),log_date:day,
                    created_at:new Date().toISOString()
                };
                return this.writeAuditEntry(entry);
            },
            _auditUsesIdentity: null,
            async writeAuditEntry(entry){
                const owner=this.sessionScope;
                try{
                    let savedRow=entry;
                    let payload=this._auditUsesIdentity?(({id,...rest})=>rest)(entry):entry;
                    let res=await this.supabase.from('audit_logs').insert(payload).select('id').single();
                    // Some deployments use an identity column instead of app-generated IDs.
                    const identity=res.error?.code==='428C9'||(res.error?.code==='22P02'&&/integer|bigint/i.test(res.error.message||'')&&String(res.error.message).includes(entry.id));
                    if(!this._auditUsesIdentity&&identity){
                        this._auditUsesIdentity=true;
                        const {id,...row}=entry;
                        res=await this.supabase.from('audit_logs').insert(row).select('id').single();
                    }
                    if(res.error)throw res.error;
                    if(res.data?.id!=null)savedRow={...entry,id:res.data.id};
                    if(this.sessionScope!==owner)return true;
                    this.auditFailures=this.auditFailures.filter(f=>f.entry.id!==entry.id);
                    if(this.mayReadAudit){
                        this.auditVersion++;
                        this.auditLogs=[savedRow,...this.auditLogs.filter(a=>a.id!==savedRow.id)].slice(0,200);
                    }
                    return true;
                }catch(err){
                    if(this.sessionScope!==owner)return false;
                    const message=this.auditMessage(err);
                    this.auditFailures=[...this.auditFailures.filter(f=>f.entry.id!==entry.id),{entry,message}];
                    this.showNote('Audit save unconfirmed. '+message,'error');
                    return false;
                }
            },
            auditRetrying:false,
            async retryAudit(){
                if(this.auditRetrying||this.isImpersonating||(!this.activeAuthSession&&!this.isAdminAuthenticated))return;
                const owner=this.sessionScope;
                this.auditRetrying=true;
                try{
                    if(this.mayReadAudit)await this.refreshAudit();
                    for(const f of [...this.auditFailures]){
                        if(owner!==this.sessionScope||this.isImpersonating)return;
                        if(!await this.writeAuditEntry(f.entry))break;
                    }
                    if(this.sessionScope===owner&&!this.auditFailures.length)this.showNote('Audit changes saved','success',2000);
                }finally{this.auditRetrying=false}
            },
            get filteredAuditLogs(){
                if(!this.mayReadAudit)return [];
                const q=this.auditSearch.trim().toLowerCase();
                return this.auditLogs.filter(a=>rcMatch(this.auditActions,a.action)&&rcMatch(this.auditActors,a.actor_name)&&
                    (!q||[a.actor_name,a.actor_role,a.target_name,a.action,a.field_changed,a.old_value,a.new_value,a.log_date]
                        .some(v=>String(v??'').toLowerCase().includes(q))));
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
                const member=this.leaveOwner(req.empId), dept=String(member?.dept||'').trim().toLowerCase();
                if(!dept||!this.canReviewLeave(req))return [];
                return this.leaveRequests.flatMap(other=>{
                    if(other.id===req.id||other.status!=='approved'||other.startDate>req.endDate||other.endDate<req.startDate)return [];
                    const person=this.leaveOwner(other.empId);
                    return person&&person.id!==member.id&&String(person.dept||'').trim().toLowerCase()===dept?[person.name]:[];
                });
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
                    const {error}=await this.supabase.from('employee_checklists').upsert({
                        member_id: memberId, tasks, updated_at: new Date().toISOString()
                    });
                    if(error)throw error;
                } catch (e) {
                    this.syncError=true;this.showNote('Checklist save unconfirmed. Check table access.','error');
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
                const s=rcScope(this);
                const fetchFor=async(table,ids,order,extra={})=>{
                    const data=await rcScopedRead(this,batch,table,ids,{order,...extra});
                    if(data===null&&batch.active())this.extendedFailed=true;
                    return data;
                };
                const [audits,comps,docs,checks,kudos,acks]=await Promise.all([
                    this.refreshAudit(batch),
                    fetchFor('comp_off_requests',s.payroll&&this.payInputs?s.team:[],'requested_at',{status:'approved',fields:'id,member_id,work_date,request_kind,hours,status'}),
                    fetchFor('employee_documents',s.forFeature('documents',s.roster),'created_at'),
                    fetchFor('employee_checklists',s.forFeature('checklists',true),null,{fields:'member_id,tasks'}),
                    fetchFor('kudos_feed',s.can('recognition')?null:[],'created_at'),
                    fetchFor('policy_acknowledgements',s.forFeature('policies',s.can('comms')),'acknowledged_at')
                ]);
                if(!batch.active())return;
                if(!this.isImpersonating)this.payHistoryReadError=comps===null;
                if(!audits&&this.mayReadAudit)this.extendedFailed=true;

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

                if (checks) {
                    const map = {};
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

        app.syncInitialConfig = async function (authId,master=false,setupId=null) {
            this.members=[];this.directoryLoaded=false;this.roleAccess={};
            await orig.syncInitialConfig.call(this,authId,master,setupId);
            if(!this.directoryLoaded)return;
            try {
                const [{ data: cData, error: cErr }, { data: mData, error: mErr }] = await Promise.all([
                    this.supabase
                        .from('system_config')
                        .select('key, value')
                        .in('key', ['locked_months', 'trusted_office_ips', 'webhook_config', 'policy_version', 'member_managers']),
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

        app.markAttendance = async function (id, s, dateKey = this.currentDate) {
            if (this.isDateLocked(dateKey)) return this.showNote(`Month ${String(dateKey).slice(0, 7)} is locked for payroll`, 'error');
            const prev = this.attendanceData[dateKey]?.[id] || '';
            const owner=this.sessionScope;
            const ok=await orig.markAttendance.call(this, id, s, dateKey);
            if (ok===true && owner===this.sessionScope && prev !== s) {
                await this.recordAuditLog('ATTENDANCE_EDIT', this.resolveMember(id), 'status', prev || 'none', s || 'cleared', dateKey);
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

        app.submitLeave = function () {
            const beforeLen = this.leaveRequests.length;
            orig.submitLeave.call(this);
            if (this.leaveRequests.length > beforeLen && this.webhookConfig?.enabled && this.webhookConfig?.notifyLeaves) {
                const req = this.leaveRequests[0];
                this.sendWebhookAlert('New Time-Off Request', `${req.name} requested ${req.type.toUpperCase()} (${req.startDate} to ${req.endDate}). Reason: ${req.reason}`);
            }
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
            const former=this.isEditing?this.members.find(m=>m.id===this.newMember.id):null;
            const changed=!former||JSON.stringify(this.normalizeManagerIds(former))!==JSON.stringify(this.normalizeManagerIds(this.newMember));
            if(changed&&rcManagerLoop(this.newMember,this.members)){
                this.showNote('This manager assignment creates a reporting loop. Choose another manager.','error');
                return;
            }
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

    // HR records stay in authorized in-memory views. Remove stale legacy caches.
    try{
        for(const key of Object.keys(localStorage))if(key.startsWith('rc_hrv2_')||key==='rc_production_logs')localStorage.removeItem(key);
    }catch{}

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
            memberProfiles: {},
            ctcSchedules: [],
            editingCtcScheduleId: '',
            jobHistory: [],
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
            performanceGoals: [],
            performanceReviews: [],
            goalForm: { memberId: '', cycle: currentQuarter(), title: '', description: '', dueDate: '' },
            reviewForm: { memberId: '', cycle: currentQuarter(), selfRating: 4, selfFeedback: '' },
            managerReviewDrafts: {},

            // 3. Expenses
            expenseClaims: [],
            expenseForm: { date: '', category: 'Travel', amount: '', currency: 'INR', receiptUrl: '', description: '' },

            // 4. IT Assets
            companyAssets: [],
            assetForm: {
                assetTag: '', assetType: 'Laptop', model: '', serialNumber: '',
                assignedMemberId: '', assignedDate: '', condition: 'Good', status: 'assigned', notes: ''
            },

            // 5. Recruiting / ATS
            jobOpenings: [],
            candidates: [],
            jobForm: { title: '', dept: '', role: '', openings: 1, priority: 'Normal' },
            candidateForm: { jobId: '', fullName: '', email: '', phone: '', rating: 3, notes: '' },

            // 6. Training / LMS
            trainingAssignments: [],
            trainingForm: { targetScope: 'all', memberId: '', dept: '', courseTitle: '', category: 'Compliance', courseUrl: '', dueDate: '' },

            // 7. Pulse Surveys
            pulseSurveys: [],
            pulseResponses: [],
            newSurveyQuestion: '',
            pulseVoteForm: { surveyId: '', score: 5, comment: '', isAnonymous: true },

            // 8. HR Helpdesk
            hrTickets: [],
            ticketForm: { category: 'Payroll', priority: 'Normal', subject: '', description: '', isAnonymous: false },
            ticketResolutionDrafts: {},

            // 9. Payslips (Manual Date-Range Data Feeder) & Shift Swaps
            payslips: [],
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
            companyAddress: 'RevCentric Solutions Pvt. Ltd. · Corporate Office',
            companyAddressDraft: 'RevCentric Solutions Pvt. Ltd. · Corporate Office',

            shiftSwaps: [],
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
                        ...(this.feature('compensation',true)?{base_salary:prevProf.baseSalary||0,currency:prevProf.currency||'INR'}:{}),
                        updated_at: clean.updatedAt
                    });
                }

                if(this.profileSaveFailed){
                    this.memberProfiles={...this.memberProfiles,[targetId]:prevProf};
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
                    baseSalary: this.feature('compensation',true)?Number(this.jobHistoryForm.baseSalary || 0):0,
                    notes: (this.jobHistoryForm.notes || '').trim(),
                    createdBy: this.getLeaveReviewerInfo().name,
                    createdAt: new Date().toISOString()
                };
                this.jobHistory = [rec, ...this.jobHistory];


                if (rec.baseSalary > 0 && this.feature('compensation',true)) {
                    const cur = this.memberProfiles[m.id] || {};
                    const updatedProf = { ...cur, baseSalary: rec.baseSalary, updatedAt: new Date().toISOString() };
                    this.memberProfiles = { ...this.memberProfiles, [m.id]: updatedProf };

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
                return this.expenseClaims.filter(e => e.status === 'pending' && rcEligible(this,'expense_claims',e));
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


                const saved = await this.updateTable('expense_claims', id, { status: newStatus, reviewed_by_name: reviewer, reviewed_at: now });
                if(saved)await this.recordAuditLog(`EXPENSE_${newStatus.toUpperCase()}`, { id: claim.memberId, name: claim.memberName }, 'expense_claims', 'pending', `${newStatus} (${claim.currency} ${claim.amount})`, claim.expenseDate);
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


                cand.stage = 'hired';
                cand.convertedEmpId = suggestedId;
                this.candidates = [...this.candidates];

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
            payReview:null,payBusy:false,payWindowPending:false,hrReading:false,payInputs:false,
            async preparePayInputs(){
                if(this.payInputs||!this.payrollAllowed||this.payWindowPending)return;
                const stamp=rcReadKey(this);
                this.payWindowPending=true;
                try{
                    if(this._syncInFlight)await this._syncInFlight;
                    if(stamp!==rcReadKey(this)||!rcScope(this).payroll)return;
                    this.payInputs=true;
                    await this.syncUserData(true);
                    if(stamp===rcReadKey(this)&&this.payInputs)this.initPayslipFeeder(this.payRoster.find(m=>m.id===this.payslipFeeder.memberId)?.id||this.payRoster[0]?.id);
                }finally{this.payWindowPending=false}
            },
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
                if(!this.payInputs||this.payWindowPending||this.fullSync)return 'Waiting for payroll data to refresh.';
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
                const matchingRoles=Object.keys(source).filter(r=>r.trim().toLowerCase()===String(role||'').trim().toLowerCase());
                const fallback=['approvals','leaveApproval'].includes(id)&&matchingRoles.length===1?source[matchingRoles[0]]:[];
                const grants=source[role]||fallback, group=this.permissionGroups.find(g=>g[0]===id||g[2].some(f=>f[0]===id));
                if(!group)return 0;
                const key=group[0],legacy=['record','members','master','dashboard','summary','hrsuite'].includes(key);
                const base=!Object.keys(source).length&&/manager|lead|admin|hr/i.test(role);
                const cap=k=>grants.includes('v6:'+k+':off')?0:grants.includes('v6:'+k+':read')?1:2;
                let level=legacy?(base||grants.includes(key+'_write')?2:grants.includes(key)?1:0):2;
                if(key==='prodreview'&&!base&&!grants.some(g=>['record','members','master','summary','dashboard','superuser','prodreview'].includes(g)||g.endsWith('_write')))level=0;
                if(key==='payroll'&&!base&&!grants.some(g=>['hrsuite_write','summary_write','master_write','superuser'].includes(g)))level=0;
                if(key==='approvals'&&!base&&!grants.some(g=>['hrsuite_write','record_write','members_write','superuser'].includes(g))){
                    const lead=/(^|[\s_-])lead$/i.test(String(role||'').trim());
                    const leaveOnly=lead&&['approvals','leaveApproval'].includes(id);
                    level=!leaveOnly?0:grants.includes('v6:approvals:enabled')||grants.includes('approvals_write')?2:grants.includes('approvals')?1:0;
                }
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
                if(row?.key==='role_access'){
                    const v=row.value;
                    if(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length&&Object.values(v).every(a=>Array.isArray(a)&&a.every(k=>typeof k==='string'))){
                        this.roleAccess=v;this.ruleReadError=false;
                    }else if(!this.isAdminAuthenticated)this.ruleReadError=true;
                }
            },
            async refreshAccessRules(batch=rcReadBatch(this)){
                const owner=this.sessionScope;
                try{
                    const {data,error}=await batch.read('rules',()=>this.supabase.from('system_config').select('key,value').in('key',['role_access','punch_exempt_periods']));
                    const rules=data?.find?.(row=>row.key==='role_access')?.value;
                    if(error||!Array.isArray(data)||(!this.isAdminAuthenticated&&(!rules||typeof rules!=='object'||Array.isArray(rules)||
                        !Object.keys(rules).length||!Object.values(rules).every(list=>Array.isArray(list)&&list.every(k=>typeof k==='string'))))){
                        batch.flag('rules',error||{});throw new Error('Access rules unavailable');
                    }
                    if(owner!==this.sessionScope||!batch.active())return;
                    if(!this.isAdminAuthenticated&&!Object.keys(rules).some(k=>rcClean(k)===rcClean(this.activeAuthSession?.role))){
                        batch.flag('rules',{code:'42501'});throw Error('Unknown access role');
                    }
                    for(const row of data)if(!this.securitySaving&&!this.punchSaving)this.applyRuleRow(row);
                    this.ruleReadError=false;
                }catch{if(owner===this.sessionScope){this.ruleReadError=true;rcClearPrivate(this)}}
            },

            get pendingShiftSwaps() {
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('record') && !this.hasWriteAccess('members')) return [];
                return this.shiftSwaps.filter(s => s.status === 'pending' && rcEligible(this,'shift_swaps',s));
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


                const saved = await this.updateTable('shift_swaps', id, { status: newStatus, reviewed_by_name: reviewer, reviewed_at: now });
                if(saved)await this.recordAuditLog(`SHIFT_SWAP_${newStatus.toUpperCase()}`, { id: swap.requesterId, name: swap.requesterName }, 'shift_swaps', swap.requesterShift, `Swapped with ${swap.targetName}`, swap.swapDate);
                if (saved) this.showNote(`Shift swap ${newStatus}`, newStatus === 'approved' ? 'success' : 'error');
            },

            saveCompanyAddress() {
                if (!this.hasWriteAccess('master')) return this.showNote('Read-only access for Master Config', 'error');
                const val = String(this.companyAddressDraft || '').trim();
                this.companyAddress = val;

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
            _hrLoadedSections: new Set(),
            hrSectionsForRoute(key) {
                const map = {
                    myprofile: ['profiles'],
                    profile: ['profiles', 'comp'],
                    members: ['profiles', 'comp'],
                    payslips: ['payslips', 'shared'],
                    register: ['payslips', 'shared'],
                    payrun: ['profiles', 'comp', 'payslips', 'expenses', 'shared'],
                    expenses: ['expenses'],
                    swaps: ['swaps'],
                    performance: ['performance'],
                    training: ['training'],
                    assets: ['assets'],
                    engage: ['engage'],
                    recruiting: ['recruiting'],
                    master: ['shared']
                };
                return map[key] || [];
            },
            hrBootSections() {
                const list = ['expenses', 'swaps'];
                const s = rcScope(this);
                if (this.hasHRHubAdminAccess() && s.can('engage')) list.push('engage');
                if ((this.hasHRHubAdminAccess() || this.hasWriteAccess('members')) && s.can('assets')) list.push('assets');
                if (this.payInputs && s.payroll) list.push('profiles', 'comp', 'payslips', 'shared');
                const active = this.view === 'hrsuite'
                    ? (this.hrTab === 'payslips' ? (this.payPane || 'payslips') : this.hrTab)
                    : this.view;
                for (const sec of this.hrSectionsForRoute(active)) {
                    if (!list.includes(sec)) list.push(sec);
                }
                return list;
            },
            async ensureHRSections(sections, force = false) {
                if (!this.supabase || (!this.userSession && !this.isAdminAuthenticated)) return;
                if (!this._hrLoadedSections) this._hrLoadedSections = new Set();
                const needed = (sections || []).filter(sec => force || !this._hrLoadedSections.has(sec));
                if (!needed.length) return;
                if (this._syncInFlight) {
                    await this._syncInFlight;
                    const stillNeeded = needed.filter(sec => force || !this._hrLoadedSections.has(sec));
                    if (!stillNeeded.length) return;
                    await this.syncHRSuiteV2(rcReadBatch(this), stillNeeded);
                    return;
                }
                await this.syncHRSuiteV2(rcReadBatch(this), needed);
            },
            async syncHRSuiteV2(batch=rcReadBatch(this), sections=null) {
                const owner=this.sessionScope,run=++this.hrEpoch;
                const myId=this.userSession?.id||'';
                if(!this._hrLoadedSections)this._hrLoadedSections=new Set();
                const targetSections=sections||[...new Set([...this.hrBootSections(),...this._hrLoadedSections])];
                this.hrReading=true;
                try{
                const [,profs,ctcScheds,hist,goals,revs,exps,assets,jobs,cands,trns,survs,resps,tix,slips,swaps]=await rcHRData(this,batch,targetSections);
                if(!batch.active())return;
                if(this.sessionScope!==owner||this.hrEpoch!==run)return;
                if(profs!==undefined)this.profileRead=profs===null?'failed':profs.some(p=>p.member_id===myId)?'ready':'missing';
                if([profs,ctcScheds,slips,exps].some(x=>x!==undefined))this.payReadError=[profs,ctcScheds,slips,exps].some(x=>x===null);
                this.hrReadError=[profs,ctcScheds,hist,goals,revs,exps,assets,jobs,cands,trns,survs,resps,tix,slips,swaps].some(x=>x===null);
                const sectionOk={
                    profiles:profs!==undefined&&profs!==null&&hist!==null,
                    comp:ctcScheds!==undefined&&ctcScheds!==null,
                    performance:goals!==undefined&&goals!==null&&revs!==null,
                    expenses:exps!==undefined&&exps!==null,
                    assets:assets!==undefined&&assets!==null,
                    recruiting:jobs!==undefined&&jobs!==null&&cands!==null,
                    training:trns!==undefined&&trns!==null,
                    engage:survs!==undefined&&survs!==null&&resps!==null&&tix!==null,
                    payslips:slips!==undefined&&slips!==null,
                    swaps:swaps!==undefined&&swaps!==null,
                    shared:targetSections.includes('shared')
                };
                for(const [sec,ok] of Object.entries(sectionOk))if(ok)this._hrLoadedSections.add(sec);
                const applyList = (table, prop, dbRows, mapper) => {
                    if(Array.isArray(dbRows))this[prop]=dbRows.map(mapper);
                };
                if (Array.isArray(profs)) {
                    const map = {};
                    profs.forEach(p => {
                        map[p.member_id] = {
                            email: p.email || '', phone: p.phone || '', address: p.address || '',
                            employmentType: p.employment_type || 'Full-Time', probationEnd: p.probation_end || '',
                            emergencyName: p.emergency_name || '', emergencyRelation: p.emergency_relation || '',
                            emergencyPhone: p.emergency_phone || '', bankName: p.bank_name || '',
                            bankAccountLast4: p.bank_account_last4 || '',
                            bankIfsc: p.bank_ifsc ?? '',
                            uanNumber: p.uan_number ?? '',
                            taxId: p.tax_id || '',
                            baseSalary: Number(p.base_salary || 0), currency: p.currency || 'INR',
                            basicPay: Number(p.basic_pay ?? 0),
                            hraPay: Number(p.hra_pay ?? 0),
                            specialAllowance: Number(p.special_allowance ?? 0),
                            otherAllowance: Number(p.other_allowance ?? 0),
                            employerContribution: Number(p.employer_contribution ?? 0),
                            pfDeduction: Number(p.pf_deduction ?? 0),
                            esiDeduction: Number(p.esi_deduction ?? 0),
                            ptDeduction: Number(p.pt_deduction ?? 0),
                            tdsDeduction: Number(p.tds_deduction ?? 0),
                            otherDeduction: Number(p.other_deduction ?? 0),
                            pfEnabled: p.pf_enabled !== undefined ? !!p.pf_enabled : true,
                            esiEnabled: p.esi_enabled !== undefined ? !!p.esi_enabled : true,
                            ptEnabled: p.pt_enabled !== undefined ? !!p.pt_enabled : true
                        };
                    });
                    this.memberProfiles = map;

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
                }));

                applyList('job_history', 'jobHistory', hist, h => ({
                    id: h.id, memberId: h.member_id, memberName: h.member_name, changeType: h.change_type,
                    effectiveDate: h.effective_date, role: h.role, dept: h.dept, baseSalary: Number(h.base_salary || 0),
                    notes: h.notes || '', createdBy: h.created_by || ''
                }));

                applyList('performance_goals', 'performanceGoals', goals, g => ({
                    id: g.id, memberId: g.member_id, memberName: g.member_name, cycle: g.cycle,
                    title: g.title, description: g.description || '', progress: Number(g.progress || 0),
                    status: g.status, dueDate: g.due_date || ''
                }));

                applyList('performance_reviews', 'performanceReviews', revs, r => ({
                    id: r.id, memberId: r.member_id, memberName: r.member_name, dept: r.dept, cycle: r.cycle,
                    selfRating: Number(r.self_rating || 0), selfFeedback: r.self_feedback || '',
                    managerRating: Number(r.manager_rating || 0), managerFeedback: r.manager_feedback || '',
                    reviewerName: r.reviewer_name || '', status: r.status
                }));

                applyList('expense_claims','expenseClaims',exps,r=>rcApprovalRow(this,'expense_claims',r));

                applyList('company_assets', 'companyAssets', assets, a => ({
                    id: a.id, assetTag: a.asset_tag, assetType: a.asset_type, model: a.model,
                    serialNumber: a.serial_number || '', assignedMemberId: a.assigned_member_id || '',
                    assignedMemberName: a.assigned_member_name || '', assignedDate: a.assigned_date || '',
                    returnDate: a.return_date || '', condition: a.condition || 'Good', status: a.status, notes: a.notes || ''
                }));

                applyList('job_openings', 'jobOpenings', jobs, j => ({
                    id: j.id, title: j.title, dept: j.dept, role: j.role,
                    openings: Number(j.openings || 1), priority: j.priority || 'Normal', status: j.status
                }));

                applyList('candidates', 'candidates', cands, c => ({
                    id: c.id, jobId: c.job_id, jobTitle: c.job_title, dept: c.dept, role: c.role,
                    fullName: c.full_name, email: c.email || '', phone: c.phone || '',
                    stage: c.stage, rating: Number(c.rating || 0), notes: c.notes || '', convertedEmpId: c.converted_emp_id || ''
                }));

                applyList('training_assignments', 'trainingAssignments', trns, t => ({
                    id: t.id, memberId: t.member_id, memberName: t.member_name, courseTitle: t.course_title,
                    category: t.category, courseUrl: t.course_url || '', dueDate: t.due_date || '',
                    status: t.status, score: t.score, completedAt: t.completed_at
                }));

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
                }));

                applyList('payslips', 'payslips', slips, p => {
                    const base = Number(p.base_salary || 0);
                    const basic = Number(p.basic_pay ?? 0);
                    const hra = Number(p.hra_pay ?? 0);
                    const special = Number(p.special_allowance ?? 0);
                    const otherAllow = Number(p.other_allowance ?? 0);
                    const employerContrib = Number(p.employer_contribution ?? 0);
                    const pf = Number(p.pf_deduction ?? 0);
                    const esi = Number(p.esi_deduction ?? 0);
                    const pt = Number(p.pt_deduction ?? 0);
                    const tds = Number(p.tds_deduction ?? 0);
                    const otherDed = Number(p.other_deduction ?? 0);
                    const totalTax = Number(p.tax_deduction || (pf + esi + pt + tds + otherDed));
                    const monthlyCtc = Number(p.monthly_ctc ?? (Math.max(base, basic + hra + special + otherAllow) + employerContrib));
                    const annualCtc = Number(p.annual_ctc ?? (monthlyCtc * 12));
                    return {
                        id: p.id, month: p.month,
                        startDate: p.start_date || `${p.month}-01`,
                        endDate: p.end_date || `${p.month}-28`,
                        ctcEffectiveFrom: p.ctc_effective_from || p.start_date || `${p.month}-01`,
                        ctcEffectiveTo: p.ctc_effective_to || '',
                        matchedSlabSummary: p.matched_slab_summary || '',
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
                });

                applyList('shift_swaps','shiftSwaps',swaps,r=>rcApprovalRow(this,'shift_swaps',r));


                if(!this.editingOwn)this.loadProfileForm(this.userSession?.id);
                if(this.view!=='hrsuite'||this.hrTab!=='payslips')this.initPayslipFeeder(this.userSession?.id);
                if (!this.hasHRHubAdminAccess() && !this.hasWriteAccess('members') && this.hrTab === 'profile') this.hrTab = 'myprofile';
                }finally{
                    if(this.hrEpoch===run){this.hrReading=false;this.drainApprovals()}
                }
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
            const account=this.sessionScope;
            if(this._readAccount && this._readAccount!==account){
                // A new login on a shared device cannot reuse the previous user's data.
                rcClearPrivate(this);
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
                        this._syncInFlight=null;this.fullSync=false;this.drainApprovals();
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


;
/* RevCentric Workday | 2 of 4 | celebrations.js */
/* RevCentric 6.1 Hybrid — schedule in Supabase (~1 KB), artwork served statically from GitHub assets/celebrations/ (0 DB image egress). */
window.RevCelebrations=(()=>{
  'use strict';
  const day=86400000, DEFAULT_DIR='assets/celebrations/';
  const areas={login:'Sign-in',workspace:'Workspace',both:'Both screens'};
  const editorMarkup="<div class=\"ct-panel\">\n  <header class=\"ct-top\">\n    <div><h2>Celebration themes</h2><p>Schedule GitHub-hosted backgrounds (assets/celebrations/) for milestones, festivals, or special days with zero database image egress.</p></div>\n    <div class=\"ct-zone\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <circle cx=\"12\" cy=\"12\" r=\"10\" />\n  <path d=\"M12 6v6h4\" />\n</svg> India time <span data-today></span></div>\n  </header>\n  <p data-readonly hidden>View only. A role with Celebrations write access can change this schedule.</p>\n  <p role=\"status\" data-offline hidden></p>\n  <div class=\"ct-layout\">\n    <form class=\"ct-edit rc-card\" novalidate>\n      <div class=\"ct-sub\"><h3 data-heading>New celebration</h3><button type=\"button\" class=\"ct-text\" data-action=\"reset\">Reset</button></div>\n      <fieldset>\n        <label class=\"ct-field\">Celebration name<input type=\"text\" name=\"ctTitle\" autocomplete=\"off\" maxlength=\"70\" placeholder=\"Company anniversary\" required></label>\n        <div class=\"ct-days\">\n          <label class=\"ct-field\">Start date<input type=\"date\" min=\"1900-01-01\" max=\"9999-12-31\" name=\"ctStart\" required></label>\n          <label class=\"ct-field\">End date <small>Optional</small><input type=\"date\" min=\"1900-01-01\" max=\"9999-12-31\" name=\"ctEnd\"></label>\n        </div>\n        <div class=\"ct-repeat\">\n          <label><input type=\"checkbox\" name=\"ctYearly\"> Repeat every year</label>\n          <span data-days></span>\n        </div>\n        <div class=\"ct-field\"><span>Show on</span>\n          <div class=\"ct-choice\" role=\"radiogroup\" aria-label=\"Where to show the celebration\">\n            <label><input type=\"radio\" name=\"ctArea\" value=\"both\" checked>Both</label>\n            <label><input type=\"radio\" name=\"ctArea\" value=\"login\">Sign-in</label>\n            <label><input type=\"radio\" name=\"ctArea\" value=\"workspace\">Workspace</label>\n          </div>\n        </div>\n        <label class=\"ct-field\" data-catalog-wrap hidden>Repository catalog <small>assets/celebrations/catalog.json</small>\n          <select name=\"ctPreset\" aria-label=\"Choose from GitHub celebration catalog\">\n            <option value=\"\">Choose a committed image\u2026</option>\n          </select>\n        </label>\n        <div class=\"ct-field\">Background image path <small>GitHub repo</small>\n          <div style=\"display:flex;gap:8px;align-items:center\">\n            <input type=\"text\" name=\"ctArtPath\" autocomplete=\"off\" maxlength=\"300\" placeholder=\"assets/celebrations/new-year-2027.webp\" aria-label=\"GitHub image path or URL\" style=\"flex:1;min-width:0\" required>\n            <button type=\"button\" class=\"ct-secondary\" data-action=\"loadArt\" style=\"white-space:nowrap\">Preview</button>\n          </div>\n          <div style=\"display:flex;justify-content:space-between;gap:8px;margin-top:4px;font-size:11px;opacity:0.8\">\n            <b data-file style=\"overflow:hidden;text-overflow:ellipsis;white-space:nowrap\">Enter filename or path in assets/celebrations/</b>\n            <small data-size style=\"white-space:nowrap\">WebP, JPG, PNG or GIF</small>\n          </div>\n        </div>\n        <p class=\"ct-info\">Commit compressed images (WebP/JPG under 400 KB) to <code>assets/celebrations/</code> in GitHub. Bare filenames auto-prefix to <code>assets/celebrations/</code>.</p>\n        <label class=\"ct-fit\">Image fit\n          <select name=\"ctFit\" aria-label=\"Image fit\"><option value=\"cover\">Fill and crop</option><option value=\"contain\">Show full image</option></select>\n        </label>\n      </fieldset>\n      <p class=\"ct-message\" data-message role=\"status\" hidden></p>\n      <div class=\"ct-actions\">\n        <button class=\"ct-secondary\" type=\"button\" data-action=\"reset\">Cancel</button>\n        <button type=\"submit\" class=\"ct-primary\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M8 2v3\" />\n  <path d=\"M16 2v3\" />\n  <rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" />\n  <path d=\"M3 9h18\" />\n  <path d=\"m9 15 2 2 4-4\" />\n</svg> <span data-submit>Schedule theme</span></button>\n      </div>\n    </form>\n    <section class=\"ct-preview rc-card\">\n      <div class=\"ct-sub\"><h3>Live preview</h3>\n        <div class=\"ct-segments\" aria-label=\"Preview surface\">\n          <button type=\"button\" data-view=\"login\" aria-pressed=\"true\">Sign-in</button>\n          <button type=\"button\" data-view=\"workspace\" aria-pressed=\"false\">Workspace</button>\n        </div>\n      </div>\n      <div class=\"ct-picture\" data-screen=\"login\">\n        <img data-art alt=\"Background preview\">\n        <div class=\"ct-preview-login\">\n          <div class=\"ct-title\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M10 2.015a3 3 0 0 1 .836 3.216\" />\n  <path d=\"M14.53 8.849c0-.798.37-1.596 1.755-1.596 1.126 0 1.855-.515 1.855-1.684C18.153 2.948 20.6 2 22 2\" />\n  <path d=\"M15 2h.01\" />\n  <path d=\"M21 16h.01\" />\n  <path d=\"M22 11.764a3 3 0 0 0-4.246.247\" />\n  <path d=\"M22 7h.01\" />\n  <path d=\"M3.828 15.828 8.13 20.13\" />\n  <path d=\"m5.46 11.462 7.001 7\" />\n  <path d=\"M6 3h.01\" />\n  <path d=\"M6.591 8.465a1 1 0 0 1 1.585-.249l7.595 7.454a1 1 0 0 1-.341 1.646l-12.134 4.68A1 1 0 0 1 2 20.713L6.54 8.579z\" />\n</svg> <span data-label></span></div>\n          <div class=\"ct-preview-time\"><b data-date></b><div>India <span>New York</span> Chicago</div></div>\n        </div>\n        <div class=\"ct-preview-work\" aria-hidden=\"true\">\n          <div class=\"ct-minihead\"><b>My day</b> <span data-worklabel></span></div>\n          <div><section><b>On duty</b><i>04:18</i><em>Active time</em></section>\n          <section><b>Last 7 days</b><div class=\"ct-miniweek\"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><em>Attendance</em></section></div>\n          <div><section><b>Log production</b><hr><hr></section><section><b>Recent requests</b><hr><hr></section></div>\n        </div>\n      </div>\n      <div class=\"ct-meta\"><span><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M8 2v3\" />\n  <path d=\"M16 2v3\" />\n  <rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" />\n  <path d=\"M3 9h18\" />\n  <path d=\"M8 13h.01\" />\n  <path d=\"M12 13h.01\" />\n  <path d=\"M16 13h.01\" />\n  <path d=\"M8 17h.01\" />\n  <path d=\"M12 17h.01\" />\n  <path d=\"M16 17h.01\" />\n</svg> <b data-when></b></span><span data-where></span>\n        <button type=\"button\" hidden data-action=\"motion\" class=\"ct-motion\">Pause GIF</button>\n      </div>\n      <p class=\"ct-info\" data-preview-note></p>\n    </section>\n  </div>\n  <section class=\"ct-plan rc-card\">\n    <div class=\"ct-sub\"><h3>Theme schedule <span data-count></span></h3><button type=\"button\" class=\"ct-text\" data-action=\"refresh\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\" />\n  <path d=\"M21 3v5h-5\" />\n  <path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\" />\n  <path d=\"M8 16H3v5\" />\n</svg> Refresh</button></div>\n    <div data-rows></div>\n    <div class=\"ct-zero\" data-empty><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M16 18h6\" />\n  <path d=\"M16 2v3\" />\n  <path d=\"M19 15v6\" />\n  <path d=\"M21 11.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8.3\" />\n  <path d=\"M3 9h18\" />\n  <path d=\"M8 2v3\" />\n</svg> <div><b>No celebrations scheduled</b><p>The five sign-in pictures and normal workspace colours will continue as usual.</p></div></div>\n  </section>\n</div>\n";
  const format=(s,full=false)=>validDate(s)?new Date(s+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:full?'long':'short',year:'numeric',timeZone:'UTC'}):'';
  const validDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&s>='1900-01-01'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  const year=s=>Number(s.slice(0,4));
  const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const isLegacyToken=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
  const normalizeArtPath=raw=>{
    let s=String(raw||'').trim();
    if(!s)return '';
    if(!/^https?:\/\//i.test(s)){
      s=s.replace(/^\.?\/+/, '');
      if(!s.includes('/'))s=DEFAULT_DIR+s;
    }
    return s;
  };
  const validArtPath=s=>{
    if(typeof s!=='string'||s.length<5||s.length>300||/\s/.test(s)||s.includes('..'))return false;
    const base=s.split('?')[0];
    if(!/\.(webp|jpe?g|png|gif)$/i.test(base))return false;
    if(/^https:\/\/[a-zA-Z0-9.-]+\/[a-zA-Z0-9._~:/?#\[\]@!$&'()*+,;=-]+$/.test(s))return true;
    return /^assets\/[a-zA-Z0-9._\/-]+(?:\?[a-zA-Z0-9._=&-]+)?$/.test(s);
  };
  const span=(r,y)=>{
    if(!r.yearly)return [r.start,r.end];
    if(y<year(r.start)||y>9999)return null;
    const a=y+r.start.slice(4);
    if(a.endsWith('-02-29')&&!validDate(a))return null;
    let b=(y+year(r.end)-year(r.start))+r.end.slice(4);
    if(b.endsWith('-02-29')&&!validDate(b))b=b.slice(0,8)+'28';
    if(year(b)<year(a))b='9999-12-31';
    return [a,b];
  };
  function next(r,date){
    if(!r.yearly)return r.end<date?null:[r.start,r.end];
    const y0=Math.max(year(r.start),year(date)-1);
    for(let y=y0;y<=y0+9;y++){
      const range=span(r,y);
      if(range&&range[1]>=date)return range;
    }
    return null;
  }
  function current(rows,date,area){
    if(!validDate(date))return;
    return rows.find(r=>{
      if(!r.enabled||!(r.area===area||r.area==='both'))return false;
      const when=next(r,date);return !!when&&when[0]<=date;
    });
  }
  function overlaps(a,b){
    if(!a.enabled||!b.enabled||a.id===b.id||(a.area!==b.area&&a.area!=='both'&&b.area!=='both'))return false;
    if(!a.yearly||!b.yearly){
      if(a.yearly)[a,b]=[b,a];
      const upcoming=next(b,a.start);return !!upcoming&&upcoming[0]<=a.end;
    }
    const y0=Math.max(year(a.start),year(b.start))-1;
    for(let y=y0;y<=Math.min(y0+401,9999);y++){
      const range=span(a,y);
      if(!range)continue;
      const other=next(b,range[0]);if(other&&other[0]<=range[1])return true;
    }
    return false;
  }
  function issue(row,rows){
    if(!row.title||row.title.length>70)return 'Add a celebration name of up to 70 characters.';
    if(!validDate(row.start)||!validDate(row.end))return 'Choose a valid start and end date.';
    if(row.start>row.end)return 'The end date must be on or after the start date.';
    if(row.yearly&&year(row.start)<9999&&row.end>=String(year(row.start)+1)+row.start.slice(4))return 'A yearly celebration must end before its next anniversary.';
    if(!Object.hasOwn(areas,row.area)||!['cover','contain'].includes(row.fit))return 'Choose where and how the picture should appear.';
    const conflict=rows.find(other=>overlaps(row,other));
    if(conflict)return 'These dates overlap “'+conflict.title+'” on the same screen. Change the dates or pause the other theme.';
    return '';
  }
  function checkIndex(value){
    const token=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
    const fail=()=>{throw Error('The saved schedule could not be read. Its settings have been left unchanged.')};
    if(!value||!token(value.revision)||!Array.isArray(value.entries))fail();
    const ids=new Set();
    for(const row of value.entries){
      const artOk=validArtPath(row?.art)||isLegacyToken(row?.art);
      if(!row||!token(row.id)||ids.has(row.id)||!artOk||typeof row.title!=='string'||typeof row.enabled!=='boolean'||typeof row.yearly!=='boolean'||issue(row,[]))fail();
      ids.add(row.id);
    }
    return value;
  }
  async function picture(src){
    if(!validArtPath(src))throw Error('Enter a valid image path in assets/celebrations/ (WebP, JPG, PNG or GIF).');
    const img=new Image();
    img.decoding='async';
    img.src=src;
    try{await img.decode()}catch{throw Error('Image not found at “'+src+'”. Commit the file to your GitHub repo first.')}
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h)throw Error('The image at “'+src+'” could not be decoded.');
    const ext=(src.split('?')[0].match(/\.([a-z0-9]+)$/i)?.[1]||'image').toLowerCase();
    const type=ext==='jpg'?'jpeg':ext;
    let still=src;
    if(type==='gif'){
      try{
        const scale=Math.min(1,1920/Math.max(w,h)),canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        still=canvas.toDataURL('image/png');
      }catch{still=src}
    }
    return {src,still,animated:src!==still,type,w,h};
  }
  function create(adapter,options){
    let data={entries:[],revision:''},busy=false,seq=0,loaded=false,failed='',artError='',live=null,liveArt=null;
    let currentPanel=null,loading=null,catalogItems=null;
    const artCache=new Map();
    function loadArtwork(path){
      if(isLegacyToken(path))return Promise.reject(Error('Legacy database artwork disabled. Edit this theme to use a GitHub path in assets/celebrations/.'));
      if(artCache.has(path))return Promise.resolve(artCache.get(path));
      if(loading?.id===path)return loading.result;
      const request={id:path};
      request.result=Promise.resolve().then(()=>adapter.art(path)).then(picture).then(media=>{
        artCache.set(path,media);
        return media;
      }).finally(()=>{
        if(loading===request)loading=null;
      });
      loading=request;
      return request.result;
    }
    const fmtRange=(a,b)=>format(a)+(a===b?'':' – '+format(b));
    const draw=()=>{if(currentPanel?.host.isConnected)currentPanel.render();else if(!options.demo)currentPanel=null};
    function clear(){live=liveArt=null;options.display(null)}
    async function apply(){
      const date=options.today(),area=options.area(),entry=current(data.entries,date,area);
      const token=++seq;
      artError='';
      if(!entry||isLegacyToken(entry.art)){
        clear();
        if(entry&&isLegacyToken(entry.art))artError='Active theme “'+entry.title+'” uses legacy database artwork. Edit it to point to a GitHub image in assets/celebrations/.';
        draw();return;
      }
      if(live?.art!==entry.art)clear();
      try{
        const media=live?.art===entry.art&&liveArt?liveArt:await loadArtwork(entry.art);
        if(token!==seq||date!==options.today()||area!==options.area())return;
        live=entry;liveArt=media;
        options.display({entry,media,date,area});
      }catch{
        if(token!==seq)return;
        clear();artError='Could not load “'+entry.art+'”. Verify the file is committed in your GitHub repository.';
      }
      draw();
    }
    let pull=0;
    async function accept(value){
      if(busy||!value)return;
      try{
        const remote=checkIndex(value);
        if(loaded&&!failed&&remote.revision&&remote.revision===data.revision)return;
        ++pull;data=remote;loaded=true;failed='';
        await apply();
      }catch{failed='The new schedule could not be displayed. Refresh the schedule.';draw()}
    }
    async function refresh(){
      if(busy)return;
      const token=++pull;
      try{
        const remote=await adapter.read();
        if(token!==pull||busy)return;
        data=remote===null?{entries:[],revision:''}:checkIndex(remote);
        failed='';loaded=true;
      }catch{
        if(token!==pull)return;
        failed='Could not refresh the celebration schedule. Check your connection and refresh before editing.';
      }
      await apply();
    }
    async function update({row,remove=false,original='',action}){
      if(!options.write()||busy)throw Error('You need Celebrations write access to change this schedule.');
      if(!loaded||failed)throw Error('Refresh the schedule before editing.');
      const actor=options.actor(),canWrite=()=>options.write()&&actor===options.actor();
      const before=data.entries.find(r=>r.id===row.id);
      if((before?JSON.stringify(before):'')!==original)throw Error('This celebration has changed. Reopen it and review the latest version.');
      if(!remove){
        const msg=issue(row,data.entries);
        if(msg)throw Error(msg);
        if(!validArtPath(row.art))throw Error('Enter a valid GitHub image path in assets/celebrations/ before scheduling.');
      }
      busy=true;pull++;draw();
      try{
        const saved={...row};
        const entries=data.entries.filter(r=>r.id!==saved.id);
        if(!remove)entries.push(saved);
        const nextIndex=checkIndex({entries,revision:uid()});
        const warnings=await adapter.save({before,revision:data.revision,nextIndex,record:saved,remove,canWrite});
        data=nextIndex;failed='';
        await apply();
        if(canWrite())try{await options.audit(action,saved)}catch{}
        return warnings;
      }finally{busy=false;draw()}
    }
    function attach(host){
      if(!host)return;
      if(currentPanel?.host===host){draw();return}
      currentPanel=editor(host);draw();
      if(!loaded||failed)refresh();
    }

    function editor(host){
      host.innerHTML=editorMarkup;
      const el=sel=>host.querySelector(sel),all=sel=>Array.from(host.querySelectorAll(sel));
      const form=el('.ct-edit'),f=form.elements;
      let editing=null,selected=null,fileTicket=0,reading=false,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,view='login',fileLabel='',fileError=false,dirty=false;
      const say=(str='',kind='error')=>{const line=el('[data-message]');line.hidden=!str;line.textContent=str;line.dataset.kind=kind};
      const notice=(str,kind='error')=>{say(str,kind);el('[data-message]').scrollIntoView({block:'nearest'})};
      const getRow=()=>({
        id:editing?.id||'',title:f.ctTitle.value.trim(),start:f.ctStart.value,end:f.ctEnd.value||f.ctStart.value,
        yearly:f.ctYearly.checked,area:f.ctArea.value,fit:f.ctFit.value,
        enabled:editing?.enabled??true,art:normalizeArtPath(f.ctArtPath.value)
      });
      function populateCatalog(list){
        const wrap=el('[data-catalog-wrap]'),sel=f.ctPreset;
        if(!wrap||!sel)return;
        const valid=(Array.isArray(list)?list:[]).map(item=>{
          const src=normalizeArtPath(typeof item==='string'?item:item?.src);
          const label=typeof item==='string'?src.split('/').pop():(item?.label||src.split('/').pop());
          return validArtPath(src)?{label,src}:null;
        }).filter(Boolean);
        wrap.hidden=!valid.length;
        sel.replaceChildren();
        const def=document.createElement('option');
        def.value='';def.textContent='Choose a committed image…';
        sel.append(def);
        for(const item of valid){
          const opt=document.createElement('option');
          opt.value=item.src;opt.textContent=item.label+' · '+item.src.split('/').pop();
          sel.append(opt);
        }
        const cur=normalizeArtPath(f.ctArtPath.value);
        sel.value=valid.some(v=>v.src===cur)?cur:'';
      }
      if(adapter.catalog){
        if(catalogItems!==null)populateCatalog(catalogItems);
        else Promise.resolve().then(()=>adapter.catalog()).then(list=>{catalogItems=list||[];if(host.isConnected)populateCatalog(catalogItems)}).catch(()=>{catalogItems=[]});
      }
      function preview(){
        const r=getRow(),area=r.area;
        if(area!=='both')view=area;
        const src=selected?(paused?selected.still:selected.src):options.scene(validDate(r.start)?r.start:options.today());
        const artwork=el('[data-art]');
        if(artwork.getAttribute('src')!==src)artwork.src=src;
        artwork.style.objectFit=r.fit;
        el('.ct-picture').dataset.screen=view;
        for(const b of all('[data-view]')){
          b.setAttribute('aria-pressed',String(view===b.dataset.view));
          b.disabled=area!=='both'&&view!==b.dataset.view;
        }
        el('[data-label]').textContent=el('[data-worklabel]').textContent=r.title||'Your celebration';
        el('[data-date]').textContent=validDate(r.start)?format(r.start,true):'Select a date';
        el('[data-when]').textContent=validDate(r.start)&&validDate(r.end)?fmtRange(r.start,r.end):'Choose dates';
        el('[data-where]').textContent=areas[r.area];
        const days=Math.round((Date.parse(r.end)-Date.parse(r.start))/day)+1;
        el('[data-days]').textContent=days>0?(days===1?'1 day':days+' days')+' · IST':'Check dates';
        el('[data-file]').textContent=reading?'Loading preview…':selected?(fileLabel||selected.src):'Enter filename or path in assets/celebrations/';
        el('[data-size]').textContent=selected?selected.type.toUpperCase()+' · '+selected.w+' × '+selected.h+' px':'WebP, JPG, PNG or GIF';
        el('[data-preview-note]').textContent=!selected?'The default sign-in illustration is shown until a GitHub image is loaded.':view==='workspace'?'A light or dark overlay keeps employee data readable. The original theme returns after the celebration.':'The picture replaces the daily sign-in illustration on the selected dates. The usual rotation resumes automatically.';
        const motion=el('[data-action=motion]');motion.hidden=!selected?.animated;motion.textContent=paused?'Play animation':'Pause animation';
        el('[data-heading]').textContent=editing?(options.write()?'Edit celebration':'Celebration details'):'New celebration';
        el('[data-submit]').textContent=busy?'Saving…':editing?'Save changes':'Schedule theme';
        el('[data-action=reset].ct-secondary').hidden=!editing&&!dirty;
        form.querySelector('fieldset').disabled=!options.write()||busy;
        el('.ct-actions').hidden=!options.write();
        el('[type=submit]').disabled=busy||reading||!loaded||!!failed||fileError;
        for(const button of all('[data-action=reset]'))button.disabled=busy;
        el('[data-readonly]').hidden=options.write();
      }
      function reset(){
        fileTicket++;form.reset();editing=selected=null;fileLabel='';dirty=reading=fileError=false;view='login';
        f.ctStart.value=options.today();
        if(f.ctPreset)f.ctPreset.value='';
        say();preview();
      }
      function populate(row){
        f.ctTitle.value=row.title;f.ctStart.value=row.start;f.ctEnd.value=row.start===row.end?'':row.end;f.ctYearly.checked=row.yearly;
        f.ctArea.value=row.area;f.ctFit.value=row.fit;
        f.ctArtPath.value=isLegacyToken(row.art)?'':row.art;
        if(f.ctPreset)f.ctPreset.value=Array.from(f.ctPreset.options).some(o=>o.value===f.ctArtPath.value)?f.ctArtPath.value:'';
      }
      async function loadPath(rawPath,markDirty=true){
        const path=normalizeArtPath(rawPath);
        if(!path){selected=null;fileLabel='';fileError=false;say();preview();return null}
        f.ctArtPath.value=path;
        if(f.ctPreset)f.ctPreset.value=Array.from(f.ctPreset.options).some(o=>o.value===path)?path:'';
        const ticket=++fileTicket;
        reading=true;fileError=false;say();preview();
        try{
          const img=await loadArtwork(path);
          if(ticket!==fileTicket)return null;
          selected=img;fileLabel=path;if(markDirty)dirty=true;
          return img;
        }catch(e){
          if(ticket===fileTicket){selected=null;fileError=true;say(e.message||'Could not load image from GitHub path.')}
          return null;
        }finally{if(ticket===fileTicket){reading=false;preview()}}
      }
      async function edit(row){
        if(dirty&&!confirm('Discard your unsaved changes?'))return;
        reset();editing=row;populate(row);
        preview();form.scrollIntoView({block:'nearest'});
        if(isLegacyToken(row.art)){
          say('This theme used legacy Supabase storage. Enter a GitHub path in assets/celebrations/ and save to migrate.','error');
          return;
        }
        await loadPath(row.art,false);
      }
      function render(){
        const today=options.today();
        el('[data-today]').textContent=format(today);
        el('[data-offline]').hidden=!(failed||artError);
        el('[data-offline]').textContent=failed||artError;
        el('[data-count]').textContent=data.entries.length;
        el('[data-empty]').hidden=!!data.entries.length||!loaded;
        el('[data-action=refresh]').disabled=busy;
        preview();
        const rows=el('[data-rows]');rows.replaceChildren();
        const ordered=data.entries.map(row=>{const range=next(row,today);return {row,range,state:!row.enabled?'Paused':!range?'Ended':range[0]<=today?'Live':'Scheduled'}})
          .sort((a,b)=>Number(!a.row.enabled)-Number(!b.row.enabled)||(a.range?.[0]||'z').localeCompare(b.range?.[0]||'z'));
        for(const {row,range,state} of ordered){
          const node=document.createElement('article');node.className='ct-row';
          const add=(tag,txt,cls)=>{
            const n=document.createElement(tag);n.textContent=txt;if(cls)n.className=cls;node.append(n);return n;
          };
          const tag=add('b',state,'ct-state');tag.dataset.state=state;
          const name=add('div',row.title,'ct-name'),sub=document.createElement('small');
          const artNote=isLegacyToken(row.art)?' · Legacy DB image (edit to migrate)':' · '+row.art.split('/').pop();
          sub.textContent=areas[row.area]+(row.yearly?' · Every year':' · Once')+artNote;name.append(sub);
          add('span',range?fmtRange(...range):fmtRange(row.start,row.end),'ct-range');
          const tools=add('div','','ct-tools');
          function button(txt,fn){
            const b=document.createElement('button');b.type='button';b.disabled=busy;b.textContent=txt;b.setAttribute('aria-label',txt+' '+row.title);
            b.onclick=fn;tools.append(b);
          }
          button(options.write()?'Edit':'View',()=>edit(row));
          if(options.write()){
            const modify=async remove=>{
              if(remove&&!confirm('Delete “'+row.title+'” from the schedule?'))return;
              if(!remove&&row.enabled&&state==='Live'&&!confirm('Pause “'+row.title+'” and restore the default background now?'))return;
              try{
                const warning=await update({row:{...row,enabled:!row.enabled},original:JSON.stringify(row),remove,action:remove?'DELETE':row.enabled?'PAUSE':'RESUME'});
                if(editing?.id===row.id){if(remove)reset();else editing={...row,enabled:!row.enabled}}
                render();
                notice(warning||(remove?'Theme deleted.':row.enabled?'Theme paused.':'Theme resumed.'),warning?'error':'saved');
              }catch(e){notice(e.message||'Could not change the schedule.')}
            };
            button(row.enabled?'Pause':'Resume',()=>modify(false));button('Delete',()=>modify(true));
          }
          rows.append(node);
        }
      }
      form.addEventListener('input',e=>{
        dirty=true;
        if(e.target===f.ctArtPath){selected=null;fileError=false}
        if(!fileError)say();
        preview();
      });
      form.addEventListener('change',e=>{
        if(e.target===f.ctPreset&&f.ctPreset.value){loadPath(f.ctPreset.value,true);return}
        if(e.target===f.ctArtPath){loadPath(f.ctArtPath.value,true);return}
        preview();
      });
      el('[data-action=loadArt]').onclick=()=>loadPath(f.ctArtPath.value,true);
      form.onsubmit=async e=>{
        e.preventDefault();
        if(reading||busy||!options.write())return;
        const row=getRow();
        const problem=issue(row,data.entries);
        if(problem)return notice(problem);
        if(!row.art)return notice('Enter a GitHub image path in assets/celebrations/ before scheduling.');
        if(!selected||selected.src!==row.art){
          const loadedImg=await loadPath(row.art,true);
          if(!loadedImg)return;
        }
        if(!editing&&!row.yearly&&row.end<options.today())return notice('Choose today or a future date, or repeat this occasion every year.');
        if(!editing)row.id=uid();
        try{
          const warning=await update({row,original:editing?JSON.stringify(editing):'',action:editing?'EDIT':'ADD'});
          reset();render();
          notice(warning||(row.enabled?'Theme saved. ':'Saved as paused. ')+fmtRange(row.start,row.end)+(row.yearly?' · Repeats yearly.':''),warning?'error':'saved');
        }catch(e){notice(e.message||'The schedule was not saved. Your draft is still available.')}
      };
      for(const b of all('[data-view]'))b.onclick=()=>{view=b.dataset.view;preview()};
      for(const b of all('[data-action=reset]'))b.onclick=reset;
      el('[data-action=motion]').onclick=()=>{paused=!paused;preview()};
      el('[data-action=refresh]').onclick=async()=>{say();catalogItems=null;if(adapter.catalog)adapter.catalog().then(list=>{catalogItems=list||[];populateCatalog(catalogItems)}).catch(()=>{});await refresh();if(!failed&&!artError)say('Schedule refreshed.','saved')};
      reset();
      return {host,render};
    }
    return {attach,refresh,apply,draw,accept,disposeEditor(){if(currentPanel){currentPanel.host.replaceChildren();currentPanel=null}}};
  }
  return {create,uid,next,current,issue,overlaps,isLegacyToken,normalizeArtPath,validArtPath};
})();
;
/* RevCentric Workday | 3 of 4 | workspace.js */
/* Supply the original sync routine with a numeric starting epoch before
   Alpine invokes init(). Keep the data layer and its permissions in app.js. */
window.revAttendance = function () {
  const model = window.attendanceApp();
  if (!Number.isFinite(model._syncEpoch)) model._syncEpoch = 0;
  if (model._syncInFlight == null) model._syncInFlight = null;
  model.requestLabel=rcRequestLabel;
  model.onThemeChange=null;
  rcLiveApprovals(model);
  setupFeatureGuards(model);
  return model;
};

/* RevCentric presentation and navigation. The parent Alpine component in
   app.js owns the session, permissions, business rules, forms and all writes. */
window.revWorkspace = function () {
  const items = [
    // id, title, icon, type, search keywords
    ['day','My day','layout-dashboard','portal','home today break timer clock daily work'],
    ['inbox','Inbox & approvals','inbox','action','alerts notifications pending team review leave'],
    ['time','My attendance','calendar-days','portal','calendar time sheet balance history leave monthly yearly hours'],
    ['production','Production history','history','portal','previous production logs daily volume workstream saved history'],
    ['entry','Log production','clipboard-list','action','daily production entry hours save new client quota target'],
    ['requests','Leave & shifts','files','portal','my attendance leave applications time off requests status history absence permission shift swaps'],
    ['record','Team attendance','clock-3','team','log time tracking team floor missing punch timesheet'],
    ['prodreview','Production review','clipboard-check','team','team prod log approve reject client volume tracking'],
    ['members','Employee directory','users-round','team','personnel roster people org chart employee management compensation CTC'],
    ['dashboard','Workforce analytics','chart-no-axes-combined','team','stats dashboard adherence trends insights'],
    ['summary','Reports','file-chart-column','team','exports attendance excel audit report'],
    ['payrun','Run payroll','calculator','hr','generate salary pay run period lock freeze payroll processing'],
    ['payslips','My payslips','wallet','hr','salary statements pay slips print payroll history'],
    ['register','Payslip register','files','hr','all team payslips edit monthly payroll register'],
    ['expenses','Expenses','receipt-text','hr','reimbursement receipt submit expense claim finance'],
    ['myprofile','My profile','circle-user-round','hr','personal info emergency bank KYC employment job history'],
    ['swaps','Shift swaps','arrow-left-right','hr','swap shifts schedule exchange'],
    ['performance','Performance','goal','hr','goals OKR objectives reviews'],
    ['training','Training','graduation-cap','hr','courses learning compliance LMS'],
    ['assets','Equipment','monitor','hr','assets IT devices gear laptop'],
    ['engage','HR helpdesk','messages-square','hr','ticket support survey grievances pulse feedback'],
    ['recruiting','Recruiting','briefcase-business','hr','recruitment ATS candidates careers job vacancies'],
    ['company','Company calendar','calendar-heart','portal','holidays events team calendar birthdays agenda month anniversaries'],
    ['master','Settings','settings-2','team','master config users policies permissions departments roles webhook security shifts celebrations themes backgrounds'],
    ['leave','Request leave','calendar-plus','action','time off vacation permission apply absence'],
    ['documents','My documents','folder-open','portal','vault documents employee files attachments uploads expiry'],
    ['recognition','Team kudos','award','action','recognition praise team wall appreciation'],
    ['kudos','Give kudos','award','action','thank recognize team members recognition'],
    ['policies','Company policies','book-open','action','rules policy acknowledge sign off'],
    ['hire','Add employee','user-round-plus','action','register new staff joiner onboarding'],
    ['breaks','Break log','coffee','portal','break log activity shift history exceptions verification captcha'],
    ['annual','Leave balances','calendar-check','action','year to date attendance remaining permissions'],
  ].map(([id,title,icon,type,keywords]) => ({id,title,icon,type,keywords}));
  const byId = Object.fromEntries(items.map(i => [i.id,i]));
  const sections = [
    ['Workspace',['day','time','production','company']],
    ['Team',['record','prodreview','members','recruiting']],
    ['Payroll & reporting',['payrun','dashboard','summary']]
  ];
  const account = [
    ['My details',['myprofile','documents','payslips','expenses']],
    ['Work & support',['performance','training','assets','engage']]
  ];
  const related = [['time','breaks','requests'],['payrun','register']];
  const taskType = {portal:'Workspace',team:'Team',hr:'HR services',action:'Action'};
  const dateLong = new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const dateShort = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  let focusOrigin,profileRequest=0,celebrations=null;
  return {
    navDrawerOpen:false, railSmall:readRail(), showUserDropdown:false, showWorld:false,
    profileState:'idle', profileEdited:false, workPane:'day', payPane:'payslips', searchVisible:false, term:'', resultIndex:0,
    celebrationToday:null,stopArt:window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    get artwork(){
      const current=this.celebrationToday;
      return current?.date===this.initialToday&&current?.area===(this.signedIn?'workspace':'login')?current:null;
    },
    get artworkURL(){return this.artwork?(this.stopArt?this.artwork.media.still:this.artwork.media.src):null},
    get calendarGreeting(){
      return this.artwork?{title:this.artwork.entry.title,icon:'🎉',subtitle:this.dateLabel(this.initialToday,true)}:this.activeHolidayTheme;
    },
    openCelebrations(node){if(this.feature('celebrations'))celebrations?.attach(node)},
    init() {
      celebrations=rcCelebrationService(this);
      this.$watch('approvalKeys',(ids,prior=[])=>{
        if(!ids.length)this.newLeaveAlert=false;
        else if(this.signedIn&&!this.showNotifications&&ids.some(id=>!prior.includes(id)))this.newLeaveAlert=true;
      });
      const updateInbox=()=>{
        if(this.signedIn&&!this.isImpersonating&&!this.fullSync)this.refreshApprovalInbox();
      };
      window.addEventListener('online',updateInbox);
      let themeKey='',themeCheck=null;
      const refreshArt=()=>{
        if(!this.supabase)return;
        const key=this.initialToday;
        if(themeKey===key)return themeCheck;
        themeKey=key;
        themeCheck=celebrations.refresh();
        return themeCheck;
      };
      this.onThemeChange=value=>celebrations.accept(value);
      this.$nextTick(refreshArt);
      this.$watch('initialToday',()=>{this.holidayBannerDismissed=false;celebrations.apply();refreshArt()});
      this.$watch('sessionScope',()=>{
        this.newLeaveAlert=false;this.leaveReadIssue='';this.leaveLoading=false;this.reviewingLeave=[];this.leaveEpoch++;
        if(!this.signedIn||this.isImpersonating)this.stopApprovals();
        if(!this.signedIn)rcClearPrivate(this);
        else if(!this.isImpersonating&&!this.fullSync&&this._readAccount===this.sessionScope)this.connectApprovals();
        this.resetAuditState();
        celebrations.disposeEditor();
        celebrations.apply();
        if(themeKey!==this.initialToday)refreshArt();
      });
      this.$watch('roleAccess',()=>celebrations.draw());
      this.$watch('userSession?.id', () => {
        this.resetSessionUI();this.chooseBook('leave');this.swapEditor=false;this.showDocModal=false;this.breakTarget='';this.workPane='day'; this.payPane='payslips';this.showLeaveModal=false;
        profileRequest++;this.profileState='idle';this.profileEdited=false;
        if(this.view==='hrsuite' && this.hrTab==='myprofile' && this.userSession) this.openMyProfile();
        this.navDrawerOpen=false; this.showUserDropdown=false; this.searchVisible=false; this.showWorld=false;
        this.resetScroll();
      });
      this.$watch('roleAccess',()=>{
        if(!this.mayReadAudit)this.resetAuditState(true);
        if(this.signedIn && !this.permitted(this.uiKey)){this.payReview=null;this.go('day')}
        if(!this.permitted('leave'))this.showLeaveModal=false;
        if(!this.permitted('documents'))this.showDocModal=false;
        if(!this.feature('register')&&!this.feature('payslips'))this.activePayslipModal=null;
      });
      this.$watch('filteredTeamProductionLogs.map(p=>p.id)',ids=>{
        const keep=new Set(ids);
        this.prodSelectedIds=this.prodSelectedIds.filter(id=>keep.has(id));
      });
      this.$watch('view', () => {
        if(this.view!=='hrsuite'){profileRequest++;this.profileState='idle';}
        this.resetScroll();
      });
      this.$watch('showLogoutModal',on=>this.$nextTick(()=>on?document.querySelector('.v6-logout .v6-cancel')?.focus():this.$refs.nameButton?.focus({preventScroll:true})));
      this.$watch('showLeaveModal', on=>{
        this.$nextTick(()=>{if(on)requestAnimationFrame(()=>{if(this.showLeaveModal)document.querySelector('.rc-leave-panel')?.focus({preventScroll:true});});
          else this.$refs.nameButton?.focus({preventScroll:true});});
      });
      this.$watch('hrTab', () => this.resetScroll());
      this.$watch('workPane', (pane) => {
        this.resetScroll();
        if(pane==='time' && this.showPortalCharts) this.$nextTick(()=>this.renderUserCharts());
      });
      this.$watch('term',()=>{this.resultIndex=0;const list=this.$refs.taskList;if(list)list.scrollTop=0;});
    },
    newLeaveAlert:false,
    syncOpen:false,refreshBusy:false,online:navigator.onLine,punchBusy:false,
    resetSessionUI(){
      this.profileSaveFailed=false;this.syncOpen=false;this.swapFailure=false;this.swapDraft=null;this.swapForm={targetId:'',swapDate:'',reason:''};
      this.payReview=null;this.rosterFilters={};this.prodReviewDept='';this.prodReviewMember='';this.prodReviewFilter='all';this.prodReviewSearch='';this.prodSelectedIds=[];this.lastSync=0;this.lastSyncAttempt=0;this.syncIssues=[];this.editingOwn=false;
      this.showLogoutModal=false;this.showNotifications=false;this.activePayslipModal=null;this.resetProductionForm?.();
    },
    get dayPart(){
      const text=this.currentISTTimeWidget||'';
      const h=Number(text.split(':')[0]);
      const hour=/[ap]m/i.test(text)?(h%12+(/pm/i.test(text)?12:0)):h;
      return hour<5||hour>=18?['moon-star','Evening']:hour<12?['sunrise','Morning']:hour<13?['sun','Noon']:['sunset','Afternoon'];
    },
    get syncWarning(){return !this.online||this.hasUnsyncedChanges||this.refreshFailed||this.payReview?.failed||this.swapFailure||this.profileSaveFailed},
    get lastRefresh(){return this.syncTime(this.lastSync)},
    syncTime(stamp){
      return stamp?new Date(stamp).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+' IST':'No complete refresh yet';
    },
    async refreshNow(){
      if(this.fullSync||this.refreshBusy||!this.online)return;
      this.refreshBusy=true;
      const owner=this.sessionScope;
      try{
        if(this.pendingSyncQueue.length)await this.flushPendingSyncQueue();
        if(owner!==this.sessionScope)return;
        await this.syncUserData(true);
        if(owner!==this.sessionScope)return;
        if(this.uiKey==='myprofile'&&!this.profileEdited){
          this.loadProfileForm(this.userSession?.id);
          this.profileState=this.profileRead==='failed'?'unavailable':this.memberProfiles[this.userSession?.id]?'ready':'missing';
        }
        if(!this.syncOpen||!this.refreshFailed)this.reportRefresh();
      }catch{this.refreshFailed=true;this.showNote('Unable to refresh. Check your connection.','error')}
      finally{this.refreshBusy=false}
    },
    get shiftProgress(){
      if(!this.userSession)return {volume:0,target:0,pct:0,left:0,hasHours:false};
      const logs=this.getActiveProductionLogs();
      if(!logs.length)return {volume:0,target:0,pct:0,left:0,hasHours:false};
      const pct=Number(logs.reduce((n,r)=>n+this.getProductionRowTargetPct(r),0).toFixed(1));
      const volume=logs.reduce((n,r)=>n+(Number(r.volume)||0),0);
      const target=this.getDailyProductionTarget(logs);
      const hasHours=logs.some(r=>Number(r.hoursWorked||0)>0);
      return {volume,target,pct,left:Math.max(0,target-volume),hasHours};
    },
    trapPunch:rcTrap,
    async finishShift(){
      if(this.punchBusy||!this.showLogoutModal||!this.activeLog.in||this.activeLog.out||this.noPunchToday)return;
      this.punchBusy=true;
      try{await this.confirmLogoutPortal()}finally{this.punchBusy=false}
    },

    get loginScene(){return !this.signedIn&&this.artwork?{key:'celebration',label:this.artwork.entry.title}:rcSceneForDay(this.initialToday);},
    get signedIn(){return !!(this.userSession || this.isAdminAuthenticated);},
    get nextHoliday(){
      return (this.individualStats?.holidays || []).filter(h=>h.date>=this.initialToday).sort((a,b)=>a.date.localeCompare(b.date))[0];
    },
    get shiftBlocks(){
      // Use recorded IST minutes and the existing midnight-aware time difference.
      const log=this.activeLog;
      if(!log.in)return [];
      const tick=this.liveMinuteTick;
      const end=log.out || this.getCurrentTimeIST();
      const span=this.diffInMins(log.in,end);
      if(!span)return [];
      return (log.breaks||[]).map((b,i)=>{
        const start=this.diffInMins(log.in,b.start);
        const minutes=Math.min(span-start,this.diffInMins(b.start,b.end||end));
        if(!b.start||minutes<=0)return null;
        return {key:i,split:b.type==='Split Shift',left:start*100/span,width:minutes*100/span,
          label:(b.type||'Break')+' · '+b.start+' – '+(b.end||'Now')};
      }).filter(Boolean);
    },
    openDay(date){
      const [year,month]=date.split('-').map(Number);
      this.calYear=year;this.calMonth=month-1;this.selectedCalDate=date;
      this.go('time');
    },
    get uiKey(){
      if(this.view==='portal') return this.workPane;
      if(this.view==='hrsuite') return this.hrTab==='payslips' && this.canRunPayroll ? this.payPane : this.hrTab;
      return this.view;
    },
    get titleText(){
      if(!this.userSession && this.uiKey==='day')return 'Administration';
      if(['breaks','requests'].includes(this.uiKey))return 'My attendance';
      if(['payrun','register'].includes(this.uiKey))return 'Payroll';
      return byId[this.uiKey]?.title || 'Workspace';
    },
    get canRunPayroll(){return this.hasHRWriteAccess('summary') || this.hasWriteAccess('master');},
    permitted(key){
      const item=byId[key];
      if(!item || !this.signedIn || !this.pageAllowed(key))return false;
      if(key==='documents')return !!this.userSession&&!this.isImpersonating;
      if(item.type==='team') return this.isManagerOrLead && this.hasAccess(key);
      if(item.type==='portal') return this.hasAccess('portal') && (!!this.userSession || key==='day');
      if(item.type==='hr'){
        if(!this.hasAccess('hrsuite'))return false;
        if(key==='payrun'||key==='register')return this.canRunPayroll;
        if(['myprofile','payslips'].includes(key))return !!this.userSession;
        if(key==='swaps')return !!this.userSession || this.isManagerOrLead;
        if(key==='recruiting')return this.hasHRHubAdminAccess();
        return true;
      }
      if(key==='policies'||key==='inbox')return true;
      if(key==='hire')return this.permitted('members') && this.hasWriteAccess('members');
      if(key==='annual')return !!this.userSession;
      if(key==='recognition')return !!this.userSession && this.permitted('day') && (this.kudosFeed.length>0 || this.permitted('kudos'));
      if(!this.userSession || this.isImpersonating)return false;
      return key!=='kudos' || this.isManagerOrLead;
    },
    uiItems(keys){return keys.filter(key=>this.permitted(key)).map(key=>byId[key]);},
    get navSections(){
      return sections.map(([name,keys])=>({name,items:this.uiItems(name==='Team'&&!this.permitted('requests')?[...keys,'swaps']:name==='Payroll & reporting'&&!this.permitted('payrun')?['register',...keys.slice(1)]:keys)})).filter(g=>g.items.length);
    },
    get relatedLinks(){
      return this.uiItems(related.find(keys=>keys.includes(this.uiKey)) || []);
    },
    get accountGroups(){
      return account.map(([name,ids])=>({name,items:this.uiItems(ids)})).filter(section=>section.items.length);
    },
    get myPayRecords(){
      return this.uiKey==='register' && this.canRunPayroll ? this.visiblePayslips :
        this.visiblePayslips.filter(p=>p.memberId===this.userSession?.id);
    },
    get accountLinks(){return this.uiItems(['master']);},
    get navKey(){return ({breaks:'time',requests:'time',register:'payrun'})[this.uiKey]||this.uiKey;},
    get personalPage(){return this.accountGroups.some(g=>g.items.some(i=>i.id===this.uiKey));},
    get navForPhone(){return this.uiItems(this.userSession?['day','time','production','company']:['day','record','members','summary']);},
    get hasExtraNav(){
      const daily=this.navForPhone.map(item=>item.id);
      return this.accountLinks.length>0 || this.navSections.some(section=>section.items.some(item=>!daily.includes(item.id)));
    },
    get activeLog(){return this.punchLogs[this.getActiveShiftDate()]?.[this.userSession?.id] || {};},
    get shiftLabel(){
      return this.noPunchToday?'Punch exempt':this.userOnBreak ? 'On break' : this.activeLog.out ? 'Shift ended' : this.activeLog.in ? 'On duty' : 'No punch yet';
    },
    get pendingPersonalLeave(){
      return this.feature('leave')?this.getMyLeaveRequestsSorted().filter(r=>r.status==='pending'):[];
    },
    get inboxCount(){
      return (this.feature('company')?this.todayEvents.length:0)+(this.feature('documents')?this.expiringDocuments.length:0)+this.pendingPersonalLeave.length
        +(this.feature('policies',true)&&this.userSession&&!this.isImpersonating&&this.policiesNote&&!this.hasAcknowledgedPolicy?1:0)
        +(this.feature('leaveApproval')?this.pendingLeaveCount:0)
        +(this.isManagerOrLead&&this.feature('auditlog')?this.offenderAlerts.length:0)
        +(this.feature('expenseApproval')?this.pendingExpenseClaims.length:0)
        +(this.feature('swapApproval')?this.pendingShiftSwaps.length:0)
        +(this.feature('engage')&&this.hasHRHubAdminAccess()?this.openHrTicketsCount:0)
        +(this.feature('assets')&&(this.hasHRHubAdminAccess()||this.hasWriteAccess('members'))?this.unreturnedExitedAssets.length:0)
        +(this.feature('swaps')?this.pendingIncomingShiftSwaps.length:0);
    },
    historyStatus:'all',breakTarget:'',
    get personalHistory(){
      const all=this.getMyLeaveRequestsSorted();
      return this.historyStatus==='all'?all:all.filter(r=>rcMatch(this.historyStatus,(r.status||'pending').toLowerCase()));
    },
    requestDates(r,full=false){
      const start=r.startDate||r.start_date,end=r.endDate||r.end_date;
      const date=this.dateLabel(start,full)+(end&&end!==start?' – '+this.dateLabel(end,full):'');
      const shortTime=t=>String(t||'').trim().replace(/^(\d{1,2}:\d{2}):\d{2}(?:\.\d+)?/,'$1');
      const from=shortTime(r.startTime||r.start_time),to=shortTime(r.endTime||r.end_time);
      return date+(from&&to?' · '+from+' – '+to:'');
    },
    book:'leave',swapEditor:false,openedRow:'',historyLimit:12,
    get canAskSwap(){
      return this.permitted('swaps')&&!!this.userSession&&!this.isImpersonating&&this.feature('swaps',true);
    },
    get canSeeTeamLeave(){
      return this.permitted('requests')&&this.feature('leaveApproval');
    },
    get myShiftInfo(){
      const person=this.members.find(m=>m.id===this.userSession?.id)||this.userSession;
      const shift=this.shifts.find(s=>s.name===person?.shift);
      return {name:person?.shift||'Unassigned',time:shift?.inTime&&shift?.outTime?shift.inTime+' – '+shift.outTime:''};
    },
    get deskBalances(){
      if(!this.permitted('requests')||!this.feature('attendance'))return [];
      const m=this.individualStats?.metrics||{};
      return [
        ['Leave available',m.remainingLeavesYTD,m.usedLeavesYTD,m.leaveQuotaYTD,'day','tree-palm','green'],
        ['Permission available',m.prmAvailYTD,m.prmUsedYTD,m.permQuotaYTD,'hr','timer','orange']
      ].map(([label,left,used,quota,unit,icon,color])=>({label,icon,color,
        left:left??'—',unit:Math.abs(left)===1?unit:unit+'s',
        caption:(used??0)+' of '+(quota??0)+' '+unit+(Number(quota)===1?'':'s')+' used'}));
    },
    get deskSwaps(){
      if(!this.permitted('swaps'))return [];
      const all=this.hasHRHubAdminAccess(),id=this.userSession?.id;
      return this.shiftSwaps.filter(x=>all||x.requesterId===id||x.targetId===id)
        .sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')||
          String(b.createdAt||b.swapDate||'').localeCompare(String(a.createdAt||a.swapDate||'')));
    },
    get deskBooks(){
      const tabs=[];
      if(this.permitted('requests'))tabs.push({key:'leave',title:'My requests',count:this.getMyLeaveRequestsSorted().length});
      if(this.permitted('swaps'))tabs.push({key:'swaps',title:'Shift swaps',count:this.deskSwaps.length});
      if(this.canSeeTeamLeave)tabs.push({key:'team',title:'Team reviews',count:this.reviewedLeaveRequests.length});
      return tabs;
    },
    get currentBook(){
      if(this.uiKey==='swaps')return 'swaps';
      if(this.book==='team'&&this.canSeeTeamLeave)return 'team';
      if(this.book==='swaps'&&this.permitted('swaps'))return 'swaps';
      return this.permitted('requests')?'leave':'swaps';
    },
    chooseBook(key){
      this.book=key;this.historyStatus='all';this.openedRow='';this.historyLimit=12;
      if(!this.swapFailure&&!this.swapSending)this.swapEditor=false;
    },
    editSwap(){
      if(!this.canAskSwap)return;
      this.chooseBook('swaps');this.swapEditor=true;
      this.$nextTick(()=>{const el=document.getElementById('swap-partner');el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'})});
    },
    async sendSwapFromDesk(){
      if(!this.canAskSwap||this.swapSending)return;
      const owner=this.sessionScope;
      await this.submitShiftSwap();
      if(this.sessionScope===owner&&!this.swapFailure&&!this.swapForm.targetId){
        this.swapEditor=false;this.historyStatus='all';this.historyLimit=12;
      }
    },
    get deskRows(){
      const swaps=this.currentBook==='swaps',team=this.currentBook==='team';
      const data=swaps?this.deskSwaps:team?this.reviewedLeaveRequests:this.personalHistory;
      return this.historyStatus==='all'||(!swaps&&!team)?data:data.filter(r=>rcMatch(this.historyStatus,(r.status||'pending').toLowerCase()));
    },
    get deskPage(){
      const swaps=this.currentBook==='swaps',team=this.currentBook==='team';
      return this.deskRows.slice(0,this.historyLimit).map(r=>{
        const type=swaps?'Shift swap':this.requestLabel(r.type);
        const date=swaps?r.swapDate:r.startDate;
        const format=d=>d?this.dateLabel(d)+' '+d.slice(0,4):'—';
        const when=format(date)+(!swaps&&r.endDate&&r.endDate!==date?' – '+format(r.endDate):'');
        const times=swaps?'':this.requestDates(r).split(' · ')[1]||'';
        const key=(swaps?'swap-':team?'team-':'leave-')+r.id;
        const canReview=swaps && r.status==='pending' && this.feature('swapApproval')&&this.hasHRWriteAccess('record') &&
          !((this.isAdminAuthenticated||this.isManagerOrLead)&&this.hasWriteAccess('record')&&this.pendingShiftSwaps.some(a=>a.id===r.id));
        return {key,id:r.id,canReview,swaps,team,
          title:swaps?[r.requesterName||'Requester',r.targetName||'Teammate'].join(' ↔ '):team?r.name||r.empId:type,
          icon:swaps?'arrow-left-right':team?'users-round':['1p','2p'].includes(r.type)?'timer':r.type==='wfh'?'house':'calendar-days',
          when,times,
          fullDate:swaps?this.dateLabel(date,true):this.requestDates(r,true),
          note:team?type:r.reason||'—',shifts:swaps?[r.requesterShift||'—',r.targetShift||'—'].join(' ↔ '):'',
          submitted:!team&&(r.requestedAt||r.createdAt)?this.formatAuditDateTime(r.requestedAt||r.createdAt):'',
          reviewed:[r.reviewedByName,r.reviewedByRole,(r.reviewedAt||r.approvedAt)?this.formatAuditDateTime(r.reviewedAt||r.approvedAt):''].filter(Boolean).join(' · '),
          status:r.status||'pending'};
      });
    },
    openActivity(item){
      if(!this.permitted(item.route))return;
      this.go(item.route);
      if(item.route==='requests'||item.route==='swaps'){
        const index=this.deskRows.findIndex(r=>(item.route==='swaps'?'swap-':'leave-')+r.id===item.id);
        this.historyLimit=Math.max(12,index+1);
        this.openedRow=item.id;
        this.jumpTo('request-'+item.id);
      }
    },
    get recentActivity(){
      const id=this.userSession?.id;
      if(!id)return [];
      const leaves=this.getMyLeaveRequestsSorted().map(r=>({
        id:'leave-'+r.id,icon:['1p','2p'].includes(r.type)?'timer':r.type==='wfh'?'house':'calendar-days',
        route:'requests',title:this.requestLabel(r.type),detail:this.requestDates(r),
        status:r.status||'pending',ts:r.reviewedAt||r.approvedAt||r.requestedAt||r.startDate
      }));
      const expenses=this.expenseClaims.filter(e=>e.memberId===id).map(e=>({
        id:'expense-'+e.id,icon:'receipt-text',route:'expenses',title:e.category||'Expense claim',
        detail:this.dateLabel(e.expenseDate)+' · '+this.formatMoney(e.amount,e.currency||'INR'),
        status:e.status||'pending',ts:e.reviewedAt||e.createdAt||e.expenseDate
      }));
      const swaps=this.shiftSwaps.filter(s=>s.requesterId===id).map(s=>({
        id:'swap-'+s.id,icon:'arrow-left-right',route:'swaps',title:'Shift swap',
        detail:this.dateLabel(s.swapDate)+(s.targetName?' · '+s.targetName:''),
        status:s.status||'pending',ts:s.reviewedAt||s.createdAt||s.swapDate
      }));
      return [...leaves,...expenses,...swaps].filter(i=>this.permitted(i.route)).sort((a,b)=>String(b.ts||'').localeCompare(String(a.ts||''))).slice(0,3);
    },
    async openMyProfile(refresh=false){
      const member=this.userSession?.id;
      if(!member || this.uiKey!=='myprofile')return;
      if(refresh && this.profileEdited && !window.confirm('Discard unsaved changes and reload your profile?'))return;
      const ticket=++profileRequest;
      const current=()=>ticket===profileRequest && this.userSession?.id===member && this.uiKey==='myprofile';
      this.profileState='loading';
      this.profileEdited=false;this.editingOwn=false;
      try {
        // Use the original HR reader, member scope and field mapping. Join any startup fetch.
        const loading=this._syncInFlight;
        if(loading)await loading;
        if(!current())return;
        if((refresh||this.profileRead==='failed'||!this._hrLoadedSections?.has('profiles')||!this.memberProfiles[member]) && this.supabase){
          await this.syncHRSuiteV2(rcReadBatch(this), ['profiles']);
        }
        if(!current())return;
        this.loadProfileForm(member);
        this.jobHistoryForm.memberId='';
        this.profileState=this.profileRead==='failed'?'unavailable':this.memberProfiles[member]?'ready':'missing';
      }catch(e){
        if(!current())return;
        this.loadProfileForm(member);
        this.profileState='unavailable';
      }
    },
    dateLabel(date, full=false){
      if(!date)return '—';
      const value=new Date(date+'T00:00:00Z');
      return Number.isFinite(value.getTime()) ? (full ? dateLong : dateShort).format(value) : date;
    },
    initials(name){return (name||'Master Admin').trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();},
    get greeting(){
      const words=(this.istGreeting||'Welcome').split(' ');
      return words[0]+(words[1]?' '+words[1].toLowerCase():'')+', '+(this.userSession?.firstName||this.userSession?.name?.split(' ')[0]||'there');
    },
    resetScroll(){const scroller=this.$refs.workspace;if(scroller)scroller.scrollTop=0;},
    jumpTo(id){
      this.$nextTick(()=>requestAnimationFrame(()=>{
        const section=document.getElementById(id);
        if(!section || !section.getClientRects().length)return;
        section.scrollIntoView({block:'start',behavior:'instant'});
        const el=id==='entry' ? section.querySelector('select:not(:disabled)') : section;
        el?.focus({preventScroll:true});
      }));
    },
    go(key){
      if(!this.permitted(key))return;
      this.syncOpen=false;
      this.navDrawerOpen=false;this.showUserDropdown=false;this.showWorld=false;
      if(this.searchVisible)this.closeTasks(false);
      switch(key){
        case 'inbox': this.newLeaveAlert=false;this.showNotifications=true;this.refreshApprovalInbox();return;
        case 'entry': this.go('day');this.jumpTo('entry');return;
        case 'policies': this.showPoliciesModal=true; return;
        case 'leave': this.showLeaveModal=true;return;
        case 'requests': this.chooseBook('leave');break;
        case 'recognition': this.go('day');this.jumpTo('team-kudos');return;
        case 'swaps':
          if(this.permitted('requests')){this.go('requests');this.chooseBook('swaps');this.jumpTo('shift-swaps');return;}
          this.chooseBook('swaps');
          break;
        case 'kudos': this.showKudosModal=true;return;
        case 'hire': this.go('members');this.openNewMemberForm();return;
        case 'annual': this.go('time');this.jumpTo('annual');return;
      }
      const route=byId[key];
      if(route.type==='portal'){
        this.workPane=key;
        this.view='portal';
      } else if(route.type==='team'){
        this.view=key;
        const teamSecs=this.hrSectionsForRoute?.(key);
        if(teamSecs?.length)this.ensureHRSections?.(teamSecs);
      } else if(route.type==='hr'){
        const prev=this.view==='hrsuite' ? this.hrTab : '';
        if(key==='myprofile' && prev==='myprofile' && this.selectedProfileMemberId===this.userSession?.id)return;
        this.view='hrsuite';
        this.hrTab=['payrun','register'].includes(key)?'payslips':key;
        if(key!=='myprofile'){profileRequest++;this.profileState='idle';}
        if(key==='myprofile')this.openMyProfile();
        if(this.hrTab==='payslips'){
          this.payPane=key;
          if(key==='payrun')this.preparePayInputs();
          else this.ensureHRSections?.(this.hrSectionsForRoute(key));
          if(this.canRunPayroll&&key!=='payslips'&&prev!=='payslips'&&!this.payReview)this.initPayslipFeeder(this.payRoster.find(m=>m.id===this.payslipFeeder.memberId)?.id||this.payRoster[0]?.id);
        } else if(key!=='myprofile'){
          this.ensureHRSections?.(this.hrSectionsForRoute(key));
        }
      }
      this.resetMemberForm();
      this.resetScroll();
    },
    toggleRail(){
      this.showUserDropdown=false;this.showWorld=false;
      if(window.matchMedia('(min-width: 1100px)').matches){this.railSmall=!this.railSmall;try{localStorage.setItem('rc.smallRail',this.railSmall?'1':'0')}catch{}}
      else {this.navDrawerOpen=!this.navDrawerOpen;this.$nextTick(()=>this.$refs.closeNav?.focus());}
    },
    get taskResults(){
      const q=this.term.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const pool=q.length?items:this.uiItems(['entry','breaks','myprofile','payslips','expenses','documents','swaps','time','inbox','members','record','payrun','prodreview','engage','policies']);
      return pool.filter(i=>this.permitted(i.id) && q.every(word=>(i.title+' '+i.keywords).toLowerCase().includes(word)))
        .map(i=>({...i,category:taskType[i.type]}));
    },
    openTasks(){
      if(!this.signedIn || this.showCaptchaModal || this.userOnBreak || this.isAddingMember || this.showLogoutModal ||
         this.showNotifications || this.showLeaveModal ||
         this.showPoliciesModal || this.showChecklistModal || this.showPinResetModal || this.activePayslipModal ||
         this.showKudosModal || this.showDocModal)return;
      focusOrigin=document.activeElement;
      this.navDrawerOpen=false;this.showUserDropdown=false;this.showWorld=false;
      this.term='';this.resultIndex=0;this.searchVisible=true;
      this.$nextTick(()=>this.$refs.taskInput.focus());
    },
    closeTasks(restore=true){
      this.searchVisible=false;
      if(restore)this.$nextTick(()=>focusOrigin?.focus());
    },
    moveTask(delta){
      const n=this.taskResults.length;
      this.resultIndex=n?(this.resultIndex+n+delta)%n:0;
      this.$nextTick(()=>document.getElementById('task-'+this.resultIndex)?.scrollIntoView({block:'nearest'}));
    },
    keyControl(e){
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='k' && this.signedIn){
        e.preventDefault();this.searchVisible?this.closeTasks():this.openTasks();
      }
      if(e.key==='Escape'){
        if(this.syncOpen){this.syncOpen=false;return}
        if(this.showLogoutModal){if(!this.punchBusy)this.showLogoutModal=false;return}
        if(this.showLeaveModal){this.showLeaveModal=false;return;}
        if(this.searchVisible)this.closeTasks();
        if(this.navDrawerOpen){this.navDrawerOpen=false;(this.$refs.railButton.offsetWidth?this.$refs.railButton:this.$refs.moreButton)?.focus();}
        if(this.showUserDropdown)this.$refs.nameButton?.focus();
        this.showUserDropdown=false;this.showWorld=false;
      }
    }
  };
};

// Shared display functions. Dates are calendar days in the app's IST clock.
const rcDateKey = (year, month, day) => new Date(Date.UTC(year,month,day)).toISOString().slice(0,10);
const rcDay = key => new Date(key+'T00:00:00Z');
const rcShiftDay = (key, delta) => new Date(rcDay(key).getTime()+delta*86400000).toISOString().slice(0,10);
const rcScenes = [
  {key:'nilgiris',label:'Nilgiri Hills, India'},
  {key:'harbour',label:'Mumbai Harbour, India'},
  {key:'jaipur',label:'Jaipur, India'},
  {key:'backwater',label:'Kerala Backwaters, India'},
  {key:'skyline',label:'City lights, India'}
];
function rcSceneForDay(key){
  // Cycle continuously through weekends, month changes and leap days.
  const days=Math.round((rcDay(key)-rcDay('2026-12-23'))/86400000) || 0;
  return rcScenes[((days%rcScenes.length)+rcScenes.length)%rcScenes.length];
}
function rcTrap(event,root){
  const nodes=[...root.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea,select')].filter(n=>n.getClientRects().length);
  if(!nodes.length)return;
  const first=nodes[0],last=nodes[nodes.length-1],active=document.activeElement;
  if(active===root || !root.contains(active) || (event.shiftKey?active===first:active===last)){
    event.preventDefault();(event.shiftKey?last:first).focus();
  }
}

// Present the existing nine category codes as a group and a duration.
window.rcTimeOff=function(){
  const categories={
    leave:[['a','Full day'],['h','Half day']],
    permission:[['1p','1 hour'],['2p','2 hours']],
    remote:[['wfh','Work from home']],
    lop:[['lop','Full day'],['loph','Half day'],['lop1','1 hour'],['lop2','2 hours']]
  };
  return {
    trap:rcTrap,
    get group(){
      return Object.keys(categories).find(g=>categories[g].some(c=>c[0]===this.newLeave.type)) || 'leave';
    },
    get choices(){return categories[this.group];},
    get timed(){return ['h','loph','1p','2p','lop1','lop2'].includes(this.newLeave.type);},
    get hours(){return ({'1p':1,'2p':2,lop1:1,lop2:2})[this.newLeave.type]||0;},
    pick(group){
      if(this.group!==group)this.adjustType(categories[group][0][0]);
    },
    adjustType(type){
      this.newLeave.type=type;
      if(this.timed){
        this.newLeave.endDate=this.newLeave.startDate;
        this.suggestEnd(this.newLeave.startTime);
      }
    },
    setStart(value){
      const f=this.newLeave;
      if(this.timed || !f.endDate || f.endDate<value)f.endDate=value;
    },
    suggestEnd(value){
      if(!value || !this.hours)return;
      const [h,m]=value.split(':').map(Number);
      this.newLeave.endTime=String((h+this.hours)%24).padStart(2,'0')+':'+String(m).padStart(2,'0');
    },
    get timeProblem(){
      const f=this.newLeave;
      if(!this.timed || !f.startTime || !f.endTime)return false;
      const span=this.diffInMins(f.startTime,f.endTime);
      return !span || span>720 || (!!this.hours && span!==this.hours*60);
    },
    get timingHint(){
      if(!this.timed)return '';
      const f=this.newLeave;
      if(this.timeProblem)return this.hours?'Choose an interval of exactly '+(this.hours*60)+' minutes.':'Choose an interval of up to 12 hours.';
      if(f.startTime && f.endTime && f.endTime<f.startTime)return 'The end time falls on the following day.';
      return this.hours?'End time is filled in from the selected duration.':'Enter the part of your shift you’ll be away for.';
    },
    get durationText(){
      if(this.hours)return this.hours===1?'1 hour':'2 hours';
      if(this.timed)return 'Half day';
      const days=this.getLeaveDurationDays();
      return days>0 ? days+(days===1?' day':' days') : 'Select dates';
    }
  };
};
window.rcBreakLock=function(){
  return {
    trap:rcTrap,show:false,
    init(){
      this.$watch('userOnBreak',active=>{
        this.show=false;this.breakPinInput='';this.breakMessage='';
        if(active&&!this.isImpersonating)this.$nextTick(()=>(this.breaksDesktopOnly?this.$refs.desktopHint:this.$refs.code)?.focus());
      });
      this.$watch('breakBusy',busy=>{if(busy)this.show=false});
    },
    get session(){
      const breaks=this.punchLogs?.[this.getActiveShiftDate()]?.[this.userSession?.id]?.breaks || [];
      return breaks[breaks.length-1] || {};
    },
    get pauseIcon(){
      return ({Lunch:'utensils',Dinner:'utensils',Meeting:'users-round','Split Shift':'circle-pause',Penalty:'shield-alert'})[this.session.type]||'coffee';
    },
    get pauseName(){
      const type=this.session.type;
      if(!type||type==='Other')return 'On break';
      return ['Lunch','Dinner','Tea','Bio','Penalty'].includes(type)?type+' break':type;
    },
    get pauseMinutes(){
      const tick=this.liveMinuteTick;
      return this.session.start?this.diffInMins(this.session.start,this.session.end||this.getCurrentTimeIST()):0;
    }
  };
};
window.rcBreakLog=function(){
  const icons={Lunch:'utensils',Dinner:'utensils',Meeting:'users-round','Split Shift':'circle-pause',Tea:'coffee',Penalty:'shield-alert',Bio:'timer',Other:'clock-3'};
  return {
    selected:'',
    init(){
      this.$watch('userSession?.id',()=>{this.selected='';});
      this.$watch('workPane',key=>{if(key==='breaks'){
        this.selected=this.breakTarget===this.getActiveShiftDate()?'':this.breakTarget;
        this.breakTarget='';
      }});
    },
    get logDate(){return this.selected || this.getActiveShiftDate();},
    get isCurrent(){return this.logDate===this.getActiveShiftDate();},
    move(delta){
      const next=rcShiftDay(this.logDate,delta);
      if(next<=this.getActiveShiftDate())this.selected=next===this.getActiveShiftDate()?'':next;
    },
    setDate(input){
      const max=this.getActiveShiftDate();
      if(input.validity.valid && input.value && input.value<=max)this.selected=input.value===max?'':input.value;
      input.value=this.logDate;
    },
    get log(){return this.punchLogs?.[this.logDate]?.[this.userSession?.id] || {};},
    get allBreaks(){return this.log.breaks || [];},
    get regularCount(){return this.allBreaks.filter(b=>b.type!=='Split Shift').length;},
    get hasSplit(){return this.allBreaks.length!==this.regularCount;},
    get total(){
      if(this.isCurrent)return this.liveTotalBreakMins;
      return this.calculateTotalBreakMins(this.allBreaks.filter(b=>b.end));
    },
    get activeMinutes(){
      if(this.isCurrent)return this.liveActiveMins;
      return this.getActiveMinsForLog(this.log,this.logDate);
    },
    get splitMinutes(){return this.calculateSplitShiftMins(this.allBreaks.filter(b=>b.end || this.isCurrent));},
    get checks(){return this.log.captchas || [];},
    get passed(){return this.checks.filter(c=>c.status==='Passed').length;},
    get sessions(){
      const rows=this.allBreaks.map((b,i)=>{
        const minutes=b.end ? this.diffInMins(b.start,b.end) : null;
        return {key:this.logDate+'-'+i,icon:icons[b.type] || 'clock-3',title:b.type || 'Break '+(i+1),
          start:b.start || '—',end:b.end,minutes,split:b.type==='Split Shift',
          duration:minutes===null?'—':this.formatBreakDisplay(minutes)};
      });
      const longest=Math.max(1,...rows.map(r=>r.minutes||0));
      return rows.map(r=>({...r,percent:Math.round(100*(r.minutes||0)/longest)})).reverse();
    }
  };
};

// A separate month cursor keeps the employee attendance calendar unchanged.
window.rcCompanyCalendar=function(){
  const monthName=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
  const weekday=new Intl.DateTimeFormat('en-GB',{weekday:'short',timeZone:'UTC'});
  const longDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  return {
    cursor:'',selected:'',yearFilter:'upcoming',eventType:'all',
    eventTypes:[{id:'all',name:'All events'},{id:'holiday',name:'Holidays'},{id:'birthday',name:'Birthdays'},{id:'anniversary',name:'Anniversaries'}],
    init(){
      this.$watch('userSession?.id',()=>{this.cursor='';this.selected='';this.yearFilter='upcoming';this.eventType='all';});
      this.$watch('initialToday',()=>{if(!this.cursor)this.selected='';});
    },
    get monthKey(){return this.cursor || this.initialToday.slice(0,7);},
    get monthTitle(){return monthName.format(rcDay(this.monthKey+'-01'));},
    get first(){return rcDay(this.monthKey+'-01');},
    get scopedHolidays(){
      const dept=this.userSession?.dept || 'General';
      return (this.holidayList||[]).filter(h=>h.date && (h.dept==='All'||h.dept===dept) && Number.isFinite(+rcDay(h.date))).sort((a,b)=>a.date.localeCompare(b.date));
    },
    get availableYears(){return [...new Set(this.scopedHolidays.map(h=>h.date.slice(0,4)))].reverse();},
    get displayedHolidays(){
      return this.scopedHolidays.filter(h=>rcMatch(this.yearFilter,h.date.slice(0,4))||(rcIncludes(this.yearFilter,'upcoming')&&h.date>=this.initialToday));
    },
    holidayLabel(date){return longDate.format(rcDay(date));},
    resetMonth(){this.showHoliday(this.initialToday);},
    changeMonth(offset){
      const first=this.first;
      this.cursor=rcDateKey(first.getUTCFullYear(),first.getUTCMonth()+offset,1).slice(0,7);
      this.selected='';
      this.$nextTick(()=>document.querySelector('.rc-agenda .rc-list')?.scrollTo(0,0));
    },
    showType(type){
      this.eventType=rcToggle(this.eventType,type);this.selected='';
      this.$nextTick(()=>document.querySelector('.rc-agenda .rc-list')?.scrollTo(0,0));
    },
    showHoliday(date){
      this.cursor=date.slice(0,7);this.selected=date;this.eventType='all';
      this.$nextTick(()=>{
        const pane=document.querySelector('.rc-agenda'),list=pane?.querySelector('.rc-list');
        if(!list)return;
        const row=Array.from(list.querySelectorAll('.rc-event')).find(e=>e.dataset.eventDate>=date);
        list.scrollTop=row?row.offsetTop:0;
        pane.scrollIntoView({block:'nearest'});
      });
    },
    get companyEvents(){
      const key=this.monthKey,year=Number(key.slice(0,4)),today=this.initialToday,rows=[];
      const add=(date,type,id,name,short,label,icon,memberId=null)=>{
        if(!date.startsWith(key) || !Number.isFinite(+rcDay(date)) || rcDay(date).toISOString().slice(0,10)!==date)return;
        rows.push({key:type+'-'+id+'-'+date,date,num:date.slice(-2),weekday:weekday.format(rcDay(date)),type,icon,name,short,label,memberId,
          canWish:!!memberId && date===today && memberId!==this.userSession?.id && !this.isImpersonating,
          ownToday:!!memberId && date===today && memberId===this.userSession?.id});
      };
      for(const h of this.scopedHolidays)add(h.date,'holiday',h.id||h.name,h.name,h.name,h.dept==='All'?'Company holiday':h.dept+' holiday','tree-palm');
      // Match the original daily celebrations' active member and department scope.
      const all=this.isAdminAuthenticated || this.isSuperUser;
      const dept=String(this.userSession?.dept||'').trim().toLowerCase();
      for(const m of this.members||[]){
        if(!all && (!dept || String(m.dept||'').trim().toLowerCase()!==dept))continue;
        if(this.isExitedMember(m))continue;
        const short=m.firstName || m.name?.split(' ')[0] || 'Team';
        if(m.dob && m.dob.slice(5,7)===key.slice(5)){
          add(year+m.dob.slice(4),'birthday',m.id,m.name,short,'Birthday','cake',m.id);
        }
        if(m.doj && m.doj.slice(5,7)===key.slice(5)){
          const date=year+m.doj.slice(4),years=year-Number(m.doj.slice(0,4));
          if(years>0 || date===today)add(date,'anniversary',m.id,m.name,short,years>0?years+'-year work anniversary':'Joined today','award',m.id);
        }
      }
      return rows.sort((a,b)=>a.date.localeCompare(b.date));
    },
    get agenda(){return this.companyEvents.filter(e=>rcMatch(this.eventType,e.type));}
  };
};

// A single set of controls reads the same record scope as the attendance feed.
window.rcAttendanceBar=function(){
  return {
    get availability(){
      const counts=[0,0,0,0];
      for(const row of this.allRecords){
        if(row.onBreak)counts[1]++;
        else if(row.isActiveDuty)counts[0]++;
        else if(this.leaveRequests.some(r=>r.status==='approved'&&['a','h','lop','loph'].includes(r.type)&&this.isSameMemberRef(r.empId,row.member)&&r.startDate<=row.date&&(r.endDate||r.startDate)>=row.date))counts[2]++;
        else if(['a','lop'].includes(row.statusId))counts[3]++;
      }
      return counts;
    },
    applyVisible(){
      if(!this.hasWriteAccess('record')||!this.feature('bulk',true)||!this.bulkStatus||this.bulkStatus==='co')return;
      const rows=this.shownRecords.filter(r=>this.selectedRows.includes(r.key)&&!this.isDateLocked(r.date));
      const status=this.statusOptions.find(o=>o.id===this.bulkStatus);
      if(!rows.length||!status){this.selectedRows=[];this.bulkStatus='';return this.showNote('No visible, unlocked rows selected.','error')}
      if(!confirm('Set '+rows.length+' visible, unlocked attendance record'+(rows.length===1?'':'s')+' to '+status.label+'?'))return;
      this.applyingBulk=true;
      try{for(const r of rows)this.markAttendance(r.member.id,status.id,r.date)}
      finally{this.applyingBulk=false;this.selectedRows=[];this.bulkStatus='';this.panel=''}
    },

    panel:'',openWidth:0,trigger:null,
    statusChoices:[['all','All statuses'],['active','On duty'],['punchedout','Punched out'],['break','On break']],
    exceptions:['absent','perm','missing','missingOut','breakOver'],
    init(){
      this.$watch('view',()=>{this.panel='';this.selectedRows=[];this.bulkStatus=''});
      for(const key of ['logSearch','filterName','filterDept','logStartDate','logEndDate','quickFilter','floorFilter'])this.$watch(key,()=>{this.selectedRows=[];this.bulkStatus=''});
    },
    openPanel(key,button){
      if(this.panel===key){this.closePanel();return;}
      this.openWidth=window.innerWidth;this.trigger=button;this.panel=key;
    },
    closePanel(){
      this.panel='';this.trigger?.focus({preventScroll:true});
    },
    get period(){
      const a=this.logStartDate||this.initialToday,b=this.logEndDate||a;
      if(a===b)return (a===this.initialToday?'Today, ':'')+this.dateLabel(a)+(a.slice(0,4)===this.initialToday.slice(0,4)?'':' '+a.slice(0,4));
      return (a.slice(0,7)===b.slice(0,7)?String(Number(a.slice(-2))):this.dateLabel(a))+' – '+this.dateLabel(b);
    },
    get shortPeriod(){return this.logStartDate===this.initialToday && this.logEndDate===this.initialToday?'Today':this.logStartDate===this.logEndDate?this.dateLabel(this.logStartDate):'Dates';},
    get fullRange(){
      const start=this.logStartDate||this.initialToday,end=this.logEndDate||start;
      return this.dateLabel(start,true)+(end===start?'':' – '+this.dateLabel(end,true))+(this.isRangeLocked(start,end)?' · Payroll locked':'');
    },
    get allRecords(){return this.getVisibleRecordRows(this.logSearch,'all',this.logSortField,this.logSortAsc);},
    get shownRecords(){
      const quick=this.getVisibleRecordRows(this.logSearch,this.quickFilter,this.logSortField,this.logSortAsc);
      return this.getDisplayRows(this.allRecords,quick,this.punchLogs,this.initialToday);
    },
    get statusLabel(){
      const labels=[...rcValues(this.quickFilter).map(k=>this.statusChoices.find(x=>x[0]===k)?.[1]),...rcValues(this.floorFilter).map(k=>this.floorLabel(k))];
      return labels.length>1?labels.length+' selected':labels[0]||'All statuses';
    },
    get statusCount(){return this.shownRecords.length},
    chooseStatus(quick,floor=''){
      if(floor)this.floorFilter=rcToggle(this.floorFilter,floor,'');
      else if(quick==='all'){this.quickFilter='all';this.floorFilter=''}
      else this.quickFilter=rcToggle(this.quickFilter,quick);
      this.selectedRows=[];
    },
    exportRows(){
      this.panel='';
      this.exportCurrentLogView(this.logSearch,this.quickFilter,this.logSortField,this.logSortAsc,this.shownRecords);
    }
  };
};

function readRail(){try{return localStorage.getItem('rc.smallRail')==='1'}catch{return false}}
function setupFeatureGuards(model){
  const writes={
    policies:'acknowledgePolicy',leave:'submitLeave',swaps:'submitShiftSwap',entry:'submitProductionLog deleteProductionLog',company:'sendWish',recognition:'sendKudos',
    expenses:'submitExpenseClaim',documents:'saveEmployeeDocument deleteEmployeeDocument',
    performance:'submitSelfReview addPerformanceGoal updateGoalProgress completeManagerReview',
    training:'assignTraining updateTrainingStatus',engage:'submitHrTicket submitPulseVote createPulseSurvey updateHrTicket',
    assets:'addCompanyAsset returnCompanyAsset',recruiting:'addJobOpening addCandidate convertCandidateToEmployee updateCandidateStage',
    logedit:'toggleEditLog commitEditLog adminToggleBreak',auditlog:'forceCaptcha',leaveApproval:'approveLeave rejectLeave',
    expenseApproval:'reviewExpenseClaim',swapApproval:'reviewShiftSwap',roster:'openNewMemberForm addMember addJobHistoryEntry',
    identity:'openPinResetModal toggleMemberVerification resetUserPin submitMemberPinReset',split:'toggleSplitShiftAccess',prodRule:'toggleProductionExemption',
    checklists:'addChecklistTask toggleChecklistItem deleteChecklistTask',reviewWork:'reviewProductionLog bulkReviewProductionLogs',
    paylock:'toggleMonthLock',security:'addRole removeRole saveEditRole toggleRoleAccess setRoleRank',
    org:'addDept removeDept saveEditDept',comms:'savePoliciesNote saveCompanyAddress saveWebhookConfig sendBroadcast clearBroadcast addOfficeIp removeOfficeIp',
    schedule:'addShift saveEditShift removeShift addHoliday saveEditHoliday removeHoliday toggleWeekOffDay setLeaveExpiryMode setPermExpiryMode',
    catalog:'addClient addWorkstream saveTargetQuota removeTargetQuota removeClient removeWorkstream',
    compensation:'saveCtcScheduleEntry deleteCtcSchedule',runpay:'buildAndSavePayslip'
  };
  const reads={attExport:'exportCurrentLogView',reportExports:'exportToPDF exportDetailedExcel exportRosterExcel exportSecurityAuditExcel',
    prodExport:'exportProdLogExcel',documents:'openDocModal',checklists:'openChecklistModal'};
  const protect=(name,check)=>{
    const call=model[name];
    if(typeof call!=='function')return;
    model[name]=function(...args){
      if(!check(this,...args)){this.showNote('Your role does not allow this action.','error');return false}
      return call.apply(this,args);
    };
  };
  for(const map of [writes,reads])for(const [key,names] of Object.entries(map)){
    for(const name of names.split(' '))protect(name,self=>self.feature(key,map===writes));
  }
  protect('markAttendance',s=>s.feature(s.applyingBulk?'bulk':'logedit',true));
  protect('saveMemberProfile',s=>s.profileRead!=='failed'&&(!s.editingCtcScheduleId||s.feature('compensation',true))&&s.feature(s.view==='members'?'roster':'myprofile',true));
  protect('openRosterMemberProfile',(s,id,section)=>s.feature('roster')&&(section!=='ctc'||s.feature('compensation')));
  protect('downloadPayslipPDF',(s,slip)=>s.feature(slip?.memberId===s.userSession?.id?'payslips':'register')||s.payrollAllowed);
}

window.rcSecurity=()=>({
  secRole:'',draft:[],original:'',expanded:['attendance','personal','record','members','payroll','master'],
  init(){
    this.chooseRole(this.rankedRoles.find(r=>r!==this.activeAuthSession?.role)||this.rankedRoles[0]);
    this.$watch('rankedRoles.join("|")',()=>{if(!this.rankedRoles.includes(this.secRole))this.chooseRole(this.rankedRoles[0])});
    this.$watch('roleAccess',()=>{if(!this.dirty)this.chooseRole(this.secRole)});
    this.$watch('sessionScope',()=>this.chooseRole(this.rankedRoles[0]));
  },
  get dirty(){return this.original!==JSON.stringify(this.draft)},
  get canConfigure(){return !!this.secRole&&this.hasWriteAccess('master')&&this.feature('security',true)&&!this.securitySaving&&(this.isAdminAuthenticated||this.activeAuthSession?.role!==this.secRole)},
  chooseRole(role){
    this.secRole=role||'';
    this.draft=[...(this.accessSnapshot()[this.secRole]||[])];
    this.original=JSON.stringify(this.draft);
  },
  changeRole(select){
    if(this.dirty&&!window.confirm('Discard unsaved permission changes?')){select.value=this.secRole;return}
    this.chooseRole(select.value);
  },
  level(key){return this.permissionLevel(this.secRole,key,{[this.secRole]:this.draft})},
  eligible(key){
    if(key==='approvals'&&/(^|[\s_-])lead$/i.test(this.secRole.trim()))return true;
    if(!['payroll','prodreview','approvals'].includes(key))return true;
    return this.permissionLevel(this.secRole,key,{[this.secRole]:this.draft.filter(k=>!k.startsWith('v6:'+key+':'))})>0;
  },
  childEligible(group,id){
    if(group!=='approvals'||id==='leaveApproval')return true;
    return this.draft.some(k=>['record_write','members_write','hrsuite_write','superuser'].includes(k));
  },
  setLevel(key,n){
    if(!this.canConfigure)return;
    const native=['master','members','record','summary','dashboard','hrsuite'].includes(key);
    const values=this.draft.filter(v=>!v.startsWith('v6:'+key+':')&&!(native&&[key,key+'_write'].includes(v)));
    if(key==='approvals'&&n>0&&/(^|[\s_-])lead$/i.test(this.secRole.trim())&&
       !values.some(k=>['record_write','members_write','hrsuite_write','superuser'].includes(k))){
      values.push('v6:approvals:enabled');
    }
    if(native){
      if(n>0)values.push(key);
      if(n===2)values.push(key+'_write');
    }else if(n<2)values.push('v6:'+key+(n===0?':off':':read'));
    this.draft=values;
  },
  toggleSection(k){this.expanded=this.expanded.includes(k)?this.expanded.filter(x=>x!==k):[...this.expanded,k]},
  async saveRole(){
    if(!this.canConfigure)return;
    if(this.original!==JSON.stringify(this.accessSnapshot()[this.secRole]||[]))return this.showNote('This role has changed. Reload its permissions before editing.','error');
    if(await this.commitPermissions(this.secRole,this.draft))this.chooseRole(this.secRole);
  }
});

window.rcFilterPreset=page=>({
  saved:false,
  get presetKey(){return 'rc.filters.v6.'+this.sessionScope+'.'+page},
  get fields(){return ['filterName','filterDept',...(page==='record'?['quickFilter','floorFilter','logSearch','logSortField','logSortAsc']:['reportFilter','sortField','sortAsc'])]},
  init(){
    this.$watch('sessionScope',()=>{this.saved=false;this.resetFields();this.restorePreset()});
    this.$watch('view',()=>this.restorePreset());
    this.restorePreset();
  },
  resetFields(){
    if(page==='record'){this.logSearch='';this.quickFilter='all';this.floorFilter='';this.logSortField='name';this.logSortAsc=true;this.selectedRows=[];this.bulkStatus=''}
    else{this.reportFilter='';this.sortField='name';this.sortAsc=true}
  },
  savePreset(){
    if(!this.permitted(page)||this.view!==page)return;
    try{
      localStorage.setItem(this.presetKey,JSON.stringify(Object.fromEntries(this.fields.map(k=>[k,this[k]]))));
      this.saved=true;this.showNote('Filters saved on this device');
    }catch{this.showNote('This device does not allow saved filters.','error')}
  },
  restorePreset(){
    if(!this.permitted(page)||this.view!==page)return;
    try{
      const preset=JSON.parse(localStorage.getItem(this.presetKey)||'null');
      this.saved=!!preset;
      if(!preset)return;
      this.filterDept=this.isSuperUser?rcKeep(preset.filterDept,this.departments):'';
      this.filterName=rcKeep(preset.filterName,this.availablePersonnelOptions.map(m=>m.id));
      if(page==='record'){
        this.quickFilter=rcKeep(preset.quickFilter,['active','break','punchedout'],'all');
        this.floorFilter=rcKeep(preset.floorFilter,['absent','perm','missing','missingOut','breakOver']);
      }
      for(const key of this.fields)if(!['filterName','filterDept','quickFilter','floorFilter'].includes(key)&&typeof preset[key]===typeof this[key])this[key]=preset[key];
      if(page==='record'){this.selectedRows=[];this.bulkStatus=''}
    }catch{this.saved=false}
  },
  clearPreset(){
    try{localStorage.removeItem(this.presetKey)}catch{return this.showNote('Could not remove saved filters.','error')}
    this.saved=false;this.filterName='';this.filterDept='';this.resetFields();this.showNote('Filters cleared');
  }
});

/* Hybrid celebrations: ~1 KB schedule in Supabase system_config, images served statically from GitHub assets/celebrations/. */
function rcCelebrationService(app){
  const key='celebration_schedule_v1', legacyPrefix='celebration_art_';
  const table=()=>app.supabase.from('system_config');
  const read=async name=>{
    const result=await table().select('key,value').eq('key',name);
    if(result.error||!Array.isArray(result.data))throw Error('Unable to read celebration settings. Please refresh.');
    const row=result.data.find(r=>r.key===name);
    if(row&&(!row.value||typeof row.value!=='object'))throw Error('The saved theme data is invalid.');
    return row?row.value:null;
  };
  const art=async path=>path;
  const catalog=async()=>{
    try{
      const res=await fetch('assets/celebrations/catalog.json?d='+encodeURIComponent(app.initialToday||''),{cache:'no-cache'});
      if(!res.ok)return [];
      const json=await res.json();
      return Array.isArray(json)?json:(Array.isArray(json?.images)?json.images:[]);
    }catch{return []}
  };
  const purgeLegacy=async id=>{
    if(!RevCelebrations.isLegacyToken(id))return true;
    try{
      await table().delete().eq('key',legacyPrefix+id);
      return true;
    }catch{return false}
  };
  const save=async({before,revision,nextIndex,remove,canWrite})=>{
    if(!canWrite())throw Error('Your role no longer allows this change.');
    const latest=await read(key);
    if((latest?.revision||'')!==revision)throw Error('The schedule changed in another session. Refresh and check the new dates.');
    if(!canWrite())throw Error('Your session changed. Refresh and try again.');
    let response;
    try{
      const request=revision?table().update({value:nextIndex}).eq('key',key).eq('value->>revision',revision):table().insert({key,value:nextIndex});
      response=await request.select('key');
    }catch{}
    if(response?.error||!response?.data?.some(r=>r.key===key)){
      let found;
      try{found=await read(key)}catch{throw Error('Save status unknown. Refresh the schedule before trying again.')}
      if(found?.revision!==nextIndex.revision){
        throw Error('Could not confirm the change. Refresh the schedule and check your write access.');
      }
    }
    if(before&&RevCelebrations.isLegacyToken(before.art)&&(remove||!nextIndex.entries.some(r=>r.art===before.art))&&canWrite()){
      await purgeLegacy(before.art);
    }
    return '';
  };
  return RevCelebrations.create({read:()=>read(key),art,catalog,save},{
    today:()=>app.initialToday,area:()=>app.signedIn?'workspace':'login',
    actor:()=>app.sessionScope,
    write:()=>app.signedIn&&!app.isImpersonating&&app.hasWriteAccess('master')&&app.feature('celebrations',true),
    scene:d=>'assets/login-'+rcSceneForDay(d).key+'.webp',
    display:value=>{app.celebrationToday=value},
    audit:(verb,rec)=>app.recordAuditLog('CELEBRATION_'+verb,{id:rec.id,name:rec.title},'celebrations','',rec.area+' · '+rec.start+' to '+rec.end,app.initialToday)
  });
}

/* Display labels are shared by the employee, reviewer and notifications views.
   The stored attendance codes and all amounts stay in the original model. */
function rcRequestLabel(type) {
  const raw=String(type??'').trim(), code=raw.toLowerCase();
  switch(code){
    case '1p': return 'Permission · 1 hour';
    case '2p': return 'Permission · 2 hours';
    case 'h': return 'Half day';
    case 'a': return 'Absent';
    case 'wfh': return 'Work from home';
    case 'lop': return 'Loss of pay';
    case 'lop1': return 'Loss of pay · 1 hour';
    case 'lop2': return 'Loss of pay · 2 hours';
    case 'loph': return 'Loss of pay · Half day';
    case 'co': return 'Leave credit';
    default: return this.statusOptions.find(s=>s.id===code)?.label || raw || 'Time off';
  }
}

window.rcAttendanceView=function(){
  const labels={p:'Present',wfh:'WFH','1p':'1h perm.','2p':'2h perm.',h:'Half day',fh:'Holiday',a:'Absent',
    lop:'LOP',lop1:'1h LOP',lop2:'2h LOP',loph:'½ LOP',w:'Weekend',co:'Credit'};
  const shades={p:'green',wfh:'blue','1p':'orange','2p':'orange',h:'orange',fh:'violet',a:'red',lop:'red',
    lop1:'red',lop2:'red',loph:'red',co:'green',w:'slate'};
  const compact={w:'Off',h:'Half',fh:'Hol',co:'CR','1p':'1h P','2p':'2h P',lop1:'1h L',lop2:'2h L',loph:'½ L'};
  const number=value=>Number(Number(value||0).toFixed(3));
  return {
    chooseMonth(step){
      const first=rcDateKey(this.calYear,this.calMonth+step,1);
      this.selectDay(first.slice(0,7)===this.initialToday.slice(0,7)?this.initialToday:first);
    },
    selectDay(date){
      if(!date)return;
      const d=rcDay(date);
      this.calYear=d.getUTCFullYear();
      this.calMonth=d.getUTCMonth();
      this.selectedCalDate=date;
    },
    inspectDay(date){
      this.selectDay(date);
      this.$nextTick(()=>{
        const details=this.$refs.shiftDetails,calendar=this.$refs.monthGrid;
        if(details&&calendar&&details.getBoundingClientRect().top>=calendar.getBoundingClientRect().bottom){
          details.scrollIntoView({block:'nearest'});
        }
      });
    },
    get outsideWindow(){
      return !!this.scopeStartStr && rcDateKey(this.calYear,this.calMonth,1)<this.scopeStartStr;
    },
    get monthTotals(){
      const m=this.individualStats?.metrics||{};
      return [
        ['Present',m.presentMTD??0,'days','calendar-check','green'],
        ['Leave',m.lvMTD??0,'days','tree-palm','blue'],
        ['Permission',m.prmUsedMTD??0,'hrs','timer','orange'],
        ['Loss of pay',m.lopMTD??0,'days','calendar-minus','red'],
        ['Avg. active',this.formatBreakDisplay(m.avgActiveMTD),'','activity','blue'],
        ['Avg. break',this.formatBreakDisplay(m.avgBreakMTD),'','coffee','violet']
      ].map(([label,value,unit,icon,tone])=>({label,value,unit:value===1?unit.replace(/s$/,''):unit,icon,tone}));
    },
    get attendanceCells(){
      return this.calendarDays.map(cell=>{
        if(cell.isEmpty)return cell;
        const code=cell.status || (cell.hasHoliday?'fh':'');
        const events=[cell.hasHoliday&&code!=='fh'?'Holiday':'',cell.hasBirthday?'Birthday':'',cell.hasAnniversary?'Anniversary':''].filter(Boolean);
        const full=code?this.requestLabel(code):cell.dateStr>this.initialToday?'Upcoming':'No status recorded';
        return {...cell,full,tone:shades[code]||'',short:labels[code]||code,compact:compact[code]||this.statusOptions.find(s=>s.id===code)?.display||code,
          description:[this.dateLabel(cell.dateStr,true),full,...events].join(' · ')};
      });
    },
    get focusDay(){
      return this.attendanceCells.find(d=>d.dateStr===this.selectedCalDate)||{};
    },
    get shiftTimes(){
      const log=this.punchLogs[this.selectedCalDate]?.[this.userSession?.id]||{};
      const current=this.getActiveShiftDate()===this.selectedCalDate;
      const breaks=log.breaks||[];
      const active=current?this.liveActiveMins:this.getActiveMinsForLog(log,this.selectedCalDate);
      const rest=current?this.liveTotalBreakMins:this.calculateTotalBreakMins(breaks.filter(b=>b.end));
      return [
        ['Punch in',log.in||'—','log-in'],
        ['Punch out',log.out||(current&&log.in?'In progress':'—'),'log-out'],
        ['Active time',log.in&&(current||log.out)?this.formatBreakDisplay(active):'—','clock-3'],
        ['Break time',log.in||breaks.length?this.formatBreakDisplay(rest):'—','coffee']
      ];
    },
    showBreaksForDay(){
      if(!this.permitted('breaks')||this.selectedCalDate>this.getActiveShiftDate())return;
      this.breakTarget=this.selectedCalDate;
      this.go('breaks');
    },
    get allowances(){
      const m=this.individualStats?.metrics||{};
      return [
        ['Leave','day',m.leaveQuotaYTD,m.usedLeavesYTD,m.remainingLeavesYTD,this.leaveExpiryMode,'blue'],
        ['Permission','hr',m.permQuotaYTD,m.prmUsedYTD,m.prmAvailYTD,this.permExpiryMode,'orange']
      ].map(([label,unit,quota=0,used=0,left=0,mode,tone])=>{
        const over=left<0;
        const usage=quota>0?Math.round(used*100/quota):used>0?100:0;
        const balance=number(Math.abs(left));
        return {label,unit,quota:number(quota),used:number(used),period:mode==='month'?'Monthly':'Year to date',
          tone:over?'red':tone,pct:Math.min(100,Math.max(0,usage)),over,
          summary:balance+' '+unit+(balance===1?'':'s')+(over?' over':' left')};
      });
    }
  };
};

/* Personal files are scoped to the signed-in employee. These form fields are
   local to this page, separate from HR's selected employee in the directory. */
window.rcPersonalFiles=function(){
  const empty=()=>({title:'',category:'Offer Letter',fileUrl:'',expiryDate:''});
  return {
    statusFilter:'all',categoryFilter:'',fileQuery:'',editingFile:false,docBusy:false,removeId:'',
    sourceMode:'file',docForm:empty(),docFileToUpload:null,fileLimit:15,fileError:'',
    get docTargetMemberId(){return this.userSession?.id||''},
    get allowFileAdd(){return this.permitted('documents')&&this.feature('documents',true)},
    get allowFileDelete(){return this.allowFileAdd&&this.hasWriteAccess('members')},
    get personalFiles(){
      if(!this.permitted('documents')||!this.docTargetMemberId)return [];
      return this.getDocumentsForMember(this.docTargetMemberId).map(d=>{
        const days=d.expiryDate?Math.round((rcDay(d.expiryDate)-rcDay(this.initialToday))/86400000):null;
        const flag=days===null||!Number.isFinite(days)?'none':days<0?'expired':days<=30?'soon':'valid';
        const label=flag==='expired'?'Expired':flag==='soon'?(days===0?'Expires today':days===1?'1 day left':days+' days left'):flag==='valid'?'Valid':'No expiry';
        let href='';
        try{const url=new URL(d.fileUrl);if(['http:','https:'].includes(url.protocol))href=url.href}catch{}
        return {...d,href,flag,label,title:d.title||'Untitled document',category:d.category||'General'};
      }).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
    },
    get fileCategories(){return [...new Set(this.personalFiles.map(d=>d.category))].sort((a,b)=>a.localeCompare(b))},
    get fileGroups(){
      const docs=this.personalFiles;
      return [
        {key:'all',title:'All documents',icon:'files',count:docs.length,hue:'blue'},
        {key:'soon',title:'Expiring in 30 days',icon:'calendar-clock',count:docs.filter(d=>d.flag==='soon').length,hue:'orange'},
        {key:'expired',title:'Expired',icon:'clock-alert',count:docs.filter(d=>d.flag==='expired').length,hue:'red'}
      ];
    },
    get filteredFiles(){
      const q=this.fileQuery.trim().toLowerCase();
      return this.personalFiles.filter(d=>rcMatch(this.statusFilter,d.flag)&&
        rcMatch(this.categoryFilter,d.category)&&[d.title,d.category,d.uploadedBy].join(' ').toLowerCase().includes(q));
    },
    clearFileFilters(){
      this.fileQuery='';this.categoryFilter='';this.statusFilter='all';this.fileLimit=15;this.removeId='';
    },
    closeFileEditor(){
      this.docForm=empty();this.docFileToUpload=null;this.fileError='';this.editingFile=false;this.sourceMode='file';
      this.$nextTick(()=>this.$refs.addPersonalFile?.focus({preventScroll:true}));
    },
    addPersonalFile(){
      if(!this.allowFileAdd||this.docBusy)return;
      this.removeId='';this.editingFile=true;
      this.$nextTick(()=>this.$refs.personalTitle?.focus());
    },
    async savePersonalFile(){
      if(!this.allowFileAdd||this.docBusy)return;
      this.fileError='';
      if(!this.docForm.title.trim()){this.fileError='Enter a document title.';return}
      if(this.sourceMode==='file'){
        this.docForm.fileUrl='';
        if(!this.docFileToUpload){this.fileError='Choose a file to upload.';return}
      }else{
        this.docFileToUpload=null;
        try{if(!['https:','http:'].includes(new URL(this.docForm.fileUrl).protocol))throw Error()}
        catch{this.fileError='Use a complete link starting with https:// or http://.';return}
      }
      const owner=this.sessionScope;
      this.docBusy=true;
      try{
        const ok=await this.saveEmployeeDocument();
        if(this.sessionScope!==owner)return;
        if(ok===true){this.clearFileFilters();this.closeFileEditor()}
        else this.fileError='Save was not confirmed. Check the file or link and try again.';
      }finally{this.docBusy=false}
    },
    async removePersonalFile(id){
      if(!this.allowFileDelete||this.docBusy||this.removeId!==id||!this.personalFiles.some(d=>d.id===id))return;
      this.docBusy=true;
      try{
        if(await this.deleteEmployeeDocument(id)){
          this.removeId='';
          this.categoryFilter=rcKeep(this.categoryFilter,this.fileCategories);
        }
      }finally{this.docBusy=false}
    }
  };
};

;
/* RevCentric Workday | 4 of 4 | datepicker.js */
/* RevCentric Workspace · Modern Drop-In Date & Month Picker
 * Automatically enhances all <input type="date"> and <input type="month"> fields
 * (including Alpine x-if views and modals) without altering DOM structure or bindings.
 */
(() => {
  'use strict';

  const MONTHS_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const MONTHS_SHORT = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];
  const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  const RANGE_PAIRS = [
    ['prodRangeStart', 'prodRangeEnd'],
    ['logStartDate', 'logEndDate'],
    ['summaryStartDate', 'summaryEndDate'],
    ['payslipFeeder.startDate', 'payslipFeeder.endDate'],
    ['newLeave.startDate', 'newLeave.endDate'],
    ['profileForm.effectiveFrom', 'profileForm.effectiveTo']
  ];

  const nativeValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  )?.set;

  const pad2 = (n) => (n < 10 ? '0' + n : String(n));
  const fmtDate = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
  const fmtMonth = (y, m) => `${y}-${pad2(m + 1)}`;

  function parseISO(str) {
    if (!str || typeof str !== 'string') return null;
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
    if (dm) {
      const y = +dm[1], m = +dm[2] - 1, d = +dm[3];
      const dt = new Date(y, m, d);
      if (dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) {
        return { y, m, d };
      }
      return null;
    }
    const mm = /^(\d{4})-(\d{2})$/.exec(str.trim());
    if (mm) {
      const y = +mm[1], m = +mm[2] - 1;
      if (m >= 0 && m <= 11) return { y, m, d: 1 };
    }
    return null;
  }

  function todayParts() {
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth(), d: now.getDate() };
  }

  function isTargetInput(el) {
    if (!el || el.tagName !== 'INPUT') return false;
    const t = el.type;
    if (t !== 'date' && t !== 'month') return false;
    if (el.disabled || el.readOnly) return false;
    if (el.closest('[inert]')) return false;
    return true;
  }

  function findRangeBounds(input) {
    if (!input || input.type !== 'date') return null;
    const model = input.getAttribute('x-model') || '';
    if (!model) return null;
    const pair = RANGE_PAIRS.find(([a, b]) => a === model || b === model);
    if (!pair) return null;
    const scope =
      input.closest('form, .ra-range, .ws-toolbar, .rc-card, .rc-leave-panel, aside, section') ||
      document;
    const startEl = scope.querySelector(`input[type="date"][x-model="${pair[0]}"]`);
    const endEl = scope.querySelector(`input[type="date"][x-model="${pair[1]}"]`);
    if (!startEl || !endEl) return null;
    const s = startEl.value && parseISO(startEl.value) ? startEl.value : '';
    const e = endEl.value && parseISO(endEl.value) ? endEl.value : '';
    if (s && e && s <= e) return { start: s, end: e };
    return null;
  }

  function isDateDisabled(iso, input) {
    if (!input) return false;
    const min = input.min ? input.min.slice(0, 10) : '';
    const max = input.max ? input.max.slice(0, 10) : '';
    if (min && iso < min) return true;
    if (max && iso > max) return true;
    return false;
  }

  function isMonthDisabled(ym, input) {
    if (!input) return false;
    const min = input.min ? input.min.slice(0, 7) : '';
    const max = input.max ? input.max.slice(0, 7) : '';
    if (min && ym < min) return true;
    if (max && ym > max) return true;
    return false;
  }

  function commitValue(input, val) {
    if (!input) return;
    if (nativeValueSetter) nativeValueSetter.call(input, val);
    else input.value = val;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // State
  let pop = null;
  let activeInput = null;
  let mode = 'date';        // 'date' | 'month'
  let view = 'days';        // 'days' | 'months' | 'years'
  let viewYear = 2026;
  let viewMonth = 0;        // 0-11
  let decadeStart = 2020;
  let focusISO = '';        // Keyboard-focused date/month
  let rafPos = 0;
  let justHandledMouseDown = false;

  const CHEV_L = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
  const CHEV_R = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

  function ensurePopover() {
    if (pop) return pop;
    pop = document.createElement('div');
    pop.className = 'rc-dp';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    pop.setAttribute('hidden', '');

    // Keep focus on the bound input so @focusout handlers (like .ra-bar) never close parent panels
    pop.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Stop click propagation so Alpine @click.outside / @click.away never close parent panels
    pop.addEventListener('click', (e) => {
      e.stopPropagation();
      const btn = e.target.closest('button[data-act]');
      if (!btn || btn.disabled) return;
      handleAction(btn.dataset.act, btn.dataset.val);
    });

    document.body.appendChild(pop);
    return pop;
  }

  function handleAction(act, val) {
    if (!activeInput) return;

    if (act === 'prev') {
      if (view === 'days') {
        viewMonth--;
        if (viewMonth < 0) { viewMonth = 11; viewYear--; }
      } else if (view === 'months') {
        viewYear--;
      } else {
        decadeStart -= 12;
      }
      render();
      return;
    }

    if (act === 'next') {
      if (view === 'days') {
        viewMonth++;
        if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      } else if (view === 'months') {
        viewYear++;
      } else {
        decadeStart += 12;
      }
      render();
      return;
    }

    if (act === 'switch-view') {
      if (view === 'days') {
        view = 'months';
      } else if (view === 'months') {
        decadeStart = Math.floor(viewYear / 12) * 12;
        view = 'years';
      } else {
        view = mode === 'month' ? 'months' : 'days';
      }
      render();
      return;
    }

    if (act === 'pick-year') {
      viewYear = +val;
      view = 'months';
      render();
      return;
    }

    if (act === 'pick-month') {
      const m = +val;
      if (mode === 'month') {
        const ym = fmtMonth(viewYear, m);
        if (!isMonthDisabled(ym, activeInput)) {
          commitValue(activeInput, ym);
          close();
        }
      } else {
        viewMonth = m;
        view = 'days';
        render();
      }
      return;
    }

    if (act === 'pick-day') {
      if (!isDateDisabled(val, activeInput)) {
        commitValue(activeInput, val);
        close();
      }
      return;
    }

    if (act === 'today') {
      const t = todayParts();
      if (mode === 'month') {
        const ym = fmtMonth(t.y, t.m);
        if (!isMonthDisabled(ym, activeInput)) {
          commitValue(activeInput, ym);
          close();
        }
      } else {
        const iso = fmtDate(t.y, t.m, t.d);
        if (!isDateDisabled(iso, activeInput)) {
          commitValue(activeInput, iso);
          close();
        }
      }
      return;
    }

    if (act === 'clear') {
      commitValue(activeInput, '');
      close();
    }
  }

  function render() {
    if (!pop || !activeInput) return;
    const t = todayParts();
    const todayISO = fmtDate(t.y, t.m, t.d);
    const todayYM = fmtMonth(t.y, t.m);
    const curVal = (activeInput.value || '').trim();
    const canClear = !activeInput.required;

    let headingText = '';
    let headingTitle = '';
    if (view === 'days') {
      headingText = `${MONTHS_FULL[viewMonth]} ${viewYear}`;
      headingTitle = 'Select month and year';
    } else if (view === 'months') {
      headingText = String(viewYear);
      headingTitle = 'Select year';
    } else {
      headingText = `${decadeStart} – ${decadeStart + 11}`;
      headingTitle = 'Back to calendar';
    }

    let bodyHTML = '';

    if (view === 'days') {
      const range = findRangeBounds(activeInput);
      const firstDow = new Date(viewYear, viewMonth, 1).getDay();
      const daysInCur = new Date(viewYear, viewMonth + 1, 0).getDate();
      const daysInPrev = new Date(viewYear, viewMonth, 0).getDate();

      const cells = [];
      for (let i = 0; i < 42; i++) {
        let cy = viewYear, cm = viewMonth, cd = 0, outside = false;
        if (i < firstDow) {
          outside = true;
          cm = viewMonth - 1;
          if (cm < 0) { cm = 11; cy--; }
          cd = daysInPrev - firstDow + i + 1;
        } else if (i >= firstDow + daysInCur) {
          outside = true;
          cm = viewMonth + 1;
          if (cm > 11) { cm = 0; cy++; }
          cd = i - firstDow - daysInCur + 1;
        } else {
          cd = i - firstDow + 1;
        }

        const iso = fmtDate(cy, cm, cd);
        const disabled = isDateDisabled(iso, activeInput);
        const selected = curVal === iso;
        const isToday = todayISO === iso;
        const isFocused = focusISO === iso;
        const inRange = !!(range && iso > range.start && iso < range.end);
        const isRangeEdge = !!(range && (iso === range.start || iso === range.end));

        const cls = ['rc-dp-day'];
        if (outside) cls.push('is-out');
        if (isToday) cls.push('is-today');
        if (inRange) cls.push('is-range');
        if (isRangeEdge) cls.push('is-edge');
        if (selected) cls.push('is-sel');
        if (isFocused) cls.push('is-kbd');

        cells.push(
          `<button type="button" class="${cls.join(' ')}" data-act="pick-day" data-val="${iso}"` +
          `${disabled ? ' disabled' : ''}` +
          `${selected ? ' aria-selected="true"' : ''}` +
          `${isToday ? ' aria-current="date"' : ''}` +
          ` aria-label="${MONTHS_FULL[cm]} ${cd}, ${cy}">${cd}</button>`
        );
      }

      bodyHTML =
        `<div class="rc-dp-wk" aria-hidden="true">${WEEKDAYS.map(w => `<span>${w}</span>`).join('')}</div>` +
        `<div class="rc-dp-days" role="grid">${cells.join('')}</div>`;
    } else if (view === 'months') {
      const selParts = parseISO(curVal);
      const items = MONTHS_SHORT.map((label, m) => {
        const ym = fmtMonth(viewYear, m);
        const disabled = mode === 'month' && isMonthDisabled(ym, activeInput);
        const selected = selParts && selParts.y === viewYear && selParts.m === m;
        const isCur = t.y === viewYear && t.m === m;
        const cls = ['rc-dp-cell'];
        if (isCur) cls.push('is-today');
        if (selected) cls.push('is-sel');
        return `<button type="button" class="${cls.join(' ')}" data-act="pick-month" data-val="${m}"${disabled ? ' disabled' : ''}${selected ? ' aria-selected="true"' : ''}>${label}</button>`;
      });
      bodyHTML = `<div class="rc-dp-grid">${items.join('')}</div>`;
    } else {
      const selParts = parseISO(curVal);
      const items = [];
      for (let y = decadeStart; y < decadeStart + 12; y++) {
        const selected = selParts && selParts.y === y;
        const isCur = t.y === y;
        const cls = ['rc-dp-cell'];
        if (isCur) cls.push('is-today');
        if (selected) cls.push('is-sel');
        items.push(`<button type="button" class="${cls.join(' ')}" data-act="pick-year" data-val="${y}"${selected ? ' aria-selected="true"' : ''}>${y}</button>`);
      }
      bodyHTML = `<div class="rc-dp-grid">${items.join('')}</div>`;
    }

    const todayDisabled = mode === 'month'
      ? isMonthDisabled(todayYM, activeInput)
      : isDateDisabled(todayISO, activeInput);

    pop.innerHTML =
      `<div class="rc-dp-head">` +
        `<button type="button" class="rc-dp-nav" data-act="prev" aria-label="Previous">${CHEV_L}</button>` +
        `<button type="button" class="rc-dp-title" data-act="switch-view" title="${headingTitle}">${headingText}</button>` +
        `<button type="button" class="rc-dp-nav" data-act="next" aria-label="Next">${CHEV_R}</button>` +
      `</div>` +
      bodyHTML +
      `<div class="rc-dp-foot">` +
        `<button type="button" class="rc-dp-btn rc-dp-today" data-act="today"${todayDisabled ? ' disabled' : ''}>${mode === 'month' ? 'This Month' : 'Today'}</button>` +
        (canClear ? `<button type="button" class="rc-dp-btn rc-dp-clear" data-act="clear"${curVal ? '' : ' disabled'}>Clear</button>` : '') +
      `</div>`;

    position();
  }

  function position() {
    if (!pop || !activeInput || pop.hasAttribute('hidden')) return;
    if (!document.body.contains(activeInput)) { close(); return; }

    const rect = activeInput.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) { close(); return; }

    const margin = 10;
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pw = pop.offsetWidth || 284;
    const ph = pop.offsetHeight || 312;

    let left = rect.left;
    if (left + pw > vw - margin) left = Math.max(margin, rect.right - pw);
    if (left < margin) left = margin;

    let top = rect.bottom + gap;
    if (top + ph > vh - margin && rect.top - gap - ph >= margin) {
      top = rect.top - gap - ph;
    } else if (top + ph > vh - margin) {
      top = Math.max(margin, vh - ph - margin);
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function schedulePosition() {
    if (!activeInput || rafPos) return;
    rafPos = requestAnimationFrame(() => {
      rafPos = 0;
      position();
    });
  }

  function open(input) {
    if (!isTargetInput(input)) return;
    ensurePopover();

    activeInput = input;
    mode = input.type === 'month' ? 'month' : 'date';
    view = mode === 'month' ? 'months' : 'days';

    const parsed = parseISO(input.value) || parseISO(input.min) || todayParts();
    viewYear = parsed.y;
    viewMonth = parsed.m;
    decadeStart = Math.floor(viewYear / 12) * 12;
    focusISO = input.value || (mode === 'month' ? fmtMonth(parsed.y, parsed.m) : fmtDate(parsed.y, parsed.m, parsed.d));

    pop.setAttribute('aria-label', mode === 'month' ? 'Choose month' : 'Choose date');
    pop.removeAttribute('hidden');
    activeInput.classList.add('rc-dp-active');
    render();
  }

  function close() {
    if (activeInput) {
      activeInput.classList.remove('rc-dp-active');
      activeInput = null;
    }
    if (pop) pop.setAttribute('hidden', '');
    if (rafPos) { cancelAnimationFrame(rafPos); rafPos = 0; }
  }

  // Capture-phase interaction hooks on all native date/month inputs
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const input = e.target && e.target.tagName === 'INPUT' ? e.target : null;
    if (input && isTargetInput(input)) {
      e.preventDefault();
      justHandledMouseDown = true;
      setTimeout(() => { justHandledMouseDown = false; }, 350);
      if (activeInput === input && pop && !pop.hasAttribute('hidden')) {
        close();
      } else {
        input.focus({ preventScroll: true });
        open(input);
      }
      return;
    }
    if (activeInput && pop && !pop.hasAttribute('hidden') && !pop.contains(e.target)) {
      close();
    }
  }, true);

  document.addEventListener('click', (e) => {
    const input = e.target && e.target.tagName === 'INPUT' ? e.target : null;
    if (input && isTargetInput(input)) {
      e.preventDefault();
      if (justHandledMouseDown) {
        justHandledMouseDown = false;
        return;
      }
      if (activeInput === input && pop && !pop.hasAttribute('hidden')) {
        close();
      } else {
        input.focus({ preventScroll: true });
        open(input);
      }
    }
  }, true);

  // Keyboard support (Escape closes picker only, arrows move date, Enter commits)
  window.addEventListener('keydown', (e) => {
    const targetIsPickerInput = isTargetInput(e.target);

    if (!activeInput || !pop || pop.hasAttribute('hidden')) {
      if (targetIsPickerInput && (e.key === 'ArrowDown' || e.key === ' ' || e.key === 'Enter')) {
        if (e.key === 'Enter' && e.target.form) return; // Allow normal form submit if already filled
        e.preventDefault();
        open(e.target);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      return;
    }

    if (e.key === 'Tab') {
      close();
      return;
    }

    if (mode === 'date' && view === 'days') {
      const stepMap = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -7,
        ArrowDown: 7
      };
      if (e.key in stepMap) {
        e.preventDefault();
        const base = parseISO(focusISO) || parseISO(activeInput.value) || todayParts();
        const next = new Date(base.y, base.m, base.d + stepMap[e.key]);
        viewYear = next.getFullYear();
        viewMonth = next.getMonth();
        focusISO = fmtDate(viewYear, viewMonth, next.getDate());
        render();
        return;
      }
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        handleAction(e.key === 'PageUp' ? 'prev' : 'next');
        return;
      }
      if (e.key === 'Enter' && focusISO && !isDateDisabled(focusISO, activeInput)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        commitValue(activeInput, focusISO);
        close();
      }
    }
  }, true);

  window.addEventListener('scroll', schedulePosition, true);
  window.addEventListener('resize', schedulePosition, { passive: true });
})();


;
// Categorical filters. Scalar values from earlier saved presets still work.
function rcValues(input) {
  return Array.isArray(input) ? input.map(String) : input == null || input === '' || input === 'all' ? [] : [String(input)];
}
function rcIncludes(input, value) {
  const list = rcValues(input);
  return value === 'all' ? !list.length : list.includes(String(value));
}
function rcMatch(input, value) {
  const list=rcValues(input);
  return !list.length || list.includes(String(value));
}
function rcToggle(input, value, empty='all') {
  if (value === 'all') return empty;
  const list=new Set(rcValues(input)), key=String(value);
  if(!list.delete(key)) list.add(key);
  return list.size ? [...list] : empty;
}
function rcKeep(input, allowed, empty='') {
  const keys=new Set(allowed.map(String)), result=rcValues(input).filter(k=>keys.has(k));
  return result.length ? [...new Set(result)] : empty;
}
function rcPeople(people) {
  return people.map(m=>[m.id,m.name||m.empId,m.empId||'']);
}
function rcMonths(rows) {
  return [...new Set(rows.map(r=>r.month || r.startDate?.slice(0,7)).filter(Boolean))].sort().reverse();
}
// Render in the document layer so sticky toolbars and scrolling cards cannot clip the list.
document.addEventListener('alpine:init',()=>{
  let closeCurrent=null,serial=0;
  Alpine.directive('picks',(button,{expression},{evaluateLater,effect,cleanup})=>{
    const read=evaluateLater(expression), name=button.getAttribute('aria-label'), empty=button.dataset.empty||'';
    let lastScope,values=[],choices=[],popup=null,search,list,summary,all,close;
    const id='rc-pick-'+(++serial);
    const make=(tag,cls,txt)=>{
      const el=document.createElement(tag);el.className=cls;
      if(txt!=null)el.textContent=txt;
      if(tag==='button')el.type='button';
      return el;
    };
    const label=make('span','rc-pick-label');
    button.append(label);
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-expanded','false');
    const publish=picks=>button.dispatchEvent(new CustomEvent('rc-pick',{detail:picks.length?picks:empty,bubbles:true}));
    function draw(){
      if(!popup)return;
      const q=search.value.toLowerCase().trim();
      const shown=choices.filter(x=>x.full.toLowerCase().includes(q));
      const keys=new Set(values);
      const scroll=list.scrollTop,focused=document.activeElement?.dataset?.pick;
      list.replaceChildren();
      for(const item of shown){
        const row=make('label','rc-pick-row'), check=make('input','');
        check.type='checkbox';check.dataset.pick=item.key;check.checked=keys.has(item.key);
        row.append(check,make('span','',item.text));
        if(item.hint && item.hint!==item.text)row.append(make('small','',item.hint));
        list.append(row);
        if(item.key===focused)check.focus({preventScroll:true});
      }
      if(!shown.length)list.append(make('p','rc-pick-none',q?'No matches':'No options available'));
      list.scrollTop=scroll;
      summary.textContent=values.length?values.length+' selected':'No restrictions';
      all.textContent=q?'Select matches':'Select all';
      all.disabled=!shown.length || shown.every(x=>keys.has(x.key));
      all.onclick=()=>publish([...new Set([...values,...shown.map(x=>x.key)])]);
    }
    function place(){
      if(!popup)return;
      const r=button.getBoundingClientRect(),w=innerWidth,h=window.visualViewport?.height||innerHeight;
      if(!r.width||r.bottom<0||r.top>innerHeight)return close(false);
      const down=h-r.bottom-12, up=r.top-12, above=down<285&&up>down;
      const height=Math.min(403,h-20,Math.max(225,above?up:down));
      popup.style.maxHeight=height+'px';
      popup.style.left=Math.max(8,Math.min(w-popup.offsetWidth-8,r.left))+'px';
      popup.style.top=Math.max(8,Math.min(h-popup.offsetHeight-8,above?r.top-popup.offsetHeight-6:r.bottom+6))+'px';
    }
    function open(){
      if(popup)return close(true);
      closeCurrent?.(false);
      popup=make('div','rc-picker');
      popup.id=id;popup.setAttribute('role','dialog');popup.setAttribute('aria-label',name);
      button.setAttribute('aria-expanded','true');button.setAttribute('aria-controls',id);
      const head=make('div','rc-pick-head'),clear=make('button','','Clear'),foot=make('div','rc-pick-foot'),done=make('button','rc-pick-done','Done');
      head.append(make('strong','',name),clear);
      search=make('input','rc-pick-find');search.type='search';search.placeholder='Search options';search.setAttribute('aria-label','Search options');
      search.autocomplete='off';search.oninput=()=>{list.scrollTop=0;draw();place()};
      list=make('div','rc-pick-list custom-scrollbar');
      list.onchange=e=>{
        const key=e.target.dataset.pick;
        if(key!=null)publish(e.target.checked?[...values,key]:values.filter(k=>k!==key));
      };
      all=make('button','','Select all');summary=make('span','');summary.setAttribute('aria-live','polite');
      clear.onclick=()=>{search.value='';publish([]);draw()};done.onclick=()=>close(true);
      foot.append(all,summary,done);
      popup.append(head,search,list,foot);
      document.body.append(popup);
      const outside=e=>{if(popup&&!popup.contains(e.target)&&!button.contains(e.target))close(false)};
      const onScroll=e=>{if(!popup?.contains(e.target))place()};
      popup.onkeydown=e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true)}
        if(e.key==='Tab'&&((e.shiftKey&&e.target===clear)||(!e.shiftKey&&e.target===done))){e.preventDefault();close(true)}
      };
      close=closeCurrent=(focus=false)=>{
        if(!popup)return;
        document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);
        window.removeEventListener('resize',place);window.visualViewport?.removeEventListener('resize',place);
        window.removeEventListener('scroll',onScroll,true);
        popup.remove();popup=null;closeCurrent=null;
        button.removeAttribute('aria-controls');button.setAttribute('aria-expanded','false');
        if(focus)button.focus({preventScroll:true});
      };
      document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true);
      window.addEventListener('scroll',onScroll,true);window.addEventListener('resize',place);
      window.visualViewport?.addEventListener('resize',place);
      draw();place();if(popup)(innerWidth>600?search:clear).focus({preventScroll:true});
    }
    button.addEventListener('click',open);
    effect(()=>read(([selection,items,scope])=>{
      if(popup&&lastScope!==scope)close(false);
      lastScope=scope;
      values=rcValues(selection);
      const unique=new Map();
      for(const item of items){
        const [id,text,hint]=Array.isArray(item)?item:[item,item,''];
        if(id==null||id==='')continue;
        const key=String(id);
        unique.set(key,{key,text:String(text??key),hint:String(hint||''),full:[text,hint].filter(Boolean).join(' · ')});
      }
      choices=[...unique.values()];
      const names=values.map(k=>unique.get(k)?.text||'Unavailable');
      const noun=({filterDept:'departments',prodReviewDept:'departments',filterName:'people',prodReviewMember:'people',rosterFilter:'filters',yearFilter:'periods',payslipMonthFilter:'months',categoryFilter:'categories',auditActions:'actions',auditActors:'actors',historyStatus:'statuses'})[button.dataset.filterKey]||'selected';
      label.textContent=!values.length?button.dataset.all:names.length===1?names[0]:names.length+' '+noun;
      button.dataset.active=String(values.length>0);
      button.title=names.join(', ')||button.dataset.all;
      button.setAttribute('aria-description',button.title);
      draw();place();
    }));
    cleanup(()=>{if(popup)close(false);button.removeEventListener('click',open)});
  });
});
function rcYears(previous,next){
  const years=rcValues(next);
  if(!years.length)return 'all';
  if(years.length>1&&years.includes('upcoming')){
    return rcIncludes(previous,'upcoming')?years.filter(y=>y!=='upcoming'):['upcoming'];
  }
  return years;
}

// Build from the visible roster only. A second manager gets a link to the
// person's main branch so a shared team is never expanded twice.
function rcReportingTree(list, filter, today, hierarchy, roles, folded) {
  const clean=v=>String(v??'').trim().toLowerCase();
  const chosen=rcValues(filter);
  const visible=list.filter(m=>!m.doe||m.doe>today||chosen.includes('exit'));
  const rank=m=>{
    const n=Number(hierarchy?.[m.role]);
    if(n>0&&Number.isFinite(n))return n;
    const pos=(roles||[]).findIndex(role=>clean(role)===clean(m.role));
    return pos<0?999:pos+1;
  };
  const nodes=visible.map((m,i)=>({m,i,id:String(m.id),rank:rank(m),parents:[],children:[],issues:[]}));
  const compare=(a,b)=>a.rank-b.rank||a.i-b.i;
  const refs=new Map();
  for(const node of nodes){
    for(const key of new Set([clean(node.id),clean(node.m.empId)])){
      if(key)refs.set(key,refs.has(key)?null:node);
    }
  }
  for(const node of nodes){
    const m=node.m;
    const values=[m.managerId,m.manager_id,...(Array.isArray(m.managerIds)?m.managerIds:[]),...(Array.isArray(m.manager_ids)?m.manager_ids:[])];
    for(const key of new Set(values.map(clean).filter(Boolean))){
      const parent=refs.get(key);
      if(parent===node)node.issues.push('Self-reference');
      else if(parent===null)node.issues.push('Ambiguous manager ID');
      else if(!parent)node.issues.push('Manager unavailable in this view');
      else if(!node.parents.includes(parent))node.parents.push(parent);
    }
    node.parent=node.parents[0]||null;
  }
  // Each employee has at most one primary parent. Detect cycles iteratively,
  // detach a deterministic edge for display only and retain all people.
  const checked=new Set();
  for(const start of nodes){
    const chain=[],position=new Map();
    let current=start;
    while(current&&!checked.has(current)){
      if(position.has(current)){
        const loop=chain.slice(position.get(current));
        const group=new Set(loop);
        for(const item of loop)item.issues.push('Reporting cycle');
        const pivot=loop.slice().sort(compare).find(n=>n.parents.some(p=>!group.has(p)&&!p.parent))||loop.slice().sort(compare)[0];
        pivot.parent=pivot.parents.find(p=>!group.has(p)&&!p.parent)||null;
        break;
      }
      position.set(current,chain.length);
      chain.push(current);current=current.parent;
    }
    for(const item of chain)checked.add(item);
  }
  for(const node of nodes){
    if(node.parent)node.parent.children.push({node,linked:false});
    for(const parent of node.parents){
      if(parent===node.parent)continue;
      let a=parent;
      while(a&&a!==node)a=a.parent;
      if(a===node){if(!node.issues.includes('Reporting cycle'))node.issues.push('Reporting cycle');continue}
      parent.children.push({node,linked:true});
    }
  }
  const roots=nodes.filter(n=>!n.parent).sort(compare);
  const collapsed=new Set(folded);
  const branches=nodes.filter(n=>n.children.length).map(n=>n.id);
  const output=[],stack=roots.slice().reverse().map(node=>({node,depth:0,lines:[],last:true,linked:false}));
  let flagged=0;
  while(stack.length){
    const {node,depth,lines,last,linked,via}=stack.pop();
    const {m,id,children}=node;
    const count=linked?0:children.length;
    const open=count>0&&!collapsed.has(id);
    const note=linked?'Also reports here':Array.from(new Set(node.issues)).join(' · ');
    if(!linked&&node.issues.some(issue=>issue!=='Manager unavailable in this view'))flagged++;
    output.push({key:JSON.stringify([linked?via:null,id]),id,m,linked,open,count,note,depth,lines,last,
      manager:node.parent?.m.name||'',other:linked?'':node.parents.filter(p=>p!==node.parent&&!node.issues.includes('Reporting cycle')).map(p=>p.m.name).join(', ')});
    if(!open)continue;
    const next=depth&&!last?[...lines,depth]:lines;
    children.sort((a,b)=>compare(a.node,b.node));
    for(let i=children.length-1;i>=0;i--)stack.push({...children[i],via:id,depth:depth+1,lines:next,last:i===children.length-1});
  }
  return {rows:output,branches,people:nodes.length,roots:roots.length,flagged};
}
function rcOrgView(){
  return {
    tree:{rows:[],branches:[],people:0,roots:0,flagged:0},folded:[],
    toggleBranch(id){
      this.folded=this.folded.includes(id)?this.folded.filter(k=>k!==id):[...this.folded,id];
    },
    jumpTo(id){
      this.folded=[];
      this.$nextTick(()=>{
        const el=Array.from(this.$refs.orgBody.querySelectorAll('[data-primary]')).find(e=>e.dataset.primary===id);
        if(el){el.scrollIntoView({block:'center',inline:'nearest'});el.focus({preventScroll:true})}
      });
    }
  };
}

// Resolve legacy employee codes without guessing when two staff IDs collide.
function rcManagerIndex(people){
  const byRef=new Map();
  for(const person of people){
    for(const key of new Set([rcClean(person.id),rcClean(person.empId)])){
      if(key)byRef.set(key,byRef.has(key)?null:person);
    }
  }
  return byRef;
}
function rcManagerLoop(person,people){
  const self=new Set([rcClean(person.id),rcClean(person.empId)].filter(Boolean));
  const byRef=rcManagerIndex(people),seen=new Set();
  const links=m=>Array.isArray(m.managerIds)&&m.managerIds.length?m.managerIds:[m.managerId];
  const todo=[...links(person)];
  while(todo.length){
    const key=rcClean(todo.pop());
    if(!key||seen.has(key))continue;
    if(self.has(key))return true;
    seen.add(key);
    const parent=byRef.get(key);
    if(parent){
      if(self.has(rcClean(parent.id))||self.has(rcClean(parent.empId)))return true;
      todo.push(...links(parent));
    }
  }
  return false;
}
