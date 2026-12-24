/* Supply the original sync routine with a numeric starting epoch before
   Alpine invokes init(). Keep the data layer and its permissions in app.js. */
window.revAttendance = function () {
  const model = window.attendanceApp();
  if (!Number.isFinite(model._syncEpoch)) model._syncEpoch = 0;
  if (model._syncInFlight == null) model._syncInFlight = null;
  model.requestLabel=rcRequestLabel;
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
      const refreshArt=()=>{if(this.supabase)return celebrations.refresh()};
      this.$nextTick(refreshArt);
      this.$watch('initialToday',()=>{this.holidayBannerDismissed=false;celebrations.apply();refreshArt()});
      this.$watch('sessionScope',()=>{
        celebrations.disposeEditor();
        celebrations.apply();refreshArt();
      });
      this.$watch('lastSync',refreshArt);
      this.$watch('roleAccess',()=>celebrations.draw());
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshArt()});
      window.addEventListener('online',refreshArt);
      window.setInterval(()=>{if(!document.hidden)refreshArt()},5*60*1000);
      this.$watch('userSession?.id', () => {
        this.resetSessionUI();this.chooseBook('leave');this.swapEditor=false;this.showDocModal=false;this.breakTarget='';this.workPane='day'; this.payPane='payslips';this.showLeaveModal=false;
        profileRequest++;this.profileState='idle';this.profileEdited=false;
        if(this.view==='hrsuite' && this.hrTab==='myprofile' && this.userSession) this.openMyProfile();
        this.navDrawerOpen=false; this.showUserDropdown=false; this.searchVisible=false; this.showWorld=false;
        this.resetScroll();
      });
      this.$watch('roleAccess',()=>{
        if(this.signedIn && !this.permitted(this.uiKey)){this.payReview=null;this.go('day')}
        if(!this.permitted('leave'))this.showLeaveModal=false;
        if(!this.permitted('documents'))this.showDocModal=false;
        if(!this.feature('register')&&!this.feature('payslips'))this.activePayslipModal=null;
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
    syncOpen:false,refreshBusy:false,online:navigator.onLine,punchBusy:false,
    resetSessionUI(){
      this.profileSaveFailed=false;this.syncOpen=false;this.swapFailure=false;this.swapDraft=null;this.swapForm={targetId:'',swapDate:'',reason:''};
      this.payReview=null;this.rosterFilters={};this.lastSync=0;this.lastSyncAttempt=0;this.syncIssues=[];this.editingOwn=false;
      this.showLogoutModal=false;this.showNotifications=false;this.activePayslipModal=null;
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
    get dailyActions(){
      if(!this.userSession||this.isImpersonating)return [];
      const a=[],n=(this.feature('leaveApproval')?this.pendingLeaveCount:0)+(this.feature('expenseApproval')?this.pendingExpenseClaims.length:0)+(this.feature('swapApproval')?this.pendingShiftSwaps.length:0);
      if(!this.noPunchToday&&!this.isProductionInfoComplete&&this.permitted('entry'))a.push({route:'entry',label:'Complete production log'});
      if(n)a.push({route:'inbox',label:'Review '+n+' request'+(n===1?'':'s')});
      if(!this.hasAcknowledgedPolicy&&this.feature('policies',true))a.push({route:'policies',label:'Acknowledge policy'});
      if(this.feature('swaps')&&this.pendingIncomingShiftSwaps.length)a.push({route:'swaps',label:'Check shift swaps'});
      if(this.swapFailure&&this.permitted('swaps'))a.push({route:'swaps',label:'Retry shift swap'});
      if(this.payReview?.failed&&this.permitted('payrun'))a.push({route:'payrun',label:'Review unsaved payslips'});
      return a;
    },
    get shiftProgress(){
      if(!this.userSession)return {volume:0,target:0,pct:0,left:0};
      const logs=this.getActiveProductionLogs(),target=this.getDailyProductionTarget(logs);
      const volume=logs.reduce((n,r)=>n+(Number(r.volume)||0),0);
      return {volume,target,pct:target?Math.round(100*volume/target):0,left:Math.max(0,target-volume)};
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
    get ringStyle(){
      const active=Number(this.liveActiveMins)||0, breaks=Number(this.liveTotalBreakMins)||0;
      const ratio=active+breaks ? 100*active/(active+breaks):0;
      return {'--active':ratio+'%', '--rest':breaks ? '#ff975f' : '#315776'};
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
        +(this.isManagerOrLead&&this.feature('leaveApproval')?this.pendingLeaveCount:0)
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
      return this.historyStatus==='all'?all:all.filter(r=>(r.status||'pending').toLowerCase()===this.historyStatus);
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
      return this.permitted('requests')&&this.isManagerOrLead&&this.feature('leaveApproval');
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
      return this.historyStatus==='all'||(!swaps&&!team)?data:data.filter(r=>(r.status||'pending').toLowerCase()===this.historyStatus);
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
        if((refresh||this.profileRead==='failed'||!this.memberProfiles[member]) && !loading && this.supabase){
          await this.syncHRSuiteV2();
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
        case 'inbox': this.showNotifications=true; return;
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
      } else if(route.type==='hr'){
        const prev=this.view==='hrsuite' ? this.hrTab : '';
        if(key==='myprofile' && prev==='myprofile' && this.selectedProfileMemberId===this.userSession?.id)return;
        this.view='hrsuite';
        this.hrTab=['payrun','register'].includes(key)?'payslips':key;
        if(key!=='myprofile'){profileRequest++;this.profileState='idle';}
        if(key==='myprofile')this.openMyProfile();
        if(this.hrTab==='payslips'){
          this.payPane=key;
          if(this.canRunPayroll&&key!=='payslips'&&prev!=='payslips'&&!this.payReview)this.initPayslipFeeder(this.payRoster.find(m=>m.id===this.payslipFeeder.memberId)?.id||this.payRoster[0]?.id);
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
    trap:rcTrap,
    init(){
      this.$watch('userOnBreak',active=>{
        if(active && !this.isImpersonating)this.$nextTick(()=>document.getElementById('break-pin-input')?.focus());
      });
    },
    get session(){
      const breaks=this.punchLogs?.[this.getActiveShiftDate()]?.[this.userSession?.id]?.breaks || [];
      return breaks[breaks.length-1] || {};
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
      return this.scopedHolidays.filter(h=>this.yearFilter==='upcoming'?h.date>=this.initialToday:(this.yearFilter==='all'||h.date.slice(0,4)===this.yearFilter));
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
      this.eventType=type;this.selected='';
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
    get agenda(){return this.companyEvents.filter(e=>this.eventType==='all'||e.type===this.eventType);}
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
      if(this.floorFilter)return this.floorLabel(this.floorFilter);
      return this.statusChoices.find(x=>x[0]===this.quickFilter)?.[1] || 'All statuses';
    },
    get statusCount(){
      return this.floorFilter?this.filterFloorRows(this.allRecords,this.floorFilter,this.punchLogs,this.initialToday).length:this.getLogQuickCounts(this.logSearch)[this.quickFilter];
    },
    chooseStatus(quick,floor=''){
      this.quickFilter=quick;this.floorFilter=floor;this.selectedRows=[];this.closePanel();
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
    policies:'acknowledgePolicy',leave:'submitLeave',swaps:'submitShiftSwap',entry:'submitProductionLog',company:'sendWish',recognition:'sendKudos',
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
    catalog:'addClient addWorkstream saveTargetQuota removeClient removeWorkstream',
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
    if(!['payroll','prodreview','approvals'].includes(key))return true;
    return this.permissionLevel(this.secRole,key,{[this.secRole]:this.draft.filter(k=>!k.startsWith('v6:'+key+':'))})>0;
  },
  setLevel(key,n){
    if(!this.canConfigure)return;
    const native=['master','members','record','summary','dashboard','hrsuite'].includes(key);
    const values=this.draft.filter(v=>!v.startsWith('v6:'+key+':')&&!(native&&[key,key+'_write'].includes(v)));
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
      if(!this.isSuperUser||!this.departments.includes(preset.filterDept))preset.filterDept='';
      if(!this.members.some(m=>m.id===preset.filterName&&(this.isSuperUser||m.dept===this.activeAuthSession?.dept)))preset.filterName='';
      for(const key of this.fields)if(typeof preset[key]===typeof this[key])this[key]=preset[key];
      if(page==='record'){this.selectedRows=[];this.bulkStatus=''}
    }catch{this.saved=false}
  },
  clearPreset(){
    try{localStorage.removeItem(this.presetKey)}catch{return this.showNote('Could not remove saved filters.','error')}
    this.saved=false;this.filterName='';this.filterDept='';this.resetFields();this.showNote('Filters cleared');
  }
});

/* Keep the schedule small. Request only the picture in use or chosen for editing. */
function rcCelebrationService(app){
  const key='celebration_schedule_v1', prefix='celebration_art_';
  const table=()=>app.supabase.from('system_config');
  const read=async name=>{
    const result=await table().select('key,value').eq('key',name);
    if(result.error||!Array.isArray(result.data))throw Error('Unable to read celebration settings. Please refresh.');
    const row=result.data.find(r=>r.key===name);
    if(row&&(!row.value||typeof row.value!=='object'))throw Error('The saved theme data is invalid.');
    return row?row.value:null;
  };
  const art=async id=>(await read(prefix+id))?.image;
  const purge=async id=>{
    try{
      const {error,data}=await table().delete().eq('key',prefix+id).select('key');
      return !error&&data?.some(x=>x.key===prefix+id);
    }catch{return false}
  };
  const save=async({before,revision,nextIndex,media,record,remove,canWrite})=>{
    if(!canWrite())throw Error('Your role no longer allows this change.');
    const latest=await read(key);
    if((latest?.revision||'')!==revision)throw Error('The schedule changed in another session. Refresh and check the new dates.');
    if(media){
      if(!canWrite())throw Error('Your session changed. Reopen Celebrations.');
      if(!await app.upsertConfigCloud(prefix+record.art,{image:media},true))throw Error('Image upload failed. Check your connection, file size and configuration access.');
      try{
        if(await art(record.art)!==media)throw Error();
      }catch{
        if(canWrite())await purge(record.art);
        throw Error('Could not verify the uploaded picture. The schedule has not changed.');
      }
    }
    if(!canWrite())throw Error('Your session changed. Refresh and try again.');
    let response;
    try{
      const request=revision?table().update({value:nextIndex}).eq('key',key).eq('value->>revision',revision):table().insert({key,value:nextIndex});
      response=await request.select('key');
    }catch{}
    if(response?.error||!response?.data?.some(r=>r.key===key)){
      // Reconcile a lost response. Never remove media belonging to a confirmed schedule.
      let found;
      try{found=await read(key)}catch{throw Error('Save status unknown. Refresh the schedule before trying again.')}
      if(found?.revision!==nextIndex.revision){
        if(media&&response?.error?.code&&!found?.entries?.some(e=>e.art===record.art)&&canWrite())await purge(record.art);
        throw Error('Could not confirm the change. Refresh the schedule and check your write access.');
      }
    }
    if(before&&(remove||media)&&!nextIndex.entries.some(r=>r.art===before.art)){
      if(!canWrite()||!await purge(before.art))return 'Schedule updated. The older image could not be removed from storage.';
    }
    return '';
  };
  const service=RevCelebrations.create({read:()=>read(key),art,save},{
    today:()=>app.initialToday,area:()=>app.signedIn?'workspace':'login',
    actor:()=>app.sessionScope,
    write:()=>app.signedIn&&!app.isImpersonating&&app.hasWriteAccess('master')&&app.feature('celebrations',true),
    scene:d=>'assets/login-'+rcSceneForDay(d).key+'.webp',
    display:value=>{app.celebrationToday=value},
    audit:(verb,rec)=>app.recordAuditLog('CELEBRATION_'+verb,{id:rec.id,name:rec.title},'celebrations','',rec.area+' · '+rec.start+' to '+rec.end,app.initialToday)
  });
  return service;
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
      return this.personalFiles.filter(d=>(this.statusFilter==='all'||d.flag===this.statusFilter)&&
        (!this.categoryFilter||d.category===this.categoryFilter)&&[d.title,d.category,d.uploadedBy].join(' ').toLowerCase().includes(q));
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
          if(this.categoryFilter&&!this.fileCategories.includes(this.categoryFilter))this.categoryFilter='';
        }
      }finally{this.docBusy=false}
    }
  };
};
