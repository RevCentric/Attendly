/* RevCentric 6.1 — one schedule for sign-in and workspace, evaluated on the app's IST calendar. */
window.RevCelebrations=(()=>{
  'use strict';
  const MAX=5*1024*1024,day=86400000;
  const areas={login:'Sign-in',workspace:'Workspace',both:'Both screens'};
  const editorMarkup="<div class=\"ct-panel\">\n  <header class=\"ct-top\">\n    <div><h2>Celebration themes</h2><p>Schedule a background for a company milestone, festival or special day.</p></div>\n    <div class=\"ct-zone\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <circle cx=\"12\" cy=\"12\" r=\"10\" />\n  <path d=\"M12 6v6h4\" />\n</svg> India time <span data-today></span></div>\n  </header>\n  <div class=\"ct-demo\" hidden>\n    <!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0\" />\n  <circle cx=\"12\" cy=\"12\" r=\"3\" />\n</svg> <span>Select <strong>Schedule theme</strong> below, then try a test date on either screen. Reloading clears this preview.</span>\n    <label>Test date <input type=\"date\" data-testday aria-label=\"Test date\"></label>\n    <button type=\"button\" data-action=\"login\">View sign-in <!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M7 7h10v10\" />\n  <path d=\"M7 17 17 7\" />\n</svg></button>\n    <button type=\"button\" data-action=\"day\">View My day <!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M7 7h10v10\" />\n  <path d=\"M7 17 17 7\" />\n</svg></button>\n  </div>\n  <p data-readonly hidden>View only. A role with Celebrations write access can change this schedule.</p>\n  <p role=\"status\" data-offline hidden></p>\n  <div class=\"ct-layout\">\n    <form class=\"ct-edit rc-card\" novalidate>\n      <div class=\"ct-sub\"><h3 data-heading>New celebration</h3><button type=\"button\" class=\"ct-text\" data-action=\"reset\">Reset</button></div>\n      <fieldset>\n        <label class=\"ct-field\">Celebration name<input type=\"text\" name=\"ctTitle\" autocomplete=\"off\" maxlength=\"70\" placeholder=\"Company anniversary\" required></label>\n        <div class=\"ct-days\">\n          <label class=\"ct-field\">Start date<input type=\"date\" min=\"1900-01-01\" max=\"9999-12-31\" name=\"ctStart\" required></label>\n          <label class=\"ct-field\">End date <small>Optional</small><input type=\"date\" min=\"1900-01-01\" max=\"9999-12-31\" name=\"ctEnd\"></label>\n        </div>\n        <div class=\"ct-repeat\">\n          <label><input type=\"checkbox\" name=\"ctYearly\"> Repeat every year</label>\n          <span data-days></span>\n        </div>\n        <div class=\"ct-field\"><span>Show on</span>\n          <div class=\"ct-choice\" role=\"radiogroup\" aria-label=\"Where to show the celebration\">\n            <label><input type=\"radio\" name=\"ctArea\" value=\"both\" checked>Both</label>\n            <label><input type=\"radio\" name=\"ctArea\" value=\"login\">Sign-in</label>\n            <label><input type=\"radio\" name=\"ctArea\" value=\"workspace\">Workspace</label>\n          </div>\n        </div>\n        <div class=\"ct-field\">Background\n          <label class=\"ct-drop\">\n            <input type=\"file\" name=\"ctFile\" accept=\"image/jpeg,image/png,image/webp,image/gif\" aria-label=\"Upload an image or GIF\">\n            <span class=\"ct-fileicon\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M10.3 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10l-3.1-3.1a2 2 0 0 0-2.814.014L6 21\" />\n  <path d=\"m14 19.5 3-3 3 3\" />\n  <path d=\"M17 22v-5.5\" />\n  <circle cx=\"9\" cy=\"9\" r=\"2\" />\n</svg></span>\n            <span><b data-file>Choose an image or drop it here</b><small data-size>JPG, PNG, WebP or GIF · Up to 5 MB</small></span>\n            <span class=\"ct-browse\">Browse</span>\n          </label>\n        </div>\n        <p class=\"ct-info\">Use artwork approved for public display. The sign-in page is visible before login.</p>\n        <label class=\"ct-fit\">Image fit\n          <select name=\"ctFit\" aria-label=\"Image fit\"><option value=\"cover\">Fill and crop</option><option value=\"contain\">Show full image</option></select>\n        </label>\n      </fieldset>\n      <p class=\"ct-message\" data-message role=\"status\" hidden></p>\n      <div class=\"ct-actions\">\n        <button class=\"ct-secondary\" type=\"button\" data-action=\"reset\">Cancel</button>\n        <button type=\"submit\" class=\"ct-primary\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M8 2v3\" />\n  <path d=\"M16 2v3\" />\n  <rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" />\n  <path d=\"M3 9h18\" />\n  <path d=\"m9 15 2 2 4-4\" />\n</svg> <span data-submit>Schedule theme</span></button>\n      </div>\n    </form>\n    <section class=\"ct-preview rc-card\">\n      <div class=\"ct-sub\"><h3>Live preview</h3>\n        <div class=\"ct-segments\" aria-label=\"Preview surface\">\n          <button type=\"button\" data-view=\"login\" aria-pressed=\"true\">Sign-in</button>\n          <button type=\"button\" data-view=\"workspace\" aria-pressed=\"false\">Workspace</button>\n        </div>\n      </div>\n      <div class=\"ct-picture\" data-screen=\"login\">\n        <img data-art alt=\"Background preview\">\n        <div class=\"ct-preview-login\">\n          <div class=\"ct-title\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M10 2.015a3 3 0 0 1 .836 3.216\" />\n  <path d=\"M14.53 8.849c0-.798.37-1.596 1.755-1.596 1.126 0 1.855-.515 1.855-1.684C18.153 2.948 20.6 2 22 2\" />\n  <path d=\"M15 2h.01\" />\n  <path d=\"M21 16h.01\" />\n  <path d=\"M22 11.764a3 3 0 0 0-4.246.247\" />\n  <path d=\"M22 7h.01\" />\n  <path d=\"M3.828 15.828 8.13 20.13\" />\n  <path d=\"m5.46 11.462 7.001 7\" />\n  <path d=\"M6 3h.01\" />\n  <path d=\"M6.591 8.465a1 1 0 0 1 1.585-.249l7.595 7.454a1 1 0 0 1-.341 1.646l-12.134 4.68A1 1 0 0 1 2 20.713L6.54 8.579z\" />\n</svg> <span data-label></span></div>\n          <div class=\"ct-preview-time\"><b data-date></b><div>India <span>New York</span> Chicago</div></div>\n        </div>\n        <div class=\"ct-preview-work\" aria-hidden=\"true\">\n          <div class=\"ct-minihead\"><b>My day</b> <span data-worklabel></span></div>\n          <div><section><b>On duty</b><i>04:18</i><em>Active time</em></section>\n          <section><b>Last 7 days</b><div class=\"ct-miniweek\"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><em>Attendance</em></section></div>\n          <div><section><b>Log production</b><hr><hr></section><section><b>Recent requests</b><hr><hr></section></div>\n        </div>\n      </div>\n      <div class=\"ct-meta\"><span><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M8 2v3\" />\n  <path d=\"M16 2v3\" />\n  <rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" />\n  <path d=\"M3 9h18\" />\n  <path d=\"M8 13h.01\" />\n  <path d=\"M12 13h.01\" />\n  <path d=\"M16 13h.01\" />\n  <path d=\"M8 17h.01\" />\n  <path d=\"M12 17h.01\" />\n  <path d=\"M16 17h.01\" />\n</svg> <b data-when></b></span><span data-where></span>\n        <button type=\"button\" hidden data-action=\"motion\" class=\"ct-motion\">Pause GIF</button>\n      </div>\n      <p class=\"ct-info\" data-preview-note></p>\n    </section>\n  </div>\n  <section class=\"ct-plan rc-card\">\n    <div class=\"ct-sub\"><h3>Theme schedule <span data-count></span></h3><button type=\"button\" class=\"ct-text\" data-action=\"refresh\"><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\" />\n  <path d=\"M21 3v5h-5\" />\n  <path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\" />\n  <path d=\"M8 16H3v5\" />\n</svg> Refresh</button></div>\n    <div data-rows></div>\n    <div class=\"ct-zero\" data-empty><!-- @license lucide-static v1.96.0 - ISC -->\n<svg class=\"ws-icon\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">\n  <path d=\"M16 18h6\" />\n  <path d=\"M16 2v3\" />\n  <path d=\"M19 15v6\" />\n  <path d=\"M21 11.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8.3\" />\n  <path d=\"M3 9h18\" />\n  <path d=\"M8 2v3\" />\n</svg> <div><b>No celebrations scheduled</b><p>The five sign-in pictures and normal workspace colours will continue as usual.</p></div></div>\n  </section>\n</div>\n";
  const format=(s,full=false)=>validDate(s)?new Date(s+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:full?'long':'short',year:'numeric',timeZone:'UTC'}):'';
  const validDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&s>='1900-01-01'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
  const year=s=>Number(s.slice(0,4));
  const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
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
    // A Gregorian calendar repeats after 400 years, including leap year exceptions.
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
      if(!row||!token(row.id)||ids.has(row.id)||!token(row.art)||typeof row.title!=='string'||typeof row.enabled!=='boolean'||typeof row.yearly!=='boolean'||issue(row,[]))fail();
      ids.add(row.id);
    }
    return value;
  }
  function inspect(src){
    if(typeof src!=='string'||src.length>4*Math.ceil(MAX/3)+48||!/^data:image\/(jpeg|png|webp|gif);base64,/.test(src))throw Error('Choose a JPG, PNG, WebP or GIF up to 5 MB.');
    const head=atob(src.split(',')[1].slice(0,24));
    const type=head.startsWith('\xff\xd8\xff')?'jpeg':head.startsWith('\x89PNG\r\n\x1a\n')?'png':/^GIF8[79]a/.test(head)?'gif':head.startsWith('RIFF')&&head.slice(8,12)==='WEBP'?'webp':'';
    if(!type||!src.startsWith('data:image/'+type+';base64,'))throw Error('The picture does not match its file type.');
    return type;
  }
  async function picture(src){
    const type=inspect(src),img=new Image();
    img.src=src;
    try{await img.decode()}catch{throw Error('This image could not be opened. Choose another file.')}
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h||w*h>32000000||Math.max(w,h)>12000)throw Error('Choose a smaller image up to 32 megapixels and 12,000 pixels per side.');
    let still=src;
    if(type==='gif'||type==='webp'||type==='png'){
      // A static frame for viewers who prefer reduced motion. Keep the uploaded bytes intact.
      const scale=Math.min(1,1920/Math.max(w,h)),canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      const bytes=type==='gif'?'':atob(src.split(',')[1].slice(0,65536));
      if(type==='gif'||bytes.includes('ANIM')||bytes.includes('acTL')){
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        still=canvas.toDataURL('image/png');
      }
    }
    return {src,still,animated:src!==still,type,w,h};
  }
  async function readFile(file){
    if(!file||!file.size||file.size>MAX)throw Error('Choose a non-empty image or GIF up to 5 MB.');
    if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type))throw Error('Choose JPG, PNG, WebP or GIF.');
    const src=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(Error('The selected file could not be read.'));
      reader.onload=()=>resolve(reader.result);
      reader.readAsDataURL(file);
    });
    return picture(src);
  }
  function create(adapter,options){
    let data={entries:[],revision:''},busy=false,seq=0,loaded=false,failed='',artError='',live=null,liveArt=null;
    let currentPanel=null,loading=null;
    function loadArtwork(id){
      if(loading?.id===id)return loading.result;
      const request={id};
      request.result=Promise.resolve().then(()=>adapter.art(id)).then(picture).finally(()=>{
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
      if(!entry){clear();draw();return}
      if(live?.art!==entry.art)clear();
      try{
        const media=live?.art===entry.art&&liveArt?liveArt:await loadArtwork(entry.art);
        if(token!==seq||date!==options.today()||area!==options.area())return;
        live=entry;liveArt=media;
        options.display({entry,media,date,area});
      }catch{
        if(token!==seq)return;
        clear();artError='The scheduled image could not be displayed. The default background is in use.';
      }
      draw();
    }
    let pull=0;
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
    async function update({row,remove=false,media=null,original='',action}){
      if(!options.write()||busy)throw Error('You need Celebrations write access to change this schedule.');
      if(!loaded||failed)throw Error('Refresh the schedule before editing.');
      const actor=options.actor(),canWrite=()=>options.write()&&actor===options.actor();
      const before=data.entries.find(r=>r.id===row.id);
      if((before?JSON.stringify(before):'')!==original)throw Error('This celebration has changed. Reopen it and review the latest version.');
      if(!remove){
        const msg=issue(row,data.entries);
        if(msg)throw Error(msg);
        if(!row.art&&!media)throw Error('Choose an image or GIF before scheduling.');
      }
      busy=true;pull++;draw();
      try{
        const saved={...row,art:media?uid():row.art};
        const entries=data.entries.filter(r=>r.id!==saved.id);
        if(!remove)entries.push(saved);
        const nextIndex=checkIndex({entries,revision:uid()});
        const warnings=await adapter.save({before,revision:data.revision,nextIndex,media,record:saved,remove,canWrite});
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
      let editing=null,selected=null,changed=false,fileTicket=0,reading=false,paused=matchMedia('(prefers-reduced-motion: reduce)').matches,view='login',fileLabel='',fileError=false,dirty=false;
      const say=(str='',kind='error')=>{const line=el('[data-message]');line.hidden=!str;line.textContent=str;line.dataset.kind=kind};
      const notice=(str,kind='error')=>{say(str,kind);el('[data-message]').scrollIntoView({block:'nearest'})};
      const getRow=()=>({
        id:editing?.id||'',title:f.ctTitle.value.trim(),start:f.ctStart.value,end:f.ctEnd.value||f.ctStart.value,
        yearly:f.ctYearly.checked,area:f.ctArea.value,fit:f.ctFit.value,
        enabled:editing?.enabled??true,art:editing?.art||''
      });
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
        el('[data-file]').textContent=reading?'Loading image…':selected?fileLabel||'Saved background':'Choose an image or drop it here';
        el('[data-size]').textContent=selected?selected.type.toUpperCase()+' · '+selected.w+' × '+selected.h+' px':'JPG, PNG, WebP or GIF · Up to 5 MB';
        el('[data-preview-note]').textContent=!selected?'The default sign-in illustration is shown until you upload a picture.':view==='workspace'?'A light or dark overlay keeps employee data readable. The original theme returns after the celebration.':'The picture replaces the daily sign-in illustration on the selected dates. The usual rotation resumes automatically.';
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
        fileTicket++;form.reset();editing=selected=null;fileLabel='';dirty=changed=reading=fileError=false;view='login';
        f.ctStart.value=options.today();say();preview();
      }
      function populate(row){
        f.ctTitle.value=row.title;f.ctStart.value=row.start;f.ctEnd.value=row.start===row.end?'':row.end;f.ctYearly.checked=row.yearly;
        f.ctArea.value=row.area;f.ctFit.value=row.fit;
      }
      async function pick(file){
        if(!file||!options.write()||busy)return;
        const ticket=++fileTicket;
        reading=true;fileError=false;say();preview();
        try{
          const img=await readFile(file);
          if(ticket!==fileTicket)return;
          selected=img;fileLabel=file.name;changed=dirty=true;
        }catch(e){if(ticket===fileTicket){fileError=true;say(e.message||'Choose a different image.')}}
        finally{if(ticket===fileTicket){reading=false;f.ctFile.value='';preview()}}
      }
      async function edit(row){
        if(dirty&&!confirm('Discard your unsaved changes?'))return;
        reset();editing=row;populate(row);reading=true;
        const ticket=++fileTicket;
        preview();form.scrollIntoView({block:'nearest'});
        try{
          const img=live?.art===row.art&&liveArt?liveArt:await loadArtwork(row.art);
          if(ticket===fileTicket)selected=img;
        }catch{if(ticket===fileTicket){say('Unable to load the saved image. Refresh or select a replacement.');fileError=true}}
        finally{if(ticket===fileTicket){reading=false;preview()}}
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
          sub.textContent=areas[row.area]+(row.yearly?' · Every year':' · Once');name.append(sub);
          add('span',range?fmtRange(...range):fmtRange(row.start,row.end),'ct-range');
          const tools=add('div','','ct-tools');
          function button(txt,fn){
            const b=document.createElement('button');b.type='button';b.disabled=busy;b.textContent=txt;b.setAttribute('aria-label',txt+' '+row.title);
            b.onclick=fn;tools.append(b);
          }
          button(options.write()?'Edit':'View',()=>edit(row));
          if(options.write()){
            const modify=async remove=>{
              if(remove&&!confirm('Delete “'+row.title+'” and its background?'))return;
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
      form.addEventListener('input',e=>{if(e.target!==f.ctFile){dirty=true;if(!fileError)say();preview()}});
      form.addEventListener('change',preview);
      f.ctFile.addEventListener('change',()=>pick(f.ctFile.files[0]));
      const drop=el('.ct-drop');
      drop.ondragover=e=>{e.preventDefault();if(options.write())drop.classList.add('ct-over')};
      drop.ondragleave=()=>drop.classList.remove('ct-over');
      drop.ondrop=e=>{e.preventDefault();drop.classList.remove('ct-over');pick(e.dataTransfer.files[0])};
      form.onsubmit=async e=>{
        e.preventDefault();
        if(reading||busy||fileError||!options.write())return;
        const row=getRow();
        const problem=issue(row,data.entries);
        if(problem)return notice(problem);
        if(!selected)return notice('Choose an image or GIF before scheduling.');
        if(!editing&&!row.yearly&&row.end<options.today())return notice('Choose today or a future date, or repeat this occasion every year.');
        if(!editing)row.id=uid();
        try{
          const warning=await update({row,media:changed?selected.src:null,original:editing?JSON.stringify(editing):'',action:editing?'EDIT':'ADD'});
          reset();render();
          notice(warning||(row.enabled?'Theme saved. ':'Saved as paused. ')+fmtRange(row.start,row.end)+(row.yearly?' · Repeats yearly.':''),warning?'error':'saved');
        }catch(e){notice(e.message||'The schedule was not saved. Your draft is still available.')}
      };
      for(const b of all('[data-view]'))b.onclick=()=>{view=b.dataset.view;preview()};
      for(const b of all('[data-action=reset]'))b.onclick=reset;
      el('[data-action=motion]').onclick=()=>{paused=!paused;preview()};
      el('[data-action=refresh]').onclick=async()=>{say();await refresh();if(!failed&&!artError)say('Schedule refreshed.','saved')};
      reset();
      if(options.demo){
        el('.ct-demo').hidden=false;
        el('[data-testday]').value=options.today();
        el('[data-testday]').onchange=e=>{if(validDate(e.target.value)){options.demo.set(e.target.value);apply()}};
        for(const k of ['day','login'])el('[data-action='+k+']').onclick=()=>options.demo.view(k);
        if(!data.entries.length&&options.demo.sample){
          f.ctTitle.value='Company anniversary';f.ctYearly.checked=true;
          const ticket=++fileTicket;
          reading=true;
          picture(options.demo.sample).then(img=>{if(ticket===fileTicket){selected=img;changed=true;fileLabel='Sample artwork · Jaipur'}}).finally(()=>{if(ticket===fileTicket){reading=false;preview()}});
        }
      }
      return {host,render};
    }
    return {attach,refresh,apply,draw,disposeEditor(){if(currentPanel){currentPanel.host.replaceChildren();currentPanel=null}}};
  }
  return {create,uid,next,current,issue,overlaps};
})();
