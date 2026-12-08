/* Bizom Field Pulse — dependency-free CSV dashboard. All processing stays in-browser. */
const FILES={visits:'data/outlet_time_spent.csv',performance:'data/UserPerformance.csv',attendance:'data/Attendance.csv',master:'data/outlet_master.csv',orders:'data/OrderReport.csv',stockAudits:'data/StockatOutlet.csv',collections:'data/CollectionReport.csv',employeeDetails:'data/employee_details.csv',tertiarySales:'data/Teritary_Sales.csv',efeEmployees:'data/EFE_Employee.csv'};
const OPERATIONAL_REPORT_KEYS=['visits','performance','attendance','master','orders','stockAudits','collections','tertiarySales'];
const OPERATIONAL_REPORT_META={
  visits:{name:'Outlet Time Spent Analysis',file:'outlet_time_spent.csv',icon:'📍',dateFields:['Date']},
  performance:{name:'User Performance Report',file:'UserPerformance.csv',icon:'📈',dateFields:['Date','For_Date']},
  attendance:{name:'Attendance & EOD Report',file:'Attendance.csv',icon:'⏱️',dateFields:['For_Date','Date']},
  master:{name:'Outlet Master Report',file:'outlet_master.csv',icon:'🏬',dateFields:['Created Date','Created_Date','Date']},
  orders:{name:'Order Report',file:'OrderReport.csv',icon:'🛒',dateFields:['Order_Date','Order_Created_Date','Date']},
  stockAudits:{name:'Stock at Outlet Report',file:'StockatOutlet.csv',icon:'📦',dateFields:['Date','For_Date']},
  collections:{name:'Collection Report',file:'CollectionReport.csv',icon:'💰',dateFields:['Date','Collection_Date','For_Date']},
  tertiarySales:{name:'Tertiary Sales Report',file:'Teritary_Sales.csv',icon:'💄',dateFields:['Date and time of tertiary sale','Date']}
};
const DEFAULT_RULES={visitTarget:6,productiveTarget:1,firstCallTarget:11*60,graceEnd:11*60+30,attendanceTarget:10*60+30,attendanceGrace:10*60+35,duplicateMinutes:30,goldMax:50,silverMax:100,copperMax:200,newOutletDays:30,stockAuditMinSkus:3};
const DEFAULT_POINT_RULES={attPoints:25,firstCallPoints:25,prodPoints:25,stockPoints:10,eodPoints:10,bonusPoints:5};
const DEFAULT_RATING_RULES={excellent:100,excellentProductiveTarget:2,good:75,moderate:50};
const DEFAULT_PERIOD_RULES={absentAttendanceRate:25,periodExcellent:70,periodGood:55,periodModerate:40};
const RULES={...DEFAULT_RULES},POINT_RULES={...DEFAULT_POINT_RULES},RATING_RULES={...DEFAULT_RATING_RULES},PERIOD_RULES={...DEFAULT_PERIOD_RULES},RULES_STORAGE_KEY='bizom-field-pulse-rules-v4',CUSTOM_ROSTER_KEY='bizom-field-pulse-custom-roster-v1';
const state={visits:[],performance:[],attendance:[],master:[],orders:[],stockAudits:[],collections:[],employeeDetails:[],tertiarySales:[],efeEmployees:[],zsmMap:new Map(),zsmNames:new Set(),loaded:{visits:false,performance:false,attendance:false,master:false,orders:false,stockAudits:false,collections:false,employeeDetails:false,tertiarySales:false,efeEmployees:false},view:'overview',tertTab:'managers',promoterStatusFilter:'all',promoterAttStatusFilter:'all',efeActivityMode:'summary',efeActivityFilter:'all',customRoster:null,rosterChannelFilter:'all',rosterStatusFilter:'all',rosterSearchQuery:'',rosterRevision:0};
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function parseCSV(text,type){
  if(!text)return[];
  text=String(text).replace(/^\uFEFF/,'');
  let rows=[];
  if(text.indexOf('"')===-1){
    const rawLines=text.split('\n');
    for(let i=0;i<rawLines.length;i++){
      let line=rawLines[i];
      if(line.endsWith('\r'))line=line.slice(0,-1);
      if(!line||line.trim()==='')continue;
      const cols=line.split(',');
      let nonBlank=false;
      for(let j=0;j<cols.length;j++){if(cols[j].trim()!==''){nonBlank=true;break}}
      if(nonBlank)rows.push(cols);
    }
  }else{
    let row=[],field='',quoted=false,len=text.length,i=0;
    while(i<len){
      if(quoted){
        const q=text.indexOf('"',i);
        if(q===-1)throw Error('unterminated quoted CSV field');
        field+=text.slice(i,q);
        if(text[q+1]==='"'){field+='"';i=q+2}else{quoted=false;i=q+1}
      }else{
        const ci=text.indexOf(',',i),ni=text.indexOf('\n',i),qi=text.indexOf('"',i);
        let next=len,kind=0;
        if(ci!==-1&&ci<next){next=ci;kind=1}
        if(ni!==-1&&ni<next){next=ni;kind=2}
        if(qi!==-1&&qi<next){next=qi;kind=3}
        if(next>i)field+=text.slice(i,next);
        if(kind===3){
          if(field.length)throw Error('unexpected quote in an unquoted CSV field');
          quoted=true;i=next+1;
        }else if(kind===1){
          row.push(field);field='';i=next+1;
        }else if(kind===2){
          if(field.endsWith('\r'))field=field.slice(0,-1);
          row.push(field);
          if(row.some(v=>v.trim()!==''))rows.push(row);
          row=[];field='';i=next+1;
        }else{
          i=len;
        }
      }
    }
    if(quoted)throw Error('unterminated quoted CSV field');
    if(field.length||row.length){
      if(field.endsWith('\r'))field=field.slice(0,-1);
      row.push(field);
      if(row.some(v=>v.trim()!==''))rows.push(row);
    }
  }
  if(!rows.length)return[];
  const mapRow=(headers,hLen,r)=>{const obj={};for(let j=0;j<hLen;j++){const v=r[j];obj[headers[j]]=v?v.trim():''}return obj};
  if(type==='employeeDetails'){
    let splitIdx=-1;
    for(let i=0;i<rows.length;i++){
      const c0=(rows[i][0]||'').trim().toLowerCase(),c1=(rows[i][1]||'').trim().toLowerCase();
      if(c0==='zsm'&&(c1.includes('employee')||c1.includes('name')||!c1)){splitIdx=i;break}
    }
    const mainRows=splitIdx!==-1?rows.slice(0,splitIdx):rows;
    const zsmRows=splitIdx!==-1?rows.slice(splitIdx+1):[];
    const headers=mainRows.shift().map(h=>h.trim().replace(/^\uFEFF/,''));
    const hLen=headers.length;
    const roster=[];
    for(let i=0;i<mainRows.length;i++){
      const r=mainRows[i];
      if(r.some(v=>v.trim()!==''))roster.push(mapRow(headers,hLen,r));
    }
    const zsmMap=new Map();
    for(const r of zsmRows){const z=(r[0]||'').trim(),e=(r[1]||'').trim();if(z&&e&&z.toLowerCase()!=='zsm')zsmMap.set(employeeKey(e),z)}
    const zsmCol=headers.find(h=>key(h)==='zsm');
    if(zsmCol){for(const r of roster){const z=r[zsmCol];if(z&&r.Employee)zsmMap.set(employeeKey(r.Employee),z)}}
    const zsmNames=new Set(zsmMap.values());
    for(const r of roster){
      const k=employeeKey(r.Employee);
      const mapped=zsmMap.get(k)||zsmMap.get(employeeKey(EMPLOYEE_ALIASES[k]||''));
      if(mapped)r.ZSM=mapped;
      else if(r.Designation==='ZSM'||zsmNames.has(r.Employee))r.ZSM=r.Employee;
      else r.ZSM='';
    }
    state.zsmMap=zsmMap;state.zsmNames=zsmNames;
    return roster;
  }
  const headers=rows.shift().map(h=>h.trim().replace(/^\uFEFF/,''));
  if(headers.some(h=>!h))throw Error('CSV contains a blank column name');
  if(new Set(headers).size!==headers.length)throw Error('CSV contains duplicate column names');
  const hLen=headers.length,out=new Array(rows.length);
  for(let i=0;i<rows.length;i++){
    const r=rows[i];
    if(r.length>hLen)throw Error(`row ${i+2} has more values than the header`);
    out[i]=mapRow(headers,hLen,r);
  }
  return out;
}
function val(o,...keys){for(const k of keys){if(o&&o[k]!==undefined&&o[k]!==null&&String(o[k]).trim()!==''&&String(o[k]).trim().toLowerCase()!=='nan')return String(o[k]).trim()}return ''}
function num(x){if(x===null||x===undefined||String(x).trim()===''||String(x).toLowerCase()==='nan'||String(x).toLowerCase()==='null')return null;const n=Number(String(x).replace(/,/g,''));return Number.isFinite(n)?n:null}
function dateISO(raw){if(!raw)return '';let s=String(raw).trim();if(/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)){const p=s.slice(0,10).split(/[-/]/);return `${p[0]}-${p[1].padStart(2,'0')}-${p[2].padStart(2,'0')}`}let m=s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);if(m)return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;return s}
function performanceDate(p){return val(p,'Date','For_Date')}
function performanceName(p){return val(p,'Employee Name','User_Name','Bizom User Name')}
function performanceUser(p){return val(p,'Bizom User Name','Bizom_User_ID','Username','User_ID')}
function performanceManager(p){return val(p,'Reporting_Manager','Reporting_To_Employee_Name','Reporting_To','Reporting To')}
function performanceDesignation(p){return val(p,'Designation','Reporting_To_Designation')}
function performanceFirstCall(p){return val(p,'First Call Time','First_Call_Time')}
function performanceTotalCalls(p){return num(val(p,'Total_Calls','TC'))}
function performanceProductiveCalls(p){return num(val(p,'Productive_Calls','PC'))}
function performanceNonProductiveCalls(p){return num(val(p,'Non Productive Calls','Non_Productive_Calls','NC'))}
function performanceAttendanceTime(p){return val(p,'Attendance Time','Attendance_Time')}
function performanceEodTime(p){return val(p,'End of Day Report Time','EOD_Time')}
function performanceAttendanceStatus(p){return val(p,'Attendance_Status','Attendance')}
function coordPairFrom(o,latKey,lonKey){if(!o)return '';const la=val(o,latKey),lo=val(o,lonKey);return (la&&lo)?`${la},${lo}`:''}
function performanceDistanceTravelled(p){
  if(!p)return null;
  const explicit=val(p,
    'Total_distance_travel','Total_Distance_Travelled','Total Distance Travelled','Total Distance Travelled (KM)',
    'Total_Distance_Travelled (KM)','Total_Distance_Travelled(KM)','Total Distance Travelled(KM)',
    'Distance_Travelled','Distance Travelled','Distance_Travelled (KM)','Distance_Travelled(KM)',
    'Total_Distance','Total Distance','Travelled_KM','KM_Travelled','Distance(km)','Distance (km)',
    'Total Travelled Distance','Total Travelled KM','Distance',
    'Covered KM','Covered_KM','Covered_Distance(Start_call to end_call)','Covered Distance'
  );
  let raw=explicit;
  if(!raw){
    for(const k of Object.keys(p)){
      const lk=k.trim().toLowerCase();
      if((lk.includes('distance')&&(lk.includes('travel')||lk.includes('km')))||lk.includes('travelled_km')||lk.includes('km_travelled')){
        const v=String(p[k]||'').trim();
        if(v&&v.toLowerCase()!=='nan'&&v.toLowerCase()!=='null'){
          raw=v;
          break;
        }
      }
    }
  }
  if(!raw)return null;
  const cleaned=String(raw).replace(/km/ig,'').replace(/,/g,'').trim();
  const n=Number(cleaned);
  return Number.isFinite(n)?n:null;
}
function timeMinutes(raw){if(!raw)return null;let s=String(raw).trim();let m=s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);if(!m)return null;let h=+m[1],mi=+m[2],ap=(m[4]||'').toUpperCase();if(ap==='PM'&&h<12)h+=12;if(ap==='AM'&&h===12)h=0;if(h>23||mi>59)return null;return h*60+mi}
function timeDisplay(raw){if(!raw)return '—';let s=String(raw).trim();if(['null','nan','undefined',''].includes(s.toLowerCase()))return '—';if(s==='23:59:00')return '11:59 PM (auto/recorded)';const m=s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);if(!m)return s;let h=+m[1],mi=m[2],ap=(m[3]||'').toUpperCase();if(!ap){ap=h>=12?'PM':'AM';h=h%12||12}return `${h}:${mi} ${ap}`}
function coord(raw){if(!raw)return null;const m=String(raw).match(/(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/);if(!m)return null;const lat=+m[1],lon=+m[2];if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;if(Math.abs(lat)<0.0001&&Math.abs(lon)<0.0001)return null;return {lat,lon}}
function haversine(a,b){if(!a||!b)return null;const R=6371000,toRad=x=>x*Math.PI/180,dLat=toRad(b.lat-a.lat),dLon=toRad(b.lon-a.lon),q=Math.sin(dLat/2)**2+Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLon/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(Math.max(0,q))))}
function distFor(v,master,orderList){const reported=num(val(v,'Distance_Variance(Mtrs)','Distance Variance'));const masterLat=master?val(master,'Outlet_Latitude','Latitude','Lat'):'';const masterLon=master?val(master,'Outlet_Longitude','Longitude','Long'):'';const masterCoordStr=(masterLat&&masterLon)?`${masterLat},${masterLon}`:(master?val(master,'Outlet_Lat_Long','Outlet_Location'):'');const sameCoordStr=val(v,'Outlet_Lat_Long','Outlet_Location','Outlet Lat Long','Outlet Location','OutletLatLong');const startRaw=val(v,'Call_Lat_Long','Start_Call_Location','Start_Call_Lat_Long','Start Call Location','Call Location','Call_Location');const startCoord=coord(startRaw);let oc=coord(masterCoordStr);let baseSource='Outlet Master coordinates';if(!oc&&sameCoordStr){oc=coord(sameCoordStr);baseSource='Outlet coordinates (same file)'}const startCalc=haversine(oc,startCoord);const startDist=startCalc!==null?startCalc:(reported!==null?reported:null);let orderCoord=null,orderDist=null,orderReported=null,orderGeoStatus='',matchedOrder=null;if(orderList&&orderList.length>0){matchedOrder=orderList[0];const oLat=val(matchedOrder,'Call_Latitude'),oLon=val(matchedOrder,'Call_Longitude');if(oLat&&oLon){orderCoord=coord(`${oLat},${oLon}`);const oCalc=haversine(oc,orderCoord);if(oCalc!==null)orderDist=oCalc}orderReported=num(val(matchedOrder,'Order_Variance'));if(orderDist===null&&orderReported!==null)orderDist=orderReported;orderGeoStatus=val(matchedOrder,'On/Off location','On/OffLocation')}let distance=null,source='';const isStartNear=startDist!==null&&startDist<=RULES.silverMax;const isOrderNear=orderDist!==null&&orderDist<=RULES.silverMax;if(startDist!==null&&orderDist!==null){distance=Math.min(startDist,orderDist);if(isStartNear&&isOrderNear)source=`Near outlet (Start: ${Math.round(startDist)}m, Order: ${Math.round(orderDist)}m)`;else if(isOrderNear)source=`Order GPS near outlet (${Math.round(orderDist)}m; start was ${Math.round(startDist)}m)`;else if(isStartNear)source=`Start GPS near outlet (${Math.round(startDist)}m; order was ${Math.round(orderDist)}m)`;else source=`Far from outlet (Start: ${Math.round(startDist)}m, Order: ${Math.round(orderDist)}m)`}else if(startDist!==null){distance=startDist;source=isStartNear?`Start GPS near outlet (${Math.round(startDist)}m)`:`Start GPS far from outlet (${Math.round(startDist)}m)`}else if(orderDist!==null){distance=orderDist;source=isOrderNear?`Order GPS near outlet (${Math.round(orderDist)}m)`:`Order GPS far from outlet (${Math.round(orderDist)}m)`}else{distance=null;source='Missing call or outlet coordinates'}const proximityEvidence=(isStartNear||isOrderNear)?(isOrderNear&&!isStartNear?`Verified via Order GPS (${Math.round(orderDist)}m)`:(isStartNear&&isOrderNear?`Verified on-site: Start ${Math.round(startDist)}m · Order ${Math.round(orderDist)}m`:`Verified via Start Call GPS (${Math.round(startDist)}m)`)):(distance!==null?`Far from outlet (${Math.round(distance)}m >100m)`:'Missing coordinates');return {distance,source,reported,outletCoord:oc,startCoord,startDist,startReported:reported,orderCoord,orderDist,orderReported,orderGeoStatus,matchedOrder,isStartNear,isOrderNear,proximityEvidence}}
function minsDuration(raw){if(!raw)return null;const s=String(raw).trim();const m=s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);return m?(+m[1]*60 + +m[2] + (m[3]?+m[3]/60:0)):null}
function dateLabel(iso){if(!iso)return '—';const s=String(iso).trim();const m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);if(m)return `${m[3].padStart(2,'0')}-${m[2].padStart(2,'0')}-${m[1]}`;const m2=s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);if(m2)return `${m2[1].padStart(2,'0')}-${m2[2].padStart(2,'0')}-${m2[3]}`;return s}
function key(s){return String(s||'').trim().toLowerCase()}
const _empKeyCache=new Map();
function employeeKey(s){const str=String(s||'');if(_empKeyCache.has(str))return _empKeyCache.get(str);const res=key(str).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');if(_empKeyCache.size>5000)_empKeyCache.clear();_empKeyCache.set(str,res);return res}
let _empDetailMapCache=null,_empDetailRef=null,_empDetailLen=-1,_empDetailRev=-1;
function employeeDetailMap(){const len=state.employeeDetails?state.employeeDetails.length:0,rev=state.rosterRevision||0;if(_empDetailMapCache&&_empDetailRef===state.employeeDetails&&_empDetailLen===len&&_empDetailRev===rev)return _empDetailMapCache;const map=new Map();for(const r of (state.employeeDetails||[])){const k=employeeKey(val(r,'Employee'));if(k&&!map.has(k))map.set(k,r)}_empDetailMapCache=map;_empDetailRef=state.employeeDetails;_empDetailLen=len;_empDetailRev=rev;return map}
const EMPLOYEE_ALIASES={'ansari mohd rashid':'Rashid Ansari','kaur sardar vasant':'Sardar Vasant Kour','m suryakumar':'Surya Kumar','suryakumar madheswaran':'Surya Kumar','madheswaran suryakumar':'Surya Kumar','harishchandra shinde':'Harishchandra','shinde harishchandra':'Harishchandra','dheeraj tandon':'Dhiraj Tandon','binoy choudhury':'Binoy Chaudary','akbaruddin':'Akbaruddin shaikh','anamika':'Anamika Sutradhar','mohd khalid':'Mohammad Khalid','khalid mohd':'Mohammad Khalid','pravesh':'Pravesh Yadav','kaur vasant':'Sardar Vasant Kour','vasant kaur':'Sardar Vasant Kour','aijaz ansari imtiyaz':'imtiyaz aijaz ansari','ajiaz ansari imtiyaz':'imtiyaz aijaz ansari','imran kurshi':'IMRAN QURSHI'};
function employeeDetailFor(name){const map=employeeDetailMap(),k=employeeKey(name);return map.get(k)||map.get(employeeKey(EMPLOYEE_ALIASES[k]||''))||null}
function isRosterEmployee(name){return !!employeeDetailFor(name)}
function canonicalZsmName(name){const raw=String(name||'').trim();if(!raw)return '';const k=employeeKey(raw);if(state.zsmNames){for(const zn of state.zsmNames){if(employeeKey(zn)===k)return zn}}return canonicalEmployeeName(raw)||raw}
function canonicalEmployeeName(name){const d=employeeDetailFor(name);if(d)return val(d,'Employee');const k=employeeKey(name);if(state.zsmNames){for(const zn of state.zsmNames){if(employeeKey(zn)===k)return zn}}return name}
function canonicalEmployeeKey(name){const k=employeeKey(canonicalEmployeeName(name));return employeeKey(EMPLOYEE_ALIASES[k]||k)}
function zoneForEmployee(name,manager,fallback){const direct=employeeDetailFor(name),reported=employeeDetailFor(manager);return canonicalZone(val(direct,'Zone')||val(reported,'Zone')||fallback)}
function designationForEmployee(name,fallback){return val(employeeDetailFor(name),'Designation')||fallback}
function zsmForEmployee(name,fallback){const direct=employeeDetailFor(name);if(direct&&val(direct,'ZSM'))return val(direct,'ZSM');const k=employeeKey(name);if(state.zsmMap?.has(k))return state.zsmMap.get(k);const ak=employeeKey(EMPLOYEE_ALIASES[k]||'');if(state.zsmMap?.has(ak))return state.zsmMap.get(ak);if(state.zsmNames?.has(name))return name;return fallback||''}
function employeeEmploymentStatus(name,rawRow){const d=employeeDetailFor(name),st=key(val(d,'Status','status'));if(['resigned','inactive'].includes(st))return 'Resigned';if(st==='active')return 'Active';if(val(rawRow,'Inactive_Date'))return 'Resigned';return 'Active'}
function canonicalZone(raw){const z=key(raw);for(const region of ['East','West','South','North'])if(new RegExp(`\\b${region.toLowerCase()}\\b`).test(z))return region;return ''}
function parseCallType(v){const raw=val(v,'Call_Type','Call Type','CallType','Visit_Type','Visit Type','Call_Mode','Call Mode');if(raw){const k=key(raw);if(/tele|phone|remote/.test(k))return 'Telephonic';if(/physical|in.?person|outlet visit/.test(k))return 'Physical'}const flag=key(val(v,'Is_Telephonic','Telephonic'));if(['yes','true','1'].includes(flag))return 'Telephonic';if(['no','false','0'].includes(flag))return 'Physical';return 'Unknown'}
function classifyCallType(v,distance){const source=parseCallType(v);if(source==='Telephonic')return 'Telephonic';if(distance!==null&&distance<=RULES.silverMax)return 'Physical';if(distance!==null&&distance>RULES.silverMax)return 'Telephonic';return source==='Unknown'?'Unknown':source}
function grade(distance){if(distance===null)return 'Unverified';if(distance<=RULES.goldMax)return 'Gold';if(distance<=RULES.silverMax)return 'Silver';if(distance<=RULES.copperMax)return 'Copper';return 'Outside range'}
function durationLabel(mins){if(mins===null||mins===undefined||!Number.isFinite(mins)||mins<=0)return '—';const totalM=Math.round(mins);const h=Math.floor(totalM/60),m=totalM%60;if(h===0)return `${m}m`;return `${h}h ${m>0?`${m}m`:''}`.trim()}
function clockLabel(total){if(total===null||total===undefined||!Number.isFinite(total))return '—';const h=Math.floor(total/60)%24,minutes=String(total%60).padStart(2,'0'),ap=h>=12?'PM':'AM';return `${h%12||12}:${minutes} ${ap}`}
function parseDateParts(raw){if(!raw)return null;const s=String(raw).trim().split(/\s+/)[0];let m=s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);if(m)return new Date(+m[1],+m[2]-1,+m[3]);m=s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);if(m)return new Date(+m[3],+m[2]-1,+m[1]);return null}
function isNewlyCreatedOutlet(createdDateRaw,visitDateRaw){if(!createdDateRaw)return false;const cd=parseDateParts(createdDateRaw);if(!cd)return false;let refDate=new Date();const vd=parseDateParts(visitDateRaw);if(vd&&Math.abs(refDate.getTime()-vd.getTime())>60*24*60*60*1000){refDate=vd}const diffDays=Math.round((refDate.getTime()-cd.getTime())/(1000*60*60*24));const windowDays=Number(RULES.newOutletDays)||30;return diffDays>=0&&diffDays<=windowDays}
function outletNameHtml(name,id,isNew,createdDate,category,repeatCount){const repeatBadge=(repeatCount&&repeatCount>1)?`<span class="badge-repeat" title="Visited ${repeatCount} times by this employee">X${repeatCount}</span>`:'';const badge=isNew?`<span class="badge-new" title="Newly created outlet${createdDate?(` (`+esc(createdDate)+`)`):''}">NEW</span>`:'';const cat=category?`<span class="cat-pill" title="Outlet category">${esc(category)}</span>`:'';return `<div class="strong-cell">${repeatBadge}${esc(name)}${badge}</div><div class="muted cell-sub">${id?`ID ${esc(id)}`:''}${id&&cat?' · ':''}${cat}</div>`}
const coordCityCache=new Map();
function cityForCoord(raw){if(!raw)return '';const kStr=String(raw).trim();if(coordCityCache.has(kStr))return coordCityCache.get(kStr);const c=coord(raw);if(!c){coordCityCache.set(kStr,'');return ''}let bestCity='',bd=Infinity;for(const o of getMasterGeoPoints()){if(Math.abs(o.lat-c.lat)>0.5||Math.abs(o.lon-c.lon)>0.5)continue;const d=haversine(c,o);if(d!==null&&d<bd){bd=d;bestCity=o.city}}const res=(bestCity&&bd<=50000)?bestCity:'';coordCityCache.set(kStr,res);return res}
function loadRuleSettings(){
  try{
    const saved=JSON.parse(localStorage.getItem(RULES_STORAGE_KEY)||localStorage.getItem('bizom-field-pulse-rules-v3')||'{}');
    for(const [k,d] of Object.entries(DEFAULT_RULES)){
      const n=Number(saved.rules?.[k]);
      if(Number.isFinite(n)&&n>=0)RULES[k]=n;
    }
    for(const [k,d] of Object.entries(DEFAULT_POINT_RULES)){
      const n=Number(saved.points?.[k]);
      if(Number.isFinite(n)&&n>=0)POINT_RULES[k]=n;
    }
    for(const [k,d] of Object.entries(DEFAULT_RATING_RULES)){
      const n=Number(saved.ratings?.[k]);
      if(Number.isFinite(n)&&n>=0&&n<=100)RATING_RULES[k]=n;
    }
    for(const [k,d] of Object.entries(DEFAULT_PERIOD_RULES)){
      const n=Number(saved.period?.[k]);
      if(Number.isFinite(n)&&n>=0&&n<=100)PERIOD_RULES[k]=n;
    }
  }catch{}
}
function renderRuleConfig(){
  const basePointsSum=(POINT_RULES.attPoints||25)+(POINT_RULES.firstCallPoints||25)+(POINT_RULES.prodPoints||25)+(POINT_RULES.stockPoints||10)+(POINT_RULES.eodPoints||10)+(POINT_RULES.bonusPoints||5);
  const minSkus=Number(RULES.stockAuditMinSkus)||3;
  $('ruleConfigForm').innerHTML=`<div class="rule-config-sections">
<div class="rule-group-card">
  <div class="rule-group-head">
    <div>
      <h3>💯 Daily 100-Point Scorecard Model</h3>
      <p>Points awarded when each mandatory daily requirement is achieved. The consistency bonus scales with base performance.</p>
    </div>
    <span id="rulePointsTotal" class="rule-point-pill ${basePointsSum===100?'valid':basePointsSum>100?'invalid':''}">Total: ${basePointsSum} pts</span>
  </div>
  <div class="rule-config-grid">
    <label>Attendance on-time points<input type="number" min="0" max="100" step="1" data-point="attPoints" value="${POINT_RULES.attPoints}"></label>
    <label>First-call on-time points<input type="number" min="0" max="100" step="1" data-point="firstCallPoints" value="${POINT_RULES.firstCallPoints}"></label>
    <label>Productive call (≥1 order) points<input type="number" min="0" max="100" step="1" data-point="prodPoints" value="${POINT_RULES.prodPoints}"></label>
    <label>Valid stock audit (≥${minSkus} SKUs) points<input type="number" min="0" max="100" step="1" data-point="stockPoints" value="${POINT_RULES.stockPoints}"></label>
    <label>EOD report submitted points<input type="number" min="0" max="100" step="1" data-point="eodPoints" value="${POINT_RULES.eodPoints}"></label>
    <label>Consistency / Avg bonus points<input type="number" min="0" max="100" step="1" data-point="bonusPoints" value="${POINT_RULES.bonusPoints}"></label>
  </div>
</div>
<div class="rule-group-card">
  <div class="rule-group-head">
    <div>
      <h3>🏅 Daily Compliance Rating Tiers</h3>
      <p>Percentage cutoffs and productive call minimums used to classify each single day's scorecard.</p>
    </div>
  </div>
  <div class="rule-config-grid">
    <label>Excellent min productive calls<input type="number" min="1" step="1" data-rating="excellentProductiveTarget" value="${RATING_RULES.excellentProductiveTarget||2}"></label>
    <label>Excellent rating starts at (%)<input type="number" min="0" max="100" step="1" data-rating="excellent" value="${RATING_RULES.excellent||100}"></label>
    <label>Good rating starts at (%)<input type="number" min="0" max="100" step="1" data-rating="good" value="${RATING_RULES.good||75}"></label>
    <label>Moderate rating starts at (%)<input type="number" min="0" max="100" step="1" data-rating="moderate" value="${RATING_RULES.moderate||50}"></label>
  </div>
</div>
<div class="rule-group-card">
  <div class="rule-group-head">
    <div>
      <h3>📊 Performance Period Ranking & Status Cutoffs</h3>
      <p>Thresholds used to assess sales representative consistency across all days in the filtered period.</p>
    </div>
  </div>
  <div class="rule-config-grid">
    <label>Absent attendance rate cutoff (%)<input type="number" min="0" max="100" step="1" data-period="absentAttendanceRate" value="${PERIOD_RULES.absentAttendanceRate||25}" title="Reps with attendance rate below this percentage are classified as Absent"></label>
    <label>Excellent period score starts at (%)<input type="number" min="0" max="100" step="1" data-period="periodExcellent" value="${PERIOD_RULES.periodExcellent||70}"></label>
    <label>Good period score starts at (%)<input type="number" min="0" max="100" step="1" data-period="periodGood" value="${PERIOD_RULES.periodGood||55}"></label>
    <label>Moderate period score starts at (%)<input type="number" min="0" max="100" step="1" data-period="periodModerate" value="${PERIOD_RULES.periodModerate||40}"></label>
  </div>
</div>
<div class="rule-group-card">
  <div class="rule-group-head">
    <div>
      <h3>⏱️ Field Operating Targets & Proximity</h3>
      <p>Shift start targets, grace margins, daily visit requirements, and distance radius bands.</p>
    </div>
  </div>
  <div class="rule-config-grid">
    <label>Attendance target<input type="time" data-rule="attendanceTarget" value="${String(Math.floor((RULES.attendanceTarget||630)/60)).padStart(2,'0')}:${String((RULES.attendanceTarget||630)%60).padStart(2,'0')}"></label>
    <label>Attendance grace ends<input type="time" data-rule="attendanceGrace" value="${String(Math.floor((RULES.attendanceGrace||635)/60)).padStart(2,'0')}:${String((RULES.attendanceGrace||635)%60).padStart(2,'0')}"></label>
    <label>First-call target<input type="time" data-rule="firstCallTarget" value="${String(Math.floor(RULES.firstCallTarget/60)).padStart(2,'0')}:${String(RULES.firstCallTarget%60).padStart(2,'0')}"></label>
    <label>Grace period ends<input type="time" data-rule="graceEnd" value="${String(Math.floor(RULES.graceEnd/60)).padStart(2,'0')}:${String(RULES.graceEnd%60).padStart(2,'0')}"></label>
    <label>Productive calls / day<input type="number" min="0" step="1" data-rule="productiveTarget" value="${RULES.productiveTarget}"></label>
    <label>Verified physical visits / day<input type="number" min="1" step="1" data-rule="visitTarget" value="${RULES.visitTarget}"></label>
    <label>Min SKUs per stock audit (3–4)<input type="number" min="1" step="1" data-rule="stockAuditMinSkus" value="${minSkus}"></label>
    <label>Possible duplicate window (minutes)<input type="number" min="0" step="1" data-rule="duplicateMinutes" value="${RULES.duplicateMinutes}"></label>
    <label>Gold distance limit (metres)<input type="number" min="0" step="1" data-rule="goldMax" value="${RULES.goldMax}"></label>
    <label>Silver distance limit (metres)<input type="number" min="1" step="1" data-rule="silverMax" value="${RULES.silverMax}"></label>
    <label>Copper review limit (metres)<input type="number" min="1" step="1" data-rule="copperMax" value="${RULES.copperMax}"></label>
    <label>Newly created outlet window (days)<input type="number" min="1" step="1" data-rule="newOutletDays" value="${RULES.newOutletDays||30}"></label>
  </div>
</div>
</div>
<div class="rule-config-actions"><span id="ruleConfigMessage" class="muted">All configured point weights and tier cutoffs apply immediately to calculations, employee cards, and the Performance tab.</span><div><button type="button" class="button button-ghost" id="resetRulesBtn">Restore defaults</button> <button type="button" class="button button-primary" id="saveRulesBtn">Save rules</button></div></div>`;
  $('saveRulesBtn').addEventListener('click',saveRuleSettings);
  $('resetRulesBtn').addEventListener('click',()=>{
    Object.assign(RULES,DEFAULT_RULES);
    Object.assign(POINT_RULES,DEFAULT_POINT_RULES);
    Object.assign(RATING_RULES,DEFAULT_RATING_RULES);
    Object.assign(PERIOD_RULES,DEFAULT_PERIOD_RULES);
    try{localStorage.removeItem(RULES_STORAGE_KEY);localStorage.removeItem('bizom-field-pulse-rules-v3')}catch{}
    renderRuleConfig();
    renderAll();
    $('ruleConfigMessage').textContent='Default rules restored.';
  });
  document.querySelectorAll('[data-point]').forEach(inp=>{
    inp.addEventListener('input',()=>{
      let sum=0;
      document.querySelectorAll('[data-point]').forEach(x=>{
        const v=Number(x.value);
        if(Number.isFinite(v))sum+=v;
      });
      const pill=$('rulePointsTotal');
      if(pill){
        pill.textContent=`Total: ${sum} pts`;
        pill.className=`rule-point-pill ${sum===100?'valid':sum>100?'invalid':''}`;
      }
    });
  });
}
function saveRuleSettings(){
  const rules={...RULES},points={...POINT_RULES},ratings={...RATING_RULES},period={...PERIOD_RULES};
  for(const input of document.querySelectorAll('[data-rule]')){
    const k=input.dataset.rule;
    rules[k]=['firstCallTarget','graceEnd','attendanceTarget','attendanceGrace'].includes(k)?timeMinutes(input.value):Number(input.value);
  }
  for(const input of document.querySelectorAll('[data-point]')){
    points[input.dataset.point]=Number(input.value);
  }
  for(const input of document.querySelectorAll('[data-rating]')){
    ratings[input.dataset.rating]=Number(input.value);
  }
  for(const input of document.querySelectorAll('[data-period]')){
    period[input.dataset.period]=Number(input.value);
  }
  const valid=Object.values(rules).every(Number.isFinite)&&rules.visitTarget>0&&rules.productiveTarget>=0&&(rules.stockAuditMinSkus??3)>=1&&rules.duplicateMinutes>=0&&rules.goldMax<rules.silverMax&&rules.silverMax<=rules.copperMax&&rules.attendanceTarget<=rules.attendanceGrace&&rules.firstCallTarget<rules.graceEnd&&(rules.newOutletDays??30)>0&&
    Object.values(points).every(n=>Number.isFinite(n)&&n>=0)&&
    Object.values(ratings).every(n=>Number.isFinite(n)&&n>=0&&n<=100)&&ratings.good>=ratings.moderate&&
    Object.values(period).every(n=>Number.isFinite(n)&&n>=0&&n<=100)&&period.periodExcellent>=period.periodGood&&period.periodGood>=period.periodModerate;
  if(!valid){
    $('ruleConfigMessage').textContent='Check values: ensure thresholds, points and percentages are valid and ascending where expected.';
    return;
  }
  Object.assign(RULES,rules);
  Object.assign(POINT_RULES,points);
  Object.assign(RATING_RULES,ratings);
  Object.assign(PERIOD_RULES,period);
  try{
    localStorage.setItem(RULES_STORAGE_KEY,JSON.stringify({rules:RULES,points:POINT_RULES,ratings:RATING_RULES,period:PERIOD_RULES}));
  }catch{}
  renderRuleConfig();
  renderAll();
  $('ruleConfigMessage').textContent='Rules saved for this browser.';
}
function renderRules(){$('ruleVisitTarget').textContent=RULES.visitTarget;$('ruleProductiveTarget').textContent=`${RULES.productiveTarget}+`;$('ruleFirstCall').textContent=clockLabel(RULES.firstCallTarget);$('ruleGraceEnd').textContent=clockLabel(RULES.graceEnd);$('gradeLegend').innerHTML=`<span class="pill gold">Gold ≤${RULES.goldMax}m</span><span class="pill silver">Silver ≤${RULES.silverMax}m</span><span class="pill copper">Copper ≤${RULES.copperMax}m · review</span>`}
function gradeClass(g){return g==='Gold'?'goldtext':g==='Silver'?'silvertext':g==='Copper'?'coppertext':''}
function badge(status){const cls=status==='Absent'?'absent':status==='Excellent'?'rating-excellent':status==='Good'?'rating-good':status==='Moderate'?'rating-moderate':status==='Bad'?'rating-bad':status==='Missing'?'missing':status==='Compliant'?'pass':status==='Compliant with grace'?'grace':status==='Non-compliant'?'fail':status==='Pending review'?'review':'data';return `<span class="status ${cls}">${esc(status)}</span>`}
function lookupMaster(){const map=new Map();for(const o of state.master){const id=val(o,'OutletId','Outlet_ID','Outlet Id');if(id)map.set(String(id).trim(),o)}return map}
function isRejectedOrder(o){if(!o)return false;const st=key(val(o,'OrderState','Order_State','Order State','OrderStatus','Status'));const fs=key(val(o,'Fulfilled_Status','Fulfilled Status'));return /\brejected\b/i.test(st)||/\brejected\b/i.test(fs)}
function validOrderRows(){return (state.orders||[]).filter(o=>!isRejectedOrder(o))}
function enrichVisits(){const map=lookupMaster(),masterGeo=getMasterGeoPoints();const rejectedOrderIds=new Set((state.orders||[]).filter(isRejectedOrder).map(o=>String(val(o,'Order_ID')||'').trim()).filter(Boolean));const ordersByVisit=new Map();for(const o of validOrderRows()){const k=[dateISO(val(o,'Order_Date','Order_Created_Date')),key(val(o,'Username','User_ID')),key(val(o,'Outlet_ID'))].join('|');if(!ordersByVisit.has(k))ordersByVisit.set(k,[]);ordersByVisit.get(k).push(o)}return state.visits.map((v,i)=>{const id=val(v,'Outlet_ID','OutletId'),master=map.get(id)||null,date=dateISO(val(v,'Date'));const user=val(v,'Login_ID','Bizom User Name','User_Name');const orderList=ordersByVisit.get([date,key(user),key(id)].join('|'))||[];const d=distFor(v,master,orderList),g=grade(d.distance);const outletName=val(v,'Outlet_Name','Outlet Name')||val(master,'Outlet Name')||'Unknown outlet';const outletCategory=val(v,'Outlet_Category','Category')||val(master,'Category','Outlet_Category','Subcategory','Outlet Type')||'General';const outletType=val(v,'Outlet_Type','Outlet Type')||val(master,'Outlet Type')||'';const latlon=coord(val(v,'Call_Lat_Long','Start_Call_Location','Call_Location'));let city=val(master,'City_Name','City'),district=val(master,'District_Name','District'),region=val(master,'State_Name','State');if(!city&&latlon){let nearest=null,nd=Infinity;for(const o of masterGeo){if(Math.abs(o.lat-latlon.lat)>0.25||Math.abs(o.lon-latlon.lon)>0.25)continue;const dd=haversine(latlon,o);if(dd!==null&&dd<nd){nd=dd;nearest=o}}if(nearest&&nd<=25000){city=nearest.city;district=nearest.district;region=nearest.state}}const createdDate=master?val(master,'Created Date','Created_Date'):'';const isNew=isNewlyCreatedOutlet(createdDate,date);const callCity=city||cityForCoord(val(v,'Call_Lat_Long','Start_Call_Location','Call_Location'));const start=val(v,'Start_Time'),end=val(v,'End_Time'),duration=minsDuration(val(v,'Time_Spent_hh:mm:ss'));const masterCoordStr=master&&val(master,'Outlet_Latitude')&&val(master,'Outlet_Longitude')?`${val(master,'Outlet_Latitude')},${val(master,'Outlet_Longitude')}`:(master?val(master,'Outlet_Lat_Long','Outlet_Location'):'');const outletCoord=masterCoordStr||val(v,'Outlet_Lat_Long','Outlet_Location')||'';const rawVisitOrderId=String(val(v,'Order_ID')||'').trim();const visitOrderRejected=Boolean(rawVisitOrderId&&rejectedOrderIds.has(rawVisitOrderId));return {...v,_index:i,_date:date,_user:user,_name:val(v,'User_Name','SO\\/SE_Name','Employee Name'),_outletId:id,_outletName:outletName,_outletCategory:outletCategory,_outletType:outletType,_master:master,_createdDate:createdDate,_isNewOutlet:isNew,_callCity:callCity,_distance:d.distance,_distanceSource:d.source,_reportedDistance:d.reported,_startDist:d.startDist,_orderCoord:d.orderCoord?`${d.orderCoord.lat},${d.orderCoord.lon}`:'',_orderDist:d.orderDist,_orderGeoStatus:d.orderGeoStatus,_grade:g,_callType:classifyCallType(v,d.distance),_callTypeSource:parseCallType(v),_sourceId:val(v,'UID','Call_ID','Visit_ID'),_start:start,_end:end,_startMin:timeMinutes(start),_duration:duration,_city:city,_district:district,_state:region,_zone:zoneForEmployee(val(v,'User_Name','SO/SE_Name','Employee Name'),val(v,'Reporting_To','Reporting To'),val(v,'Zone')||val(master,'ZONE')),_zsm:zsmForEmployee(val(v,'User_Name','SO/SE_Name','Employee Name')),_outletCoord:outletCoord,_reportedOutletCoord:val(v,'Outlet_Lat_Long'),_callCoord:val(v,'Call_Lat_Long','Start_Call_Location','Call_Location'),_orderId:visitOrderRejected?'':rawVisitOrderId,_orderAmount:visitOrderRejected?0:num(val(v,'Order_Amount')),_orderFlag:!visitOrderRejected&&(key(val(v,'Order'))==='yes'||(num(rawVisitOrderId)||0)>0)}})}
function uniqueNearbyOutlets(ordered){const seen=new Set(),unique=[];for(const v of ordered){if(!v._distinctVisit||!['Gold','Silver'].includes(v._grade)||['Telephonic','Phone call (distance-based)'].includes(v._callType))continue;const outletKey=v._outletId?`id:${key(v._outletId)}`:`name:${key(v._outletName)}`;if(!outletKey||outletKey==='name:')continue;if(!seen.has(outletKey)){seen.add(outletKey);unique.push(v)}}return unique}function stockAuditEmployeeKey(name){const k=employeeKey(name);return employeeKey(EMPLOYEE_ALIASES[k]||name)}
function stockAuditKey(date,name,outletId){return [date,stockAuditEmployeeKey(name),key(outletId)].join('|')}
function isTesterSkuRow(r){const cat=key(val(r,'SKU_category','Category'));const code=val(r,'SKU_Code','Sku_Code');const name=key(val(r,'Sku_Name','Product Descriptions'));return cat.includes('tester')||/^t-/i.test(code)||/\btester\b/.test(name)}
function isGiftsetSkuRow(r){const cat=key(val(r,'SKU_category','Category'));const name=key(val(r,'Sku_Name','Product Descriptions'));return cat.includes('gift')||/\bgift\s*(?:set|pack)\b/.test(name)}
function evaluateStockAuditGroup(skus,firstCommercialIsGift,testerCount,minSkus=Number(RULES.stockAuditMinSkus)||3){
  if(!skus.length)return {valid:false,status:testerCount>0?'Invalid — tester only (no stock SKUs)':'Invalid — no SKU',reason:testerCount>0?'Only tester SKUs logged':'No non-blank commercial SKUs'};
  if(skus.length===1){const q=skus[0].quantity;return {valid:false,status:q<=1?'Invalid — 1 SKU marked 0/1':`Invalid — only 1 SKU (<${minSkus})`,reason:q<=1?`Single SKU marked ${q}`:`Minimum ${minSkus} SKUs required`}}
  const nonGiftPositive=skus.filter(x=>!x.isGiftset&&x.quantity>0);
  if(firstCommercialIsGift&&nonGiftPositive.length<minSkus)return {valid:false,status:'Invalid — gift set selected first',reason:`Started with Gift Set (<${minSkus} positive non-gift SKUs)`};
  if(skus.every(x=>x.quantity<=1))return {valid:false,status:'Invalid — all SKUs marked 0 or 1',reason:'All commercial SKUs marked 0 or 1'};
  if(skus.length<minSkus)return {valid:false,status:`Invalid — only ${skus.length} SKUs (<${minSkus})`,reason:`Minimum ${minSkus} SKUs required`};
  return {valid:true,status:'Valid',reason:''};
}
function buildStockAudits(){const groups=new Map(),masterMap=lookupMaster(),minSkus=Number(RULES.stockAuditMinSkus)||3;for(const [index,r] of state.stockAudits.entries()){const date=dateISO(val(r,'Date','For_Date')),name=val(r,'User_Name','User Name','Employee Name','Employee'),outletId=val(r,'Outlet_Id','Outlet_ID','Outlet ID');if(!date||!name||!outletId||!isRosterEmployee(name))continue;const skuId=val(r,'Sku_Id','SKU_Id','SKU_ID','SKU_Code','Sku_Name','Product Descriptions');const qty=num(val(r,'Quantity_Available','Quantity Available'));if(!skuId||qty===null)continue;const k=stockAuditKey(date,name,outletId);if(!groups.has(k)){const master=masterMap.get(String(outletId).trim())||null;const createdDate=master?val(master,'Created Date','Created_Date'):'';groups.set(k,{_key:k,_date:date,_name:name,_userId:val(r,'User_Id','User_ID'),_zone:zoneForEmployee(name,'',val(r,'Zone')),_zsm:zsmForEmployee(name),_outletId:outletId,_outlet:val(r,'Outlet_Name','Outlet Name')||val(master,'Outlet Name'),_beat:val(r,'Beat_Name','Beat Name'),_isNewOutlet:isNewlyCreatedOutlet(createdDate,date),_rows:[],_skuMap:new Map(),_testerMap:new Map(),_times:new Set(),_firstCommercialIsGift:null})}const g=groups.get(k);g._rows.push({...r,_index:index});const rawDate=val(r,'Date','For_Date'),time=rawDate.match(/\b(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/i);if(time)g._times.add(time[1]);const sk=key(skuId),skuName=val(r,'Sku_Name','Product Descriptions')||skuId,skuCode=val(r,'SKU_Code'),skuCat=val(r,'SKU_category','Category');if(isTesterSkuRow(r)){if(!g._testerMap.has(sk))g._testerMap.set(sk,{id:skuId,name:skuName,code:skuCode,category:skuCat,quantity:0});g._testerMap.get(sk).quantity+=qty}else{const isGift=isGiftsetSkuRow(r);if(g._firstCommercialIsGift===null)g._firstCommercialIsGift=isGift;if(!g._skuMap.has(sk))g._skuMap.set(sk,{id:skuId,name:skuName,code:skuCode,category:skuCat,isGiftset:isGift,quantity:0});g._skuMap.get(sk).quantity+=qty}}return [...groups.values()].map(g=>{const skus=[...g._skuMap.values()].sort((a,b)=>a.name.localeCompare(b.name));const testers=[...g._testerMap.values()].sort((a,b)=>a.name.localeCompare(b.name));const evalRes=evaluateStockAuditGroup(skus,!!g._firstCommercialIsGift,testers.length,minSkus);g._skuCount=skus.length;g._quantity=skus.reduce((sum,x)=>sum+x.quantity,0);g._skus=skus;g._skuSummary=skus.map(x=>x.name+(x.code?' ('+x.code+')':'')+' · '+x.quantity).join('; ');g._testerCount=testers.length;g._testerQuantity=testers.reduce((sum,x)=>sum+x.quantity,0);g._testerSkus=testers;g._testerSummary=testers.map(x=>x.name+(x.code?' ('+x.code+')':'')+' · '+x.quantity).join('; ');g._time=[...g._times].join(', ');g._isValid=evalRes.valid;g._invalidReason=evalRes.reason;g._status=g._isNewOutlet?'Not required (New outlet)':evalRes.status;return g})}
function selectedEmpStatus(){return $('empStatusFilter')?.value||'Active'}
function efeTertiaryContext(){
  const rawEfes=state.efeEmployees||[];
  const efes=rawEfes.filter(e=>{
    const code=(val(e,'EFE Code','EFE_Code','Code')||'').trim().toUpperCase();
    const st=(val(e,'Status','status')||'Active').trim().toLowerCase();
    return code.startsWith('EFE')&&st==='active';
  });
  const efeNameKeys=new Set();
  const efeCodeSet=new Set();
  for(const e of efes){
    const n=val(e,'Name of the Employee','Employee','Name');
    const code=(val(e,'EFE Code','EFE_Code','Code')||'').trim().toUpperCase();
    if(n)efeNameKeys.add(canonicalEmployeeKey(n));
    if(code)efeCodeSet.add(code);
  }
  const sales=(state.tertiarySales||[]).filter(s=>{
    const pname=val(s,'User name','User Name','Employee Name');
    const id=val(s,'Tertiary ID','ID'),oid=val(s,'Outlet ID','OutletId'),dt=val(s,'Date and time of tertiary sale','Date'),sku=val(s,'Name of SKU','SKU');
    if(!pname||(!id&&!oid&&!dt&&!sku))return false;
    const rowLogin=(val(s,'Username','Bizom User Name','EFE Code','User_Code')||'').trim().toUpperCase();
    if(rowLogin)return efeCodeSet.has(rowLogin);
    return efeNameKeys.has(canonicalEmployeeKey(pname));
  });
  return {efes,efeNameKeys,efeCodeSet,sales};
}
function buildTertiary(){
  const {efes,efeNameKeys,efeCodeSet,sales}=efeTertiaryContext();
  const storeCityMap=new Map();
  for(const e of efes){
    const oid=val(e,'Outlet ID 1','OutletId','Outlet ID'),city=val(e,'CITY NAME','City');
    if(oid&&city)storeCityMap.set(oid,city);
    const oid2=val(e,'Outlet ID 2');
    if(oid2&&city)storeCityMap.set(oid2,city);
  }
  const salesByPromoter=new Map();
  const salesByOutlet=new Map();
  for(const s of sales){
    const pname=val(s,'User name','User Name','Employee Name');
    let pk=canonicalEmployeeKey(pname);
    if(!salesByPromoter.has(pk))salesByPromoter.set(pk,{amount:0,qty:0,txns:0,dates:[],skus:new Set()});
    const g=salesByPromoter.get(pk);
    const amt=num(val(s,'Value of tertiary sales at MRP','Amount'))||0;
    const qty=num(val(s,'Quantity'))||0;
    g.amount+=amt;
    g.qty+=qty;
    g.txns++;
    const dt=val(s,'Date and time of tertiary sale','Date');
    if(dt)g.dates.push(dt);
    const sku=val(s,'Name of SKU','SKU');
    if(sku)g.skus.add(sku);
    const oid=val(s,'Outlet ID','OutletId');
    if(oid){
      if(!salesByOutlet.has(oid))salesByOutlet.set(oid,{amount:0,qty:0,txns:0,name:val(s,'Name of outlet','Outlet Name'),category:val(s,'Outlet category','Category')||'EFE OUTLET',type:val(s,'Outlet Type'),city:storeCityMap.get(oid)||'—',promoters:new Set()});
      const og=salesByOutlet.get(oid);
      og.amount+=amt;
      og.qty+=qty;
      og.txns++;
      if(pname)og.promoters.add(pname);
    }
  }
  const ordersById=new Map(),ordersByName=new Map();
  for(const o of validOrderRows()){
    const oId=String(val(o,'Outlet_ID','OutletId')||'').trim();
    const oName=key(val(o,'Outlet_Name','Outlet Name'));
    const oAmt=num(val(o,'Amount','Order_Amount','Order Amount'))||0;
    if(oId)ordersById.set(oId,(ordersById.get(oId)||0)+oAmt);
    if(oName)ordersByName.set(oName,(ordersByName.get(oName)||0)+oAmt);
  }
  const attByEfeCode=new Map(),attByEfeName=new Map(),efeAttendanceLogs=[];
  for(const a of (state.attendance||[])){
    const rawUser=(val(a,'Username','User_ID')||'').trim();
    const uCode=rawUser.toUpperCase();
    const rawName=val(a,'User_Name','Employee Name','Name');
    if(!uCode.startsWith('EFE'))continue;
    if(!efeCodeSet.has(uCode)&&!efeNameKeys.has(canonicalEmployeeKey(rawName)))continue;
    const date=dateISO(val(a,'For_Date','Date'));
    const status=val(a,'Status')||'Not Marked';
    const isMarked=status.toLowerCase()==='marked';
    const attType=val(a,'Attendance')||(isMarked?'Present':'Not Marked');
    const time=val(a,'Attendance_Time','Time');
    const timeMin=timeMinutes(time);
    const eod=val(a,'EOD_Time');
    const loc=val(a,'Location');
    const beat=val(a,'Beat_Name');
    const sup=val(a,'Reporting_To');
    const desig=val(a,'Designation');
    const zone=val(a,'Zone');
    const subzone=val(a,'Subzone');
    const attRec={
      _code:uCode,
      _name:rawName,
      _date:date,
      _status:status,
      _isMarked:isMarked,
      _type:attType,
      _time:time,
      _timeMin:timeMin,
      _eod:eod,
      _loc:loc,
      _beat:beat,
      _supervisor:sup,
      _designation:desig,
      _zone:zone,
      _subzone:subzone
    };
    efeAttendanceLogs.push(attRec);
    if(uCode){
      if(!attByEfeCode.has(uCode))attByEfeCode.set(uCode,[]);
      attByEfeCode.get(uCode).push(attRec);
    }
    const nk=canonicalEmployeeKey(rawName);
    if(nk){
      if(!attByEfeName.has(nk))attByEfeName.set(nk,[]);
      attByEfeName.get(nk).push(attRec);
    }
  }
  const promoters=[];
  const seenPromoters=new Set();
  for(const e of efes){
    const name=val(e,'Name of the Employee','Employee','Name');
    if(!name)continue;
    let pk=canonicalEmployeeKey(name);
    seenPromoters.add(pk);
    const sd=salesByPromoter.get(pk)||{amount:0,qty:0,txns:0,dates:[],skus:new Set()};
    const sup=val(e,'SUPERVISOR','Supervisor');
    const asm=val(e,'ASM / ASE','ASM / ZSM','ASM','ASM/ZSM');
    const zsm=val(e,'RSM / ZSM','RSM_ZSM','ZSM');
    const zone=canonicalZone(val(e,'Zone'))||zoneForEmployee(canonicalEmployeeName(sup)||sup,'','')||'';
    const zsmCanon=canonicalZsmName(zsm)||'Unassigned';
    const store=val(e,'OUTLET NAME','Store','Outlet Name');
    const oid=val(e,'Outlet ID 1','OutletId','Outlet ID');
    const oid2=val(e,'Outlet ID 2');
    const normStore=key(store);
    let secOrderAmt=0;
    if(oid&&oid!=='0'&&ordersById.has(String(oid).trim()))secOrderAmt=ordersById.get(String(oid).trim());
    else if(oid2&&oid2!=='0'&&ordersById.has(String(oid2).trim()))secOrderAmt=ordersById.get(String(oid2).trim());
    else if(normStore&&ordersByName.has(normStore))secOrderAmt=ordersByName.get(normStore);
    const status=val(e,'Status')||'Active';
    const sortedDates=[...sd.dates].sort();
    const efeCode=(val(e,'EFE Code','EFE_Code','Code')||'').trim().toUpperCase();
    const attList=(efeCode?attByEfeCode.get(efeCode):null)||attByEfeName.get(pk)||[];
    const attMarked=attList.filter(x=>x._isMarked&&x._type.toLowerCase()!=='absent');
    const attTotalDays=attList.length;
    const attMarkedDays=attMarked.length;
    const attRate=attTotalDays>0?Math.round((attMarkedDays/attTotalDays)*100):0;
    const punchMins=attMarked.map(x=>x._timeMin).filter(x=>x!==null);
    const avgPunchMin=punchMins.length?Math.round(punchMins.reduce((a,b)=>a+b,0)/punchMins.length):null;
    const avgPunchStr=avgPunchMin!==null?clockLabel(avgPunchMin):'—';
    promoters.push({
      _code:efeCode||val(e,'EFE Code','EFE_Code','Code')||'—',
      _efeCode:efeCode,
      _name:name,
      _status:status,
      _zone:zone,
      _store:store||'—',
      _outletId:oid||'—',
      _city:val(e,'CITY NAME','City')||'—',
      _supervisor:sup||'Unassigned',
      _supervisorCanonical:canonicalEmployeeName(sup)||sup||'Unassigned',
      _asm:asm||'Unassigned',
      _asmCanonical:canonicalEmployeeName(asm)||asm||'Unassigned',
      _zsm:zsm||'Unassigned',
      _zsmCanonical:zsmCanon,
      _secOrderAmount:Math.round(secOrderAmt*100)/100,
      _amount:Math.round(sd.amount*100)/100,
      _qty:sd.qty,
      _txns:sd.txns,
      _skusCount:sd.skus.size,
      _lastSale:sortedDates.length?sortedDates.at(-1):'—',
      _attTotalDays:attTotalDays,
      _attMarkedDays:attMarkedDays,
      _attRate:attRate,
      _avgPunchMin:avgPunchMin,
      _avgPunch:avgPunchStr,
      _attList:attList
    });
  }
  const byManager=new Map();
  for(const p of promoters){
    const mgrs=new Set();
    if(p._supervisorCanonical&&p._supervisorCanonical!=='Unassigned')mgrs.add(p._supervisorCanonical);
    if(p._asmCanonical&&p._asmCanonical!=='Unassigned')mgrs.add(p._asmCanonical);
    if(!mgrs.size&&p._supervisor&&p._supervisor!=='Unassigned')mgrs.add(p._supervisor);
    for(const m of mgrs){
      const mk=canonicalEmployeeKey(m);
      if(!byManager.has(mk)){
        byManager.set(mk,{
          name:canonicalEmployeeName(m)||m,
          canonicalName:canonicalEmployeeName(m)||m,
          totalEfes:0,
          activeEfes:0,
          sellingEfes:0,
          amount:0,
          qty:0,
          txns:0,
          outlets:new Set(),
          zsms:new Set(),
          zones:new Set(),
          efes:[]
        });
      }
      const mg=byManager.get(mk);
      mg.totalEfes++;
      if(p._status.toLowerCase()==='active')mg.activeEfes++;
      if(p._amount>0){
        mg.sellingEfes++;
        mg.amount+=p._amount;
        mg.qty+=p._qty;
        mg.txns+=p._txns;
      }
      if(p._outletId&&p._outletId!=='—'&&p._outletId!=='0')mg.outlets.add(p._outletId);
      if(p._zsmCanonical&&p._zsmCanonical!=='Unassigned')mg.zsms.add(p._zsmCanonical);
      if(p._zone)mg.zones.add(p._zone);
      mg.efes.push(p);
    }
  }
  const byZsm=new Map();
  for(const p of promoters){
    const z=p._zsmCanonical||p._zsm||'Unassigned';
    if(z==='Unassigned')continue;
    const zk=canonicalEmployeeKey(z);
    if(!byZsm.has(zk)){
      byZsm.set(zk,{
        name:canonicalZsmName(z)||z,
        totalEfes:0,
        activeEfes:0,
        sellingEfes:0,
        amount:0,
        qty:0,
        txns:0,
        outlets:new Set()
      });
    }
    const zg=byZsm.get(zk);
    zg.totalEfes++;
    if(p._status.toLowerCase()==='active')zg.activeEfes++;
    if(p._amount>0){
      zg.sellingEfes++;
      zg.amount+=p._amount;
      zg.qty+=p._qty;
      zg.txns+=p._txns;
    }
    if(p._outletId&&p._outletId!=='—'&&p._outletId!=='0')zg.outlets.add(p._outletId);
  }
  const totalAmount=Math.round(sales.reduce((s,r)=>s+(num(val(r,'Value of tertiary sales at MRP','Amount'))||0),0)*100)/100;
  const totalQty=sales.reduce((s,r)=>s+(num(val(r,'Quantity'))||0),0);
  const totalActiveEfes=promoters.filter(p=>p._status.toLowerCase()==='active').length;
  const totalSellingEfes=promoters.filter(p=>p._amount>0).length;
  const totalOutlets=new Set(sales.map(s=>val(s,'Outlet ID')).filter(x=>x&&x!=='0')).size;
  const outletsList=[...salesByOutlet.entries()].map(([oid,d])=>({
    _id:oid,
    _name:d.name,
    _category:d.category||'EFE OUTLET',
    _type:d.type||'',
    _city:d.city||'—',
    _amount:Math.round(d.amount*100)/100,
    _qty:d.qty,
    _txns:d.txns,
    _promotersCount:d.promoters.size,
    _promoters:[...d.promoters].join(', ')
  })).sort((a,b)=>b._amount-a._amount);

  const efeProfileByCode=new Map(),efeProfileByName=new Map(),efeUserIdToKey=new Map();
  for(const p of promoters){
    const prof={_code:p._code,_name:p._name,_pk:canonicalEmployeeKey(p._name),_status:p._status,_store:p._store,_outletId:p._outletId,_city:p._city,_zone:p._zone||zoneForEmployee(p._supervisorCanonical,'','')||'',_supervisor:p._supervisor,_supervisorCanonical:p._supervisorCanonical,_asm:p._asm,_asmCanonical:p._asmCanonical,_zsm:p._zsm,_zsmCanonical:p._zsmCanonical};
    if(prof._code&&prof._code!=='—'&&prof._code!=='UNMAPPED')efeProfileByCode.set(prof._code,prof);
    if(prof._pk)efeProfileByName.set(prof._pk,prof);
  }
  for(const a of efeAttendanceLogs){
    const prof=(a._code?efeProfileByCode.get(a._code):null)||efeProfileByName.get(canonicalEmployeeKey(a._name));
    a._zsmCanonical=prof?prof._zsmCanonical:(canonicalZsmName(zsmForEmployee(a._supervisor)||zsmForEmployee(a._name))||'Unassigned');
    if(!a._zone&&prof?._zone)a._zone=prof._zone;
  }
  for(const r of (state.performance||[])){
    const uCode=(performanceUser(r)||'').trim().toUpperCase();
    if(!uCode.startsWith('EFE'))continue;
    const uid=String(val(r,'User_id','Bizom_User_ID','User_ID')||'').trim();
    const rName=performanceName(r);
    const prof=efeProfileByCode.get(uCode)||efeProfileByName.get(canonicalEmployeeKey(rName));
    if(!prof)continue;
    if(uid)efeUserIdToKey.set(uid,prof._pk);
    if(!prof._zone&&val(r,'Zone'))prof._zone=val(r,'Zone');
  }
  for(const a of (state.attendance||[])){
    const uCode=(val(a,'Username','User_ID')||'').trim().toUpperCase();
    if(!uCode.startsWith('EFE'))continue;
    const uid=String(val(a,'Emp_Id','Mark_by_User_ID')||'').trim();
    const rName=val(a,'User_Name','Employee Name','Name');
    const prof=efeProfileByCode.get(uCode)||efeProfileByName.get(canonicalEmployeeKey(rName));
    if(!prof)continue;
    if(uid)efeUserIdToKey.set(uid,prof._pk);
  }
  const actDayMap=new Map();
  const ensureActivityDay=(date,pk,fallbackName='',fallbackCode='')=>{
    if(!date||!pk)return null;
    const dk=`${date}|${pk}`;
    if(!actDayMap.has(dk)){
      const prof=efeProfileByName.get(pk)||(fallbackCode?efeProfileByCode.get(fallbackCode):null);
      actDayMap.set(dk,{
        _date:date,
        _code:prof?._code||fallbackCode||'UNMAPPED',
        _name:prof?._name||fallbackName||pk,
        _pk:pk,
        _status:prof?._status||'Active',
        _store:prof?._store||'—',
        _outletId:prof?._outletId||'—',
        _city:prof?._city||'—',
        _zone:prof?._zone||'',
        _supervisor:prof?._supervisor||'Unassigned',
        _supervisorCanonical:prof?._supervisorCanonical||'Unassigned',
        _asm:prof?._asm||'Unassigned',
        _asmCanonical:prof?._asmCanonical||'Unassigned',
        _zsm:prof?._zsm||'Unassigned',
        _zsmCanonical:prof?._zsmCanonical||'Unassigned',
        _attendance:false,_attStatus:'No',_attTime:'',
        _stockAudit:false,_stockSkus:0,_stockOutlets:0,_stockQty:0,_testerSkus:0,_stockSkuSet:new Set(),_stockOutletSet:new Set(),
        _sale:false,_saleTxns:0,_saleQty:0,_saleAmount:0,
        _eod:false,_eodTime:'',_eodComment:'',
        _doneCount:0,_totalActivities:4
      });
    }
    return actDayMap.get(dk);
  };
  for(const r of (state.performance||[])){
    const uCode=(performanceUser(r)||'').trim().toUpperCase();
    if(!uCode.startsWith('EFE'))continue;
    const date=dateISO(performanceDate(r)),name=performanceName(r);
    const prof=efeProfileByCode.get(uCode)||efeProfileByName.get(canonicalEmployeeKey(name));
    if(!prof)continue;
    const day=ensureActivityDay(date,prof._pk,prof._name,prof._code);if(!day)continue;
    const st=(performanceAttendanceStatus(r)||'').trim(),at=(performanceAttendanceTime(r)||'').trim();
    const stLow=st.toLowerCase();
    if((st&&!['not marked','absent','null','nan'].includes(stLow))||(at&&!['null','nan'].includes(at.toLowerCase()))){
      day._attendance=true;day._attStatus=st||'Marked';if(at)day._attTime=at;
    }
    const eod=(performanceEodTime(r)||'').trim();
    if(eod&&!['null','nan'].includes(eod.toLowerCase())){day._eod=true;day._eodTime=eod;day._eodComment=val(r,'EOD_Comment','EOD_Comment1')||''}
  }
  for(const a of efeAttendanceLogs){
    const prof=(a._code?efeProfileByCode.get(a._code):null)||efeProfileByName.get(canonicalEmployeeKey(a._name));
    if(!prof)continue;
    const day=ensureActivityDay(a._date,prof._pk,prof._name,prof._code);if(!day)continue;
    if(a._isMarked&&a._type.toLowerCase()!=='absent'){
      day._attendance=true;day._attStatus=a._type||'Marked';if(a._time)day._attTime=a._time;
    }
    const eod=(a._eod||'').trim();
    if(eod&&!['null','nan'].includes(eod.toLowerCase())){day._eod=true;day._eodTime=eod}
  }
  for(const r of (state.stockAudits||[])){
    const uid=String(val(r,'User_Id','User_ID')||'').trim();
    const rName=val(r,'User_Name','User Name','Employee Name','Employee');
    const pk=efeUserIdToKey.get(uid)||(efeProfileByName.has(canonicalEmployeeKey(rName))?canonicalEmployeeKey(rName):'');
    if(!pk)continue;
    const date=dateISO(val(r,'Date','For_Date'));
    const skuId=val(r,'Sku_Id','SKU_Id','SKU_ID','SKU_Code','Sku_Name','Product Descriptions');
    const qty=num(val(r,'Quantity_Available','Quantity Available'));
    if(!date||!skuId||qty===null)continue;
    const day=ensureActivityDay(date,pk,rName,'');if(!day)continue;
    day._stockAudit=true;
    const sk=key(skuId);
    day._stockSkuSet.add(sk);
    const oid=String(val(r,'Outlet_Id','Outlet_ID','Outlet ID')||'').trim();
    if(oid)day._stockOutletSet.add(oid);
    day._stockQty+=qty;
    if(typeof isTesterSkuRow==='function'&&isTesterSkuRow(r))day._testerSkus++;
  }
  for(const s of sales){
    const dt=val(s,'Date and time of tertiary sale','Date');
    const date=dateISO(dt);
    const pname=val(s,'User name','User Name','Employee Name');
    const pk=canonicalEmployeeKey(pname);
    const amt=num(val(s,'Value of tertiary sales at MRP','Amount'))||0;
    const qty=num(val(s,'Quantity'))||0;
    const day=ensureActivityDay(date,pk,pname,'');if(!day)continue;
    day._sale=true;day._saleTxns++;day._saleQty+=qty;day._saleAmount+=amt;
  }
  const activityLogs=[...actDayMap.values()].map(d=>{
    d._stockSkus=d._stockSkuSet.size;
    d._stockOutlets=d._stockOutletSet.size;
    d._saleAmount=Math.round(d._saleAmount*100)/100;
    delete d._stockSkuSet;delete d._stockOutletSet;
    d._doneCount=(d._attendance?1:0)+(d._stockAudit?1:0)+(d._sale?1:0)+(d._eod?1:0);
    return d;
  }).sort((a,b)=>b._date.localeCompare(a._date)||b._doneCount-a._doneCount||a._name.localeCompare(b._name));

  return {
    sales:sales.map((s,idx)=>({
      _idx:idx,
      _id:val(s,'Tertiary ID','ID')||String(idx+1),
      _dateTime:val(s,'Date and time of tertiary sale','Date'),
      _date:dateISO(val(s,'Date and time of tertiary sale','Date')),
      _promoter:val(s,'User name','User Name','Employee Name'),
      _promoterKey:canonicalEmployeeKey(val(s,'User name','User Name','Employee Name')),
      _outletId:val(s,'Outlet ID','OutletId'),
      _outletName:val(s,'Name of outlet','Outlet Name'),
      _category:val(s,'Outlet category','Category'),
      _brand:val(s,'Brand'),
      _sku:val(s,'Name of SKU','SKU'),
      _qty:num(val(s,'Quantity'))||0,
      _mrp:num(val(s,'MRP'))||0,
      _amount:num(val(s,'Value of tertiary sales at MRP','Amount'))||0
    })),
    promoters,
    outlets:outletsList,
    byManager,
    byZsm,
    totalAmount,
    totalQty,
    totalEfes:promoters.length,
    totalActiveEfes,
    totalSellingEfes,
    totalOutlets:outletsList.length,
    attendanceLogs:efeAttendanceLogs,
    attendanceByEfe:attByEfeCode,
    activityLogs,
    totalAttendanceLogs:efeAttendanceLogs.length,
    totalMarkedPunches:efeAttendanceLogs.filter(x=>x._isMarked&&x._type.toLowerCase()!=='absent').length,
    promotersWithAttendance:promoters.filter(p=>p._attMarkedDays>0).length,
    overallAttendanceRate:promoters.filter(p=>p._attTotalDays>0).length?Math.round(promoters.filter(p=>p._attTotalDays>0).reduce((s,p)=>s+p._attRate,0)/promoters.filter(p=>p._attTotalDays>0).length):0
  };
}

function buildRecords(){applyCustomRoster();const visits=enrichVisits(),stockAudits=buildStockAudits(),stockByKey=new Map(stockAudits.map(a=>[a._key,a])),stockByEmpDay=new Map();for(const a of stockAudits){const dk=[a._date,stockAuditEmployeeKey(a._name)].join('|');if(!stockByEmpDay.has(dk))stockByEmpDay.set(dk,[]);stockByEmpDay.get(dk).push(a)}const collections=allCollectionRecords(),colByKey=new Map();for(const c of collections){const k=[c._date,c._empKey||canonicalEmployeeKey(c._name)].join('|');if(!colByKey.has(k))colByKey.set(k,{amount:0,count:0,items:[],modes:new Set()});const g=colByKey.get(k);g.amount+=c._amount;g.count++;g.items.push(c);if(c._mode)g.modes.add(c._mode);}const ordersList=allOrderRecords(),ordByUserKey=new Map(),ordByNameKey=new Map();for(const o of ordersList){if(o._date&&key(o._user)){const uk=[o._date,key(o._user)].join('|');if(!ordByUserKey.has(uk))ordByUserKey.set(uk,{amount:0,count:0});const og=ordByUserKey.get(uk);og.amount+=o._amount;og.count++;}if(o._date&&canonicalEmployeeKey(o._name)){const nk=[o._date,canonicalEmployeeKey(o._name)].join('|');if(!ordByNameKey.has(nk))ordByNameKey.set(nk,{amount:0,count:0});const og=ordByNameKey.get(nk);og.amount+=o._amount;og.count++;}}const empOutletCounts=new Map();for(const v of visits){const k=[key(v._user||v._name),key(v._outletId||v._outletName)].join('|');empOutletCounts.set(k,(empOutletCounts.get(k)||0)+1)}for(const v of visits){const k=[key(v._user||v._name),key(v._outletId||v._outletName)].join('|');v._repeatCount=empOutletCounts.get(k)||1}for(const a of stockAudits){const k=[key(a._userId||a._name),key(a._outletId||a._outlet)].join('|');a._repeatCount=empOutletCounts.get(k)||1}const allDates=[...state.visits.map(v=>dateISO(val(v,'Date'))),...state.performance.map(p=>dateISO(performanceDate(p)))].filter(Boolean).sort();const latestDate=allDates.at(-1)||'';const visitGroups=new Map();for(const v of visits){const k=[v._date,key(v._user),v._outletId].join('|');if(!visitGroups.has(k))visitGroups.set(k,[]);visitGroups.get(k).push(v)}for(const list of visitGroups.values()){list.sort((a,b)=>(a._startMin??9999)-(b._startMin??9999));let lastAccepted=null;for(const v of list){if(v._startMin===null){v._distinctVisit=false;v._duplicateFlag=true;v._recordReview='Missing visit time'}else if(lastAccepted===null||v._startMin-lastAccepted>=RULES.duplicateMinutes){v._distinctVisit=true;lastAccepted=v._startMin}else{v._distinctVisit=false;v._duplicateFlag=true;v._recordReview=`Possible duplicate within ${RULES.duplicateMinutes} minutes`}}}
 const vByKey=new Map();for(const v of visits){const k=[v._date,key(v._user)].join('|');if(!vByKey.has(k))vByKey.set(k,[]);vByKey.get(k).push(v)}
 const attByUserKey=new Map(),attByNameKey=new Map();for(const a of (state.attendance||[])){const ad=dateISO(performanceDate(a)),au=key(performanceUser(a)),an=employeeKey(performanceName(a));if(ad&&au&&!attByUserKey.has(`${ad}|${au}`))attByUserKey.set(`${ad}|${au}`,a);if(ad&&an&&!attByNameKey.has(`${ad}|${an}`))attByNameKey.set(`${ad}|${an}`,a)}
 const mergedSourceRows=[];const seenDayUser=new Set();
 for(const p of state.performance){if(!isRosterEmployee(performanceName(p)))continue;const pd=dateISO(performanceDate(p)),pu=key(performanceUser(p)),pn=employeeKey(performanceName(p));const matchedAtt=attByUserKey.get(`${pd}|${pu}`)||attByNameKey.get(`${pd}|${pn}`)||null;if(pd&&pu)seenDayUser.add(`${pd}|${pu}`);mergedSourceRows.push({p,a:matchedAtt})}
 for(const a of (state.attendance||[])){if(!isRosterEmployee(performanceName(a)))continue;const ad=dateISO(performanceDate(a)),au=key(performanceUser(a));if(ad&&au&&!seenDayUser.has(`${ad}|${au}`)){seenDayUser.add(`${ad}|${au}`);mergedSourceRows.push({p:a,a})}}
 const daily=mergedSourceRows.map(({p,a},i)=>{const date=dateISO(performanceDate(p)||performanceDate(a)),user=performanceUser(p)||performanceUser(a),name=performanceName(p)||performanceName(a),manager=performanceManager(p)||performanceManager(a),zone=zoneForEmployee(name,manager,val(p,'Zone')||val(a,'Zone')),zsm=zsmForEmployee(name),designation=designationForEmployee(name,performanceDesignation(p)||performanceDesignation(a)),empStatus=employeeEmploymentStatus(name,p||a),resignDate=val(employeeDetailFor(name),'resignDate','Resignation Date')||val(p,'Inactive_Date')||'',all=vByKey.get([date,key(user)].join('|'))||[];const colInfo=colByKey.get([date,canonicalEmployeeKey(name)].join('|'))||{amount:0,count:0,items:[],modes:new Set()};const colAmount=colInfo.amount,colCount=colInfo.count,colItems=colInfo.items,colModes=[...colInfo.modes].join(', ');const ordInfo=(user?ordByUserKey.get([date,key(user)].join('|')):null)||ordByNameKey.get([date,canonicalEmployeeKey(name)].join('|'))||{amount:0,count:0};const orderReportAmount=Math.round((ordInfo.amount||0)*100)/100,orderReportCount=ordInfo.count||0;const ordered=[...all].sort((a,b)=>(a._startMin??9999)-(b._startMin??9999));const nearbyOutlets=uniqueNearbyOutlets(ordered),qualifying=nearbyOutlets.filter(v=>v._callType==='Physical'),typeUnknown=nearbyOutlets.filter(v=>v._callType==='Unknown'),newVisitedOutlets=nearbyOutlets.filter(v=>v._isNewOutlet),requiredOutlets=nearbyOutlets.filter(v=>!v._isNewOutlet),stockAuditOutlets=requiredOutlets.map(v=>({visit:v,audit:stockByKey.get(stockAuditKey(date,name,v._outletId))||null})),stockAuditNewOutlets=newVisitedOutlets.map(v=>({visit:v,audit:stockByKey.get(stockAuditKey(date,name,v._outletId))||null})),empDayAudits=stockByEmpDay.get([date,stockAuditEmployeeKey(name)].join('|'))||[],testerOutlets=empDayAudits.filter(x=>x._testerCount>0);let stockAuditValid=0,stockAuditInvalid=0,stockAuditMissing=0,stockAuditRule='Missing',stockAuditExemptReason='';if(stockAuditOutlets.length){stockAuditValid=stockAuditOutlets.filter(x=>x.audit&&x.audit._isValid).length;stockAuditInvalid=stockAuditOutlets.filter(x=>x.audit&&!x.audit._isValid).length;stockAuditMissing=state.loaded.stockAudits?stockAuditOutlets.filter(x=>!x.audit).length:0;stockAuditRule=(!state.loaded.stockAudits||stockAuditMissing>0)?'Missing':stockAuditValid===stockAuditOutlets.length?'Pass':'Fail'}else if(newVisitedOutlets.length){stockAuditRule='Not required';stockAuditExemptReason='New outlet(s) only'}else if(empDayAudits.length){const commAudits=empDayAudits.filter(x=>!x._isNewOutlet);stockAuditValid=commAudits.filter(x=>x._isValid).length;stockAuditInvalid=commAudits.filter(x=>!x._isValid).length;stockAuditRule=commAudits.length===0?'Not required':(stockAuditInvalid===0&&stockAuditValid>0)?'Pass':'Fail';if(stockAuditRule==='Not required')stockAuditExemptReason='New outlet(s) only'}else{stockAuditRule='Missing'}const telephonicCount=ordered.filter(v=>v._distinctVisit&&['Telephonic','Phone call (distance-based)'].includes(v._callType)).length;const copper=ordered.filter(v=>v._distinctVisit&&v._grade==='Copper');const gold=ordered.filter(v=>v._distinctVisit&&v._grade==='Gold'&&v._callType==='Physical'),silver=ordered.filter(v=>v._distinctVisit&&v._grade==='Silver'&&v._callType==='Physical');const perfFirst=performanceFirstCall(p)||performanceFirstCall(a),firstM=timeMinutes(perfFirst),firstVisit=nearbyOutlets[0]||null,firstVerified=qualifying.find(v=>v._startMin!==null),firstCallEvent=nearbyOutlets.find(v=>v._startMin!==null);const firstForTiming=firstCallEvent?firstCallEvent._startMin:firstM;let timing='Pending review';if(firstForTiming!==null){timing=firstForTiming<=RULES.firstCallTarget?'On Time':firstForTiming<=RULES.graceEnd?'Grace Period':'Non-compliant'}else if(!all.length)timing='No call recorded';const total=performanceTotalCalls(p)??performanceTotalCalls(a),prod=performanceProductiveCalls(p)??performanceProductiveCalls(a),nonprod=performanceNonProductiveCalls(p)??performanceNonProductiveCalls(a),tele=num(val(p,'Telephonic_Calls')||val(a,'Telephonic_Calls')),distanceTravelled=performanceDistanceTravelled(p)??performanceDistanceTravelled(a);const orders=new Set(all.filter(v=>v._orderFlag&&v._orderId&&v._orderId!=='0').map(v=>v._orderId));const orderAmount=all.reduce((sum,v)=>sum+(v._orderAmount||0),0);const attSource=performanceAttendanceStatus(p)||performanceAttendanceStatus(a),attendanceMissing=!attSource||['null','nan','absent','not present','not marked','no','false','0'].includes(key(attSource)),att=attendanceMissing?'Absent':attSource,attTime=performanceAttendanceTime(p)||performanceAttendanceTime(a),attM=timeMinutes(attTime),eod=performanceEodTime(p)||performanceEodTime(a),eodComment=val(p,'EOD_Comment','EOD_Comment1')||val(a,'EOD_Comment','EOD_Comment1'),attLoc=val(p,'Attendance_Location','Location')||val(a,'Location','Attendance_Location'),eodLoc=val(p,'EOD_Location')||val(a,'EOD_Location');const attCoord=coord(attLoc),eodCoord=coord(eodLoc);let gpsDistanceKm=0;const routePoints=[];if(attCoord)routePoints.push(attCoord);for(const v of ordered){const c=coord(v._callCoord);if(c)routePoints.push(c)}if(eodCoord)routePoints.push(eodCoord);for(let j=0;j<routePoints.length-1;j++){const legMeters=haversine(routePoints[j],routePoints[j+1]);if(legMeters!==null&&legMeters>=20&&legMeters<=300000)gpsDistanceKm+=(legMeters/1000)}const calcGpsKm=gpsDistanceKm>0?Math.round(gpsDistanceKm*10)/10:null;let resolvedDistance=null,distanceSource='';if(distanceTravelled!==null){resolvedDistance=Math.round(distanceTravelled*10)/10;distanceSource='User Performance report'}else if(calcGpsKm!==null&&calcGpsKm>0){resolvedDistance=calcGpsKm;distanceSource='Calculated from GPS call path (blank in User Performance)'}else{resolvedDistance=null;distanceSource='Not reported in User Performance'}const eodMissing=!eod||['nan','null'].includes(key(eod))||eod==='';const sourceStatus=val(a,'Status')||val(p,'Status','Attendance_Status');const verifiedVisitCount=qualifying.length,visitCount=nearbyOutlets.length,outsideCount=ordered.filter(v=>v._distinctVisit&&v._grade==='Outside range').length,unverifiedCount=ordered.filter(v=>v._distinctVisit&&v._grade==='Unverified').length;const visitEvidenceComplete=total!==null&&all.length>=total;let visitRule=verifiedVisitCount>=RULES.visitTarget?'Pass':(copper.length||typeUnknown.length||!visitEvidenceComplete?'Pending review':'Fail');let prodRule=prod===null?'Pending review':prod>=RULES.productiveTarget?'Pass':'Fail';let timeRule=timing==='On Time'?'Pass':timing==='Grace Period'?'Grace':timing==='Non-compliant'?'Fail':'Pending review';const exceptions=[];if(visitRule==='Fail')exceptions.push(`Verified physical visits ${verifiedVisitCount}/${RULES.visitTarget}`);if(typeUnknown.length)exceptions.push(`${typeUnknown.length} visit type${typeUnknown.length===1?'':'s'} unknown`);if(telephonicCount)exceptions.push(`${telephonicCount} phone call${telephonicCount===1?'':'s'} excluded (telephonic or distance inferred)`);if(copper.length)exceptions.push(`${copper.length} Copper visit${copper.length===1?'':'s'} need review`);if(outsideCount)exceptions.push(`${outsideCount} call${outsideCount===1?'':'s'} outside the distance limit`);if(unverifiedCount)exceptions.push(`${unverifiedCount} call${unverifiedCount===1?'':'s'} lack usable coordinates`);if(!visitEvidenceComplete)exceptions.push('Visit data incomplete');if(stockAuditRule==='Missing'){exceptions.push(stockAuditMissing?`${stockAuditMissing} visited outlet(s) missing stock audit`:'Stock audit missing')}else if(stockAuditRule==='Fail'){if(stockAuditInvalid)exceptions.push(`${stockAuditInvalid} stock audit(s) invalid (min ${RULES.stockAuditMinSkus||3} SKUs, no 0/1 or gift-set placeholder)`)}if(prodRule==='Fail')exceptions.push('No productive calls reported');if(prodRule==='Pending review')exceptions.push('Productive call value unknown');if(timeRule==='Fail')exceptions.push('First call after grace time');if(timeRule==='Grace')exceptions.push('First call in grace period');if(timeRule==='Pending review')exceptions.push(firstForTiming===null?'First call missing — marked Absent':'First call time unknown');if(!firstCallEvent&&perfFirst)exceptions.push('First call time from performance report');if(attendanceMissing)exceptions.push('Attendance absent or missing — marked Absent');else if(attM!==null&&attM>(RULES.attendanceGrace||635))exceptions.push('Attendance after '+clockLabel(RULES.attendanceTarget||630));if(eodMissing)exceptions.push('EOD missing');
const attPass=!attendanceMissing&&attM!==null&&attM<=(RULES.attendanceGrace||(10*60+35));const firstCallPass=firstForTiming!==null&&firstForTiming<=(RULES.graceEnd||(11*60+30));const prodPass=prod!==null&&prod>=(RULES.productiveTarget||1);const stockPass=stockAuditRule==='Pass'||stockAuditRule==='Not required';const eodPass=!eodMissing;const attPoints=attPass?(POINT_RULES.attPoints??25):0,firstCallPoints=firstCallPass?(POINT_RULES.firstCallPoints??25):0,prodPoints=prodPass?(POINT_RULES.prodPoints??25):0,stockPoints=stockPass?(POINT_RULES.stockPoints??10):0,eodPoints=eodPass?(POINT_RULES.eodPoints??10):0;const baseScore=attPoints+firstCallPoints+prodPoints+stockPoints+eodPoints;const baseMax=(POINT_RULES.attPoints??25)+(POINT_RULES.firstCallPoints??25)+(POINT_RULES.prodPoints??25)+(POINT_RULES.stockPoints??10)+(POINT_RULES.eodPoints??10);const bonusMax=POINT_RULES.bonusPoints??5;const avgBonus=baseMax>0?Math.round((baseScore/baseMax)*bonusMax):0;const totalPossible=baseMax+bonusMax;const scorePct=totalPossible>0?Math.min(100,Math.round(((baseScore+avgBonus)/totalPossible)*100)):0;const excellentProdMin=Number(RATING_RULES.excellentProductiveTarget)||2;const excellentMin=Number(RATING_RULES.excellent)||100;const goodMin=Number(RATING_RULES.good)||75;const modMin=Number(RATING_RULES.moderate)||50;let compliance;if(attendanceMissing||firstForTiming===null)compliance='Absent';else if(!all.length&&total===null)compliance='Data issue';else if(scorePct>=excellentMin){if((prod??0)>=excellentProdMin)compliance='Excellent';else compliance='Good'}else if(scorePct>=goodMin)compliance='Good';else if(scorePct>=modMin)compliance='Moderate';else compliance='Bad';
const lastCallEvent=[...ordered].reverse().find(v=>v._callCoord)||null;const firstCallRaw=(firstCallEvent?firstCallEvent._callCoord:'')||coordPairFrom(p,'First_Call_latitude','First_Call_longitude')||val(p,'First_Call_Location')||val(a,'First_Call_Location');const lastCallRaw=(lastCallEvent?lastCallEvent._callCoord:'')||coordPairFrom(p,'Last_Call_latitude','Last_Call_longitude')||val(p,'Last_Call_Location')||val(a,'Last_Call_Location');const firstCallCity=cityForCoord(firstCallRaw)||resolveLocation(attCoord);const lastCallCity=cityForCoord(lastCallRaw)||resolveLocation(eodCoord);const outletLocation=firstVerified?`${firstVerified._city||''}${firstVerified._city&&firstVerified._state?', ':''}${firstVerified._state||''}`:firstVisit?`${firstVisit._city||''}${firstVisit._state?', ':''}${firstVisit._state||''}`:'';return {_idx:i,_date:date,_user:user,_name:name,_zone:zone,_zsm:zsm,_manager:manager,_designation:designation,_empStatus:empStatus,_resignDate:resignDate,_status:sourceStatus,_attendance:att,_attendanceTime:attTime,_attendanceLocation:attLoc,_attendanceCity:resolveLocation(attCoord),_firstCall:firstCallEvent?firstCallEvent._start:perfFirst,_firstCallSource:firstCallEvent?'Outlet visit record':'User Performance fallback',_firstCallLocation:firstCallRaw,_firstCallCity:firstCallCity,_lastCall:val(p,'Last Call Time','Last_Call_Time')||val(a,'Last_Call_Time','Last Call Time'),_lastCallLocation:lastCallRaw,_lastCallCity:lastCallCity,_eod:eod,_eodComment:eodComment,_eodLocation:eodLoc,_eodCity:resolveLocation(eodCoord),_totalCalls:total,_productive:prod,_nonproductive:nonprod,_telephonic:tele,_reportedFirstM:firstM,_nearbyOutlets:nearbyOutlets,_firstVisit:firstVisit,_firstVerified:firstVerified,_timing:timing,_visitCount:visitCount,_verifiedPhysicalCount:verifiedVisitCount,_typeUnknown:typeUnknown.length,_telephonicCount:telephonicCount,_visitEvidenceComplete:visitEvidenceComplete,_exceptions:exceptions,_gold:gold.length,_silver:silver.length,_copper:copper.length,_outside:outsideCount,_unverified:unverifiedCount,_allVisits:all,_orders:orders.size,_orderAmount:orderAmount,_orderReportAmount:orderReportAmount,_orderReportCount:orderReportCount,_visitRule:visitRule,_prodRule:prodRule,_timeRule:timeRule,_stockAuditRule:stockAuditRule,_stockAuditOutlets:stockAuditOutlets,_stockAuditNewOutlets:stockAuditNewOutlets,_stockAuditNewCount:newVisitedOutlets.length,_stockAuditExemptReason:stockAuditExemptReason,_stockAuditRequired:stockAuditOutlets.length,_stockAuditValid:stockAuditValid,_stockAuditInvalid:stockAuditInvalid,_stockAuditMissing:stockAuditMissing,_testerAudits:testerOutlets,_testerAuditCount:testerOutlets.length,_testerAuditSkuCount:testerOutlets.reduce((s,x)=>s+x._testerCount,0),_testerAuditQty:testerOutlets.reduce((s,x)=>s+x._testerQuantity,0),_collectionAmount:colAmount,_collectionCount:colCount,_collections:colItems,_collectionModes:colModes,_distanceTravelled:resolvedDistance,_distanceSource:distanceSource,_reportedDistanceKm:distanceTravelled,_calculatedGpsKm:calcGpsKm,_attPass:attPass,_attPoints:attPoints,_firstCallPass:firstCallPass,_firstCallPoints:firstCallPoints,_prodPass:prodPass,_prodPoints:prodPoints,_stockPass:stockPass,_stockPoints:stockPoints,_eodPass:eodPass,_eodPoints:eodPoints,_baseScore:baseScore,_avgBonus:avgBonus,_ratingScore:(compliance==='Absent'||compliance==='Data issue')?null:scorePct,_compliance:compliance,_outletLocation:outletLocation,_raw:p,_attendanceRaw:a}});const tertiary=buildTertiary();const result={visits,daily,stockAudits,collections,orders:ordersList,tertiary,latestDate};model=result;return result}
let _masterGeoCache=null,_masterGeoRef=null,_masterGeoLen=-1;const _locCache=new Map();function getMasterGeoPoints(){if(_masterGeoCache&&_masterGeoRef===state.master&&_masterGeoLen===state.master.length)return _masterGeoCache;_masterGeoCache=[];_locCache.clear();coordCityCache.clear();for(const o of state.master){const oc=coord(`${val(o,'Outlet_Latitude')},${val(o,'Outlet_Longitude')}`);if(oc)_masterGeoCache.push({lat:oc.lat,lon:oc.lon,city:val(o,'City_Name')||val(o,'District_Name')||'Locality',district:val(o,'District_Name'),state:val(o,'State_Name')})}_masterGeoRef=state.master;_masterGeoLen=state.master.length;return _masterGeoCache}
function resolveLocation(c){if(!c)return 'Coordinates unavailable';const ck=`${c.lat.toFixed(4)},${c.lon.toFixed(4)}`;if(_locCache.has(ck))return _locCache.get(ck);let best=null,bd=Infinity;for(const o of getMasterGeoPoints()){if(Math.abs(o.lat-c.lat)>0.02||Math.abs(o.lon-c.lon)>0.02)continue;const d=haversine(c,o);if(d!==null&&d<bd){bd=d;best=o}}const res=(best&&bd<=1000)?`${best.city}${best.state?', '+best.state:''} (approximate; nearest outlet ${Math.round(bd)}m)`:`${c.lat.toFixed(5)}, ${c.lon.toFixed(5)} (no nearby outlet match)`;_locCache.set(ck,res);return res}
let model={visits:[],daily:[]};
const REQUIRED={stockAudits:[],visits:['Date','Login_ID','Outlet_ID','Call_Lat_Long','Start_Time'],performance:[],attendance:[],master:['OutletId','Outlet_Latitude','Outlet_Longitude'],orders:['Order_ID','Order_Date','Username','User','Zone','Outlet_ID','Sku_Placed','Total_Quantity','Amount','Fulfilled_Status'],collections:['Date','Outlet_ID','User_Name','Collection_Amount'],employeeDetails:['Employee','Zone'],tertiarySales:[],efeEmployees:[]};
function validateReport(type,rows){if(!rows.length)throw Error('file is empty or contains no data rows');const fields=new Set(Object.keys(rows[0]));if(type==='stockAudits'){const base=['Date','User_Name','Outlet_Id'].every(x=>fields.has(x)),sku=['Sku_Id','SKU_Id','SKU_ID','SKU_Code','Sku_Name'].some(x=>fields.has(x));if(!base||!sku)throw Error('missing Stock at Outlet columns: Date, User_Name, Outlet_Id, and a SKU identifier');return}if(type==='performance'){const legacy=['Date','Employee Name','Bizom User Name','Productive_Calls'].every(x=>fields.has(x));const currentAtt=['For_Date','User_Name','Username','TC','PC'].every(x=>fields.has(x));const fullUp=['Date','User_Name','Username','TC','PC'].every(x=>fields.has(x));if(!legacy&&!currentAtt&&!fullUp)throw Error('missing supported User Performance columns (expected Date / User_Name / Username / TC / PC, For_Date / User_Name / Username / TC / PC, or Date / Employee Name / Bizom User Name / Productive_Calls)');return}if(type==='attendance'){const hasDate=fields.has('For_Date')||fields.has('Date');const hasUser=fields.has('User_Name')||fields.has('Employee Name')||fields.has('Username');const hasAtt=fields.has('Attendance')||fields.has('Attendance_Status')||fields.has('Attendance_Time');if(!hasDate||!hasUser||!hasAtt)throw Error('missing supported Attendance columns (expected For_Date/Date, User_Name/Username, and Attendance/Attendance_Time)');return}if(type==='tertiarySales'){const hasUser=fields.has('User name')||fields.has('User_Name')||fields.has('Employee Name');const hasOutlet=fields.has('Outlet ID')||fields.has('OutletId')||fields.has('Outlet_ID');if(!hasUser||!hasOutlet)throw Error('missing required Tertiary Sales columns: User name and Outlet ID');return}
if(type==='efeEmployees'){const hasName=fields.has('Name of the Employee')||fields.has('Employee')||fields.has('Name');if(!hasName)throw Error('missing required EFE Employee columns: Name of the Employee or Employee');return}
const missing=REQUIRED[type].filter(x=>!fields.has(x));if(missing.length)throw Error(`missing columns: ${missing.join(', ')}`)}
function rebuildZsmMapFromRoster(rosterRows){
  const zsmMap=new Map(),zsmNames=new Set();
  for(const r of (rosterRows||[])){
    const emp=val(r,'Employee'),z=val(r,'ZSM');
    if(emp&&z){
      zsmMap.set(employeeKey(emp),z);
      zsmNames.add(z);
    }
  }
  state.zsmMap=zsmMap;
  state.zsmNames=zsmNames;
}

function updateLoadedDataStatus(sourceLabel=''){
  const perfDays=state.performance.filter(p=>isRosterEmployee(performanceName(p))).length;
  const fullStatus=`${sourceLabel?sourceLabel+' · ':''}Loaded ${state.visits.length.toLocaleString()} calls · ${perfDays.toLocaleString()} performance days · ${state.attendance.filter(a=>isRosterEmployee(performanceName(a))).length.toLocaleString()} attendance rows · ${state.master.length.toLocaleString()} outlets · ${validOrderRows().length.toLocaleString()} order lines · ${state.stockAudits.length.toLocaleString()} stock-audit SKU rows · ${state.collections.length.toLocaleString()} collection receipts · ${state.employeeDetails.length.toLocaleString()} zone mappings${state.loaded.tertiarySales?` · ${state.tertiarySales.length.toLocaleString()} tertiary sales`:''}${state.loaded.efeEmployees?` · ${state.efeEmployees.length.toLocaleString()} in-store promoters`:''}`;
  const prefix=sourceLabel?`● ${sourceLabel} · `:'● ';
  $('dataStatus').textContent=`${prefix}${state.visits.length.toLocaleString()} calls · ${perfDays.toLocaleString()} days`;
  $('dataStatus').title=fullStatus;
  if(!state.loaded.stockAudits)$('dataStatus').textContent+=' · stock audit report unavailable';
}

async function syncUploadedReportsToDbAndLocal(uploadedMap,filesList){
  const dbResults=[];
  const dbErrors=[];
  const db=typeof window!=='undefined'?window.FieldPulseDB:null;
  if(db&&typeof db.syncReport==='function'){
    const entries=Object.entries(uploadedMap||{});
    for(const [k,rows] of entries){
      try{
        const res=await db.syncReport(k,rows);
        dbResults.push(res);
        // For cumulative upsert reports, pull merged history back so prior dates stay intact
        if(res.mode==='upsert'&&typeof db.fetchTableRows==='function'){
          const mergedRows=await db.fetchTableRows(res.table);
          if(Array.isArray(mergedRows)&&mergedRows.length){
            state[k]=mergedRows;
            state.loaded[k]=true;
            if(k==='employeeDetails')rebuildZsmMapFromRoster(mergedRows);
          }
        }
      }catch(err){
        dbErrors.push(`${k}: ${err.message||err}`);
      }
    }
  }
  const localRes=await saveFilesToDataFolder(filesList);
  return {dbResults,dbErrors,localRes};
}

async function loadBundled(){
  _masterGeoCache=null;_masterGeoRef=null;_empDetailMapCache=null;coordCityCache.clear();
  const db=typeof window!=='undefined'?window.FieldPulseDB:null;
  const useDb=Boolean(db&&typeof db.loadAllReports==='function'&&!(typeof window!=='undefined'&&window.__FORCE_LOCAL_CSV__));

  if(useDb){
    try{
      if($('dataStatus'))$('dataStatus').textContent='● Loading from Supabase DB…';
      const dbRes=await db.loadAllReports();
      const coreOk=['visits','performance','master','employeeDetails'].every(k=>Array.isArray(dbRes.data?.[k])&&dbRes.data[k].length>0);
      if(coreOk){
        for(const k of Object.keys(FILES)){
          const rows=dbRes.data[k]||[];
          state[k]=rows;
          state.loaded[k]=rows.length>0;
        }
        // Prefer local roster CSVs (employee_details.csv & EFE_Employee.csv) when served locally so direct edits take effect immediately
        await Promise.all(['employeeDetails','efeEmployees'].map(async rk=>{
          try{
            const res=await fetch(FILES[rk],{cache:'no-store'});
            if(!res.ok)return;
            const parsed=parseCSV(await res.text(),rk);
            validateReport(rk,parsed);
            if(parsed.length){state[rk]=parsed;state.loaded[rk]=true;}
          }catch(_){}
        }));
        rebuildZsmMapFromRoster(state.employeeDetails);
        state.rosterRevision++;
        $('uploadPanel').classList.add('hidden');
        updateLoadedDataStatus('Supabase DB');
        renderAll();
        return;
      }
    }catch(err){
      console.warn('Supabase DB load unavailable, falling back to local data/ CSVs:',err);
    }
  }

  let coreSuccess=0;const problems=[];const fallbacks={performance:['data/UserPerformance.csv','data/user_performance.csv','data/Attendance.csv'],tertiarySales:['data/Teritary_Sales.csv'],efeEmployees:['data/EFE_Employee.csv']};const entries=Object.entries(FILES);const settled=await Promise.all(entries.map(async([k,url])=>{const candidates=fallbacks[k]||[url];let lastErr='';for(const cand of candidates){try{const r=await fetch(cand,{cache:'no-store'});if(!r.ok)throw Error(`HTTP ${r.status}`);const rows=parseCSV(await r.text(),k);validateReport(k,rows);return {k,ok:true,rows}}catch(e){lastErr=`${cand}: ${e.message}`}}return {k,ok:false,err:lastErr}}));for(const res of settled){const k=res.k;if(res.ok){state[k]=res.rows;state.loaded[k]=true;if(['visits','performance','master','employeeDetails'].includes(k))coreSuccess++}else{state[k]=[];state.loaded[k]=false;problems.push(res.err)}}state.rosterRevision++;if(coreSuccess===4){$('uploadPanel').classList.add('hidden');updateLoadedDataStatus('Local CSV');renderAll()}else{$('uploadPanel').classList.remove('hidden');$('dataStatus').textContent=`Could not load required data: ${problems.filter(x=>!x.startsWith(FILES.orders)&&!x.startsWith(FILES.collections)&&!x.startsWith(FILES.attendance)).join(' · ')}`;$('kpiGrid').innerHTML='<div class="no-data">Check the Supabase connection or select the required source reports and Employee Zone Map CSV below.</div>'}
}
async function saveFilesToDataFolder(filesList){
  if(!filesList||!filesList.length)return {ok:true,saved:[],count:0};
  if(typeof fetch!=='function')return {ok:false,error:'fetch is not available in current environment'};
  try{
    const res=await fetch('/api/save-file',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        files:filesList.map(f=>({
          filename:f.filename,
          content:f.content
        }))
      })
    });
    if(res.ok){
      const data=await res.json().catch(()=>({}));
      return {ok:true,saved:data.saved||filesList.map(f=>f.filename),count:data.count||filesList.length};
    }
    return {ok:false,error:`HTTP ${res.status}`};
  }catch(err){
    return {ok:false,error:err.message};
  }
}
async function readUpload(id,keyName){
  const f=$(id).files[0];
  if(!f)throw Error(`Select the ${keyName} CSV file.`);
  const text=await f.text();
  const rows=parseCSV(text,keyName);
  validateReport(keyName,rows);
  return {rows, text, filename: f.name};
}
$('applyUploads').addEventListener('click',async()=>{
  try{
    _masterGeoCache=null;_masterGeoRef=null;_empDetailMapCache=null;coordCityCache.clear();
    const filesToSync=[],uploadedMap={};
    const [v,p,m,e]=await Promise.all([
      readUpload('visitFile','visits'),
      readUpload('performanceFile','performance'),
      readUpload('masterFile','master'),
      readUpload('employeeDetailsFile','employeeDetails')
    ]);
    state.visits=v.rows;state.performance=p.rows;state.master=m.rows;state.employeeDetails=e.rows;
    state.loaded.visits=state.loaded.performance=state.loaded.master=state.loaded.employeeDetails=true;
    uploadedMap.visits=v.rows;uploadedMap.performance=p.rows;uploadedMap.master=m.rows;uploadedMap.employeeDetails=e.rows;
    filesToSync.push({filename:'outlet_time_spent.csv',content:v.text});
    filesToSync.push({filename:'UserPerformance.csv',content:p.text});
    filesToSync.push({filename:'outlet_master.csv',content:m.text});
    filesToSync.push({filename:'employee_details.csv',content:e.text});

    const optKeys=[
      ['attendanceFile','attendance','Attendance.csv'],
      ['orderFile','orders','OrderReport.csv'],
      ['stockAuditFile','stockAudits','StockatOutlet.csv'],
      ['collectionFile','collections','CollectionReport.csv'],
      ['tertiarySalesFile','tertiarySales','Teritary_Sales.csv'],
      ['efeEmployeeFile','efeEmployees','EFE_Employee.csv']
    ];
    await Promise.all(optKeys.map(async([id,k,defFile])=>{
      const f=$(id)?.files[0];
      if(f){
        const res=await readUpload(id,k);
        state[k]=res.rows;
        state.loaded[k]=true;
        uploadedMap[k]=res.rows;
        filesToSync.push({filename:defFile,content:res.text});
      }else if(k!=='stockAudits'&&!state.loaded[k]){
        state[k]=[];
        state.loaded[k]=false;
      }
    }));

    const {dbResults,dbErrors,localRes}=await syncUploadedReportsToDbAndLocal(uploadedMap,filesToSync);
    if(dbErrors.length)console.warn('Supabase upload errors:',dbErrors);
    state.rosterRevision++;
    $('uploadPanel').classList.add('hidden');
    const srcLabel=dbResults.length?'Supabase DB':(localRes.ok?'Data Folder':'Uploaded CSV');
    updateLoadedDataStatus(srcLabel);
    renderAll();
    const gsNote=uploadedMap.orders?await maybeAutoSyncDec26Sheet(uploadedMap.orders):'';
    showToast((dbResults.length?`✓ Synced ${dbResults.length} report(s) to Supabase DB (OrderReport & Outlet Master replaced; others upserted).`:`✓ Applied ${filesToSync.length} files.`)+gsNote);
  }catch(e){
    $('dataStatus').textContent=`Data not loaded: ${e.message}`;
    alert(`Could not load the reports: ${e.message}`);
  }
});
async function hardRefreshApp(){
  const btn=$('reloadBtn');
  if(btn){btn.disabled=true;btn.textContent='🔄 Refreshing…'}
  try{
    if(typeof window!=='undefined'&&window.sessionStorage){
      const payload={
        view:state.view||'overview',
        tertTab:state.tertTab||'managers',
        efeActivityMode:state.efeActivityMode||'summary',
        efeActivityFilter:state.efeActivityFilter||'all',
        dateFrom:$('dateFromFilter')?.value||'',
        dateTo:$('dateToFilter')?.value||'',
        zsm:$('zsmFilter')?.value||'all',
        manager:$('managerFilter')?.value||'all',
        empStatus:selectedEmpStatus(),
        search:$('searchFilter')?.value||'',
        ts:Date.now()
      };
      window.sessionStorage.setItem('bizom_refresh_restore',JSON.stringify(payload));
    }
  }catch(_){}
  try{
    if(typeof caches!=='undefined'&&caches.keys){
      const ks=await caches.keys();
      await Promise.all(ks.map(k=>caches.delete(k)));
    }
  }catch(_){}
  try{
    if(typeof document!=='undefined'&&typeof fetch==='function'){
      const assetUrls=[window.location.href];
      document.querySelectorAll('link[rel="stylesheet"][href],script[src]').forEach(el=>{
        const raw=el.getAttribute('href')||el.getAttribute('src');
        if(raw)assetUrls.push(new URL(raw,window.location.href).href);
      });
      await Promise.allSettled(assetUrls.map(u=>fetch(u,{cache:'reload'})));
    }
  }catch(_){}
  try{
    if(typeof window!=='undefined'&&window.location){
      const nextUrl=new URL(window.location.href);
      nextUrl.searchParams.set('_r',String(Date.now()));
      window.location.replace(nextUrl.toString());
      return;
    }
  }catch(_){}
  loadBundled();
}

function restoreStateAfterHardRefresh(){
  try{
    if(typeof window==='undefined'||!window.sessionStorage)return;
    const raw=window.sessionStorage.getItem('bizom_refresh_restore');
    if(!raw)return;
    window.sessionStorage.removeItem('bizom_refresh_restore');
    const saved=JSON.parse(raw);
    if($('dateFromFilter')&&saved.dateFrom)$('dateFromFilter').value=saved.dateFrom;
    if($('dateToFilter')&&saved.dateTo)$('dateToFilter').value=saved.dateTo;
    if($('zsmFilter')&&saved.zsm)$('zsmFilter').value=saved.zsm;
    if($('tertiaryZsmFilter')&&saved.zsm)$('tertiaryZsmFilter').value=saved.zsm;
    if($('managerFilter')&&saved.manager)$('managerFilter').value=saved.manager;
    if($('empStatusFilter')&&saved.empStatus)$('empStatusFilter').value=saved.empStatus;
    if($('searchFilter')&&saved.search)$('searchFilter').value=saved.search;
    if(saved.efeActivityMode){
      state.efeActivityMode=saved.efeActivityMode;
      document.querySelectorAll('#efeActivityModeToggle button').forEach(b=>b.classList.toggle('active',b.dataset.efeActMode===saved.efeActivityMode));
    }
    if(saved.efeActivityFilter){
      state.efeActivityFilter=saved.efeActivityFilter;
      document.querySelectorAll('#efeActivityStatusFilters button').forEach(b=>b.classList.toggle('active',b.dataset.efeActFilter===saved.efeActivityFilter));
    }
    if(saved.tertTab&&typeof switchTertiaryTab==='function')switchTertiaryTab(saved.tertTab);
    if(saved.view&&typeof showView==='function')showView(saved.view);
    if(typeof rerender==='function')rerender();
    try{
      const cleanUrl=new URL(window.location.href);
      if(cleanUrl.searchParams.has('_r')){
        cleanUrl.searchParams.delete('_r');
        window.history?.replaceState?.(null,'',cleanUrl.pathname+(cleanUrl.search?cleanUrl.search:'')+cleanUrl.hash);
      }
    }catch(_){}
    if(typeof showToast==='function')showToast('✓ Refreshed app code, system state, and Supabase DB.');
  }catch(_){}
}

$('reloadBtn').addEventListener('click',()=>{hardRefreshApp()});
function fillSelect(id,values,labelFn=x=>x){const el=$(id),old=el.value;const unique=[...new Set(values.filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b)));el.innerHTML='<option value="all">All '+(id==='zoneFilter'?'zones':id==='managerFilter'?'managers':id==='designationFilter'?'designations':'employees')+'</option>'+unique.map(v=>`<option value="${esc(v)}">${esc(labelFn(v))}</option>`).join('');if(unique.includes(old))el.value=old}
function selectedZones(){return [...$('zoneFilterOptions').querySelectorAll('input:checked')].map(x=>x.value)}
function selectedDesignations(){return [...$('designationFilterOptions').querySelectorAll('input:checked')].map(x=>x.value)}
function updateZoneButton(){const zones=selectedZones();$('zoneFilterButton').textContent=zones.length===0?'All zones ▾':`${zones.length>2?`${zones.length} zones`:zones.join(', ')} ▾`;$('zoneFilterButton').setAttribute('aria-expanded',String(!$('zoneFilterOptions').classList.contains('hidden')))}
function syncZoneOptions(values){const selected=new Set(selectedZones()),unique=[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b));$('zoneFilterOptions').innerHTML=unique.map(z=>`<label><input type="checkbox" value="${esc(z)}" ${selected.has(z)?'checked':''}><span>${esc(z)}</span></label>`).join('');updateZoneButton()}
function clearZoneSelection(){document.querySelectorAll('#zoneFilterOptions input').forEach(x=>x.checked=false);updateZoneButton()}
function updateDesignationButton(){const values=selectedDesignations();$('designationFilterButton').textContent=values.length===0?'All designations ▾':`${values.length>2?`${values.length} designations`:values.join(', ')} ▾`;$('designationFilterButton').setAttribute('aria-expanded',String(!$('designationFilterOptions').classList.contains('hidden')))}
function syncDesignationOptions(values){const selected=new Set(selectedDesignations()),unique=[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b));$('designationFilterOptions').innerHTML=unique.map(v=>`<label><input type="checkbox" value="${esc(v)}" ${selected.has(v)?'checked':''}><span>${esc(v)}</span></label>`).join('');updateDesignationButton()}
function clearDesignationSelection(){document.querySelectorAll('#designationFilterOptions input').forEach(x=>x.checked=false);updateDesignationButton()}
function initFilters(){const tertZsms=model.tertiary?[...model.tertiary.byZsm.values()].map(z=>z.name):[];const tertMgrs=model.tertiary?[...model.tertiary.byManager.values()].map(m=>m.canonicalName):[];fillSelect('zsmFilter',[...model.daily.map(d=>d._zsm),...tertZsms]);if($('tertiaryZsmFilter'))fillSelect('tertiaryZsmFilter',tertZsms);fillSelect('managerFilter',[...model.daily.map(d=>d._manager),...tertMgrs]);const emp=model.daily.map(d=>`${d._user}|||${d._name}`);fillSelect('employeeFilter',emp,v=>v.split('|||').slice(0,2).join(' · '))}
function filtered(){const fromDate=$('dateFromFilter').value,toDate=$('dateToFilter').value,zones=selectedZones(),designations=selectedDesignations(),zsm=$('zsmFilter')?.value||'all',manager=$('managerFilter').value,emp=$('employeeFilter').value,employeeSearch=key($('employeeSearchFilter').value),search=key($('searchFilter').value),comp=$('complianceFilter').value,empStatus=selectedEmpStatus();let daily=model.daily.filter(d=>(!fromDate||d._date>=fromDate)&&(!toDate||d._date<=toDate)&&(!zones.length||zones.includes(d._zone))&&(!designations.length||designations.includes(d._designation))&&(zsm==='all'||d._zsm===zsm)&&(manager==='all'||d._manager===manager)&&(emp==='all'||`${d._user}|||${d._name}`===emp)&&(!employeeSearch||[d._name,d._user].some(x=>key(x).includes(employeeSearch)))&&(comp==='all'||d._compliance===comp)&&(empStatus==='all'||d._empStatus===empStatus)&&(!search||[d._name,d._user,d._zone,d._zsm,d._designation,d._manager,d._attendanceCity,d._eodCity].some(x=>key(x).includes(search))||model.visits.some(v=>v._date===d._date&&key(v._user)===key(d._user)&&[v._outletName,v._outletId,v._city,v._state].some(x=>key(x).includes(search)))));const keys=new Set(daily.map(d=>[d._date,key(d._user)].join('|')));const visits=model.visits.filter(v=>keys.has([v._date,key(v._user)].join('|'))&&(!search||[v._user,v._name,v._outletName,v._outletId,v._city,v._state].some(x=>key(x).includes(search))));return {daily,visits}}
function facetRows(omit){const from=$('dateFromFilter').value,to=$('dateToFilter').value,zones=selectedZones(),designations=selectedDesignations(),zsm=$('zsmFilter')?.value||'all',manager=$('managerFilter').value,emp=$('employeeFilter').value,empSearch=key($('employeeSearchFilter').value),search=key($('searchFilter').value),comp=$('complianceFilter').value,empStatus=selectedEmpStatus();return model.daily.filter(d=>(omit==='date'||!from||d._date>=from)&&(omit==='date'||!to||d._date<=to)&&(omit==='zone'||!zones.length||zones.includes(d._zone))&&(omit==='designation'||!designations.length||designations.includes(d._designation))&&(omit==='zsm'||zsm==='all'||d._zsm===zsm)&&(omit==='manager'||manager==='all'||d._manager===manager)&&(omit==='employee'||emp==='all'||`${d._user}|||${d._name}`===emp)&&(!empSearch||[d._name,d._user].some(x=>key(x).includes(empSearch)))&&(omit==='compliance'||comp==='all'||d._compliance===comp)&&(omit==='empStatus'||empStatus==='all'||d._empStatus===empStatus)&&(!search||[d._name,d._user,d._zone,d._zsm,d._designation,d._manager,d._attendanceCity,d._eodCity].some(x=>key(x).includes(search))||model.visits.some(v=>v._date===d._date&&key(v._user)===key(d._user)&&[v._outletName,v._outletId,v._city,v._state].some(x=>key(x).includes(search)))))}
function syncSelect(id,values,label,format=x=>x){const el=$(id),previous=el.value,unique=[...new Set(values.filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b)));el.innerHTML=`<option value="all">${label}</option>`+unique.map(v=>`<option value="${esc(v)}">${esc(format(v))}</option>`).join('');if(unique.includes(previous))el.value=previous;else el.value='all'}
function syncFilterOptions(){syncZoneOptions(facetRows('zone').map(d=>d._zone));syncDesignationOptions(facetRows('designation').map(d=>d._designation));const tertZsms=model.tertiary?[...model.tertiary.byZsm.values()].map(z=>z.name):[];const tertMgrs=model.tertiary?[...model.tertiary.byManager.values()].map(m=>m.canonicalName):[];syncSelect('zsmFilter',[...facetRows('zsm').map(d=>d._zsm),...tertZsms],'All ZSMs');if($('tertiaryZsmFilter')){syncSelect('tertiaryZsmFilter',tertZsms,'All ZSMs');const gv=$('zsmFilter')?.value||'all';if(gv==='all'||[...$('tertiaryZsmFilter').options].some(o=>o.value===gv))$('tertiaryZsmFilter').value=gv;}syncSelect('managerFilter',[...facetRows('manager').map(d=>d._manager),...tertMgrs],'All managers');syncSelect('employeeFilter',facetRows('employee').map(d=>`${d._user}|||${d._name}`),'All employees',v=>v.split('|||').slice(0,2).join(' · '));syncSelect('complianceFilter',facetRows('compliance').map(d=>d._compliance),'All statuses');const dates=facetRows('date').map(d=>d._date).filter(Boolean).sort();for(const id of ['dateFromFilter','dateToFilter']){$(id).min=dates[0]||'';$(id).max=dates.at(-1)||''}const from=$('dateFromFilter'),to=$('dateToFilter');if(from.value&&to.value&&from.value>to.value){from.value='';to.value=''}}
function allOrderRecords(){const groups=new Map(),masterMap=lookupMaster(),visitCounts=new Map();for(const v of state.visits){const uk=key(val(v,'Login_ID','Bizom User Name','User_Name')),nk=key(val(v,'User_Name','SO\\/SE_Name','Employee Name')),oid=key(val(v,'Outlet_ID','OutletId')),oname=key(val(v,'Outlet_Name','Outlet Name'));for(const u of (uk&&nk&&uk!==nk?[uk,nk]:[uk||nk])){if(!u)continue;for(const o of (oid&&oname&&oid!==oname?[oid,oname]:[oid||oname])){if(!o)continue;const k=u+'|'+o;visitCounts.set(k,(visitCounts.get(k)||0)+1)}}}for(const row of validOrderRows()){const id=val(row,'Order_ID');if(!id)continue;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row)}return [...groups.entries()].map(([id,lines])=>{const r=lines[0],qty=lines.reduce((s,x)=>s+(num(val(x,'Total_Quantity'))||0),0),amount=lines.reduce((s,x)=>s+(num(val(x,'Amount'))||0),0),skus=[...new Set(lines.map(x=>val(x,'Sku_Placed')).filter(Boolean))],master=masterMap.get(val(r,'Outlet_ID'))||null,isNew=isNewlyCreatedOutlet(val(master,'Created Date','Created_Date'),dateISO(val(r,'Order_Date','Order_Created_Date')));const uKey=key(val(r,'Username','User_ID','User','Original_User')),oKey=key(val(r,'Outlet_ID')||val(r,'Outlet_Name'));return {_id:id,_date:dateISO(val(r,'Order_Date','Order_Created_Date')),_time:val(r,'Order_Time'),_user:val(r,'Username','User_ID'),_name:val(r,'User','Original_User'),_zone:zoneForEmployee(val(r,'User','Original_User'),val(r,'Reporting_To','Manager_Reporting_to'),val(r,'Zone','Mapped_zone')),_zsm:zsmForEmployee(val(r,'User','Original_User')),_designation:designationForEmployee(val(r,'User','Original_User'),val(r,'Designation')),_manager:val(r,'Reporting_To','Manager_Reporting_to'),_outletId:val(r,'Outlet_ID'),_outlet:val(r,'Outlet_Name'),_isNewOutlet:isNew,_repeatCount:visitCounts.get(uKey+'|'+oKey)||1,_callId:val(r,'Call_ID'),_lines:lines.length,_qty:qty,_skus:skus,_amount:amount,_state:val(r,'OrderState'),_fulfilled:val(r,'Fulfilled_Status'),_location:val(r,'On/OffLocation','On/Off location')}})}

function allCollectionRecords(){const masterMap=lookupMaster(),empCounts=new Map(),empMeta=new Map();for(const p of state.performance){const pn=performanceName(p);const ck=canonicalEmployeeKey(pn);if(!empMeta.has(ck)){empMeta.set(ck,{user:performanceUser(p),manager:performanceManager(p),designation:performanceDesignation(p)})}}for(const v of state.visits){const k=[key(val(v,'Login_ID','Bizom User Name','User_Name')),key(val(v,'Outlet_ID','OutletId'))].join('|');empCounts.set(k,(empCounts.get(k)||0)+1)}return state.collections.map((r,i)=>{const date=dateISO(val(r,'Date','Collection_Date','For_Date')),rawName=val(r,'User_Name','Employee Name','Employee','Assigned_User_Name'),detail=employeeDetailFor(rawName),empName=detail?val(detail,'Employee'):canonicalEmployeeName(rawName),ck=canonicalEmployeeKey(rawName),meta=empMeta.get(ck)||{},user=meta.user||val(r,'User_ID','Assigned_User_ID'),manager=meta.manager||val(detail,'Manager')||'',outletId=val(r,'Outlet_ID','OutletId'),master=masterMap.get(outletId)||null,outletName=val(r,'Outlet_Name','Outlet Name')||val(master,'Outlet Name')||'Unknown outlet',outletCat=val(r,'SKU_Category','Category','Outlet_Category')||val(master,'Category','Outlet_Category','Subcategory','Outlet Type')||'General',createdDate=master?val(master,'Created Date','Created_Date'):'',isNew=isNewlyCreatedOutlet(createdDate,date),repeatCount=empCounts.get([key(user||rawName),key(outletId)].join('|'))||1;return {_index:i,_date:date,_name:empName,_rawUser:rawName,_empKey:ck,_user:user,_userId:val(r,'User_ID','Assigned_User_ID'),_manager:manager,_zone:zoneForEmployee(empName,manager,val(r,'Zone')||val(detail,'Zone')),_zsm:zsmForEmployee(empName),_designation:designationForEmployee(empName,meta.designation||val(r,'Designation')),_outletId:outletId,_outletName:outletName,_outletCategory:outletCat,_isNewOutlet:isNew,_repeatCount:repeatCount,_amount:num(val(r,'Collection_Amount','Amount'))||0,_billNo:val(r,'Bill_No','Bill No','BillNo'),_billAmount:num(val(r,'Bill_Amount','Bill Amount'))||0,_pending:num(val(r,'Pending_Amount','Pending Amount'))||0,_discount:num(val(r,'Discount_Given','Discount'))||0,_invoiceId:val(r,'Invoice_ID','Invoice ID','InvoiceId'),_mode:val(r,'Collection_Mode','Payment_Mode','Mode')||'Cash',_distributor:val(r,'Distributor_Name','Distributor'),_beat:val(r,'Beat_Name','Beat'),_status:val(r,'Status'),_raw:r}})}
function currentCollections(daily,search){const from=$('dateFromFilter').value,to=$('dateToFilter').value,zones=selectedZones(),designations=selectedDesignations(),zsm=$('zsmFilter')?.value||'all',manager=$('managerFilter').value,emp=$('employeeFilter').value,empSearch=key($('employeeSearchFilter').value),comp=$('complianceFilter').value,empStatus=selectedEmpStatus();return (model.collections||allCollectionRecords()).filter(c=>isRosterEmployee(c._name)&&(!from||c._date>=from)&&(!to||c._date<=to)&&(!zones.length||zones.includes(c._zone))&&(!designations.length||designations.includes(c._designation))&&(zsm==='all'||c._zsm===zsm)&&(manager==='all'||key(c._manager)===key(manager))&&(emp==='all'||emp===`${c._user}|||${c._name}`||canonicalEmployeeKey(c._name)===canonicalEmployeeKey(emp.split('|||')[1]||emp))&&(!empSearch||[c._name,c._user,c._userId,c._rawUser].some(x=>key(x).includes(empSearch)))&&(empStatus==='all'||employeeEmploymentStatus(c._name)===empStatus)&&(comp==='all'||model.daily.some(d=>d._date===c._date&&canonicalEmployeeKey(d._name)===c._empKey&&d._compliance===comp))&&(!search||[c._name,c._user,c._userId,c._outletName,c._outletId,c._billNo,c._invoiceId,c._distributor,c._beat,c._zone,c._zsm,c._mode,c._outletCategory].some(x=>key(x).includes(search))))}
function renderCollections(daily,collections){const totalAmount=collections.reduce((s,c)=>s+c._amount,0),uniqueOutlets=new Set(collections.map(c=>key(c._outletId||c._outletName))).size,activeCollectors=new Set(collections.map(c=>employeeKey(c._name))).size,totalReceipts=collections.length,modes=new Map();for(const c of collections){const m=c._mode||'Cash';modes.set(m,(modes.get(m)||0)+c._amount)}const topMode=[...modes.entries()].sort((a,b)=>b[1]-a[1])[0],modeSummary=topMode?topMode[0]+' · ₹'+topMode[1].toLocaleString('en-IN',{maximumFractionDigits:0}):'None recorded';$('collectionsKpis').innerHTML=[kpi('Total Collections','₹'+totalAmount.toLocaleString('en-IN',{maximumFractionDigits:0}),totalReceipts+' payment receipts recorded','#168761','#e4f8ef'),kpi('Outlets Collected',uniqueOutlets.toLocaleString(),'Outlets with payment recoveries','#2f67e8','#eaf0ff'),kpi('Active Collectors',activeCollectors.toLocaleString(),'Field reps with collections','#7957d5','#f0eaff'),kpi('Receipts / Invoices',totalReceipts.toLocaleString(),'Bill settlement transactions','#159a91','#e3f8f6'),kpi('Top Payment Mode',topMode?topMode[0]:'Cash',modeSummary,'#c17c24','#fff2df')].join('');$('collectionCount').textContent=collections.length+' receipts · ₹'+totalAmount.toLocaleString('en-IN',{maximumFractionDigits:0});const rows=collections.sort((a,b)=>a._date.localeCompare(b._date)||a._name.localeCompare(b._name)||b._amount-a._amount).map(c=>'<tr><td><b>'+dateLabel(c._date)+'</b></td><td><div class="strong-cell">'+esc(c._name)+'</div><div class="muted cell-sub">'+esc(c._userId||'')+(c._zsm?' · <span class="zsm-tag">'+esc(c._zsm)+'</span>':'')+'</div></td><td><span class="subtle-tag">'+esc(c._zone||'—')+'</span></td><td>'+outletNameHtml(c._outletName,c._outletId,c._isNewOutlet,'',c._outletCategory,c._repeatCount)+'</td><td><span class="cat-badge">'+esc(c._outletCategory||'General')+'</span></td><td><span class="dist-pill" style="background:#eaf8ef;color:#0e6a41"><b>₹'+c._amount.toLocaleString('en-IN',{maximumFractionDigits:2})+'</b></span></td><td><b>'+esc(c._billNo||'—')+'</b>'+(c._invoiceId?'<div class="muted cell-sub" title="'+esc(c._invoiceId)+'">Inv: '+esc(c._invoiceId.length>14?c._invoiceId.slice(-10):c._invoiceId)+'</div>':'')+'</td><td>'+(c._billAmount?'₹'+c._billAmount.toLocaleString('en-IN',{maximumFractionDigits:2}):'—')+'</td><td>'+(c._pending?'₹'+c._pending.toLocaleString('en-IN',{maximumFractionDigits:2}):'—')+'</td><td><span class="status pass">'+esc(c._mode||'Cash')+'</span></td><td><div class="strong-cell">'+esc(c._distributor||'—')+'</div></td><td>'+esc(c._beat||'—')+'</td></tr>');$('collectionsTable').innerHTML=table(['Date','Employee','Zone','Outlet','Category','Collection Amount','Bill No / Invoice','Bill Amount','Pending Amount','Payment Mode','Distributor','Beat'],rows)}

function currentOrders(daily,search){const from=$('dateFromFilter').value,to=$('dateToFilter').value,zones=selectedZones(),designations=selectedDesignations(),zsm=$('zsmFilter')?.value||'all',manager=$('managerFilter').value,emp=$('employeeFilter').value,empSearch=key($('employeeSearchFilter').value),comp=$('complianceFilter').value,empStatus=selectedEmpStatus();return (model.orders||allOrderRecords()).filter(o=>isRosterEmployee(o._name)&&(!from||o._date>=from)&&(!to||o._date<=to)&&(!zones.length||zones.includes(o._zone))&&(!designations.length||designations.includes(o._designation))&&(zsm==='all'||o._zsm===zsm)&&(manager==='all'||key(o._manager)===key(manager))&&(emp==='all'||`${o._user}|||${o._name}`===emp)&&(!empSearch||[o._name,o._user].some(x=>key(x).includes(empSearch)))&&(empStatus==='all'||employeeEmploymentStatus(o._name)===empStatus)&&(comp==='all'||model.daily.some(d=>d._date===o._date&&key(d._user)===key(o._user)&&d._compliance===comp))&&(!search||[o._id,o._name,o._user,o._outlet,o._outletId,o._callId,o._zone,o._zsm,...o._skus].some(x=>key(x).includes(search))))}
function kpi(label,value,foot,accent,tint){return `<div class="kpi-card" style="--accent:${accent};--tint:${tint}"><div class="kpi-accent"></div><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div><div class="kpi-foot">${foot}</div></div>`}
function statusFrom(d){return badge(d._compliance)}
function ratingFor(d){if(d._compliance==='Absent')return {label:'Absent',score:null};if(d._compliance==='Data issue')return {label:'Data issue',score:null};return {label:d._compliance,score:d._ratingScore}}
function ratingBadge(d){const rating=ratingFor(d);if(rating.score===null)return badge(d._compliance);const cls='rating-'+rating.label.toLowerCase();return `<span class="status ${cls}">${esc(rating.label)} · ${rating.score}%</span>`}
function renderKpis(daily,visits){const compliant=daily.filter(d=>['Good','Excellent','Compliant','Compliant with grace'].includes(d._compliance)).length,nearbyUnique=daily.reduce((sum,d)=>sum+d._visitCount,0),productive=daily.filter(d=>d._productive!==null&&d._productive>=1).length,late=daily.filter(d=>d._timing==='Non-compliant').length,review=visits.filter(v=>v._grade==='Copper'||v._grade==='Unverified'||v._grade==='Outside range'||(['Gold','Silver'].includes(v._grade)&&v._callType==='Unknown')).length;const pct=daily.length?Math.round(compliant/daily.length*100):0,employees=new Set(daily.map(d=>key(d._user))).size,productiveEmployees=new Set(daily.filter(d=>d._productive!==null&&d._productive>=1).map(d=>key(d._user))).size;const newVisits=visits.filter(v=>v._isNewOutlet),newOutletsCount=new Set(newVisits.map(v=>key(v._outletId||v._outletName))).size,newOutletVisits=newVisits.length,newOutletEmps=new Set(newVisits.map(v=>key(v._user))).size;const totalOrderAmt=daily.reduce((sum,d)=>sum+(d._orderReportAmount||0),0);const totalOrdersCount=daily.reduce((sum,d)=>sum+(d._orderReportCount||0),0);const orderEmps=new Set(daily.filter(d=>(d._orderReportAmount||0)>0||(d._orderReportCount||0)>0).map(d=>key(d._user))).size;const totalCol=daily.reduce((s,d)=>s+(d._collectionAmount||0),0);const totalColReceipts=daily.reduce((s,d)=>s+(d._collectionCount||0),0);const colEmps=new Set(daily.filter(d=>(d._collectionAmount||0)>0).map(d=>key(d._user))).size;$('kpiGrid').innerHTML=[kpi('Employee count',employees.toLocaleString(),`${daily.length.toLocaleString()} matching records`,'#2f67e8','#eaf0ff'),kpi('Good / Excellent',`${pct}%`,`${compliant} of ${daily.length} daily records meet all rules`,'#168761','#e4f8ef'),kpi('Nearby unique outlets',nearbyUnique.toLocaleString(),'Gold + Silver · unique per employee-day','#159a91','#e3f8f6'),kpi('Total collections','₹'+Math.round(totalCol).toLocaleString('en-IN'),totalColReceipts+' receipts · '+colEmps+' collectors','#10b981','#ecfdf5'),kpi('Order amount',`₹${totalOrderAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}`,`${totalOrdersCount} order${totalOrdersCount===1?'':'s'} · ${orderEmps} employee${orderEmps===1?'':'s'}`,'#0284c7','#e0f2fe'),kpi('New added outlets',newOutletsCount.toLocaleString(),`${newOutletVisits} calls · ${newOutletEmps} employees (last 30d)`,'#059669','#ecfdf5'),kpi('Productive employees',productiveEmployees.toLocaleString(),`At least ${RULES.productiveTarget} productive call reported`,'#7957d5','#f0eaff'),kpi('Visits to review',review.toLocaleString(),`${late} first calls after ${clockLabel(RULES.graceEnd)}`,'#c17c24','#fff2df')].join('')}
function renderZones(daily){const zones=['East','West','South','North'],empStatus=selectedEmpStatus(),present=new Set(daily.map(d=>employeeKey(val(employeeDetailFor(d._name),'Employee')||d._name)));const data=zones.map(z=>{const a=daily.filter(d=>d._zone===z),c=a.filter(d=>['Good','Excellent','Compliant','Compliant with grace'].includes(d._compliance)).length,roster=state.employeeDetails.filter(r=>canonicalZone(val(r,'Zone'))===z&&(empStatus==='all'||employeeEmploymentStatus(val(r,'Employee'))===empStatus)),active=roster.filter(r=>present.has(employeeKey(val(r,'Employee')))).length;return {z,p:a.length?Math.round(c/a.length*100):0,c,n:a.length,roster:roster.length,active,missing:roster.filter(r=>!present.has(employeeKey(val(r,'Employee')))).map(r=>val(r,'Employee'))}});$('zoneChart').innerHTML=data.map(x=>`<div class="zone-summary-row"><div class="zone-summary-head"><b>${esc(x.z)}</b><span>${x.n?`${x.p}% · ${x.c}/${x.n} Good/Excellent employee-days`:'No report rows'} · ${x.active}/${x.roster} active roster employees in report</span></div><div class="bar-track"><div class="bar-fill" style="width:${x.p}%"></div></div></div>`).join('')+`<p class="chart-note">${data.filter(x=>x.missing.length).map(x=>`${x.z} roster employees not found in the loaded report: ${x.missing.map(esc).join(', ')}`).join(' · ')||'All active roster employees have matching records in the loaded report.'} Missing source rows remain unscored.</p>`}
function renderGrades(visits){const distinct=visits.filter(v=>v._distinctVisit);const counts={Gold:0,Silver:0,Copper:0,'Outside range':0,Unverified:0};distinct.forEach(v=>counts[v._grade]=(counts[v._grade]||0)+1);const proximity=distinct.filter(v=>['Gold','Silver'].includes(v._grade)).length,physical=distinct.filter(v=>['Gold','Silver'].includes(v._grade)&&v._callType==='Physical').length,typeUnknown=distinct.filter(v=>['Gold','Silver'].includes(v._grade)&&v._callType==='Unknown').length;$('gradeChart').innerHTML=`<div class="grade-box goldbox"><b>${counts.Gold}</b><span>GOLD · ≤${RULES.goldMax}m</span></div><div class="grade-box silverbox"><b>${counts.Silver}</b><span>SILVER · ≤${RULES.silverMax}m</span></div><div class="grade-box copperbox"><b>${counts.Copper}</b><span>COPPER · REVIEW</span></div><div class="grade-box outbox"><b>${counts['Outside range']+counts.Unverified}</b><span>UNVERIFIED / OUTSIDE</span></div>`;$('gradeNotes').textContent=`${proximity} Gold/Silver proximity matches · ${physical} confirmed physical visits count toward the ${RULES.visitTarget}-visit target${typeUnknown?` · ${typeUnknown} have unknown call type`:''}. ${counts.Copper} Copper visits are provisional; other distances remain unverified without valid call and outlet coordinates.`}
function table(headers,rows){return `<thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.join(''):`<tr><td colspan="${headers.length}" class="no-data">No records match the selected filters.</td></tr>`}</tbody>`}
function stockAuditCell(d){const testerNote=d._testerAuditSkuCount?`<div class="muted cell-sub">Tester: ${d._testerAuditSkuCount} SKUs (${d._testerAuditQty} qty)</div>`:'';if(d._stockAuditRule==='Not required')return `<span class="status data" title="Newly created outlets do not require a stock audit">Not required</span><div class="muted cell-sub">${d._stockAuditNewCount} new outlet${d._stockAuditNewCount===1?'':'s'}</div>${testerNote}`;if(!state.loaded.stockAudits||d._stockAuditRule==='Missing')return `<span class="status missing">Missing</span>${d._stockAuditMissing?`<div class="muted cell-sub">${d._stockAuditMissing} missing</div>`:'<div class="muted cell-sub">No stock audit</div>'}${testerNote}`;const totalChecked=(d._stockAuditRequired||0)>0?d._stockAuditRequired:(d._stockAuditValid+d._stockAuditInvalid);const note=[d._stockAuditInvalid?`${d._stockAuditInvalid} invalid`:'',d._stockAuditNewCount?`${d._stockAuditNewCount} new exempt`:''].filter(Boolean).join(' · ');return `<b>${d._stockAuditValid}/${totalChecked}</b><div class="muted cell-sub">${esc(note||'Valid')}</div>${testerNote}`}
function compactExceptionsHtml(exceptions){if(!exceptions||!exceptions.length)return '<div class="note-pass-pill">✓ All rules met</div>';const chips=exceptions.slice(0,2).map(ex=>{let short=ex;if(/Verified physical/i.test(ex))short='Visits < '+RULES.visitTarget;else if(/phone call/i.test(ex))short='Phone calls';else if(/No productive/i.test(ex))short='No PC';else if(/First call after/i.test(ex))short='Late 1st call';else if(/Attendance after/i.test(ex))short='Late att';else if(/Attendance absent/i.test(ex))short='Absent';else if(/Stock audit/i.test(ex))short='Stock audit';else if(/EOD missing/i.test(ex))short='EOD miss';return `<span class="chip-warn" title="${esc(ex)}">${esc(short)}</span>`});if(exceptions.length>2)chips.push(`<span class="chip-more" title="${esc(exceptions.join(' · '))}">+${exceptions.length-2}</span>`);return `<div class="compact-chips-wrap">${chips.join('')}</div>`}
function employeeRow(d){const visitNote=[d._verifiedPhysicalCount?`<span class="tag-phy" title="Verified physical visits (≤100m)">${d._verifiedPhysicalCount} physical</span>`:'',d._telephonicCount?`<span class="tag-tel" title="Telephonic / remote calls (>100m)">${d._telephonicCount} tel</span>`:''].filter(Boolean).join(' ');const ordAmt=d._orderReportAmount||0,ordCnt=d._orderReportCount||0;const resignBadge=d._empStatus==='Resigned'?` <span class="status absent" style="font-size:10px;padding:1px 6px" title="Resigned${d._resignDate?` (${esc(d._resignDate)})`:''}">Resigned</span>`:'';return `<tr class="employee-detail-row" tabindex="0" data-employee-detail data-date="${esc(d._date)}" data-user="${esc(d._user)}" aria-haspopup="dialog" aria-label="Open details for ${esc(d._name)}, ${esc(dateLabel(d._date))}"><td><b>${dateLabel(d._date)}</b></td><td><span class="subtle-tag">${esc(d._zone||'—')}</span></td><td><div class="strong-cell">${esc(d._name)}${resignBadge}</div><div class="muted cell-sub">${esc(d._user)}${d._zsm?` · <span class="zsm-tag">${esc(d._zsm)}</span>`:''}</div></td><td>${esc(timeDisplay(d._attendanceTime))}</td><td>${esc(d._firstCall?timeDisplay(d._firstCall):'—')}</td><td><b>${d._verifiedPhysicalCount}</b><span class="muted">/${RULES.visitTarget}</span><div class="cell-sub" style="margin-top:3px">${visitNote||'<span class="muted">0 visits</span>'}</div><div class="muted cell-sub">${d._totalCalls??0} calls</div></td><td>${ordAmt>0||ordCnt>0?`<span class="dist-pill" style="background:#e0f2fe;color:#0369a1" title="₹${ordAmt.toLocaleString('en-IN',{maximumFractionDigits:2})} across ${ordCnt} order(s) in OrderReport"><b>₹${ordAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}</b></span><div class="muted cell-sub">${ordCnt} order${ordCnt===1?'':'s'}</div>`:'—'}</td><td>${d._productive===null?'—':`<b>${d._productive}</b>`}</td><td>${d._collectionAmount>0?`<span class="dist-pill" style="background:#eaf8ef;color:#0e6a41" title="₹${d._collectionAmount.toLocaleString('en-IN')} across ${d._collectionCount} receipt(s)"><b>₹${d._collectionAmount.toLocaleString('en-IN',{maximumFractionDigits:0})}</b></span><div class="muted cell-sub">${d._collectionCount} receipt${d._collectionCount===1?'':'s'} · ${esc(d._collectionModes||'Cash')}</div>`:'—'}</td><td>${stockAuditCell(d)}</td><td>${ratingBadge(d)}${compactExceptionsHtml(d._exceptions)}</td><td><div class="row-actions"><button type="button" class="btn-table-action btn-view-details" data-action="details" aria-label="View details for ${esc(d._name)}">Details</button></div></td></tr>`}

function isZsmEmployee(d){if(!d)return false;const des=(d._designation||'').toUpperCase().trim();if(des==='ZSM'||des.includes('ZONAL SALES MANAGER'))return true;if(state.zsmNames&&state.zsmNames.has(d._name))return true;const name=(d._name||'').toLowerCase().trim();if(['rashid ansari','vinay rao','arun kumar','piyush bansal'].includes(name))return true;return false}
function allPerformanceRecords(daily,visits,orders){
  const nonZsmDaily=(daily||[]).filter(d=>!isZsmEmployee(d));
  const currentOrdersList=orders||(typeof currentOrders==='function'?currentOrders(daily,''):[]);
  const ordersByEmp=new Map();
  for(const o of currentOrdersList){
    const k=canonicalEmployeeKey(o._name);
    if(!ordersByEmp.has(k))ordersByEmp.set(k,{count:0,amount:0});
    const g=ordersByEmp.get(k);
    g.count++;
    g.amount+=(o._amount||0);
  }
  const empGroups=new Map();
  for(const d of nonZsmDaily){
    const k=canonicalEmployeeKey(d._name);
    if(!empGroups.has(k)){
      empGroups.set(k,{name:d._name,user:d._user,zone:d._zone,zsm:d._zsm,manager:d._manager,designation:d._designation,empStatus:d._empStatus||employeeEmploymentStatus(d._name,d._raw),resignDate:d._resignDate||'',days:[]});
    }
    empGroups.get(k).days.push(d);
  }
  const visitsByEmp=new Map();
  for(const v of(visits||[])){
    const k=canonicalEmployeeKey(v._name);
    if(!visitsByEmp.has(k))visitsByEmp.set(k,[]);
    visitsByEmp.get(k).push(v);
  }
  const list=[];
  for(const[k,emp]of empGroups.entries()){
    const days=emp.days,totalDays=days.length,activeDays=days.filter(d=>d._compliance!=='Absent').length;
    const attMins=days.map(d=>timeMinutes(d._attendanceTime)).filter(x=>x!==null);
    const avgAttMin=attMins.length?Math.round(attMins.reduce((a,b)=>a+b,0)/attMins.length):null;
    const attOnTime=avgAttMin!==null&&avgAttMin<=(RULES.attendanceGrace||635);
    const firstMins=days.map(d=>timeMinutes(d._firstCall)).filter(x=>x!==null);
    const avgFirstMin=firstMins.length?Math.round(firstMins.reduce((a,b)=>a+b,0)/firstMins.length):null;
    const firstOnTime=avgFirstMin!==null&&avgFirstMin<=(RULES.graceEnd||690);
    const lastMins=days.map(d=>timeMinutes(d._lastCall)).filter(x=>x!==null);
    const avgLastMin=lastMins.length?Math.round(lastMins.reduce((a,b)=>a+b,0)/lastMins.length):null;
    const windows=days.map(d=>{
      const f=timeMinutes(d._firstCall),l=timeMinutes(d._lastCall);
      if(f!==null&&l!==null&&l>=f)return l-f;
      return null;
    }).filter(x=>x!==null);
    const avgWindowMin=windows.length?Math.round(windows.reduce((a,b)=>a+b,0)/windows.length):null;
    const totalTC=days.reduce((s,d)=>s+(d._totalCalls||0),0);
    const totalPC=days.reduce((s,d)=>s+(d._productive||0),0);
    const avgTC=activeDays>0?(totalTC/activeDays).toFixed(1):'0.0';
    const avgPC=activeDays>0?(totalPC/activeDays).toFixed(1):'0.0';
    const prodRate=totalTC>0?Math.round((totalPC/totalTC)*100):0;
    const empVisits=visitsByEmp.get(k)||[];
    const newVisits=empVisits.filter(v=>v._isNewOutlet);
    const newOutletsCount=new Set(newVisits.map(v=>key(v._outletId||v._outletName))).size;
    const newOutletVisits=newVisits.length;
    const totalPhys=days.reduce((s,d)=>s+(d._verifiedPhysicalCount||0),0);
    const avgPhys=activeDays>0?(totalPhys/activeDays).toFixed(1):'0.0';
    const empOrd=ordersByEmp.get(k)||{count:0,amount:0};
    const dailyOrdAmt=days.reduce((s,d)=>s+(d._orderAmount||0),0);
    const dailyOrdCount=days.reduce((s,d)=>s+(d._orders||0),0);
    const hasOrderReport=Boolean(state.loaded.orders||(state.orders&&state.orders.length));
    const totalOrderAmount=hasOrderReport?empOrd.amount:(empOrd.amount>0?empOrd.amount:dailyOrdAmt);
    const totalOrderCount=hasOrderReport?empOrd.count:(empOrd.count>0?empOrd.count:dailyOrdCount);
    const stockReqOutlets=days.reduce((s,d)=>s+(d._stockAuditRequired||0),0);
    const stockValidOutlets=days.reduce((s,d)=>s+(d._stockAuditValid||0),0);
    const stockInvalidOutlets=days.reduce((s,d)=>s+(d._stockAuditInvalid||0),0);
    const stockMissingOutlets=days.reduce((s,d)=>s+(d._stockAuditMissing||0),0);
    const stockNewExemptOutlets=days.reduce((s,d)=>s+(d._stockAuditNewCount||0),0);
    const stockPassedDays=days.filter(d=>d._stockAuditRule==='Pass').length;
    const stockExemptDays=days.filter(d=>d._stockAuditRule==='Not required').length;
    const stockFailDays=days.filter(d=>d._stockAuditRule==='Fail').length;
    const testerAuditSkus=days.reduce((s,d)=>s+(d._testerAuditSkuCount||0),0);
    const testerAuditQty=days.reduce((s,d)=>s+(d._testerAuditQty||0),0);
    let stockAuditStatus='Missing';
    if(stockReqOutlets>0){
      if(stockValidOutlets===stockReqOutlets)stockAuditStatus='Pass';
      else if(stockInvalidOutlets>0)stockAuditStatus='Invalid';
      else stockAuditStatus='Missing';
    }else if(stockNewExemptOutlets>0||stockExemptDays>0){
      stockAuditStatus='Not required';
    }else if(stockPassedDays>0){
      stockAuditStatus='Pass';
    }else if(stockFailDays>0){
      stockAuditStatus='Invalid';
    }
    const totalCol=days.reduce((s,d)=>s+(d._collectionAmount||0),0);
    const colCount=days.reduce((s,d)=>s+(d._collectionCount||0),0);
    const attendanceRate=totalDays>0?Math.round((activeDays/totalDays)*100):0;
    const totalPts=days.reduce((s,d)=>s+(d._ratingScore||0),0);
    const periodScore=totalDays>0?Math.round(totalPts/totalDays):0;
    const activeAvgScore=activeDays>0?Math.round(totalPts/activeDays):0;
    const absentAttCutoff=Number(PERIOD_RULES.absentAttendanceRate??25);
    const pExcMin=Number(PERIOD_RULES.periodExcellent??70);
    const pGoodMin=Number(PERIOD_RULES.periodGood??55);
    const pModMin=Number(PERIOD_RULES.periodModerate??40);
    let ratingLabel='';
    if(activeDays===0||attendanceRate<absentAttCutoff){
      ratingLabel='Absent';
    }else if(periodScore>=pExcMin){
      ratingLabel=totalPC>=(RATING_RULES.excellentProductiveTarget||2)?'Excellent':'Good';
    }else if(periodScore>=pGoodMin){
      ratingLabel='Good';
    }else if(periodScore>=pModMin){
      ratingLabel='Moderate';
    }else{
      ratingLabel='Bad';
    }
    list.push({
      name:emp.name,user:emp.user,zone:emp.zone,zsm:emp.zsm,manager:emp.manager,designation:emp.designation,empStatus:emp.empStatus||'Active',resignDate:emp.resignDate||'',
      totalDays,activeDays,attendanceRate,
      avgAttMin,avgAtt:clockLabel(avgAttMin),attOnTime,
      avgFirstMin,avgFirst:clockLabel(avgFirstMin),firstOnTime,
      avgLastMin,avgLast:clockLabel(avgLastMin),
      avgWindowMin,avgWindow:durationLabel(avgWindowMin),
      totalTC,totalPC,avgTC,avgPC,prodRate,
      newOutletsCount,newOutletVisits,
      totalPhys,avgPhys,
      totalOrderAmount:Math.round(totalOrderAmount*100)/100,totalOrderCount,
      stockReqOutlets,stockValidOutlets,stockInvalidOutlets,stockMissingOutlets,stockNewExemptOutlets,
      stockPassedDays,stockExemptDays,stockFailDays,testerAuditSkus,testerAuditQty,stockAuditStatus,
      totalCol:Math.round(totalCol),colCount,
      periodScore,activeAvgScore,avgScore:periodScore,ratingLabel
    });
  }
  list.sort((a,b)=>b.periodScore-a.periodScore||b.totalOrderAmount-a.totalOrderAmount||b.totalPC-a.totalPC||b.totalPhys-a.totalPhys||b.activeDays-a.activeDays);
  return list;
}
function renderPerformance(daily,visits,orders){
  const currentOrdersList=orders||(typeof currentOrders==='function'?currentOrders(daily,''):[]);
  const nonZsmDaily=(daily||[]).filter(d=>!isZsmEmployee(d));
  const records=allPerformanceRecords(daily,visits,currentOrdersList);
  const totalEmployees=records.length,activeDaysCount=nonZsmDaily.filter(d=>d._compliance!=='Absent').length;
  const allAttMins=nonZsmDaily.map(d=>timeMinutes(d._attendanceTime)).filter(x=>x!==null);
  const teamAvgAtt=clockLabel(allAttMins.length?Math.round(allAttMins.reduce((a,b)=>a+b,0)/allAttMins.length):null);
  const allFirstMins=nonZsmDaily.map(d=>timeMinutes(d._firstCall)).filter(x=>x!==null);
  const teamAvgFirst=clockLabel(allFirstMins.length?Math.round(allFirstMins.reduce((a,b)=>a+b,0)/allFirstMins.length):null);
  const allLastMins=nonZsmDaily.map(d=>timeMinutes(d._lastCall)).filter(x=>x!==null);
  const teamAvgLast=clockLabel(allLastMins.length?Math.round(allLastMins.reduce((a,b)=>a+b,0)/allLastMins.length):null);
  const allWindows=nonZsmDaily.map(d=>{
    const f=timeMinutes(d._firstCall),l=timeMinutes(d._lastCall);
    if(f!==null&&l!==null&&l>=f)return l-f;
    return null;
  }).filter(x=>x!==null);
  const teamAvgWindow=durationLabel(allWindows.length?Math.round(allWindows.reduce((a,b)=>a+b,0)/allWindows.length):null);
  const teamTotalTC=nonZsmDaily.reduce((s,d)=>s+(d._totalCalls||0),0);
  const teamTotalPC=nonZsmDaily.reduce((s,d)=>s+(d._productive||0),0);
  const teamProdRate=teamTotalTC>0?Math.round((teamTotalPC/teamTotalTC)*100):0;
  const teamAvgTCDay=activeDaysCount>0?(teamTotalTC/activeDaysCount).toFixed(1):'0.0';
  const teamAvgPCDay=activeDaysCount>0?(teamTotalPC/activeDaysCount).toFixed(1):'0.0';
  const nonZsmVisits=(visits||[]).filter(v=>!isZsmEmployee(v));
  const newVisits=nonZsmVisits.filter(v=>v._isNewOutlet);
  const teamTotalNewOutlets=new Set(newVisits.map(v=>key(v._outletId||v._outletName))).size;
  const teamNewOutletCalls=newVisits.length;
  const teamTotalOrderAmount=records.reduce((s,r)=>s+(r.totalOrderAmount||0),0);
  const teamTotalOrders=records.reduce((s,r)=>s+(r.totalOrderCount||0),0);
  const teamAvgOrderVal=teamTotalOrders>0?Math.round(teamTotalOrderAmount/teamTotalOrders):0;
  const teamStockValid=records.reduce((s,r)=>s+(r.stockValidOutlets||0),0);
  const teamStockReq=records.reduce((s,r)=>s+(r.stockReqOutlets||0),0);
  const teamStockPct=teamStockReq>0?Math.round((teamStockValid/teamStockReq)*100):0;
  const teamTesterSkus=records.reduce((s,r)=>s+(r.testerAuditSkus||0),0);
  $('performanceKpis').innerHTML=[
    kpi('Field Reps (Non-ZSM)',totalEmployees.toLocaleString(),`${activeDaysCount} active days (${nonZsmDaily.length} recorded)`,'#2f67e8','#eaf0ff'),
    kpi('Avg Attendance Time',teamAvgAtt,`Target: ${clockLabel(RULES.attendanceTarget||630)}`,'#168761','#e4f8ef'),
    kpi('Avg First Call Time',teamAvgFirst,`Target: ${clockLabel(RULES.firstCallTarget)} - ${clockLabel(RULES.graceEnd)}`,'#159a91','#e3f8f6'),
    kpi('Avg Last Call Time',teamAvgLast,'Evening completion benchmark','#0284c7','#e0f2fe'),
    kpi('Avg Working Window',teamAvgWindow,'First call to last call span','#7957d5','#f0eaff'),
    kpi('Productivity Strike Rate',`${teamProdRate}%`,`${teamTotalPC} PC / ${teamTotalTC} TC · Avg ${teamAvgTCDay} TC/day · Avg ${teamAvgPCDay} PC/day`,'#10b981','#ecfdf5'),
    kpi('New Outlets Onboarded',teamTotalNewOutlets.toLocaleString(),`${teamNewOutletCalls} calls across filtered period (30d)`,'#059669','#ecfdf5'),
    kpi('Secondary Orders (B2B)',`₹${Math.round(teamTotalOrderAmount).toLocaleString('en-IN')}`,`${teamTotalOrders} orders · Avg ₹${teamAvgOrderVal.toLocaleString('en-IN')} / order`,'#2563eb','#eff6ff'),
    kpi('Stock Audit Compliance',`${teamStockPct}%`,`${teamStockValid}/${teamStockReq} valid outlets · ${teamTesterSkus} tester SKUs`,'#0d9488','#f0fdfa')
  ].join('');
  $('performanceCount').textContent=`${totalEmployees} Non-ZSM employees · ${nonZsmDaily.length} employee-days · ₹${Math.round(teamTotalOrderAmount).toLocaleString('en-IN')} booked`;
  const rows=records.map((r,idx)=>{
    const rank=idx+1;
    const rankClass=rank===1?'rank-gold':rank===2?'rank-silver':rank===3?'rank-bronze':'rank-normal';
    const rankBadge=`<span class="rank-pill ${rankClass}">#${rank}</span>`;
    const attBadge=r.avgAttMin!==null?(r.attOnTime?'<span class="status pass cell-badge">On Time</span>':'<span class="status fail cell-badge">Late</span>'):'';
    const firstBadge=r.avgFirstMin!==null?(r.firstOnTime?'<span class="status pass cell-badge">On Time</span>':'<span class="status fail cell-badge">Late</span>'):'';
    const windowBadge=r.avgWindowMin?`<span class="dist-pill window-pill"><b>${r.avgWindow}</b></span>`:'<span class="muted">—</span>';
    const prodBadge=`<div class="strong-cell">${r.totalPC} PC <span class="prod-rate-pill ${r.prodRate>=15?'rate-high':r.prodRate>=8?'rate-mid':'rate-low'}">${r.prodRate}%</span></div><div class="muted cell-sub">${r.avgTC} TC/d · ${r.avgPC} PC/d · ${r.totalTC} TC</div>`;
    const newOutletsBadge=r.newOutletsCount>0?`<span class="badge-new-count"><b>${r.newOutletsCount}</b> new</span><div class="muted cell-sub">${r.newOutletVisits} visit${r.newOutletVisits===1?'':'s'}</div>`:'<span class="muted">—</span>';
    const orderDisplay=r.totalOrderAmount>0?`<span class="dist-pill order-pill"><b>₹${Math.round(r.totalOrderAmount).toLocaleString('en-IN')}</b></span><div class="muted cell-sub">${r.totalOrderCount} order${r.totalOrderCount===1?'':'s'}</div>`:'<span class="muted">—</span>';
    const testerSub=r.testerAuditSkus?` · Tester: ${r.testerAuditSkus}`:'';
    const stockDisplay=r.stockAuditStatus==='Not required'?`<span class="status data">Not required</span><div class="muted cell-sub">${r.stockNewExemptOutlets} new outlet(s)${testerSub}</div>`:r.stockAuditStatus==='Missing'?`<span class="status missing">Missing</span><div class="muted cell-sub">${r.stockMissingOutlets?`${r.stockMissingOutlets} missing`:'No audit'}${testerSub}</div>`:`<b>${r.stockValidOutlets}/${r.stockReqOutlets||(r.stockValidOutlets+r.stockInvalidOutlets)}</b><div class="muted cell-sub">${r.stockInvalidOutlets?`${r.stockInvalidOutlets} invalid`:'Valid'}${r.stockNewExemptOutlets?` · ${r.stockNewExemptOutlets} new`:''}${testerSub}</div>`;
    const colDisplay=r.totalCol>0?`<span class="dist-pill col-pill"><b>₹${r.totalCol.toLocaleString('en-IN')}</b></span><div class="muted cell-sub">${r.colCount} receipt${r.colCount===1?'':'s'}</div>`:'<span class="muted">—</span>';
    const scoreBadge=`<span class="status rating-${r.ratingLabel.toLowerCase()}"><b>${r.ratingLabel} · ${r.periodScore}%</b></span><div class="muted cell-sub">${r.activeDays}/${r.totalDays} active · ${r.activeAvgScore}% on duty</div>`;
    const rBadge=r.empStatus==='Resigned'?` <span class="status absent" style="font-size:10px;padding:1px 6px" title="Resigned${r.resignDate?` (${esc(r.resignDate)})`:''}">Resigned</span>`:'';
    return`<tr><td>${rankBadge}</td><td><div class="strong-cell">${esc(r.name)}${rBadge}</div><div class="muted cell-sub">${esc(r.user)}${r.zsm?` · <span class="zsm-tag">${esc(r.zsm)}</span>`:''}</div></td><td><span class="subtle-tag">${esc(r.zone||'—')}</span></td><td><span class="desig-pill">${esc(r.designation||'—')}</span></td><td><b>${r.activeDays}</b><span class="muted">/${r.totalDays}</span><div class="muted cell-sub">${r.attendanceRate}% pres</div></td><td><b>${esc(r.avgAtt)}</b> ${attBadge}</td><td><b>${esc(r.avgFirst)}</b> ${firstBadge}</td><td><b>${esc(r.avgLast)}</b></td><td>${windowBadge}</td><td>${prodBadge}</td><td>${newOutletsBadge}</td><td><b>${r.totalPhys}</b><div class="muted cell-sub">${r.avgPhys}/day</div></td><td>${orderDisplay}</td><td>${stockDisplay}</td><td>${colDisplay}</td><td>${scoreBadge}</td><td><button type="button" class="btn-table-action" data-goto-employee="${esc(r.user)}|||${esc(r.name)}" title="Inspect all daily compliance records for ${esc(r.name)}">View Days →</button></td></tr>`;
  });
  const heads=['#','Employee','Zone','Role','Active Days','Avg Attendance','Avg 1st Call','Avg Last Call','Working Window','Productivity','New Outlets','Physical Visits','Secondary Order','Stock Audit','Collections','Overall Status & Score','Action'];
  $('performanceTable').innerHTML=table(heads,rows);
}
function renderDailyTables(daily){const sorted=[...daily].sort((a,b)=>a._date.localeCompare(b._date)||a._zone.localeCompare(b._zone)||a._name.localeCompare(b._name));const heads=['Date','Zone','Employee','Attendance','First Call','Visits','Amount','Productive','Collection','Stock Audit','Overall','Action'];$('overviewTable').innerHTML=table(heads,sorted.slice(0,12).map(employeeRow));$('employeesTable').innerHTML=table(heads,sorted.map(employeeRow));$('employeeCount').textContent=`${new Set(sorted.map(d=>key(d._user))).size} employees · ${sorted.length} records`}
function detailFacts(items){return `<dl class="detail-facts">${items.map(([label,value,extra])=>`<div><dt>${esc(label)}</dt><dd>${esc(value||'—')}${extra?`<small>${esc(extra)}</small>`:''}</dd></div>`).join('')}</dl>`}
function detailTable(title,headers,rows,empty){return `<section class="detail-section"><h3>${esc(title)} <span>${rows.length}</span></h3><div class="detail-table-wrap"><table><caption class="sr-only">${esc(title)}</caption><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell??'—')}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${headers.length}" class="detail-empty">${esc(empty)}</td></tr>`}</tbody></table></div></section>`}
let employeeDetailReturnFocus=null,currentDetailRecord=null,currentSendRecord=null,currentSnapshotDaily=null,currentSnapshotTertiary=null,currentSnapshotPerformance=null,_toastTimer=null;
function openEmployeeDetails(d,returnFocus=document.activeElement){if(!d)return;currentDetailRecord=d;const calls=[...(d._allVisits||[])].sort((a,b)=>(a._startMin??9999)-(b._startMin??9999)),nearby=d._nearbyOutlets||[],phoneCalls=calls.filter(v=>['Telephonic','Phone call (distance-based)'].includes(v._callType)),orders=allOrderRecords().filter(o=>o._date===d._date&&key(o._user)===key(d._user)),callGap=d._totalCalls!==null&&Number(d._totalCalls)!==calls.length,orderValue=orders.reduce((sum,o)=>sum+o._amount,0),hq=val(d._raw,'HQ','headquarter','H.Q','Working City','Working_City'),workCity=hq||d._attendanceCity||d._outletLocation||'Not reported',workCitySource=hq?'User Performance report':d._attendanceCity?'Approximate attendance locality':'';const firstCallLoc=d._firstCallCity||d._firstCallLocation||'Not reported',lastCallLoc=d._lastCallCity||d._lastCallLocation||'Not reported';const collectionRows=(d._collections||[]).map(c=>[(c._repeatCount>1?`[X${c._repeatCount}] `:'')+c._outletName+(c._isNewOutlet?' (NEW)':''),c._outletCategory||'General',c._outletId,`₹${c._amount.toLocaleString('en-IN',{maximumFractionDigits:2})}`,c._billNo||'—',c._invoiceId||'—',c._billAmount?`₹${c._billAmount.toLocaleString('en-IN',{maximumFractionDigits:2})}`:'—',c._mode||'Cash',c._distributor||'—',c._beat||'—']);const seenAuditOutletKeys=new Set([...(d._stockAuditOutlets||[]).map(x=>key(x.visit._outletId)),...(d._stockAuditNewOutlets||[]).map(x=>key(x.visit._outletId))]);const stockRows=(d._stockAuditOutlets||[]).map(({visit,audit})=>[visit._outletName,visit._outletId,!state.loaded.stockAudits?'Missing':!audit?'Missing':audit._status,audit?audit._skuCount:'—',audit?audit._skuSummary:'—',audit?audit._quantity:'—',audit?audit._time:'—']);for(const {visit,audit} of (d._stockAuditNewOutlets||[]))stockRows.push([visit._outletName+' (NEW)',visit._outletId,'Not required (New outlet)',audit?audit._skuCount:'—',audit?audit._skuSummary:'—',audit?audit._quantity:'—',audit?audit._time:'—']);for(const a of (model.stockAudits||[]).filter(a=>a._date===d._date&&stockAuditEmployeeKey(a._name)===stockAuditEmployeeKey(d._name)&&!seenAuditOutletKeys.has(key(a._outletId))))stockRows.push([a._outlet+(a._isNewOutlet?' (NEW)':''),a._outletId,a._isNewOutlet?'Not required (New outlet)':`${a._status} — no nearby visit match`,a._skuCount,a._skuSummary,a._quantity,a._time]);const testerRows=(d._testerAudits||[]).map(a=>[a._outlet+(a._isNewOutlet?' (NEW)':''),a._outletId,a._testerCount,a._testerSummary||'—',a._testerQuantity,a._time||'—']);const visitRows=nearby.map(v=>[(v._repeatCount>1?`[X${v._repeatCount}] `:'')+v._outletName+(v._isNewOutlet?' (NEW)':''),v._outletCategory||'General',v._outletId,dateLabel(v._date),timeDisplay(v._start),v._distance===null?'Unknown':`${Math.round(v._distance)} m`,v._callType==='Physical'?'Confirmed physical':v._callType==='Unknown'?'Type unknown':'Review']);const phoneRows=phoneCalls.map(v=>[(v._repeatCount>1?`[X${v._repeatCount}] `:'')+v._outletName+(v._isNewOutlet?' (NEW)':''),v._outletId,timeDisplay(v._start),v._callType,v._distance===null?'Unknown':`${Math.round(v._distance)} m`,v._duplicateFlag?'Possible duplicate':'Call record']);const orderRows=orders.map(o=>[o._id,(o._repeatCount>1?`[X${o._repeatCount}] `:'')+o._outlet+(o._isNewOutlet?' (NEW)':''),o._time||'—',`₹${o._amount.toLocaleString('en-IN',{maximumFractionDigits:2})}`,o._qty.toLocaleString('en-IN',{maximumFractionDigits:2}),o._fulfilled||o._state||'—']);const dialog=$('employeeDetailDialog');$('employeeDetailTitle').textContent=d._name;$('employeeDetailSummary').textContent=`${dateLabel(d._date)} · ${d._zone||'Zone unavailable'} · ${d._user}${d._designation?` · ${d._designation}`:''}`;$('employeeDetailContent').innerHTML=`<div class="detail-highlight-grid"><div><span>Calls reported</span><b>${d._totalCalls===null?'—':d._totalCalls}</b></div><div><span>Nearby outlets</span><b>${d._visitCount} / ${RULES.visitTarget}</b></div><div><span>Confirmed physical</span><b>${d._verifiedPhysicalCount}</b></div><div><span>Phone call records</span><b>${phoneCalls.length}</b></div><div><span>Productive calls</span><b>${d._productive===null?'—':d._productive}</b></div><div><span>Collections</span><b>${d._collectionAmount>0?`₹${d._collectionAmount.toLocaleString('en-IN',{maximumFractionDigits:0})}`:'₹0'}</b></div><div><span>Orders · value</span><b>${orders.length} · ₹${orderValue.toLocaleString('en-IN',{maximumFractionDigits:0})}</b></div>${(()=>{
  const tertMgr=model.tertiary?model.tertiary.byManager.get(canonicalEmployeeKey(d._name)):null;
  return tertMgr?`<div><span>Tertiary sales</span><b>₹${Math.round(tertMgr.amount).toLocaleString('en-IN')}</b></div><div><span>Reporting EFEs</span><b>${tertMgr.sellingEfes}/${tertMgr.activeEfes} selling</b></div>`:'';
})()}</div>${callGap?`<div class="detail-data-alert" role="status"><b>Call totals differ between reports.</b> User Performance lists ${d._totalCalls} calls, while Outlet Time Spent contains ${calls.length} outlet-call rows for this employee and date. Outlet names and GPS details can only be shown for rows present in Outlet Time Spent.</div>`:''}<div class="detail-grid"><section class="detail-section"><h3>Attendance & work location</h3>${detailFacts([['Employment status',d._empStatus==='Resigned'?`Resigned${d._resignDate?` (${d._resignDate})`:''}`:'Active'],['Attendance',d._attendance||'Not reported'],['Attendance time',timeDisplay(d._attendanceTime)],['Working city / HQ',workCity,workCitySource],['Attendance locality',d._attendanceCity||d._attendanceLocation||'Not reported'],['ZSM',d._zsm||'Not assigned'],['Manager',d._manager||'Not reported'],['Designation',d._designation||'Not reported']])}</section><section class="detail-section"><h3>Call timeline</h3>${detailFacts([['First call',timeDisplay(d._firstCall),d._firstCallSource],['First call location / city',firstCallLoc],['Last call',timeDisplay(d._lastCall)],['Last call location / city',lastCallLoc],['Total calls reported',d._totalCalls===null?'Not reported':d._totalCalls],['Outlet call records',calls.length],['Telephonic calls reported',d._telephonic===null?'Not reported':d._telephonic],['Phone calls in visit log',phoneCalls.length]])}</section><section class="detail-section"><h3>End-of-day report</h3>${detailFacts([['EOD time',timeDisplay(d._eod)],['EOD status',d._eod?'Reported':'Missing'],['Order amount (OrderReport)',(d._orderReportAmount||0)>0||(d._orderReportCount||0)>0?`₹${(d._orderReportAmount||0).toLocaleString('en-IN',{maximumFractionDigits:2})} (${d._orderReportCount} order${d._orderReportCount===1?'':'s'})`:'No orders reported'],['EOD remarks',d._eodComment||'Not reported'],['EOD location',d._eodCity||d._eodLocation||'Not reported']])}<p class="detail-note">GPS-based locality is approximate. A recorded 11:59 PM EOD may be an automatic submission.</p></section><section class="detail-section"><h3>Daily rule assessment (${(POINT_RULES.attPoints||25)+(POINT_RULES.firstCallPoints||25)+(POINT_RULES.prodPoints||25)+(POINT_RULES.stockPoints||10)+(POINT_RULES.eodPoints||10)+(POINT_RULES.bonusPoints||5)}-point scale)</h3>${detailFacts([['Overall rating',d._compliance],['Overall score',ratingFor(d).score===null?ratingFor(d).label:`${ratingFor(d).label} · ${ratingFor(d).score}% (${d._ratingScore}/${(POINT_RULES.attPoints||25)+(POINT_RULES.firstCallPoints||25)+(POINT_RULES.prodPoints||25)+(POINT_RULES.stockPoints||10)+(POINT_RULES.eodPoints||10)+(POINT_RULES.bonusPoints||5)} pts)`],['Attendance ('+(POINT_RULES.attPoints||25)+' pts)',`${d._attPoints}/${POINT_RULES.attPoints||25} pts · ${d._attPass?'Pass (marked by '+clockLabel(RULES.attendanceGrace||635)+')':'Fail'} · ${timeDisplay(d._attendanceTime)}`],['First call ('+(POINT_RULES.firstCallPoints||25)+' pts)',`${d._firstCallPoints}/${POINT_RULES.firstCallPoints||25} pts · ${d._firstCallPass?'Pass (by '+clockLabel(RULES.graceEnd||690)+')':'Fail'} · ${d._firstCall?timeDisplay(d._firstCall):'No call'}`],['Productive call ('+(POINT_RULES.prodPoints||25)+' pts)',`${d._prodPoints}/${POINT_RULES.prodPoints||25} pts · ${d._prodPass?'Pass (≥1 call)':'Fail'} · ${d._productive===null?'0':d._productive} reported`],['Stock audit ('+(POINT_RULES.stockPoints||10)+' pts)',`${d._stockPoints}/${POINT_RULES.stockPoints||10} pts · ${d._stockAuditRule==='Not required'?'Not required (New outlet)':d._stockPass?'Pass':d._stockAuditRule} · ${d._stockAuditValid}/${d._stockAuditRequired} valid${d._testerAuditSkuCount?` · ${d._testerAuditSkuCount} tester SKUs`:''}`],['EOD report ('+(POINT_RULES.eodPoints||10)+' pts)',`${d._eodPoints}/${POINT_RULES.eodPoints||10} pts · ${d._eodPass?'Pass':'Missing'} · ${timeDisplay(d._eod)}`],['Average bonus ('+(POINT_RULES.bonusPoints||5)+' pts)',`${d._avgBonus}/${POINT_RULES.bonusPoints||5} pts · Base score: ${d._baseScore}/${(POINT_RULES.attPoints||25)+(POINT_RULES.firstCallPoints||25)+(POINT_RULES.prodPoints||25)+(POINT_RULES.stockPoints||10)+(POINT_RULES.eodPoints||10)} pts`],['Confirmed physical visits',`${d._verifiedPhysicalCount}/${RULES.visitTarget} confirmed physical visits · ${d._visitRule}`]])}${d._exceptions.length?`<p class="detail-note">${esc(d._exceptions.join(' · '))}</p>`:''}</section></div>${detailTable('Visited nearby outlets',['Outlet','Category','Outlet ID','Date','Start','Distance','Call evidence'],visitRows,'No nearby outlet records for this employee-day.')}${detailTable('Outlet stock audits (Commercial SKUs)',['Outlet','Outlet ID','Audit status','Unique SKUs','SKU and quantity details','Total quantity','Audit time'],stockRows,'No stock audit rows recorded for this employee-day (existing outlets marked Missing).')}${detailTable('Separate Tester Audits',['Outlet','Outlet ID','Tester SKUs','Tester SKU & qty details','Total tester qty','Audit time'],testerRows,'No tester audit rows recorded for this employee-day.')}${detailTable('Phone-called outlets',['Outlet','Outlet ID','Time','Call type','Distance','Record check'],phoneRows,'No telephonic or distance-inferred phone calls in the visit report.')}${detailTable('Payment collections (Outlet recovery)',['Outlet','Category','Outlet ID','Collection Amount','Bill No','Invoice ID','Bill Amount','Mode','Distributor','Beat'],collectionRows,'No payment collections recorded for this employee-day.')}${detailTable('Orders',['Order ID','Outlet','Time','Order value','Quantity','Status'],orderRows,'No order rows for this employee-day.')}${(()=>{
  const tertMgr=model.tertiary?model.tertiary.byManager.get(canonicalEmployeeKey(d._name)):null;
  if(!tertMgr||!tertMgr.totalEfes)return '';
  const tertRows=tertMgr.efes.map(p=>[p._code,p._name,p._status,p._store,p._outletId,p._qty,p._amount>0?`₹${p._amount.toLocaleString('en-IN')}`:'₹0',p._txns,p._lastSale]);
  return detailTable(`In-Store Promoters & Tertiary Sales (B2C Counter Performance) — ${tertMgr.sellingEfes}/${tertMgr.activeEfes} Selling (${tertMgr.totalEfes} Assigned)`,['EFE Code','Promoter Name','Status','Store Counter','Outlet ID','Units Sold','Tertiary Sales (MRP)','Transactions','Last Sale Date'],tertRows,'No reporting EFEs assigned to this field officer.');
})()}`;employeeDetailReturnFocus=returnFocus;if(!dialog.open)dialog.showModal();$('employeeDetailClose').focus()}
function wireEmployeeDetails(){for(const id of ['overviewTable','employeesTable']){$(id).addEventListener('click',e=>{const sendBtn=e.target.closest('[data-action="send"]'),detailsBtn=e.target.closest('[data-action="details"]'),row=e.target.closest('tr[data-employee-detail]');if(!row)return;const d=model.daily.find(x=>x._date===row.dataset.date&&key(x._user)===key(row.dataset.user));if(!d)return;if(sendBtn){e.stopPropagation();openSendPngDialog(d);return}if(detailsBtn){e.stopPropagation();openEmployeeDetails(d,detailsBtn);return}openEmployeeDetails(d,row)});$(id).addEventListener('keydown',e=>{if(e.target.tagName!=='TR'||!e.target.matches('[data-employee-detail]')||!['Enter',' '].includes(e.key))return;e.preventDefault();openEmployeeDetails(model.daily.find(d=>d._date===e.target.dataset.date&&key(d._user)===key(e.target.dataset.user)),e.target)})}const dialog=$('employeeDetailDialog');$('employeeDetailClose').addEventListener('click',()=>dialog.close());dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});dialog.addEventListener('close',()=>{if(employeeDetailReturnFocus?.isConnected)employeeDetailReturnFocus.focus();employeeDetailReturnFocus=null});$('detailTravelRouteBtn')?.addEventListener('click',()=>{if(currentDetailRecord&&typeof openEmployeeTravelRoute==='function')openEmployeeTravelRoute(currentDetailRecord)});$('detailSharePngBtn').addEventListener('click',()=>{if(currentDetailRecord)openSendPngDialog(currentDetailRecord)});$('sendRegisterSnapshotBtn')?.addEventListener('click',()=>openRegisterSnapshotDialog());$('sendPerformanceSnapshotBtn')?.addEventListener('click',()=>openPerformanceSnapshotDialog());$('sendTertiarySnapshotBtn')?.addEventListener('click',()=>openTertiarySnapshotDialog());$('topbarSendSnapshotBtn')?.addEventListener('click',()=>{if(state.view==='tertiary')openTertiarySnapshotDialog();else if(state.view==='performance')openPerformanceSnapshotDialog();else openRegisterSnapshotDialog()});wireSendPngDialog();function switchTertiaryTab(tab='managers'){state.tertTab=tab||'managers';document.querySelectorAll('.subtab-btn').forEach(b=>b.classList.toggle('active',b.dataset.tertTab===state.tertTab));document.querySelectorAll('.tert-pane').forEach(p=>p.classList.toggle('hidden',p.id!==`tert-pane-${state.tertTab}`));}
document.querySelectorAll('.subtab-btn').forEach(btn=>{btn.addEventListener('click',()=>{const tab=btn.dataset.tertTab;switchTertiaryTab(tab||'managers');if(typeof showToast==='function')showToast(`Switched to ${btn.textContent.trim()}`);})});
document.querySelectorAll('#promoterStatusFilters button').forEach(btn=>{btn.addEventListener('click',()=>{document.querySelectorAll('#promoterStatusFilters button').forEach(b=>b.classList.toggle('active',b===btn));state.promoterStatusFilter=btn.dataset.promoterFilter;rerender();})});
document.querySelectorAll('#promoterAttStatusFilters button').forEach(btn=>{btn.addEventListener('click',()=>{document.querySelectorAll('#promoterAttStatusFilters button').forEach(b=>b.classList.toggle('active',b===btn));state.promoterAttStatusFilter=btn.dataset.promoterAttFilter;rerender();})});
document.querySelectorAll('#efeActivityModeToggle button').forEach(btn=>{btn.addEventListener('click',()=>{document.querySelectorAll('#efeActivityModeToggle button').forEach(b=>b.classList.toggle('active',b===btn));state.efeActivityMode=btn.dataset.efeActMode||'summary';rerender();})});
document.querySelectorAll('#efeActivityStatusFilters button').forEach(btn=>{btn.addEventListener('click',()=>{document.querySelectorAll('#efeActivityStatusFilters button').forEach(b=>b.classList.toggle('active',b===btn));state.efeActivityFilter=btn.dataset.efeActFilter||'all';rerender();})});
$('exportTertiaryBtn')?.addEventListener('click',()=>{downloadTertiarySalesXlsx()});
$('exportEfeComplianceBtn')?.addEventListener('click',()=>downloadEfeComplianceXlsx());
$('tert-pane-activity')?.addEventListener('click',e=>{if(e.target.closest('[data-export-efe-compliance]'))downloadEfeComplianceXlsx()});
$('tertiaryManagersTable')?.addEventListener('click',e=>{const b=e.target.closest('[data-filter-promoter-mgr]');if(!b)return;const mgr=b.dataset.filterPromoterMgr;const mf=$('managerFilter');if(mf){if(![...mf.options].some(o=>o.value===mgr)){const opt=document.createElement('option');opt.value=mgr;opt.textContent=mgr;mf.appendChild(opt)}mf.value=mgr}state.promoterStatusFilter='all';document.querySelectorAll('#promoterStatusFilters button').forEach(btn=>btn.classList.toggle('active',btn.dataset.promoterFilter==='all'));switchTertiaryTab('promoters');rerender();$('tert-pane-promoters')?.scrollIntoView({behavior:'smooth',block:'start'});if(typeof showToast==='function')showToast(`Showing EFEs under ${mgr}`);});
$('tertiaryPromoterCount')?.addEventListener('click',e=>{const clearBtn=e.target.closest('[data-clear-promoter-mgr]');if(!clearBtn)return;if($('managerFilter'))$('managerFilter').value='all';rerender();});
$('performanceTable')?.addEventListener('click',e=>{const b=e.target.closest('[data-goto-employee]');if(!b)return;if($('employeeFilter'))$('employeeFilter').value=b.dataset.gotoEmployee;rerender();showView('employees')})}

function getFilteredEfeActivity(search=''){
  const t=model.tertiary||{activityLogs:[]};
  const from=$('dateFromFilter')?.value||'',to=$('dateToFilter')?.value||'';
  const zones=typeof selectedZones==='function'?selectedZones():[];
  const zsm=$('tertiaryZsmFilter')?.value||$('zsmFilter')?.value||'all',manager=$('managerFilter')?.value||'all',empStatus=selectedEmpStatus(),mgrKey=manager!=='all'?canonicalEmployeeKey(manager):'',zsmKey=zsm!=='all'?canonicalEmployeeKey(zsm):'';
  const searchStr=(search||$('searchFilter')?.value||'').toLowerCase().trim();
  const base=(t.activityLogs||[]).filter(a=>{
    if(from&&a._date<from)return false;
    if(to&&a._date>to)return false;
    if(zones.length&&(!a._zone||!zones.includes(a._zone)))return false;
    if(zsmKey&&canonicalEmployeeKey(a._zsmCanonical||a._zsm)!==zsmKey)return false;
    if(mgrKey&&canonicalEmployeeKey(a._supervisorCanonical)!==mgrKey&&canonicalEmployeeKey(a._asmCanonical)!==mgrKey&&canonicalEmployeeKey(a._supervisor)!==mgrKey&&canonicalEmployeeKey(a._asm)!==mgrKey)return false;
    if(empStatus!=='all'){
      const active=a._status.toLowerCase()==='active';
      if(empStatus==='Active'&&!active)return false;
      if(empStatus==='Resigned'&&active)return false;
    }
    if(searchStr&&![a._code,a._name,a._store,a._city,a._supervisorCanonical,a._asmCanonical,a._date].some(x=>key(x).includes(searchStr)))return false;
    return true;
  });
  const actFilter=state.efeActivityFilter||'all';
  const logs=base.filter(a=>{
    if(actFilter==='att-yes')return a._attendance;
    if(actFilter==='att-no')return !a._attendance;
    if(actFilter==='stock-yes')return a._stockAudit;
    if(actFilter==='sale-yes')return a._sale;
    if(actFilter==='eod-yes')return a._eod;
    if(actFilter==='eod-no')return !a._eod;
    if(actFilter==='full-4')return a._doneCount===4;
    return true;
  });
  const byPromoter=new Map();
  for(const a of logs){
    const pk=a._pk||canonicalEmployeeKey(a._name);
    if(!byPromoter.has(pk)){
      byPromoter.set(pk,{_code:a._code,_name:a._name,_pk:pk,_status:a._status,_store:a._store,_outletId:a._outletId,_city:a._city,_zone:a._zone,_supervisor:a._supervisorCanonical,_asm:a._asmCanonical,_days:0,_attYes:0,_attNo:0,_stockYes:0,_stockNo:0,_stockSkus:0,_saleYes:0,_saleNo:0,_saleAmount:0,_saleTxns:0,_eodYes:0,_eodNo:0,_doneTotal:0,_possibleTotal:0,_latestDate:a._date,_latestAtt:a._attendance,_latestStock:a._stockAudit,_latestSale:a._sale,_latestEod:a._eod});
    }
    const p=byPromoter.get(pk);
    p._days++;p._possibleTotal+=4;p._doneTotal+=a._doneCount;
    if(a._attendance)p._attYes++;else p._attNo++;
    if(a._stockAudit){p._stockYes++;p._stockSkus+=a._stockSkus}else p._stockNo++;
    if(a._sale){p._saleYes++;p._saleAmount+=a._saleAmount;p._saleTxns+=a._saleTxns}else p._saleNo++;
    if(a._eod)p._eodYes++;else p._eodNo++;
    if(a._date>p._latestDate){p._latestDate=a._date;p._latestAtt=a._attendance;p._latestStock=a._stockAudit;p._latestSale=a._sale;p._latestEod=a._eod}
  }
  const summary=[...byPromoter.values()].map(p=>{
    p._saleAmount=Math.round(p._saleAmount*100)/100;
    p._rate=p._possibleTotal>0?Math.round((p._doneTotal/p._possibleTotal)*100):0;
    return p;
  }).sort((a,b)=>b._doneTotal-a._doneTotal||b._attYes-a._attYes||b._saleAmount-a._saleAmount||a._name.localeCompare(b._name));
  const stats={
    daysCount:logs.length,
    efeCount:summary.length,
    attYes:logs.filter(x=>x._attendance).length,
    attNo:logs.filter(x=>!x._attendance).length,
    stockYes:logs.filter(x=>x._stockAudit).length,
    stockNo:logs.filter(x=>!x._stockAudit).length,
    stockSkus:logs.reduce((s,x)=>s+x._stockSkus,0),
    saleYes:logs.filter(x=>x._sale).length,
    saleNo:logs.filter(x=>!x._sale).length,
    saleAmt:Math.round(logs.reduce((s,x)=>s+x._saleAmount,0)),
    eodYes:logs.filter(x=>x._eod).length,
    eodNo:logs.filter(x=>!x._eod).length,
    full4Days:logs.filter(x=>x._doneCount===4).length,
    doneTotal:logs.reduce((s,x)=>s+x._doneCount,0),
    possibleTotal:logs.length*4
  };
  return {logs,summary,stats};
}

function renderTertiary(daily, search){
  if(!model.tertiary)return;
  const t=model.tertiary;
  const from=$('dateFromFilter')?.value||'';
  const to=$('dateToFilter')?.value||'';
  const zones=typeof selectedZones==='function'?selectedZones():[];
  const zsm=$('tertiaryZsmFilter')?.value||$('zsmFilter')?.value||'all';
  const zsmKey=zsm!=='all'?canonicalEmployeeKey(zsm):'';
  const manager=$('managerFilter')?.value||'all';
  const mgrKey=manager!=='all'?canonicalEmployeeKey(manager):'';
  const empStatus=selectedEmpStatus();
  const searchStr=(search||'').toLowerCase().trim();

  const promoterList=t.promoters.filter(p=>{
    if(zones.length&&(!p._zone||!zones.includes(p._zone)))return false;
    if(zsmKey&&canonicalEmployeeKey(p._zsmCanonical||p._zsm)!==zsmKey)return false;
    if(mgrKey&&canonicalEmployeeKey(p._supervisorCanonical)!==mgrKey&&canonicalEmployeeKey(p._asmCanonical)!==mgrKey&&canonicalEmployeeKey(p._supervisor)!==mgrKey&&canonicalEmployeeKey(p._asm)!==mgrKey)return false;
    if(empStatus!=='all'){
      const pActive=p._status.toLowerCase()==='active';
      if(empStatus==='Active'&&!pActive)return false;
      if(empStatus==='Resigned'&&pActive)return false;
    }
    if(searchStr&&![p._name,p._code,p._store,p._outletId,p._city,p._supervisorCanonical,p._asmCanonical,p._zsmCanonical].some(x=>key(x).includes(searchStr)))return false;
    return true;
  }).sort((a,b)=>b._amount-a._amount||b._qty-a._qty||a._name.localeCompare(b._name));

  const scopePromoters=t.promoters.filter(p=>{
    if(zones.length&&(!p._zone||!zones.includes(p._zone)))return false;
    if(zsmKey&&canonicalEmployeeKey(p._zsmCanonical||p._zsm)!==zsmKey)return false;
    if(mgrKey&&canonicalEmployeeKey(p._supervisorCanonical)!==mgrKey&&canonicalEmployeeKey(p._asmCanonical)!==mgrKey&&canonicalEmployeeKey(p._supervisor)!==mgrKey&&canonicalEmployeeKey(p._asm)!==mgrKey)return false;
    if(empStatus!=='all'){
      const pActive=p._status.toLowerCase()==='active';
      if(empStatus==='Active'&&!pActive)return false;
      if(empStatus==='Resigned'&&pActive)return false;
    }
    return true;
  });
  const hasPromoterScope=Boolean(zones.length||zsmKey||mgrKey||empStatus!=='all');
  const allowedPromoterKeys=new Set(scopePromoters.map(p=>canonicalEmployeeKey(p._name)));

  const filteredSales=t.sales.filter(s=>{
    if(from&&s._date<from)return false;
    if(to&&s._date>to)return false;
    if(hasPromoterScope&&!allowedPromoterKeys.has(s._promoterKey))return false;
    if(searchStr&&![s._promoter,s._outletName,s._outletId,s._brand,s._sku,s._category].some(x=>key(x).includes(searchStr)))return false;
    return true;
  });

  const attFilter=state.promoterAttStatusFilter||'all';
  const attLogs=(t.attendanceLogs||[]).filter(a=>{
    if(from&&a._date<from)return false;
    if(to&&a._date>to)return false;
    if(zones.length&&a._zone&&!zones.includes(a._zone))return false;
    if(zsmKey&&canonicalEmployeeKey(a._zsmCanonical||zsmForEmployee(a._supervisor)||zsmForEmployee(a._name))!==zsmKey)return false;
    if(mgrKey&&canonicalEmployeeKey(a._supervisor)!==mgrKey&&canonicalEmployeeKey(canonicalEmployeeName(a._supervisor))!==mgrKey)return false;
    if(searchStr&&![a._code,a._name,a._beat,a._supervisor,a._type,a._status,a._designation].some(x=>key(x).includes(searchStr)))return false;
    if(attFilter==='marked')return a._isMarked;
    if(attFilter==='present')return a._type.toLowerCase()==='present';
    if(attFilter==='halfday')return a._type.toLowerCase()==='halfday';
    if(attFilter==='early')return a._type.toLowerCase().includes('early');
    if(attFilter==='absent')return !a._isMarked||a._type.toLowerCase()==='absent';
    return true;
  }).sort((a,b)=>b._date.localeCompare(a._date)||a._name.localeCompare(b._name));

  const curAmt=Math.round(filteredSales.reduce((sum,s)=>sum+s._amount,0)*100)/100;
  const curQty=filteredSales.reduce((sum,s)=>sum+s._qty,0);
  const curOutlets=new Set(filteredSales.map(s=>s._outletId).filter(Boolean)).size;
  const sellingPromotersInScope=new Set(filteredSales.map(s=>s._promoterKey)).size;
  const avgBasket=filteredSales.length>0?Math.round(curAmt/filteredSales.length):0;
  const kpiEfes=hasPromoterScope?scopePromoters:t.promoters;
  const kpiTotalEfes=kpiEfes.length;
  const kpiActiveEfes=kpiEfes.filter(p=>p._status.toLowerCase()==='active').length;
  const kpiPunches=hasPromoterScope?attLogs.filter(x=>x._isMarked&&x._type.toLowerCase()!=='absent').length:(t.totalMarkedPunches||0);
  const kpiAttEfes=hasPromoterScope?kpiEfes.filter(p=>p._attMarkedDays>0).length:(t.promotersWithAttendance||0);
  const kpiAttRate=hasPromoterScope?(kpiEfes.filter(p=>p._attTotalDays>0).length?Math.round(kpiEfes.filter(p=>p._attTotalDays>0).reduce((s,p)=>s+p._attRate,0)/kpiEfes.filter(p=>p._attTotalDays>0).length):0):(t.overallAttendanceRate||0);

  const kpiEl=$('tertiaryKpis');
  if(kpiEl){
    kpiEl.innerHTML=[
      kpi('Tertiary Sales (MRP)',`₹${Math.round(curAmt).toLocaleString('en-IN')}`,`${filteredSales.length.toLocaleString()} consumer transactions logged`,'#2f67e8','#eaf0ff'),
      kpi('Units Sold',curQty.toLocaleString('en-IN'),`Avg ₹${curQty>0?Math.round(curAmt/curQty):0} / unit`,'#168761','#e4f8ef'),
      kpi('In-Store Promoters',`${kpiActiveEfes} Active`,`${kpiTotalEfes} total on roster (${kpiTotalEfes>0?Math.round(kpiActiveEfes/kpiTotalEfes*100):0}% on duty)`,'#7957d5','#f0eaff'),
      kpi('Promoter Attendance',`${kpiPunches.toLocaleString()} Punches`,`${kpiAttEfes} of ${kpiTotalEfes} EFEs marked (${kpiAttRate}% duty)`,'#10b981','#ecfdf5'),
      kpi('Active Selling EFEs',`${sellingPromotersInScope}`,`${kpiActiveEfes>0?Math.round(sellingPromotersInScope/kpiActiveEfes*100):0}% strike rate among active`,'#059669','#ecfdf5'),
      kpi('Retail Counters',curOutlets.toLocaleString(),'In-store beauty counters with sales' ,'#0284c7','#e0f2fe'),
      kpi('Avg Ticket Size',`₹${avgBasket.toLocaleString('en-IN')}`,'Per transaction value at MRP','#c17c24','#fff2df')
    ].join('');
  }

  const mgrList=[...t.byManager.values()].map(m=>{
    const efesInScope=m.efes.filter(p=>{
      if(zones.length&&(!p._zone||!zones.includes(p._zone)))return false;
      if(zsmKey&&canonicalEmployeeKey(p._zsmCanonical||p._zsm)!==zsmKey)return false;
      if(empStatus!=='all'){
        const pActive=p._status.toLowerCase()==='active';
        if(empStatus==='Active'&&!pActive)return false;
        if(empStatus==='Resigned'&&pActive)return false;
      }
      return true;
    });
    if(!efesInScope.length)return null;
    if(manager!=='all'&&m.name!==manager&&m.canonicalName!==manager)return null;
    if(searchStr&&![m.name,m.canonicalName,...efesInScope.map(p=>p._zsmCanonical)].some(x=>key(x).includes(searchStr)))return null;
    const activeEfes=efesInScope.filter(p=>p._status.toLowerCase()==='active').length;
    const sellingEfes=efesInScope.filter(p=>p._amount>0).length;
    const amount=efesInScope.reduce((s,p)=>s+(p._amount||0),0);
    const qty=efesInScope.reduce((s,p)=>s+(p._qty||0),0);
    const txns=efesInScope.reduce((s,p)=>s+(p._txns||0),0);
    const outlets=new Set(efesInScope.map(p=>p._outletId).filter(x=>x&&x!=='—'&&x!=='0'));
    const zsms=[...new Set(efesInScope.map(p=>p._zsmCanonical).filter(x=>x&&x!=='Unassigned'))];
    const zns=[...new Set(efesInScope.map(p=>p._zone).filter(Boolean))];
    return {name:m.name,canonicalName:m.canonicalName,totalEfes:efesInScope.length,activeEfes,sellingEfes,amount,qty,txns,outlets,zsms,zones:zns};
  }).filter(Boolean).sort((a,b)=>b.amount-a.amount||b.sellingEfes-a.sellingEfes||b.activeEfes-a.activeEfes);

  const mgrRows=mgrList.map((m,idx)=>{
    const rank=idx+1;
    const rankClass=rank===1?'rank-gold':rank===2?'rank-silver':rank===3?'rank-bronze':'rank-normal';
    const rankBadge=`<span class="rank-pill ${rankClass}">#${rank}</span>`;
    const z=(zsm!=='all'?zsm:'')||m.zsms[0]||zsmForEmployee(m.name)||'—';
    const zn=m.zones[0]||zoneForEmployee(m.name,'','')||'—';
    const des=designationForEmployee(m.name,'')||'Field Manager';
    const strike=m.activeEfes>0?Math.round((m.sellingEfes/m.activeEfes)*100):0;
    const strikePill=`<span class="prod-rate-pill ${strike>=50?'rate-high':strike>=20?'rate-mid':'rate-low'}">${strike}%</span>`;
    const amtDisplay=m.amount>0?`<span class="dist-pill tert-pill"><b>₹${Math.round(m.amount).toLocaleString('en-IN')}</b></span>`:'<span class="muted">—</span>';
    return `<tr><td>${rankBadge}</td><td><div class="strong-cell">${esc(m.canonicalName)}</div><div class="muted cell-sub">${esc(des)}${z!=='—'?` · <span class="zsm-tag">${esc(z)}</span>`:''}</div></td><td><span class="subtle-tag">${esc(zn)}</span></td><td><b>${m.activeEfes}</b><span class="muted">/${m.totalEfes}</span></td><td><b>${m.sellingEfes}</b></td><td>${strikePill}</td><td>${m.outlets.size}</td><td><b>${m.qty.toLocaleString('en-IN')}</b><div class="muted cell-sub">${m.txns} txns</div></td><td>${amtDisplay}</td><td><button type="button" class="btn-table-action" data-filter-promoter-mgr="${esc(m.canonicalName)}" title="Filter promoter roster for ${esc(m.canonicalName)}">View EFEs →</button></td></tr>`;
  });
  if($('tertiaryManagersTable')){
    $('tertiaryManagersTable').innerHTML=table(['#','Manager / Supervisor','Zone','Assigned EFEs','Selling EFEs','Strike Rate','Counters','Units Sold','Tertiary Sales (MRP)','Action'],mgrRows);
  }
  if($('tertiaryManagerCount')){
    $('tertiaryManagerCount').textContent=`${mgrList.length} field supervisors & managers · ₹${Math.round(curAmt).toLocaleString('en-IN')} total`;
  }

  const activeFilter=state.promoterStatusFilter||'all';
  let filteredPromoters=promoterList;
  if(activeFilter==='active')filteredPromoters=promoterList.filter(p=>p._status.toLowerCase()==='active');
  else if(activeFilter==='selling')filteredPromoters=promoterList.filter(p=>p._amount>0);
  else if(activeFilter==='attended')filteredPromoters=promoterList.filter(p=>p._attMarkedDays>0);
  else if(activeFilter==='inactive')filteredPromoters=promoterList.filter(p=>p._status.toLowerCase()!=='active');

  const pRows=filteredPromoters.map(p=>{
    const stBadge=p._status.toLowerCase()==='active'?'<span class="status pass">Active</span>':'<span class="status absent">Inactive</span>';
    const secAmtCell=p._secOrderAmount>0?`<span class="dist-pill order-pill"><b>₹${Math.round(p._secOrderAmount).toLocaleString('en-IN')}</b></span>`:'<span class="muted">—</span>';
    const amtCell=p._amount>0?`<span class="dist-pill tert-pill"><b>₹${Math.round(p._amount).toLocaleString('en-IN')}</b></span>`:'<span class="muted">—</span>';
    const attRateClass=p._attRate>=75?'rate-high':p._attRate>=45?'rate-mid':'rate-low';
    const attCell=p._attTotalDays>0?`<b>${p._attMarkedDays}/${p._attTotalDays}</b><div class="cell-sub"><span class="prod-rate-pill ${attRateClass}">${p._attRate}% duty</span></div>`:'<span class="muted cell-sub">No logs</span>';
    const punchCell=p._avgPunchMin!==null?`<b>${esc(p._avgPunch)}</b>`:'<span class="muted">—</span>';
    return `<tr><td><code>${esc(p._code)}</code></td><td><div class="strong-cell">${esc(p._name)}</div></td><td>${stBadge}</td><td><div class="strong-cell">${esc(p._store)}</div><div class="muted cell-sub">Outlet ${esc(p._outletId)} · ${esc(p._city)}</div></td><td><div class="strong-cell">${esc(p._supervisorCanonical)}</div><div class="muted cell-sub">ASM: ${esc(p._asmCanonical)}${p._zsmCanonical&&p._zsmCanonical!=='Unassigned'?` · <span class="zsm-tag">${esc(p._zsmCanonical)}</span>`:''}</div></td><td>${attCell}</td><td>${punchCell}</td><td><b>${p._qty}</b></td><td>${secAmtCell}</td><td>${amtCell}</td><td>${p._txns}</td><td>${esc(p._lastSale)}</td></tr>`;
  });
  if($('tertiaryPromotersTable')){
    $('tertiaryPromotersTable').innerHTML=table(['EFE Code','Promoter Name','Duty Status','Store & Outlet','Supervisor / ASM / ZSM','Attendance (Days / Rate)','Avg Punch In','Units Sold','Secondary Orders (Store)','Tertiary Sales (MRP)','Transactions','Last Sale Date'],pRows);
  }
  if($('tertiaryPromoterCount')){
    const mgrClear=manager!=='all'?` · Manager: ${esc(manager)} <button type="button" class="pill-filter" data-clear-promoter-mgr="1" style="margin-left:6px">Show all ✕</button>`:'';
    $('tertiaryPromoterCount').innerHTML=`${filteredPromoters.length} in-store promoters (${promoterList.filter(x=>x._status.toLowerCase()==='active').length} active, ${promoterList.filter(x=>x._attMarkedDays>0).length} attended)${mgrClear}`;
  }

  const attRows=attLogs.slice(0,100).map(a=>{
    const stBadge=a._isMarked?'<span class="status pass">Marked</span>':'<span class="status absent">Not Marked</span>';
    const typeBadge=`<span class="subtle-tag">${esc(a._type)}</span>`;
    const punchStr=a._time?timeDisplay(a._time):'—';
    const eodStr=a._eod?timeDisplay(a._eod):'—';
    const locShort=a._loc?(a._loc.length>22?a._loc.slice(0,22)+'…':a._loc):'—';
    return `<tr><td><b>${dateLabel(a._date)}</b></td><td><code>${esc(a._code)}</code></td><td><div class="strong-cell">${esc(a._name)}</div></td><td><span class="desig-pill">${esc(a._designation||'Fixed BP')}</span></td><td><div class="strong-cell">${esc(a._beat||'—')}</div></td><td>${esc(a._supervisor||'—')}</td><td>${stBadge}</td><td>${typeBadge}</td><td><b>${punchStr}</b></td><td>${eodStr}</td><td><span class="muted cell-sub" title="${esc(a._loc||'')}">${esc(locShort)}</span></td></tr>`;
  });
  if($('tertiaryAttendanceTable')){
    $('tertiaryAttendanceTable').innerHTML=table(['Date','EFE Code','Promoter Name','Designation','Store & Beat','Supervisor','Status','Attendance Type','Punch In Time','EOD Time','Location (GPS)'],attRows);
  }
  if($('tertiaryAttendanceCount')){
    $('tertiaryAttendanceCount').textContent=`${attLogs.length} attendance logs (${attLogs.filter(x=>x._isMarked).length} marked on duty, showing ${Math.min(100,attLogs.length)})`;
  }

  const baseOutletList=(hasPromoterScope||from||to)
    ?[...filteredSales.reduce((acc,s)=>{
      if(!s._outletId)return acc;
      if(!acc.has(s._outletId)){
        const orig=(t.outlets||[]).find(o=>String(o._id)===String(s._outletId));
        acc.set(s._outletId,{_id:s._outletId,_name:s._outletName,_category:s._category||'EFE OUTLET',_city:orig?orig._city:'—',_amount:0,_qty:0,_txns:0,_promotersSet:new Set()});
      }
      const og=acc.get(s._outletId);
      og._amount+=s._amount;og._qty+=s._qty;og._txns++;
      if(s._promoter)og._promotersSet.add(s._promoter);
      return acc;
    },new Map()).values()].map(o=>({...o,_amount:Math.round(o._amount*100)/100,_promotersCount:o._promotersSet.size,_promoters:[...o._promotersSet].join(', ')})).sort((a,b)=>b._amount-a._amount)
    :(t.outlets||[]);
  const filteredOutlets=baseOutletList.filter(o=>{
    if(searchStr&&![o._name,o._id,o._city,o._category,o._promoters].some(x=>key(x).includes(searchStr)))return false;
    return true;
  });
  const outletRows=filteredOutlets.map((o,idx)=>{
    const rank=idx+1;
    const rankClass=rank===1?'rank-gold':rank===2?'rank-silver':rank===3?'rank-bronze':'rank-normal';
    const rankBadge=`<span class="rank-pill ${rankClass}">#${rank}</span>`;
    const amtCell=`<span class="dist-pill tert-pill"><b>₹${Math.round(o._amount).toLocaleString('en-IN')}</b></span>`;
    return `<tr><td>${rankBadge}</td><td><div class="strong-cell">${esc(o._name)}</div><div class="muted cell-sub">ID ${esc(o._id)} · ${esc(o._city)}</div></td><td><span class="subtle-tag">${esc(o._category)}</span></td><td>${esc(o._city)}</td><td><b>${o._promotersCount}</b><div class="muted cell-sub">${esc(o._promoters||'—')}</div></td><td><b>${o._qty.toLocaleString('en-IN')}</b></td><td>${amtCell}</td><td>${o._txns}</td></tr>`;
  });
  if($('tertiaryOutletsTable')){
    $('tertiaryOutletsTable').innerHTML=table(['#','Retail Counter Store','Category','City','Active Promoters','Units Sold','Tertiary Revenue (MRP)','Transactions'],outletRows);
  }
  if($('tertiaryOutletCount')){
    $('tertiaryOutletCount').textContent=`${filteredOutlets.length} retail store counters · ₹${Math.round(curAmt).toLocaleString('en-IN')} total sell-out`;
  }

  const salesRows=filteredSales.slice(0,50).map(s=>`<tr><td>${esc(s._dateTime)}</td><td><div class="strong-cell">${esc(s._promoter)}</div></td><td><div class="strong-cell">${esc(s._outletName)}</div><div class="muted cell-sub">ID ${esc(s._outletId)} · ${esc(s._category)}</div></td><td><span class="subtle-tag">${esc(s._brand||'—')}</span></td><td>${esc(s._sku)}</td><td><b>${s._qty}</b></td><td>₹${Math.round(s._mrp).toLocaleString('en-IN')}</td><td><span class="dist-pill tert-pill"><b>₹${Math.round(s._amount).toLocaleString('en-IN')}</b></span></td></tr>`);
  if($('tertiarySalesTable')){
    $('tertiarySalesTable').innerHTML=table(['Date & Time','Promoter','Outlet Counter','Brand','SKU Placed','Quantity','Unit MRP','Value at MRP'],salesRows);
  }
  if($('tertiarySalesCount')){
    $('tertiarySalesCount').textContent=`${filteredSales.length} transaction rows (showing ${Math.min(50,filteredSales.length)}) · ₹${Math.round(curAmt).toLocaleString('en-IN')}`;
  }

  const actData=getFilteredEfeActivity(search);
  const st=actData.stats;
  const pct=(y,tot)=>tot>0?Math.round((y/tot)*100):0;
  if($('efeActivityKpis')){
    const totDays=st.daysCount;
    $('efeActivityKpis').innerHTML=[
      kpi('Attendance (Yes / No)',`Yes: ${st.attYes} · No: ${st.attNo}`,`${pct(st.attYes,totDays)}% marked across ${st.efeCount} EFEs · ${totDays} logs`,'#168761','#e4f8ef'),
      kpi('Stock Audit (Yes / No)',`Yes: ${st.stockYes} · No: ${st.stockNo}`,`${pct(st.stockYes,totDays)}% audited · ${st.stockSkus.toLocaleString('en-IN')} SKUs logged`,'#0284c7','#e0f2fe'),
      kpi('Sale (Yes / No)',`Yes: ${st.saleYes} · No: ${st.saleNo}`,`${pct(st.saleYes,totDays)}% active selling days · ₹${st.saleAmt.toLocaleString('en-IN')} MRP`,'#7957d5','#f0eaff'),
      kpi('EOD (Yes / No)',`Yes: ${st.eodYes} · No: ${st.eodNo}`,`${pct(st.eodYes,totDays)}% EOD submitted (${totDays} EFE-days)`,'#059669','#ecfdf5'),
      kpi('Activity Tracking Count',`${st.doneTotal} / ${st.possibleTotal}`,`${pct(st.doneTotal,st.possibleTotal)}% overall · ${st.full4Days} days with all 4 Yes`,'#2f67e8','#eaf0ff')
    ].join('');
  }
  const actMode=state.efeActivityMode||'summary';
  const ynBadge=(flag,sub='')=>`<span class="status ${flag?'pass':'fail'}">${flag?'Yes':'No'}</span>${sub?`<div class="muted cell-sub">${sub}</div>`:''}`;
  const ynCountCell=(yes,no,latest,sub='')=>`<div class="yn-stack"><div><span class="status ${latest?'pass':'fail'}" title="Latest day status">${latest?'Yes':'No'}</span></div><div class="yn-counts"><b class="y">${yes} Yes</b> · <b class="n">${no} No</b></div>${sub?`<div class="muted cell-sub">${sub}</div>`:''}</div>`;
  if($('efeActivityTable')){
    if(actMode==='daily'){
      const dailyActRows=actData.logs.slice(0,250).map(a=>{
        const cntCls=a._doneCount===4?'rate-high':a._doneCount>=2?'rate-mid':'rate-low';
        return `<tr><td><b>${dateLabel(a._date)}</b></td><td><code>${esc(a._code)}</code></td><td><div class="strong-cell">${esc(a._name)}</div><div class="muted cell-sub">${esc(a._status)}</div></td><td><div class="strong-cell">${esc(a._store)}</div><div class="muted cell-sub">${esc(a._city)}</div></td><td>${esc(a._supervisorCanonical)}</td><td>${ynBadge(a._attendance,a._attendance&&a._attTime?timeDisplay(a._attTime):a._attStatus!=='No'?esc(a._attStatus):'')}</td><td>${ynBadge(a._stockAudit,a._stockAudit?`${a._stockSkus} SKUs (${a._stockOutlets} store)`:'')}</td><td>${ynBadge(a._sale,a._sale?`₹${Math.round(a._saleAmount).toLocaleString('en-IN')} (${a._saleTxns})`:'')}</td><td>${ynBadge(a._eod,a._eod&&a._eodTime?timeDisplay(a._eodTime):'')}</td><td><span class="prod-rate-pill ${cntCls}">${a._doneCount} / 4</span></td></tr>`;
      });
      $('efeActivityTable').innerHTML=table(['Date','EFE Code','Promoter','Store & City','Supervisor','Attendance','Stock Audit','Sale','EOD','Done Count'],dailyActRows);
      if($('efeActivityCount'))$('efeActivityCount').textContent=`${actData.logs.length} daily logs (showing ${Math.min(250,actData.logs.length)}) · Yes/No per KPI`;
    }else{
      const sumActRows=actData.summary.map((p,idx)=>{
        const stBadge=p._status.toLowerCase()==='active'?'<span class="status pass">Active</span>':'<span class="status absent">Inactive</span>';
        const cntCls=p._rate>=75?'rate-high':p._rate>=40?'rate-mid':'rate-low';
        return `<tr><td><b>#${idx+1}</b></td><td><code>${esc(p._code)}</code></td><td><div class="strong-cell">${esc(p._name)}</div></td><td>${stBadge}</td><td><div class="strong-cell">${esc(p._store)}</div><div class="muted cell-sub">${esc(p._city)}</div></td><td>${esc(p._supervisor)}</td><td><b>${p._days}</b></td><td>${ynCountCell(p._attYes,p._attNo,p._latestAtt)}</td><td>${ynCountCell(p._stockYes,p._stockNo,p._latestStock,p._stockSkus?`${p._stockSkus} SKUs`:'')}</td><td>${ynCountCell(p._saleYes,p._saleNo,p._latestSale,p._saleAmount>0?`₹${Math.round(p._saleAmount).toLocaleString('en-IN')}`:'')}</td><td>${ynCountCell(p._eodYes,p._eodNo,p._latestEod)}</td><td><b>${p._doneTotal}/${p._possibleTotal}</b> <span class="prod-rate-pill ${cntCls}">${p._rate}%</span></td></tr>`;
      });
      $('efeActivityTable').innerHTML=table(['#','EFE Code','Promoter','Status','Store & City','Supervisor','Days','Attendance (Y/N)','Stock Audit (Y/N)','Sale (Y/N)','EOD (Y/N)','Total Done Count'],sumActRows);
      if($('efeActivityCount'))$('efeActivityCount').textContent=`${actData.summary.length} EFEs · ${st.daysCount} daily records · ${st.doneTotal}/${st.possibleTotal} activities completed`;
    }
  }
}

function loadCustomRoster(){
  try{
    const raw=typeof localStorage!=='undefined'?localStorage.getItem(CUSTOM_ROSTER_KEY):null;
    if(!raw){
      const res={added:[],overrides:{}};
      state.customRoster=res;
      return res;
    }
    const parsed=JSON.parse(raw);
    const res={
      added:Array.isArray(parsed.added)?parsed.added:[],
      overrides:(parsed.overrides&&typeof parsed.overrides==='object')?parsed.overrides:{}
    };
    state.customRoster=res;
    return res;
  }catch{
    const res={added:[],overrides:{}};
    state.customRoster=res;
    return res;
  }
}

function saveCustomRoster(data){
  state.customRoster=data;
  try{
    if(typeof localStorage!=='undefined'){
      localStorage.setItem(CUSTOM_ROSTER_KEY,JSON.stringify(data));
    }
  }catch(e){
    console.warn('Failed to save custom roster',e);
  }
}

function applyCustomRoster(){
  const cr=loadCustomRoster();
  state.customRoster=cr;

  if(Array.isArray(state.employeeDetails)){
    const addedKeys=new Set((cr.added||[]).filter(a=>a.channel==='Secondary GT'||!a.channel).map(a=>employeeKey(a.name)));
    state.employeeDetails=state.employeeDetails.filter(e=>!e._customAdded||addedKeys.has(employeeKey(val(e,'Employee'))));
  }
  if(Array.isArray(state.efeEmployees)){
    const addedKeys=new Set((cr.added||[]).filter(a=>a.channel==='Tertiary GT').map(a=>employeeKey(a.name)));
    state.efeEmployees=state.efeEmployees.filter(e=>!e._customAdded||addedKeys.has(employeeKey(val(e,'Name of the Employee','Employee'))));
  }

  if(Array.isArray(state.employeeDetails)){
    for(const add of cr.added){
      if(add.channel==='Secondary GT'||!add.channel){
        const k=employeeKey(add.name);
        const exists=state.employeeDetails.some(e=>employeeKey(val(e,'Employee'))===k);
        if(!exists){
          const rec={
            Employee:add.name,
            Designation:add.designation||'Sales Officer',
            Zone:add.zone||'Central',
            State:add.state||'',
            City:add.city||'',
            Reporting_To:add.supervisor||'',
            ZSM:add.zsm||'',
            Status:add.status||'Active',
            _code:add.code||'',
            _storeOrBeat:add.storeOrBeat||'',
            _customAdded:true,
            _id:add.id||('EMP-'+Date.now())
          };
          state.employeeDetails.push(rec);
          if(add.zsm){
            state.zsmMap?.set(k,add.zsm);
          }
        }
      }
    }
  }

  if(Array.isArray(state.efeEmployees)){
    for(const add of cr.added){
      if(add.channel==='Tertiary GT'||add.channel==='Tertiary GT - FEE'){
        const k=employeeKey(add.name);
        const exists=state.efeEmployees.some(e=>employeeKey(val(e,'Name of the Employee','Employee'))===k);
        if(!exists){
          const rec={
            'Name of the Employee':add.name,
            'EFE Code':add.code||('EFE'+Math.floor(1000+Math.random()*9000)),
            'SUPERVISOR':add.supervisor||'',
            'ASM / ZSM':add.supervisor||'',
            'RSM / ZSM':add.zsm||'',
            'OUTLET NAME':add.storeOrBeat||'',
            'CITY NAME':add.city||'',
            'Designation':add.designation||'Beauty Advisor (EFE)',
            'Status':add.status||'Active',
            _customAdded:true,
            _id:add.id||('EFE-'+Date.now())
          };
          state.efeEmployees.push(rec);
        }
      }
    }
  }

  if(Array.isArray(state.employeeDetails)){
    for(const e of state.employeeDetails){
      const k=canonicalEmployeeKey(val(e,'Employee'));
      if(cr.overrides[k]){
        const ov=cr.overrides[k];
        Object.assign(e,ov);
        if(ov.status)e.Status=ov.status;
        if(ov.Status)e.status=ov.Status;
        if(ov.ZSM){
          e.ZSM=ov.ZSM;
          if(state.zsmMap)state.zsmMap.set(employeeKey(val(e,'Employee')),ov.ZSM);
        }
        if(ov.Supervisor||ov.supervisor||ov.Reporting_To){
          e.Reporting_To=ov.Supervisor||ov.supervisor||ov.Reporting_To;
        }
        if(ov.Zone||ov.zone){
          e.Zone=ov.Zone||ov.zone;
        }
        if(ov.storeOrBeat||ov.Beat){
          e.Beat=ov.storeOrBeat||ov.Beat;
        }
      }
    }
  }
  if(Array.isArray(state.efeEmployees)){
    for(const e of state.efeEmployees){
      const k=canonicalEmployeeKey(val(e,'Name of the Employee','Employee'));
      if(cr.overrides[k]){
        const ov=cr.overrides[k];
        Object.assign(e,ov);
        if(ov.status)e.Status=ov.status;
        if(ov.Status)e.status=ov.Status;
        if(ov.ZSM){
          e['RSM / ZSM']=ov.ZSM;
          e.ZSM=ov.ZSM;
        }
        if(ov.Supervisor||ov.supervisor||ov.Reporting_To||ov.SUPERVISOR){
          const s=ov.Supervisor||ov.supervisor||ov.Reporting_To||ov.SUPERVISOR;
          e['SUPERVISOR']=s;
          e['ASM / ZSM']=s;
        }
        if(ov['OUTLET NAME']||ov.storeOrBeat){
          e['OUTLET NAME']=ov['OUTLET NAME']||ov.storeOrBeat;
        }
      }
    }
  }
  state.rosterRevision=(state.rosterRevision||0)+1;
}

function auditRosterParity(){
  applyCustomRoster();

  const secRosterMap=new Map();
  for(const e of (state.employeeDetails||[])){
    const name=val(e,'Employee');
    if(name){
      secRosterMap.set(canonicalEmployeeKey(name),e);
    }
  }

  const efeRosterMap=new Map();
  for(const e of (state.efeEmployees||[])){
    const name=val(e,'Name of the Employee','Employee');
    if(name){
      efeRosterMap.set(canonicalEmployeeKey(name),e);
    }
  }

  const reportActivity=new Map();

  for(const p of (state.performance||[])){
    const name=performanceName(p);
    if(!name)continue;
    const uCode=String(performanceUser(p)||'').trim();
    const isEfe=uCode.toUpperCase().startsWith('EFE');
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:uCode,
        channel:isEfe?'Tertiary GT':'Secondary GT',
        designation:performanceDesignation(p)||(isEfe?'Beauty Advisor (EFE)':'Sales Officer'),
        zone:val(p,'Zone'),
        manager:performanceManager(p),
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'User Performance'
      });
    }
    const act=reportActivity.get(k);
    act.days++;
    act.calls+=(performanceTotalCalls(p)||0);
    act.orders+=(performanceProductiveCalls(p)||0);
    if(!act.zone&&val(p,'Zone'))act.zone=val(p,'Zone');
    if(!act.manager&&performanceManager(p))act.manager=performanceManager(p);
  }

  for(const a of (state.attendance||[])){
    const name=val(a,'User_Name','Employee Name','Name');
    if(!name)continue;
    const uCode=String(val(a,'Username','User_ID')||'').trim();
    const isEfe=uCode.toUpperCase().startsWith('EFE');
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:uCode,
        channel:isEfe?'Tertiary GT':'Secondary GT',
        designation:val(a,'Designation')||(isEfe?'Beauty Advisor (EFE)':'Sales Officer'),
        zone:val(a,'Zone'),
        manager:val(a,'Reporting_To'),
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'Attendance'
      });
    }
    const act=reportActivity.get(k);
    act.days++;
    if(!act.zone&&val(a,'Zone'))act.zone=val(a,'Zone');
    if(!act.manager&&val(a,'Reporting_To'))act.manager=val(a,'Reporting_To');
  }

  for(const v of (state.visits||[])){
    const name=val(v,'User_Name','SO/SE_Name','Employee Name');
    if(!name)continue;
    const uCode=String(val(v,'Login_ID','Bizom User Name')||'').trim();
    const isEfe=uCode.toUpperCase().startsWith('EFE');
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:uCode,
        channel:isEfe?'Tertiary GT':'Secondary GT',
        designation:isEfe?'Beauty Advisor (EFE)':'Sales Officer',
        zone:val(v,'Zone'),
        manager:val(v,'Reporting_To'),
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'Outlet Time Spent'
      });
    }
  }

  for(const o of validOrderRows()){
    const name=val(o,'User','Original_User');
    if(!name)continue;
    const uCode=String(val(o,'Username','User_ID')||'').trim();
    const isEfe=uCode.toUpperCase().startsWith('EFE');
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:uCode,
        channel:isEfe?'Tertiary GT':'Secondary GT',
        designation:val(o,'Designation')||(isEfe?'Beauty Advisor (EFE)':'Sales Officer'),
        zone:val(o,'Zone','Mapped_zone'),
        manager:val(o,'Reporting_To','Manager_Reporting_to'),
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'Order Report'
      });
    }
    const act=reportActivity.get(k);
    act.orders++;
  }

  for(const c of (state.collections||[])){
    const name=val(c,'User_Name','Employee Name','Employee','Assigned_User_Name');
    if(!name)continue;
    const uCode=String(val(c,'User_ID','Assigned_User_ID')||'').trim();
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:uCode,
        channel:'Secondary GT',
        designation:val(c,'Designation')||'Sales Officer',
        zone:val(c,'Zone'),
        manager:'',
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'Collection Report'
      });
    }
  }

  for(const sa of (state.stockAudits||[])){
    const name=val(sa,'User_Name','User Name','Employee Name','Employee');
    if(!name)continue;
    const uCode=String(val(sa,'User_Id','User_ID')||'').trim();
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:uCode,
        channel:'Secondary GT',
        designation:'Sales Officer',
        zone:val(sa,'Zone'),
        manager:'',
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'Stock Audit'
      });
    }
  }

  for(const s of (state.tertiarySales||[])){
    const name=val(s,'User name','User Name','Employee Name');
    if(!name)continue;
    const k=canonicalEmployeeKey(name);
    if(!reportActivity.has(k)){
      reportActivity.set(k,{
        name,
        user:val(s,'Username','User ID','Login ID')||'',
        channel:'Tertiary GT',
        designation:val(s,'User designation')||'Beauty Advisor (EFE)',
        zone:'',
        manager:'',
        days:0,
        calls:0,
        orders:0,
        salesAmt:0,
        source:'Tertiary Sales'
      });
    }
    const act=reportActivity.get(k);
    act.calls++;
    act.salesAmt+=(num(val(s,'Value of tertiary sales at MRP','Amount'))||0);
  }

  const unregistered=[];
  for(const [k,act] of reportActivity.entries()){
    if(!secRosterMap.has(k)&&!efeRosterMap.has(k)){
      unregistered.push(act);
    }
  }
  unregistered.sort((a,b)=>b.days-a.days||b.calls-a.calls||a.name.localeCompare(b.name));

  const inactive=[];
  for(const [k,e] of secRosterMap.entries()){
    const st=(val(e,'Status','status')||'Active').trim().toLowerCase();
    if(st==='active'&&!reportActivity.has(k)){
      inactive.push({
        name:val(e,'Employee'),
        code:val(e,'Employee Code','User_ID','_code')||'—',
        channel:'Secondary GT',
        designation:val(e,'Designation')||'Sales Officer',
        zone:val(e,'Zone')||'—',
        location:`${val(e,'City')||''}${val(e,'City')&&val(e,'State')?', ':''}${val(e,'State')||'—'}`,
        supervisor:val(e,'Reporting_To')||'—',
        status:val(e,'Status','status')||'Active',
        key:k
      });
    }
  }
  for(const [k,e] of efeRosterMap.entries()){
    const st=(val(e,'Status','status')||'Active').trim().toLowerCase();
    if(st==='active'&&!reportActivity.has(k)){
      inactive.push({
        name:val(e,'Name of the Employee','Employee'),
        code:val(e,'EFE Code')||'—',
        channel:'Tertiary GT',
        designation:'Beauty Advisor (EFE)',
        zone:'—',
        location:val(e,'CITY NAME','City')||'—',
        supervisor:val(e,'SUPERVISOR','Supervisor')||val(e,'ASM / ASE','ASM / ZSM')||'—',
        status:val(e,'Status','status')||'Active',
        key:k
      });
    }
  }

  const badgeEl=$('rosterNotifyBadge');
  if(badgeEl){
    if(unregistered.length>0){
      badgeEl.textContent=`${unregistered.length} New`;
      badgeEl.classList.remove('hidden');
    }else{
      badgeEl.classList.add('hidden');
    }
  }

  return {unregistered,inactive,reportActivity};
}

function getMasterRosterList(){
  applyCustomRoster();
  const parity=auditRosterParity();
  const list=[];

  for(const e of (state.employeeDetails||[])){
    const name=val(e,'Employee');
    if(!name)continue;
    const k=canonicalEmployeeKey(name);
    const act=parity.reportActivity.get(k);
    const st=val(e,'Status','status')||'Active';
    const des=val(e,'Designation')||'Sales Officer';
    list.push({
      _key:k,
      name,
      code:val(e,'Employee Code','User_ID','_code')||'—',
      channel:'Secondary GT',
      designation:des,
      isFee:false,
      zone:val(e,'Zone')||'—',
      location:`${val(e,'City')||''}${val(e,'City')&&val(e,'State')?', ':''}${val(e,'State')||'—'}`,
      state:val(e,'State')||'',
      city:val(e,'City')||'',
      storeOrBeat:val(e,'Beat','Store','_storeOrBeat')||'—',
      supervisor:val(e,'Reporting_To')||'—',
      zsm:val(e,'ZSM')||'—',
      status:st,
      resignDate:val(e,'resignDate','Resignation Date')||'',
      resignReason:val(e,'resignReason','Resignation Reason')||'',
      resignRemarks:val(e,'resignRemarks','Remarks')||'',
      customAdded:!!e._customAdded,
      act:act||null,
      activitySummary:act?`${act.days} active days · ${act.calls} calls${act.orders?` · ${act.orders} orders`:''}`:'No activity recorded'
    });
  }

  for(const e of (state.efeEmployees||[])){
    const name=val(e,'Name of the Employee','Employee');
    if(!name)continue;
    const k=canonicalEmployeeKey(name);
    const act=parity.reportActivity.get(k);
    const st=val(e,'Status','status')||'Active';
    const des=val(e,'Designation','designation','Role')||'Beauty Advisor (EFE)';
    const isFee=des.toLowerCase().includes('fragrance')||des.toLowerCase().includes('fee');
    list.push({
      _key:k,
      name,
      code:val(e,'EFE Code','_code')||'—',
      channel:'Tertiary GT',
      designation:des,
      isFee,
      zone:val(e,'Zone','zone')||'—',
      location:val(e,'CITY NAME','City','location')||'—',
      state:val(e,'State','state')||'',
      city:val(e,'CITY NAME','City','city')||'',
      storeOrBeat:val(e,'OUTLET NAME','Store','storeOrBeat','_storeOrBeat')||'—',
      supervisor:val(e,'SUPERVISOR','Supervisor','Reporting_To')||'—',
      zsm:canonicalZsmName(val(e,'RSM / ZSM','ZSM','ASM / ASE','ASM / ZSM'))||'—',
      status:st,
      resignDate:val(e,'resignDate','Resignation Date')||'',
      resignReason:val(e,'resignReason','Resignation Reason')||'',
      resignRemarks:val(e,'resignRemarks','Remarks')||'',
      customAdded:!!e._customAdded,
      act:act||null,
      activitySummary:act?`${act.calls} sales trans · ₹${Math.round(act.salesAmt).toLocaleString('en-IN')}`:'No activity recorded'
    });
  }

  return list;
}

function renderEmployeeRegister(){
  const parity=auditRosterParity();

  const unregBanner=$('rosterAlertUnregistered');
  if(unregBanner){
    if(parity.unregistered.length>0){
      unregBanner.classList.remove('hidden');
      if($('unregisteredCount'))$('unregisteredCount').textContent=parity.unregistered.length;
      if($('bulkOnboardCount'))$('bulkOnboardCount').textContent=parity.unregistered.length;
      if($('unregisteredDetectedTable')){
        const rows=parity.unregistered.map(u=>`<tr><td><div class="strong-cell"><button type="button" class="emp-name-btn" data-onboard-name="${esc(u.name)}" data-onboard-user="${esc(u.user||'')}" data-onboard-channel="${esc(u.channel)}" data-onboard-des="${esc(u.designation||'')}" data-onboard-mgr="${esc(u.manager||'')}" data-onboard-zone="${esc(u.zone||'')}" title="Click to onboard &amp; map ${esc(u.name)}"><span class="emp-name-text">${esc(u.name)}</span> <span class="emp-edit-badge">+</span></button></div><div class="muted">${esc(u.user||'—')}</div></td><td><span class="subtle-tag">${esc(u.source||'Activity Reports')}</span></td><td><span class="badge-${u.channel==='Secondary GT'?'secondary':'tertiary'}">${esc(u.channel)}</span></td><td>${esc(u.designation||'Sales Officer')}</td><td>${esc(u.manager||'—')}</td><td>${esc(u.zone||'—')}</td><td><b>${u.days} days</b> · ${u.calls} calls${u.orders?` · ${u.orders} orders`:''}${u.salesAmt?` · ₹${Math.round(u.salesAmt).toLocaleString('en-IN')}`:''}</td><td><button type="button" class="btn-action-onboard" data-onboard-name="${esc(u.name)}" data-onboard-user="${esc(u.user||'')}" data-onboard-channel="${esc(u.channel)}" data-onboard-des="${esc(u.designation||'')}" data-onboard-mgr="${esc(u.manager||'')}" data-onboard-zone="${esc(u.zone||'')}">+ Onboard &amp; Map</button></td></tr>`);
        $('unregisteredDetectedTable').innerHTML=table(['Detected Person','Source','Channel','Reported Role','Supervisor','Zone','Observed Activity','Action'],rows);
      }
    }else{
      unregBanner.classList.add('hidden');
    }
  }

  const inactiveBanner=$('rosterAlertInactive');
  if(inactiveBanner){
    if(parity.inactive.length>0){
      inactiveBanner.classList.remove('hidden');
      if($('inactiveCount'))$('inactiveCount').textContent=parity.inactive.length;
      if($('missingActivityDetectedTable')){
        const rows=parity.inactive.map(ina=>`<tr><td><div class="strong-cell"><button type="button" class="emp-name-btn" data-edit-name="${esc(ina.name)}" data-edit-channel="${esc(ina.channel)}" title="Click to edit ${esc(ina.name)} information &amp; mapping"><span class="emp-name-text">${esc(ina.name)}</span> <span class="emp-edit-badge">✎</span></button></div><div class="muted">ID: ${esc(ina.code)}</div></td><td><span class="badge-${ina.channel==='Secondary GT'?'secondary':'tertiary'}">${esc(ina.channel)}</span></td><td>${esc(ina.designation)}</td><td>${esc(ina.zone)}</td><td>${esc(ina.location)}</td><td>${esc(ina.supervisor)}</td><td><span class="badge-active">Active</span></td><td><button type="button" class="btn-action-resign" data-resign-name="${esc(ina.name)}" data-resign-channel="${esc(ina.channel)}">Mark Resigned</button></td></tr>`);
        $('missingActivityDetectedTable').innerHTML=table(['Employee','Channel','Role','Zone','Location','Supervisor','Roster Status','Action'],rows);
      }
    }else{
      inactiveBanner.classList.add('hidden');
    }
  }

  const allPersonnel=getMasterRosterList();

  const isExited=p=>['resigned','inactive'].includes(String(p.status||'Active').trim().toLowerCase());
  const totalCount=allPersonnel.length;
  const activeSec=allPersonnel.filter(p=>p.channel==='Secondary GT'&&!isExited(p)).length;
  const activeTert=allPersonnel.filter(p=>p.channel==='Tertiary GT'&&!isExited(p)).length;
  const totalFee=allPersonnel.filter(p=>p.isFee).length;
  const resignedCount=allPersonnel.filter(isExited).length;
  const unmappedCount=parity.unregistered.length;

  if($('rosterKpis')){
    $('rosterKpis').innerHTML=[
      kpi('Master Roster',totalCount.toLocaleString(),'Total registered workforce across channels','#0f172a','#f1f5f9'),
      kpi('Active Secondary GT',activeSec.toLocaleString(),'On-duty field sales officers & managers','#2563eb','#eff6ff'),
      kpi('Active Tertiary GT',activeTert.toLocaleString(),'On-duty in-store beauty promoters (EFEs)','#7c3aed','#faf5ff'),
      kpi('Resigned / Inactive',resignedCount.toLocaleString(),'Marked as resigned or inactive in roster','#dc2626','#fef2f2'),
      kpi('Unregistered in Reports',unmappedCount.toLocaleString(),unmappedCount>0?'⚠️ Active field agents missing from roster':'✓ 100% parity across reports',unmappedCount>0?'#d97706':'#059669',unmappedCount>0?'#fffbeb':'#ecfdf5')
    ].join('');
  }

  if($('countChannelAll'))$('countChannelAll').textContent=totalCount;
  if($('countChannelSec'))$('countChannelSec').textContent=allPersonnel.filter(p=>p.channel==='Secondary GT').length;
  if($('countChannelTert'))$('countChannelTert').textContent=allPersonnel.filter(p=>p.channel==='Tertiary GT').length;
  if($('countChannelFee'))$('countChannelFee').textContent=totalFee;

  const channelFilter=state.rosterChannelFilter||'all';
  const statusFilter=state.rosterStatusFilter||'all';
  const query=(state.rosterSearchQuery||'').toLowerCase().trim();

  const filteredPersonnel=allPersonnel.filter(p=>{
    if(channelFilter==='secondary'&&p.channel!=='Secondary GT')return false;
    if(channelFilter==='tertiary'&&p.channel!=='Tertiary GT')return false;
    if(channelFilter==='fee'&&!p.isFee)return false;
    if(statusFilter==='Active'&&isExited(p))return false;
    if(statusFilter==='Resigned'&&!isExited(p))return false;
    if(statusFilter==='missingZsm'&&(p.zsm&&p.zsm!=='—'&&p.zsm.toLowerCase()!=='unassigned'))return false;
    if(query&&![p.name,p.code,p.designation,p.zone,p.location,p.storeOrBeat,p.supervisor,p.zsm].some(x=>key(x).includes(query)))return false;
    return true;
  });

  filteredPersonnel.sort((a,b)=>{
    const aRes=isExited(a)?1:0;
    const bRes=isExited(b)?1:0;
    if(aRes!==bRes)return aRes-bRes;
    if(a.channel!==b.channel)return a.channel.localeCompare(b.channel);
    return a.name.localeCompare(b.name);
  });

  if($('rosterTableCount')){
    $('rosterTableCount').textContent=`${filteredPersonnel.length} personnel matching filters (out of ${totalCount})`;
  }

  if($('employeeRegisterTable')){
    const rows=filteredPersonnel.map((p,idx)=>{
      const customTag=p.customAdded?'<span class="badge-custom">CUSTOM</span>':'';
      const exited=isExited(p);
      const statusBadge=exited
        ?`<span class="badge-resigned">${esc(p.status||'Resigned')}</span><div class="muted cell-sub">${esc(p.resignDate||'')}${p.resignReason?` · ${esc(p.resignReason)}`:''}</div>`
        :`<span class="badge-active">Active</span>`;

      const actionBtns=`
        <button type="button" class="btn-action-edit" data-edit-name="${esc(p.name)}" data-edit-channel="${esc(p.channel)}">Edit</button>
        ${exited
          ?`<button type="button" class="btn-action-reactivate" data-reactivate-name="${esc(p.name)}" data-reactivate-channel="${esc(p.channel)}">Reactivate</button>`
          :`<button type="button" class="btn-action-resign" data-resign-name="${esc(p.name)}" data-resign-channel="${esc(p.channel)}">Resign</button>`}
      `;

      const channelBadge=p.isFee
        ?`<span class="badge-fee">Tertiary · FEE</span>`
        :`<span class="badge-${p.channel==='Secondary GT'?'secondary':'tertiary'}">${esc(p.channel)}</span>`;

      const zsmDisplay=(p.zsm&&p.zsm!=='—'&&p.zsm!=='Unassigned')
        ?esc(p.zsm)
        :`<span class="badge-unregistered" title="ZSM not mapped — click employee name to map ZSM">⚠️ Missing ZSM</span>`;

      return `<tr>
        <td>${idx+1}</td>
        <td>
          <div class="strong-cell">
            <button type="button" class="emp-name-btn" data-edit-name="${esc(p.name)}" data-edit-channel="${esc(p.channel)}" title="Click to edit ${esc(p.name)} information &amp; mapping">
              <span class="emp-name-text">${esc(p.name)}</span>
              <span class="emp-edit-badge" title="Click name to edit">✎</span>
            </button>
            ${customTag}
          </div>
          <div class="muted cell-sub">ID: ${esc(p.code)}</div>
        </td>
        <td>${channelBadge}</td>
        <td>${esc(p.designation)}</td>
        <td>${esc(p.zone)}</td>
        <td>${esc(p.location)}</td>
        <td>${esc(p.storeOrBeat)}</td>
        <td>${esc(p.supervisor)}</td>
        <td>${zsmDisplay}</td>
        <td>${statusBadge}</td>
        <td><span class="${p.act?'pass':'muted'}">${esc(p.activitySummary)}</span></td>
        <td>${actionBtns}</td>
      </tr>`;
    });

    $('employeeRegisterTable').innerHTML=table(
      ['#','Employee / Promoter','Channel / Track','Designation / Role','Zone','State & City','Beat / Store Counter','Supervisor / ASM','ZSM / Head','Status','Activity in Reports','Actions'],
      rows
    );
  }
}

function wireEmployeeRegister(){
  document.querySelectorAll('[data-channel-tab]').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.querySelectorAll('[data-channel-tab]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      state.rosterChannelFilter=btn.dataset.channelTab;
      renderEmployeeRegister();
    });
  });

  document.querySelectorAll('#rosterStatusFilterPills [data-status-filter]').forEach(pill=>{
    pill.addEventListener('click',()=>{
      document.querySelectorAll('#rosterStatusFilterPills [data-status-filter]').forEach(p=>p.classList.remove('active'));
      pill.classList.add('active');
      state.rosterStatusFilter=pill.dataset.statusFilter;
      renderEmployeeRegister();
    });
  });

  $('rosterSearchInput')?.addEventListener('input',e=>{
    state.rosterSearchQuery=e.target.value;
    renderEmployeeRegister();
  });

  $('toggleInactiveBtn')?.addEventListener('click',()=>{
    const dr=$('inactiveDrawer');
    if(dr){
      dr.classList.toggle('hidden');
      $('toggleInactiveBtn').textContent=dr.classList.contains('hidden')?'Show inactive personnel ▾':'Hide inactive personnel ▴';
    }
  });

  $('addEmployeeBtn')?.addEventListener('click',()=>{
    const modal=$('employeeModal');
    if(!modal)return;
    $('employeeModalTitle').textContent='Add New Employee & Mapping';
    $('empFormEditKey').value='';
    $('empFormName').value='';
    $('empFormName').readOnly=false;
    $('empFormCode').value='';
    $('empFormChannel').value='Secondary GT';
    $('empFormDesignation').value='Sales Officer';
    $('empFormZone').value='Central';
    $('empFormLocation').value='';
    $('empFormSupervisor').value='';
    $('empFormZsm').value='';
    $('empFormStoreOrBeat').value='';
    $('empFormStatus').value='Active';
    if(!modal.open)modal.showModal();
  });

  $('empFormChannel')?.addEventListener('change',e=>{
    const ch=e.target.value;
    const des=$('empFormDesignation');
    if(!des)return;
    if(ch==='Tertiary GT - FEE'){
      des.value='Fragrance Experience Expert (FEE)';
    }else if(ch==='Tertiary GT'&&(!des.value||des.value==='Sales Officer'||des.value.includes('FEE')||des.value.includes('Fragrance'))){
      des.value='Beauty Advisor (EFE)';
    }else if(ch==='Secondary GT'&&(des.value.includes('FEE')||des.value.includes('Fragrance')||des.value.includes('Beauty Advisor'))){
      des.value='Sales Officer';
    }
  });

  $('bulkOnboardBtn')?.addEventListener('click',()=>{
    const parity=auditRosterParity();
    if(!parity.unregistered.length){
      showToast('No unregistered personnel detected.');
      return;
    }
    const count=parity.unregistered.length;
    if(typeof confirm==='function'&&!confirm(`Are you sure you want to onboard all ${count} detected field representatives into the active roster?`))return;

    const cr=state.customRoster||loadCustomRoster();
    const today=new Date().toISOString().slice(0,10);
    for(const u of parity.unregistered){
      const k=employeeKey(u.name);
      if(!cr.added.some(a=>employeeKey(a.name)===k)){
        cr.added.push({
          id:'ONBOARD-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),
          name:u.name,
          code:u.user||'',
          channel:u.channel||'Secondary GT',
          designation:u.designation||'Sales Officer',
          zone:u.zone||'Central',
          state:'',
          city:'',
          supervisor:u.manager||'',
          zsm:'',
          storeOrBeat:'',
          status:'Active',
          dateAdded:today
        });
      }
    }
    state.customRoster=cr;
    saveCustomRoster(cr);
    applyCustomRoster();
    buildRecords();
    rerender();
    showToast(`⚡ Successfully onboarded ${count} representatives into active roster!`);
  });

  $('employeeModalClose')?.addEventListener('click',()=>$('employeeModal')?.close());
  $('employeeModalCancel')?.addEventListener('click',()=>$('employeeModal')?.close());
  $('resignModalClose')?.addEventListener('click',()=>$('resignModal')?.close());
  $('resignModalCancel')?.addEventListener('click',()=>$('resignModal')?.close());

  $('unregisteredDetectedTable')?.addEventListener('click',e=>{
    const btn=e.target.closest('[data-onboard-name]');
    if(!btn)return;
    const modal=$('employeeModal');
    if(!modal)return;
    $('employeeModalTitle').textContent='Onboard Detected Field Representative';
    $('empFormEditKey').value='';
    $('empFormName').value=btn.dataset.onboardName||'';
    $('empFormName').readOnly=false;
    $('empFormCode').value=btn.dataset.onboardUser||'';
    $('empFormChannel').value=btn.dataset.onboardChannel||'Secondary GT';
    $('empFormDesignation').value=btn.dataset.onboardDes||'Sales Officer';
    $('empFormZone').value=btn.dataset.onboardZone||'Central';
    $('empFormLocation').value='';
    $('empFormSupervisor').value=btn.dataset.onboardMgr||'';
    $('empFormZsm').value='';
    $('empFormStoreOrBeat').value='';
    $('empFormStatus').value='Active';
    if(!modal.open)modal.showModal();
  });

  $('missingActivityDetectedTable')?.addEventListener('click',e=>{
    const btn=e.target.closest('[data-resign-name]');
    if(!btn)return;
    openResignModal(btn.dataset.resignName,btn.dataset.resignChannel);
  });

  $('employeeRegisterTable')?.addEventListener('click',e=>{
    const editBtn=e.target.closest('[data-edit-name]');
    if(editBtn){
      openEditModal(editBtn.dataset.editName,editBtn.dataset.editChannel);
      return;
    }
    const resignBtn=e.target.closest('[data-resign-name]');
    if(resignBtn){
      openResignModal(resignBtn.dataset.resignName,resignBtn.dataset.resignChannel);
      return;
    }
    const reactivateBtn=e.target.closest('[data-reactivate-name]');
    if(reactivateBtn){
      reactivateEmployee(reactivateBtn.dataset.reactivateName,reactivateBtn.dataset.reactivateChannel);
      return;
    }
  });

  $('employeeForm')?.addEventListener('submit',e=>{
    e.preventDefault();
    const editKey=$('empFormEditKey').value;
    const name=$('empFormName').value.trim();
    if(!name)return;
    const code=$('empFormCode').value.trim();
    let channelVal=$('empFormChannel').value;
    let designation=$('empFormDesignation').value.trim();
    if(channelVal==='Tertiary GT - FEE'){
      channelVal='Tertiary GT';
      if(!designation||designation==='Sales Officer'||designation==='Beauty Advisor (EFE)')designation='Fragrance Experience Expert (FEE)';
    }else if(!designation){
      designation=(channelVal==='Secondary GT'?'Sales Officer':'Beauty Advisor (EFE)');
    }
    const zone=$('empFormZone').value;
    const location=$('empFormLocation').value.trim();
    const supervisor=$('empFormSupervisor').value.trim();
    const zsm=$('empFormZsm').value.trim();
    const storeOrBeat=$('empFormStoreOrBeat').value.trim();
    const status=$('empFormStatus').value;

    const locParts=location.split(/[,/]/).map(s=>s.trim());
    const stateVal=locParts[0]||'';
    const cityVal=locParts[1]||locParts[0]||'';

    const cr=state.customRoster||loadCustomRoster();

    if(editKey){
      const existingAdd=cr.added.find(a=>canonicalEmployeeKey(a.name)===editKey);
      if(existingAdd){
        existingAdd.name=name;
        existingAdd.code=code;
        existingAdd.channel=channelVal;
        existingAdd.designation=designation;
        existingAdd.zone=zone;
        existingAdd.state=stateVal;
        existingAdd.city=cityVal;
        existingAdd.supervisor=supervisor;
        existingAdd.zsm=zsm;
        existingAdd.storeOrBeat=storeOrBeat;
        existingAdd.status=status;
      }else{
        cr.overrides[editKey]={
          channel:channelVal,
          Designation:designation,
          Zone:zone,
          zone:zone,
          State:stateVal,
          City:cityVal,
          Reporting_To:supervisor,
          SUPERVISOR:supervisor,
          'ASM / ZSM':supervisor,
          'RSM / ZSM':zsm,
          ZSM:zsm,
          'OUTLET NAME':storeOrBeat,
          Beat:storeOrBeat,
          Store:storeOrBeat,
          storeOrBeat:storeOrBeat,
          Status:status,
          status:status
        };
      }
    }else{
      cr.added.push({
        id:'EMP-'+Date.now(),
        name,
        code,
        channel:channelVal,
        designation,
        zone,
        state:stateVal,
        city:cityVal,
        supervisor,
        zsm,
        storeOrBeat,
        status,
        dateAdded:new Date().toISOString().slice(0,10)
      });
    }

    state.customRoster=cr;
    saveCustomRoster(cr);
    applyCustomRoster();
    buildRecords();
    rerender();
    $('employeeModal')?.close();
    showToast(`✅ Saved employee & mapping for "${name}".`);
  });

  $('resignForm')?.addEventListener('submit',e=>{
    e.preventDefault();
    const name=$('resignEmpNameHidden').value;
    const resignDate=$('resignDate').value;
    const resignReason=$('resignReason').value;
    const resignRemarks=$('resignRemarks').value.trim();
    if(!name)return;

    const k=canonicalEmployeeKey(name);
    const cr=state.customRoster||loadCustomRoster();

    const addedEmp=cr.added.find(a=>canonicalEmployeeKey(a.name)===k);
    if(addedEmp){
      addedEmp.status='Resigned';
      addedEmp.resignDate=resignDate;
      addedEmp.resignReason=resignReason;
      addedEmp.resignRemarks=resignRemarks;
    }else{
      cr.overrides[k]={
        Status:'Resigned',
        status:'Resigned',
        resignDate,
        resignReason,
        resignRemarks
      };
    }

    state.customRoster=cr;
    saveCustomRoster(cr);
    applyCustomRoster();
    buildRecords();
    rerender();
    $('resignModal')?.close();
    showToast(`⚠️ Marked "${name}" as Resigned.`);
  });

  $('exportRosterBtn')?.addEventListener('click',()=>{
    const list=getMasterRosterList();
    const headers=[
      'Employee / Promoter','Bizom Code / ID','Channel','Designation / Role','Zone',
      'State & City','Beat / Store Counter','Supervisor / ASM','ZSM / Head','Status',
      'Resignation Date','Resignation Reason','Exit Remarks','Activity in Reports'
    ];
    const rows=list.map(r=>[
      r.name,r.code,r.channel,r.designation,r.zone,r.location,r.storeOrBeat,
      r.supervisor,r.zsm,r.status,r.resignDate||'',r.resignReason||'',r.resignRemarks||'',r.activitySummary||''
    ]);
    const csv=[headers,...rows].map(row=>row.map(cell=>`"${String(cell??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');
    const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;
    a.download=`bizom_master_employee_register_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Master employee register exported to CSV.');
  });

  $('resetRosterBtn')?.addEventListener('click',()=>{
    if(typeof confirm==='function'&&!confirm('Reset custom employee additions and resignations back to bundled CSV files?'))return;
    try{
      localStorage.removeItem(CUSTOM_ROSTER_KEY);
    }catch{}
    state.customRoster={added:[],overrides:{}};
    loadBundled();
    showToast('Roster reset to default CSV data.');
  });
}

function openEditModal(name,channel){
  const modal=$('employeeModal');
  if(!modal)return;
  const list=getMasterRosterList();
  const k=canonicalEmployeeKey(name);
  const p=list.find(x=>x._key===k)||{name,channel};

  $('employeeModalTitle').textContent=`Edit Employee & Mapping: ${p.name}`;
  $('empFormEditKey').value=k;
  $('empFormName').value=p.name;
  $('empFormName').readOnly=false;
  $('empFormCode').value=p.code!=='—'?p.code:'';
  if(p.isFee){
    $('empFormChannel').value='Tertiary GT - FEE';
  }else{
    $('empFormChannel').value=p.channel||channel||'Secondary GT';
  }
  $('empFormDesignation').value=p.designation||'';
  $('empFormZone').value=['East','West','North','South','Central'].includes(p.zone)?p.zone:'Central';
  $('empFormLocation').value=p.location!=='—'?p.location:'';
  $('empFormSupervisor').value=(p.supervisor!=='—'&&p.supervisor!=='Unassigned')?p.supervisor:'';
  $('empFormZsm').value=(p.zsm!=='—'&&p.zsm!=='Unassigned')?p.zsm:'';
  $('empFormStoreOrBeat').value=p.storeOrBeat!=='—'?p.storeOrBeat:'';
  $('empFormStatus').value=p.status||'Active';
  if(!modal.open)modal.showModal();
}

function openResignModal(name,channel){
  const modal=$('resignModal');
  if(!modal)return;
  const today=new Date().toISOString().slice(0,10);
  $('resignEmpNameDisplay').textContent=name;
  $('resignEmpNameHidden').value=name;
  $('resignEmpChannel').value=channel||'';
  $('resignDate').value=today;
  $('resignReason').value='Voluntary Resignation / Left Company';
  $('resignRemarks').value='';
  if(!modal.open)modal.showModal();
}

function reactivateEmployee(name,channel){
  if(typeof confirm==='function'&&!confirm(`Reactivate "${name}" back to Active status?`))return;
  const k=canonicalEmployeeKey(name);
  const cr=state.customRoster||loadCustomRoster();
  const addedEmp=cr.added.find(a=>canonicalEmployeeKey(a.name)===k);
  if(addedEmp){
    addedEmp.status='Active';
    delete addedEmp.resignDate;
    delete addedEmp.resignReason;
    delete addedEmp.resignRemarks;
  }
  if(cr.overrides[k]){
    cr.overrides[k].Status='Active';
    cr.overrides[k].status='Active';
    delete cr.overrides[k].resignDate;
    delete cr.overrides[k].resignReason;
    delete cr.overrides[k].resignRemarks;
  }
  state.customRoster=cr;
  saveCustomRoster(cr);
  applyCustomRoster();
  buildRecords();
  rerender();
  showToast(`✓ Reactivated "${name}" back to Active duty.`);
}

function visitRow(v){const g=v._grade,gradeBadge=g==='Gold'?'<span class="grade-dot goldtext">Gold</span>':g==='Silver'?'<span class="grade-dot silvertext">Silver</span>':g==='Copper'?'<span class="grade-dot coppertext">Copper · review</span>':esc(g),duration=v['Time_Spent_hh:mm:ss']||'—',city=[v._city,v._district,v._state].filter(Boolean).join(', ')||'—',order=v._orderFlag?`${esc(v._orderId||'Order')}${v._orderAmount!==null?` · ₹${v._orderAmount.toLocaleString('en-IN',{maximumFractionDigits:2})}`:''}`:'No order flagged',distinct=v._distinctVisit?'Distinct visit':'Possible duplicate / missing time';const callTypeBadge=v._callType==='Physical'?'<span class="status pass">Physical</span>':v._callType==='Telephonic'?'<span class="status data">Telephonic</span>':v._callType==='Phone call (distance-based)'?'<span class="status review">Phone call</span>':`<span class="status data">${esc(v._callType||'Unknown')}</span>`;let qualification=v._callType==='Telephonic'?'<span class="status data">Telephonic · excluded</span>':v._callType==='Phone call (distance-based)'?'<span class="status data">Phone call · distance >100m</span>':(v._callType==='Physical'&&v._distinctVisit)?'<span class="status pass">Confirmed physical visit</span>':(v._callType==='Physical'&&!v._distinctVisit)?'<span class="status review">Duplicate review</span>':g==='Copper'?'<span class="status review">Copper · review</span>':g==='Unverified'?'<span class="status fail">Unverified</span>':g==='Outside range'?'<span class="status data">Outside range</span>':`<span class="status data">${esc(v._callType||'Unknown')}</span>`;const callLocationDisplay=(v._city||v._callCity)?`<span title="${esc(v._callCoord||'')}">${esc(v._city||v._callCity)}</span>`:esc(v._callCoord||'—');return `<tr><td>${dateLabel(v._date)}</td><td>${esc(v._sourceId||'—')}</td><td><div class="strong-cell">${esc(v._name)}</div><div class="muted">${esc(v._user)}</div></td><td>${outletNameHtml(v._outletName,v._outletId,v._isNewOutlet,v._createdDate,v._outletCategory,v._repeatCount)}</td><td><span class="cat-badge">${esc(v._outletCategory||'General')}</span></td><td>${esc(city)}</td><td>${esc(v._start||'—')}</td><td>${esc(v._end||'—')}</td><td>${esc(duration)}</td><td>${v._distance===null?'—':`${Math.round(v._distance)} m`}<div class="muted">${esc(v._distanceSource)}${v._distance===null&&v._reportedDistance!==null?` · Bizom variance ${Math.round(v._reportedDistance)} m not used for tier`:''}</div></td><td>${callTypeBadge}${v._callType==='Phone call (distance-based)'&&v._callTypeSource&&v._callTypeSource!=='Unknown'?`<div class="muted">Source: ${esc(v._callTypeSource)}</div>`:''}</td><td>${callLocationDisplay}</td><td>${esc(v._outletCoord||'—')}</td><td>${gradeBadge}</td><td>${esc(distinct)}</td><td>${qualification}</td><td>${order}</td></tr>`}
function renderVisits(visits){const rows=[...visits].sort((a,b)=>a._date.localeCompare(b._date)||(a._startMin??0)-(b._startMin??0)).map(visitRow);$('visitsTable').innerHTML=table(['Date','Source row ID','Employee','Outlet','Outlet Category','City / district / state','Start','End','Time spent','Distance','Call type','Call city / location','Outlet coordinates','Grade','Record check','Visit outcome','Order evidence'],rows);$('visitCount').textContent=`${visits.length} call records`}
function attendanceRow(d){const firstCallDisplay=d._firstCallCity?`<span title="${esc(d._firstCallLocation||'')}">${esc(d._firstCallCity)}</span>`:esc(d._firstCallLocation||'—');const lastCallDisplay=d._lastCallCity?`<span title="${esc(d._lastCallLocation||'')}">${esc(d._lastCallCity)}</span>`:esc(d._lastCallLocation||'—');return `<tr><td>${dateLabel(d._date)}</td><td><div class="strong-cell">${esc(d._name)}</div><div class="muted">${esc(d._user)}</div></td><td>${esc(d._zone||'—')}</td><td>${esc(d._attendance||'Not recorded')}</td><td>${esc(timeDisplay(d._attendanceTime))}</td><td>${esc(d._attendanceCity||d._attendanceLocation||'—')}</td><td>${esc(d._firstCall?timeDisplay(d._firstCall):'—')}</td><td>${firstCallDisplay}</td><td>${esc(d._lastCall?timeDisplay(d._lastCall):'—')}</td><td>${lastCallDisplay}</td><td>${esc(timeDisplay(d._eod))}</td><td>${esc(d._eodComment||'—')}</td><td>${esc(d._eodCity||d._eodLocation||'—')}</td><td>${d._eod?badge('Compliant'):badge('Data issue')}</td></tr>`}
function renderAttendance(daily){$('attendanceTable').innerHTML=table(['Date','Employee','Zone','Attendance','Attendance time','Approx. attendance locality / coords','First call','First call location','Last call','Last call location','EOD time','EOD remarks','Approx. EOD locality / coords','EOD status'],[...daily].sort((a,b)=>a._date.localeCompare(b._date)||a._name.localeCompare(b._name)).map(attendanceRow))}
function orderRow(d){const outletOrders=d._allVisits.filter(v=>v._orderFlag);const ids=[...new Set(outletOrders.map(v=>v._orderId).filter(x=>x&&x!=='0'))];const reportedAmt=d._raw?num(val(d._raw,'Order_Amount','Retailer Order Value','Order_fulfillment_value','Secondary Value','Ordervalue')||val(d._attendanceRaw,'Ordervalue')):null;const hasOrdRep=Boolean(state.loaded.orders||(state.orders&&state.orders.length));const fullOrdAmt=hasOrdRep?(d._orderReportAmount||0):(d._orderAmount||0);return `<tr><td>${dateLabel(d._date)}</td><td><div class="strong-cell">${esc(d._name)}</div><div class="muted">${esc(d._user)}</div></td><td>${esc(d._zone||'—')}</td><td>${d._totalCalls===null?'—':d._totalCalls}</td><td>${d._productive===null?'—':d._productive}</td><td>${d._nonproductive===null?'—':d._nonproductive}</td><td>${d._telephonic===null?'—':d._telephonic}</td><td>${ids.length}</td><td>${ids.length?esc(ids.join(', ')):'—'}</td><td>${outletOrders.length}</td><td>${fullOrdAmt?`₹${fullOrdAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}`:'—'}</td><td>${reportedAmt===null?'—':`₹${reportedAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}`}</td><td>${d._productive===null?'Not reported':d._productive>=1?'Meets minimum':'Below minimum'}</td></tr>`}
function renderOrders(daily,orders){$('ordersTable').innerHTML=table(['Date','Employee','Zone','Total calls reported','Productive reported','Non-productive reported','Telephonic reported','Distinct order IDs in visit log','Order IDs','Order-flagged call rows','Order amount (excl. rejected)','Performance-report value','Productivity rule'],[...daily].sort((a,b)=>a._date.localeCompare(b._date)||a._name.localeCompare(b._name)).map(orderRow));const amount=orders.reduce((s,o)=>s+o._amount,0),lines=orders.reduce((s,o)=>s+o._lines,0);$('ordersKpis').innerHTML=[kpi('Orders',orders.length.toLocaleString(),'Unique order IDs · repeated SKU rows grouped','#2f67e8','#eaf0ff'),kpi('Order value',`₹${amount.toLocaleString('en-IN',{maximumFractionDigits:0})}`,'Sum of Amount across SKU lines','#168761','#e4f8ef'),kpi('SKU lines',lines.toLocaleString(),'Product lines in filtered orders','#159a91','#e3f8f6'),kpi('Units ordered',orders.reduce((s,o)=>s+o._qty,0).toLocaleString('en-IN',{maximumFractionDigits:0}),'Sum of Total_Quantity across order lines','#7957d5','#f0eaff'),kpi('Fulfilled',orders.filter(o=>/fulfilled/i.test(o._fulfilled)&&!/not fulfilled/i.test(o._fulfilled)).length.toLocaleString(),`${orders.filter(o=>/not fulfilled/i.test(o._fulfilled)).length} not fulfilled`,'#c17c24','#fff2df')].join('');$('orderCount').textContent=`${orders.length} unique orders`;const rows=orders.sort((a,b)=>a._date.localeCompare(b._date)||a._name.localeCompare(b._name)||a._id.localeCompare(b._id)).map(o=>`<tr><td>${dateLabel(o._date)}</td><td><div class="strong-cell">${esc(o._name)}</div><div class="muted">${esc(o._user)}</div></td><td>${esc(o._zone||'—')}</td><td>${esc(o._id)}</td><td>${o._repeatCount>1?`<span class="badge-repeat">X${o._repeatCount}</span>`:''}${esc(o._outlet)}${o._isNewOutlet?' <span class="badge-new">NEW</span>':''}<div class="muted">Outlet ${esc(o._outletId)}</div></td><td>${esc(o._time||'—')}</td><td>${o._lines}</td><td>${o._qty.toLocaleString('en-IN',{maximumFractionDigits:2})}</td><td>₹${o._amount.toLocaleString('en-IN',{maximumFractionDigits:2})}</td><td>${esc(o._state||'—')}</td><td>${esc(o._fulfilled||'—')}</td><td>${esc(o._callId||'—')}</td><td title="${esc(o._skus.join(', '))}">${esc(o._skus.slice(0,3).join(', '))}${o._skus.length>3?` +${o._skus.length-3} more`:''}</td></tr>`);$('orderRegisterTable').innerHTML=table(['Order date','Employee','Zone','Order ID','Outlet','Time','SKU lines','Quantity','Order amount','Order state','Fulfilment','Call ID','Products'],rows)}
function stockAuditDailyMatches(d,from,to,zones,designations,zsm,manager,emp,empSearch,comp,empStatus='all'){return (!from||d._date>=from)&&(!to||d._date<=to)&&(!zones.length||zones.includes(d._zone))&&(!designations.length||designations.includes(d._designation))&&(zsm==='all'||d._zsm===zsm)&&(manager==='all'||d._manager===manager)&&(emp==='all'||(d._user+'|||'+d._name)===emp)&&(!empSearch||[d._name,d._user].some(x=>key(x).includes(empSearch)))&&(comp==='all'||d._compliance===comp)&&(empStatus==='all'||d._empStatus===empStatus)}
function renderStockAudits(){if(!model.daily)return;const from=$('dateFromFilter').value,to=$('dateToFilter').value,zones=selectedZones(),designations=selectedDesignations(),zsm=$('zsmFilter')?.value||'all',manager=$('managerFilter').value,emp=$('employeeFilter').value,empSearch=key($('employeeSearchFilter').value),comp=$('complianceFilter').value,empStatus=selectedEmpStatus(),search=key($('searchFilter').value),days=model.daily.filter(d=>stockAuditDailyMatches(d,from,to,zones,designations,zsm,manager,emp,empSearch,comp,empStatus)),byDay=new Map(days.map(d=>[[d._date,stockAuditEmployeeKey(d._name)].join('|'),d])),linked=new Set(),rows=[],testerRows=[],linkedTesters=new Set();const matchesSearch=values=>!search||values.some(x=>key(x).includes(search));for(const d of days){for(const item of d._stockAuditOutlets||[]){const a=item.audit;if(a)linked.add(a._key);const status=!state.loaded.stockAudits?'Missing':!a?'Missing':a._status;const fields=[d._date,d._name,d._user,d._zone,item.visit._outletId,item.visit._outletName,status,a?String(a._skuCount):'',a?a._skuSummary:'',a?a._testerSummary:''];const outletCell=(item.visit._repeatCount>1?`<span class="badge-repeat">X${item.visit._repeatCount}</span>`:'')+esc(item.visit._outletName);const statusCell=status==='Missing'?'<span class="status missing">Missing</span>':status==='Valid'?'<span class="status pass">Valid</span>':`<span class="status fail">${esc(status)}</span>`;const testerCol=a&&a._testerCount?`${a._testerCount} SKUs · ${a._testerQuantity} qty`:'—';if(matchesSearch(fields))rows.push([dateLabel(d._date),a?a._time:timeDisplay(item.visit._start),d._zone,d._name,d._user,item.visit._outletId,outletCell,a?a._skuCount:0,a?a._quantity:'—',statusCell,a?a._skuSummary:'—',testerCol]);if(a&&a._testerCount&&!linkedTesters.has(a._key)){linkedTesters.add(a._key);if(matchesSearch(fields))testerRows.push([dateLabel(d._date),a._time||'—',d._zone,d._name,d._user,a._outletId,outletCell,a._testerCount,a._testerQuantity,a._testerSummary])}}for(const item of d._stockAuditNewOutlets||[]){const a=item.audit;if(a)linked.add(a._key);const fields=[d._date,d._name,d._user,d._zone,item.visit._outletId,item.visit._outletName,'Not required New outlet',a?a._skuSummary:'',a?a._testerSummary:''];const outletCell=(item.visit._repeatCount>1?`<span class="badge-repeat">X${item.visit._repeatCount}</span>`:'')+esc(item.visit._outletName)+' <span class="badge-new">NEW</span>';const statusCell='<span class="status data">Not required (New outlet)</span>';const testerCol=a&&a._testerCount?`${a._testerCount} SKUs · ${a._testerQuantity} qty`:'—';if(matchesSearch(fields))rows.push([dateLabel(d._date),a?a._time:timeDisplay(item.visit._start),d._zone,d._name,d._user,item.visit._outletId,outletCell,a?a._skuCount:0,a?a._quantity:'—',statusCell,a?a._skuSummary:'—',testerCol]);if(a&&a._testerCount&&!linkedTesters.has(a._key)){linkedTesters.add(a._key);if(matchesSearch(fields))testerRows.push([dateLabel(d._date),a._time||'—',d._zone,d._name,d._user,a._outletId,outletCell,a._testerCount,a._testerQuantity,a._testerSummary])}}if(d._compliance!=='Absent'&&d._stockAuditRule==='Missing'&&!(d._stockAuditOutlets||[]).length&&!(d._stockAuditNewOutlets||[]).length){const fields=[d._date,d._name,d._user,d._zone,'Missing No stock audit'];if(matchesSearch(fields))rows.push([dateLabel(d._date),'—',d._zone,d._name,d._user,'—','<span class="muted">No outlet audit submitted</span>',0,'—','<span class="status missing">Missing</span>','—','—'])}}for(const a of model.stockAudits||[]){const d=byDay.get([a._date,stockAuditEmployeeKey(a._name)].join('|'));if(!d)continue;const outletCell=(a._repeatCount>1?`<span class="badge-repeat">X${a._repeatCount}</span>`:'')+esc(a._outlet)+(a._isNewOutlet?' <span class="badge-new">NEW</span>':'');if(!linked.has(a._key)){const fields=[a._date,a._name,a._zone,a._outletId,a._outlet,a._skuSummary,a._testerSummary,'Audit without nearby visit'];const statusCell=a._isNewOutlet?'<span class="status data">Not required (New outlet)</span>':a._isValid?'<span class="status pass">No nearby visit · Valid</span>':`<span class="status fail">No nearby visit · ${esc(a._status)}</span>`;const testerCol=a._testerCount?`${a._testerCount} SKUs · ${a._testerQuantity} qty`:'—';if(matchesSearch(fields))rows.push([dateLabel(a._date),a._time,a._zone,a._name,d._user||a._userId,a._outletId,outletCell,a._skuCount,a._quantity,statusCell,a._skuSummary||'—',testerCol])}if(a._testerCount&&!linkedTesters.has(a._key)){linkedTesters.add(a._key);const tFields=[a._date,a._name,a._zone,a._outletId,a._outlet,a._testerSummary];if(matchesSearch(tFields))testerRows.push([dateLabel(a._date),a._time||'—',a._zone,a._name,d._user||a._userId,a._outletId,outletCell,a._testerCount,a._testerQuantity,a._testerSummary])}}rows.sort((a,b)=>a[0].localeCompare(b[0])||String(a[3]).localeCompare(String(b[3]))||String(a[5]).localeCompare(String(b[5])));testerRows.sort((a,b)=>a[0].localeCompare(b[0])||String(a[3]).localeCompare(String(b[3]))||String(a[5]).localeCompare(String(b[5])));const htmlRows=rows.map(r=>`<tr>${r.map((cell,idx)=>`<td>${[6,9].includes(idx)?cell:esc(cell??'—')}</td>`).join('')}</tr>`);$('stockAuditTable').innerHTML=table(['Date','Audit time','Zone','Employee','User ID','Outlet ID','Outlet','Unique SKUs','Quantity available','Audit status','SKU details','Tester audit'],htmlRows);const testerHtmlRows=testerRows.map(r=>`<tr>${r.map((cell,idx)=>`<td>${idx===6?cell:esc(cell??'—')}</td>`).join('')}</tr>`);if($('testerAuditTable'))$('testerAuditTable').innerHTML=table(['Date','Audit time','Zone','Employee','User ID','Outlet ID','Outlet','Tester SKUs','Tester quantity','Tester SKU details'],testerHtmlRows);const valid=rows.filter(r=>String(r[9]).includes('Valid')).length,invalid=rows.filter(r=>String(r[9]).includes('Invalid')).length,missing=rows.filter(r=>String(r[9]).includes('Missing')).length,exemptNew=rows.filter(r=>String(r[9]).includes('Not required')).length;const totalTesterSkus=testerRows.reduce((s,r)=>s+(Number(r[7])||0),0),totalTesterQty=testerRows.reduce((s,r)=>s+(Number(r[8])||0),0);if($('stockAuditKpis')){$('stockAuditKpis').innerHTML=[kpi('Valid Stock Audits',valid.toLocaleString(),`Meets ≥${RULES.stockAuditMinSkus||3} SKUs (no 0/1 or gift-set placeholder)`,'#168761','#e4f8ef'),kpi('Invalid Audits',invalid.toLocaleString(),'Single 0/1 SKU, all 0/1, <3 SKUs, or gift set first','#dc2626','#fef2f2'),kpi('Missing Audits',missing.toLocaleString(),'Visited existing outlets or active days with no audit','#c17c24','#fff2df'),kpi('New Outlet Exempt',exemptNew.toLocaleString(),'Newly created outlets (Not required)','#0284c7','#e0f2fe'),kpi('Tester Audits',testerRows.length.toLocaleString(),`${totalTesterSkus} tester SKU lines · ${totalTesterQty} units (separate)`,'#7957d5','#f0eaff')].join('')}$('stockAuditCount').textContent=state.loaded.stockAudits?`${rows.length} records · ${valid} valid · ${invalid} invalid · ${missing} missing · ${exemptNew} new exempt`:rows.length+' records · audit report missing';if($('testerAuditCount'))$('testerAuditCount').textContent=`${testerRows.length} outlets with tester audits · ${totalTesterSkus} tester SKUs · ${totalTesterQty} total qty`}
const _dirtyViews=new Set();
function renderViewData(view,f,orders){if(view==='overview'){renderKpis(f.daily,f.visits);renderZones(f.daily);renderGrades(f.visits);renderDailyTables(f.daily)}else if(view==='employees'){renderDailyTables(f.daily)}else if(view==='visits'){renderVisits(f.visits)}else if(view==='attendance'){renderAttendance(f.daily)}else if(view==='orders'){renderOrders(f.daily,orders)}else if(view==='orderBook'){renderOrderBook()}else if(view==='collections'){renderCollections(f.daily,currentCollections(f.daily,key($('searchFilter').value)))}else if(view==='stockAudits'){renderStockAudits()}else if(view==='performance'){renderPerformance(f.daily,f.visits,orders)}else if(view==='zsmCoaching'&&typeof window.renderZsmCoachingView==='function'){window.renderZsmCoachingView()}else if(view==='tertiary'){renderTertiary(f.daily,key($('searchFilter').value))}else if(view==='employeeRegister'){renderEmployeeRegister()}else if(view==='lmsTraining'&&typeof window.renderLmsTrainingView==='function'){window.renderLmsTrainingView()}else if(view==='travelRoute'&&typeof renderTravelRoute==='function'){renderTravelRoute(f.daily)}_dirtyViews.delete(view)}
function markViewsDirty(){['overview','employees','visits','attendance','orders','orderBook','collections','stockAudits','performance','zsmCoaching','tertiary','employeeRegister','lmsTraining','travelRoute'].forEach(v=>_dirtyViews.add(v))}
function renderAll(){if(!state.visits.length||!state.performance.length||!state.master.length)return;model=buildRecords();if(typeof window!=="undefined"){window.FieldPulseApp={getState:()=>state,getModel:()=>model,filtered,allPerformanceRecords,key}}if(typeof global!=="undefined"){global.model=model;global.filtered=filtered;global.allPerformanceRecords=allPerformanceRecords;global.isZsmEmployee=isZsmEmployee;global.currentOrders=currentOrders;global.auditDataFreshness=auditDataFreshness;global.getDatasetLatestDate=getDatasetLatestDate;global.updateFreshnessUI=updateFreshnessUI;}renderRules();initFilters();syncFilterOptions();const f=filtered(),orders=currentOrders(f.daily,key($('searchFilter').value));markViewsDirty();renderViewData('overview',f,orders);if(state.view&&state.view!=='overview')renderViewData(state.view,f,orders);renderEmployeeRegister();_dirtyViews.delete('employeeRegister');if(typeof window.renderLmsTrainingView==='function')window.renderLmsTrainingView();if(typeof window.renderZsmCoachingView==='function')window.renderZsmCoachingView();updateFreshnessUI();if(typeof restoreStateAfterHardRefresh==='function')restoreStateAfterHardRefresh()}
function showView(view){state.view=view;document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));document.querySelectorAll('.view-section').forEach(el=>el.classList.toggle('hidden',el.id!==`view-${view}`));const isManagementView=['employeeRegister','lmsTraining','rules'].includes(view);const filtersPanel=document.querySelector('.filters');const ruleStrip=document.querySelector('.rule-strip');const freshnessBanner=$('dataFreshnessBanner');if(filtersPanel)filtersPanel.classList.toggle('hidden',isManagementView);if(ruleStrip)ruleStrip.classList.toggle('hidden',isManagementView);if(freshnessBanner&&isManagementView)freshnessBanner.classList.add('hidden');const titles={employeeRegister:['Master Employee & Promoter Register','Unified workforce directory across Secondary GT (Field Force) & Tertiary GT (In-Store Promoters). Add, edit, or resign personnel, monitor roster parity, and onboard field agents.'],lmsTraining:['EZE LMS · Training & Account Approvals','WordPress LearnPress Course 1 – Everything EZE lesson progress, EFE/IBEL approvals, and Bizom field compliance match.'],performance:['Sales Force Field Performance','Aggregated attendance timings, field working window, productivity strike rate, and newly onboarded outlets (excluding ZSMs).'],zsmCoaching:['ZSM Escalation & Defaulter Coaching Pack','Team exception breakdown per ZSM, LMS training gaps, and 1-click WhatsApp / Gemini AI coaching plans.'],tertiary:['In-Store Promoters & Tertiary Sales','B2C counter sell-out, promoter attendance, store audits, and field manager supervision.'],overview:['Daily compliance overview','Verify field activity against the agreed operating rules.'],employees:['Employee compliance register','Inspect employee-day compliance and evidence.'],travelRoute:['Travel Route · Employee Field Tour Map','Chronological geo-route from Attendance through Outlet Visits to EOD on an offline India map (States, Districts & Cities).'],collections:['Outlet collection register','Outlet-wise payment collections, receipts, modes, invoices, and employee recoveries.'],visits:['Outlet visit verification','Audit outlet identity, GPS proximity and repeated call records.'],attendance:['Attendance & EOD register','Review attendance, first/last call and EOD evidence.'],orders:['Calls & order reconciliation','Compare reported calls with order evidence in the outlet-level report.'],orderBook:['Order Book · Dec 26 Live Sheet & Sync','Exact Secondary Sales (Dec 26) replica calculated from non-rejected OrderReport rows, with 1-click write to Google Sheet.'],stockAudits:['Outlet stock audit','Check stock audit coverage, gift-set/0-1 rules, new-outlet exemptions, and separate tester audits.'],rules:['Rules configuration','Set and save the thresholds used by this dashboard.']};$('pageTitle').textContent=titles[view][0];$('pageSubtitle').textContent=titles[view][1];window.scrollTo({top:0,behavior:'instant'});if(_dirtyViews.has(view)&&model.daily){const f=filtered(),orders=view==='performance'||view==='orders'?currentOrders(f.daily,key($('searchFilter').value)):[];renderViewData(view,f,orders)}}
document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>{showView(b.dataset.view);if(typeof closeMobileSidebar==='function')closeMobileSidebar()}));document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>showView(b.dataset.goto)));
function closeMobileSidebar(){const sb=$('appSidebar'),bd=$('mobileNavBackdrop'),btn=$('mobileNavToggle');if(sb)sb.classList.remove('sidebar-open');if(bd)bd.classList.add('hidden');if(btn)btn.setAttribute('aria-expanded','false');if(typeof document!=='undefined'&&document.body)document.body.classList.remove('mobile-nav-lock')}
function openMobileSidebar(){const sb=$('appSidebar'),bd=$('mobileNavBackdrop'),btn=$('mobileNavToggle');if(sb)sb.classList.add('sidebar-open');if(bd)bd.classList.remove('hidden');if(btn)btn.setAttribute('aria-expanded','true');if(typeof document!=='undefined'&&document.body)document.body.classList.add('mobile-nav-lock')}
if($('mobileNavToggle'))$('mobileNavToggle').addEventListener('click',()=>{const open=$('appSidebar')?.classList.contains('sidebar-open');if(open)closeMobileSidebar();else openMobileSidebar()});
if($('mobileNavClose'))$('mobileNavClose').addEventListener('click',closeMobileSidebar);
if($('mobileNavBackdrop'))$('mobileNavBackdrop').addEventListener('click',closeMobileSidebar);
if(typeof document!=='undefined')document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('appSidebar')?.classList.contains('sidebar-open'))closeMobileSidebar()});
$('zoneFilterOptions').addEventListener('change',()=>{updateZoneButton();rerender()});$('zoneFilterButton').addEventListener('click',()=>{$('zoneFilterOptions').classList.toggle('hidden');updateZoneButton()});$('designationFilterOptions').addEventListener('change',()=>{updateDesignationButton();rerender()});$('designationFilterButton').addEventListener('click',()=>{$('designationFilterOptions').classList.toggle('hidden');updateDesignationButton()});document.addEventListener('click',e=>{if(!$('zoneFilter').contains(e.target))$('zoneFilterOptions').classList.add('hidden');if(!$('designationFilter').contains(e.target))$('designationFilterOptions').classList.add('hidden')});
['dateFromFilter','dateToFilter'].forEach(id=>$(id).addEventListener('input',rerender));['zsmFilter','managerFilter','employeeFilter','complianceFilter','empStatusFilter'].forEach(id=>{if($(id))$(id).addEventListener('change',rerender)});if($('tertiaryZsmFilter')){$('tertiaryZsmFilter').addEventListener('change',e=>{if($('zsmFilter'))$('zsmFilter').value=e.target.value;rerender()});}['searchFilter','employeeSearchFilter'].forEach(id=>$(id).addEventListener('input',()=>{clearTimeout(window._searchTimer);window._searchTimer=setTimeout(rerender,160)}));
function isoLocalDate(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
document.querySelectorAll('[data-date-preset]').forEach(btn=>btn.addEventListener('click',()=>{const today=new Date(),preset=btn.dataset.datePreset;let from=new Date(today),to=new Date(today);if(preset==='yesterday'){from.setDate(from.getDate()-1);to=new Date(from)}else if(preset==='last7')from.setDate(from.getDate()-6);else if(preset==='month')from.setDate(1);$('dateFromFilter').value=isoLocalDate(from);$('dateToFilter').value=isoLocalDate(to);rerender()}));
function rerender(){syncFilterOptions();const f=filtered(),orders=currentOrders(f.daily,key($('searchFilter').value));markViewsDirty();renderViewData('overview',f,orders);if(state.view&&state.view!=='overview')renderViewData(state.view,f,orders)}
function formatDDMonYYYY(dStr){
  if(!dStr)return '';
  const MONTHS_SHORT=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const m=String(dStr).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if(m){
    const mon=MONTHS_SHORT[parseInt(m[2],10)-1]||'Mon';
    return `${m[3].padStart(2,'0')}-${mon}-${m[1]}`;
  }
  const m2=String(dStr).match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if(m2){
    const mon=MONTHS_SHORT[parseInt(m2[2],10)-1]||'Mon';
    return `${m2[1].padStart(2,'0')}-${mon}-${m2[3]}`;
  }
  return dStr;
}

function getTertiaryExportData(){
  const {efes,sales}=efeTertiaryContext();
  const orders=validOrderRows();

  const ordersById=new Map();
  const ordersByName=new Map();
  for(const o of orders){
    const oid=String(val(o,'Outlet_ID','OutletId')||'').trim();
    const oname=key(val(o,'Outlet_Name','Outlet Name'));
    const amt=num(val(o,'Amount','Order_Amount','Order Amount'))||0;
    if(oid)ordersById.set(oid,(ordersById.get(oid)||0)+amt);
    if(oname)ordersByName.set(oname,(ordersByName.get(oname)||0)+amt);
  }

  const dateSet=new Set();
  for(const s of sales){
    const raw=(val(s,'Date and time of tertiary sale','Date','Sale Date','Created_Date')||'').split(' ')[0];
    const iso=dateISO(raw);
    if(iso&&/^\d{4}-\d{2}-\d{2}$/.test(iso))dateSet.add(iso);
  }
  const sortedIsoDates=Array.from(dateSet).sort();
  const dateHeaders=sortedIsoDates.map(d=>formatDDMonYYYY(d));

  const salesByPromoter=new Map();
  const storeCityMap=new Map();
  for(const e of efes){
    const city=val(e,'CITY NAME','City');
    const id1=String(val(e,'Outlet ID 1','OutletId')||'').trim();
    const id2=String(val(e,'Outlet ID 2')||'').trim();
    if(id1&&city)storeCityMap.set(id1,city);
    if(id2&&city)storeCityMap.set(id2,city);
  }

  for(const s of sales){
    const pname=val(s,'User name','User Name','Employee Name');
    const pk=canonicalEmployeeKey(pname);
    if(!salesByPromoter.has(pk)){
      salesByPromoter.set(pk,{
        total:0,
        byDate:{},
        rawName:pname,
        store:val(s,'Name of outlet','Outlet Name'),
        outletId:String(val(s,'Outlet ID','OutletId')||'').trim(),
        city:storeCityMap.get(String(val(s,'Outlet ID','OutletId')||'').trim())||''
      });
    }
    const amt=num(val(s,'Value of tertiary sales at MRP','Amount'))||0;
    const raw=(val(s,'Date and time of tertiary sale','Date')||'').split(' ')[0];
    const iso=dateISO(raw);
    const p=salesByPromoter.get(pk);
    p.total+=amt;
    if(iso)p.byDate[iso]=(p.byDate[iso]||0)+amt;
  }

  const headers=[
    'Employee Name',
    'EFE Code',
    'Status (Active / Inactive)',
    'Outlet Name',
    'City',
    'ASM / ZSM',
    'Supervisor',
    'Secondary Order Amount',
    'Total Tertiary Sale',
    ...dateHeaders
  ];

  const rows=[];
  const seenKeys=new Set();
  let matchedEmployeesCount=0;
  let totalTertiarySale=0;
  let totalAssignedStoreSecondary=0;

  for(const e of efes){
    const name=val(e,'Name of the Employee','Employee','Name');
    if(!name)continue;
    const pk=canonicalEmployeeKey(name);
    seenKeys.add(pk);

    const code=val(e,'EFE Code','Code')||'';
    const status=val(e,'Status')||'Active';
    const store=val(e,'OUTLET NAME','Store','Outlet Name')||'';
    const city=val(e,'CITY NAME','City')||'';
    const asm=val(e,'ASM / ASE','ASM / ZSM','ASM')||'';
    const sup=val(e,'SUPERVISOR','Supervisor')||'';

    const id1=String(val(e,'Outlet ID 1','OutletId')||'').trim();
    const id2=String(val(e,'Outlet ID 2')||'').trim();
    const normStore=key(store);

    let secOrderAmt=0;
    if(id1&&id1!=='0'&&ordersById.has(id1))secOrderAmt=ordersById.get(id1);
    else if(id2&&id2!=='0'&&ordersById.has(id2))secOrderAmt=ordersById.get(id2);
    else if(normStore&&ordersByName.has(normStore))secOrderAmt=ordersByName.get(normStore);

    totalAssignedStoreSecondary+=secOrderAmt;

    const saleInfo=salesByPromoter.get(pk)||{total:0,byDate:{}};
    if(saleInfo.total>0)matchedEmployeesCount++;
    totalTertiarySale+=saleInfo.total;

    const dailyAmts=sortedIsoDates.map(d=>Math.round((saleInfo.byDate[d]||0)*100)/100);

    rows.push([
      name,
      code,
      status,
      store,
      city,
      asm,
      sup,
      Math.round(secOrderAmt*100)/100,
      Math.round(saleInfo.total*100)/100,
      ...dailyAmts
    ]);
  }

  let unmappedCount=0;
  for(const [pk,saleInfo] of salesByPromoter.entries()){
    if(!seenKeys.has(pk)){
      unmappedCount++;
      totalTertiarySale+=saleInfo.total;
      const oid=saleInfo.outletId;
      const normStore=key(saleInfo.store);
      let secOrderAmt=0;
      if(oid&&oid!=='0'&&ordersById.has(oid))secOrderAmt=ordersById.get(oid);
      else if(normStore&&ordersByName.has(normStore))secOrderAmt=ordersByName.get(normStore);

      const dailyAmts=sortedIsoDates.map(d=>Math.round((saleInfo.byDate[d]||0)*100)/100);

      rows.push([
        saleInfo.rawName,
        'Unmapped',
        'Unmapped',
        saleInfo.store||'Unmapped Outlet',
        saleInfo.city||'',
        '',
        '',
        Math.round(secOrderAmt*100)/100,
        Math.round(saleInfo.total*100)/100,
        ...dailyAmts
      ]);
    }
  }

  const minDate=sortedIsoDates[0]?formatDDMonYYYY(sortedIsoDates[0]):'—';
  const maxDate=sortedIsoDates.at(-1)?formatDDMonYYYY(sortedIsoDates.at(-1)):'—';

  const summary=[
    [],
    ['Tertiary Sales Report - Summary'],
    ['Source file','Teritary_Sales.csv'],
    ['Employee master','EFE_Employee.csv'],
    ['Secondary orders file','OrderReport.csv'],
    ['Reporting period',`${minDate} to ${maxDate}`],
    ['Tertiary sales records',sales.length],
    ['Employee master records',efes.length],
    ['Employees matched to sales',matchedEmployeesCount],
    ['Unmapped sales rows',unmappedCount],
    ['Total tertiary sale at MRP',Math.round(totalTertiarySale)],
    ['Total secondary orders for assigned stores',Math.round(totalAssignedStoreSecondary)],
    ['Note','Employee details are sourced from EFE_Employee.csv. Secondary order amounts are matched from OrderReport.csv. Unmatched sales are retained with EFE Code = Unmapped.']
  ];

  return {headers,rows:[...rows,...summary]};
}

function getXlsxHelper(){
  return (typeof FieldPulseXlsx!=='undefined'&&FieldPulseXlsx)||(typeof window!=='undefined'&&window.FieldPulseXlsx)||null;
}

function buildEfeComplianceXlsxSheets(){
  const xlsx=getXlsxHelper();
  const S=xlsx?xlsx.STYLES:{};
  const exp=getEfeComplianceExportData();
  const act=getEfeActivityExportData();
  const c=(v,s)=>({v,s});

  // Sheet 1: Summary + Employee-Wise with color coding
  const sh1Rows=[];
  exp.summaryRowsRaw.forEach((r,idx)=>{
    if(idx===0){
      sh1Rows.push([c(r[0],S.BANNER_NAVY),...new Array(exp.headers.length-1).fill(c('',S.BANNER_NAVY))]);
    }else if(idx===1){
      sh1Rows.push([c(r[0],S.SUBTITLE),...new Array(exp.headers.length-1).fill(c('',S.SUBTITLE))]);
    }else if(idx===2){
      sh1Rows.push([]);
    }else if(idx===3){
      sh1Rows.push([c(r[0],S.HEADER_DARK),c(r[1],S.HEADER_DARK)]);
    }else if(idx===12){
      sh1Rows.push([c(r[0],S.SUBTITLE),...new Array(exp.headers.length-1).fill(c('',S.SUBTITLE))]);
    }else if(idx===13){
      sh1Rows.push([c(r[0],S.BANNER_PURPLE),...new Array(exp.headers.length-1).fill(c('',S.BANNER_PURPLE))]);
    }else if(idx===14){
      sh1Rows.push([c(r[0],S.SUBTITLE),...new Array(exp.headers.length-1).fill(c('',S.SUBTITLE))]);
    }else{
      const lbl=String(r[0]||''),valCell=r[1];
      const isMoney=/gst|value/i.test(lbl);
      const vStyle=isMoney?S.INR_GREEN:S.SUMMARY_VAL;
      sh1Rows.push([c(lbl,S.SUMMARY_LABEL),c(typeof valCell==='number'?valCell:String(valCell??''),vStyle)]);
    }
  });

  sh1Rows.push(exp.headers.map(h=>c(h,S.HEADER_DARK)));

  exp.employeeRows.forEach((row,idx)=>{
    const baseStyle=idx%2===0?S.ROW_EVEN:S.ROW_ODD;
    // [code, name, city, sup, asm, masterStatus, bizomActive, tertSale, saleVal, stockAudit, attendance, attDays, missing]
    const ynStyle=v=>v==='Yes'?S.YES_GREEN:S.NO_RED;
    const msStyle=String(row[5]).toLowerCase()==='active'?S.YES_GREEN:S.NO_RED;
    const missTxt=String(row[12]||'');
    const missStyle=missTxt==='None'?S.LEFT_GREEN:(missTxt.split(',').length>=2?S.LEFT_RED:S.LEFT_AMBER);
    sh1Rows.push([
      c(row[0],S.INFO_BLUE),
      c(row[1],baseStyle),
      c(row[2],baseStyle),
      c(row[3],baseStyle),
      c(row[4],baseStyle),
      c(row[5],msStyle),
      c(row[6],ynStyle(row[6])),
      c(row[7],ynStyle(row[7])),
      c(Number(row[8]||0),Number(row[8]||0)>0?S.INR_GREEN:S.INR_ZERO),
      c(row[9],ynStyle(row[9])),
      c(row[10],ynStyle(row[10])),
      c(Number(row[11]||0),Number(row[11]||0)>0?S.INT_POS:S.INT_ZERO),
      c(missTxt,missStyle)
    ]);
  });

  const lastCol=xlsx?xlsx.colLetter(exp.headers.length-1):'M';
  const sheet1={
    name:'EFE Compliance',
    rows:sh1Rows,
    merges:[`A1:${lastCol}1`,`A2:${lastCol}2`,`A13:${lastCol}13`,`A14:${lastCol}14`,`A15:${lastCol}15`],
    freezeRow:16,
    colWidths:[13,28,16,22,22,14,18,15,20,18,14,15,34],
    rowHeights:{0:26,13:24,15:28}
  };

  // Sheet 2: Promoter Count Summary + Daily Yes/No Log
  const sh2Rows=[
    [c('EFE ACTIVITY COMPLIANCE — PROMOTER SUMMARY & DAILY YES / NO LOG',S.BANNER_NAVY),...new Array(act.headers.length-1).fill(c('',S.BANNER_NAVY))],
    act.headers.map(h=>c(h,S.HEADER_DARK))
  ];
  const colorYn=valStr=>valStr==='Yes'?S.YES_GREEN:valStr==='No'?S.NO_RED:S.ROW_EVEN;
  act.rows.forEach((row,idx)=>{
    if(!row||!row.length){sh2Rows.push([]);return}
    const baseStyle=idx%2===0?S.ROW_EVEN:S.ROW_ODD;
    if(row[0]==='TOTAL / KPI COUNT'){
      sh2Rows.push(row.map(v=>c(v,S.SUMMARY_LABEL)));
      return;
    }
    sh2Rows.push(row.map((valCell,ci)=>{
      if(valCell==='Yes'||valCell==='No')return c(valCell,colorYn(valCell));
      if(ci===15&&typeof valCell==='number')return c(valCell,valCell>0?S.INR_GREEN:S.INR_ZERO);
      if(ci===18){
        const str=String(valCell||'');
        if(str.includes('100%')||str==='4 / 4')return c(str,S.YES_GREEN);
        if(str.startsWith('0'))return c(str,S.NO_RED);
        return c(str,S.WARN_AMBER);
      }
      return c(valCell,baseStyle);
    }));
  });

  const lastCol2=xlsx?xlsx.colLetter(act.headers.length-1):'U';
  const sheet2={
    name:'Daily Activity Log',
    rows:sh2Rows,
    merges:[`A1:${lastCol2}1`],
    freezeRow:2,
    colWidths:[18,14,12,26,12,16,20,20,20,13,12,16,12,16,12,12,16,16,12,16,18],
    rowHeights:{0:26,1:28}
  };

  return [sheet1,sheet2];
}

function buildTertiarySalesXlsxSheets(){
  const xlsx=getXlsxHelper();
  const S=xlsx?xlsx.STYLES:{};
  const exp=getTertiaryExportData();
  const t=model.tertiary||{sales:[]};
  const c=(v,s)=>({v,s});

  // Sheet 1: Tertiary GT Matrix (preserving exact summary rows at bottom)
  const splitBlank=exp.rows.findIndex(r=>!r||r.length===0);
  const dataRows=splitBlank===-1?exp.rows:exp.rows.slice(0,splitBlank);
  const summaryRows=splitBlank===-1?[]:exp.rows.slice(splitBlank+1);
  const sh1Rows=[
    [c('TERTIARY GT MATRIX REPORT — IN-STORE PROMOTERS & STORE SALES',S.BANNER_PURPLE),...new Array(exp.headers.length-1).fill(c('',S.BANNER_PURPLE))],
    exp.headers.map(h=>c(h,S.HEADER_PURPLE))
  ];
  dataRows.forEach((row,idx)=>{
    const baseStyle=idx%2===0?S.ROW_EVEN:S.ROW_ODD;
    sh1Rows.push(row.map((cellVal,ci)=>{
      if(ci===1)return c(cellVal,cellVal==='Unmapped'?S.NO_RED:S.INFO_BLUE);
      if(ci===2)return c(cellVal,String(cellVal).toLowerCase()==='active'?S.YES_GREEN:S.NO_RED);
      if(ci>=7){
        const numVal=Number(cellVal||0);
        if(ci===8)return c(numVal,numVal>0?S.INR_PURPLE:S.INR_ZERO);
        if(ci===7)return c(numVal,numVal>0?S.INR_GREEN:S.INR_ZERO);
        return c(numVal,numVal>0?S.INR_PURPLE:S.INR_ZERO);
      }
      return c(cellVal,baseStyle);
    }));
  });
  sh1Rows.push([]);
  summaryRows.forEach((row,idx)=>{
    if(idx===0){
      sh1Rows.push([c(row[0],S.BANNER_NAVY),...new Array(exp.headers.length-1).fill(c('',S.BANNER_NAVY))]);
    }else{
      const isMoney=typeof row[1]==='number'&&/sale|amount|order/i.test(String(row[0]||''));
      sh1Rows.push([c(row[0],S.SUMMARY_LABEL),c(row[1],isMoney?S.INR_PURPLE:S.SUMMARY_VAL)]);
    }
  });
  const lastCol1=xlsx?xlsx.colLetter(exp.headers.length-1):'I';
  const sheet1={
    name:'Tertiary GT Matrix',
    rows:sh1Rows,
    merges:[`A1:${lastCol1}1`],
    freezeRow:2,
    colWidths:[26,13,14,26,15,20,20,18,18,...new Array(Math.max(0,exp.headers.length-9)).fill(14)],
    rowHeights:{0:26,1:28}
  };

  // Sheet 2: Filtered B2C Counter Transactions Log
  const from=$('dateFromFilter')?.value||'',to=$('dateToFilter')?.value||'';
  const searchStr=key($('searchFilter')?.value||'');
  const filteredSales=(t.sales||[]).filter(s=>(!from||s._date>=from)&&(!to||s._date<=to)&&(!searchStr||[s._promoter,s._outletName,s._outletId,s._brand,s._sku,s._category].some(x=>key(x).includes(searchStr))));
  const txHeaders=['Date & Time','Promoter','Outlet Counter','Outlet ID','Category','Brand','SKU Placed','Quantity','Unit MRP','Value at MRP'];
  const sh2Rows=[
    [c('TERTIARY COUNTER SELL-OUT TRANSACTIONS LOG (B2C)',S.BANNER_PURPLE),...new Array(txHeaders.length-1).fill(c('',S.BANNER_PURPLE))],
    txHeaders.map(h=>c(h,S.HEADER_PURPLE))
  ];
  filteredSales.forEach((s,idx)=>{
    const baseStyle=idx%2===0?S.ROW_EVEN:S.ROW_ODD;
    sh2Rows.push([
      c(s._dateTime,baseStyle),
      c(s._promoter,baseStyle),
      c(s._outletName,baseStyle),
      c(s._outletId,S.INFO_BLUE),
      c(s._category||'EFE OUTLET',baseStyle),
      c(s._brand||'—',baseStyle),
      c(s._sku,baseStyle),
      c(s._qty,s._qty>0?S.INT_POS:S.INT_ZERO),
      c(Math.round(s._mrp),S.SUMMARY_VAL),
      c(Math.round(s._amount),s._amount>0?S.INR_PURPLE:S.INR_ZERO)
    ]);
  });
  const sheet2={
    name:'Tertiary Transactions',
    rows:sh2Rows,
    merges:['A1:J1'],
    freezeRow:2,
    colWidths:[20,24,28,12,16,14,34,12,14,16],
    rowHeights:{0:26,1:28}
  };

  return [sheet1,sheet2];
}

function downloadEfeComplianceXlsx(){
  const xlsx=getXlsxHelper();
  if(!xlsx){downloadEfeComplianceCsv();return}
  const sheets=buildEfeComplianceXlsxSheets();
  const fname=`efe_employee_compliance_${new Date().toISOString().slice(0,10)}.xlsx`;
  xlsx.downloadXlsx(fname,sheets);
  if(typeof showToast==='function')showToast(`✓ Downloaded color-coded Excel: ${fname}`);
}

function downloadTertiarySalesXlsx(){
  const xlsx=getXlsxHelper();
  if(!xlsx){const exp=getTertiaryExportData();const csv=[exp.headers,...exp.rows].map(r=>r.map(x=>`"${String(x??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}),u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=`bizom_tertiary_${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(u);return}
  const sheets=buildTertiarySalesXlsxSheets();
  const fname=`tertiary_gt_sales_${new Date().toISOString().slice(0,10)}.xlsx`;
  xlsx.downloadXlsx(fname,sheets);
  if(typeof showToast==='function')showToast(`✓ Downloaded color-coded Excel: ${fname}`);
}

function downloadEfeComplianceCsv(){
  const exp=getEfeComplianceExportData();
  const csv=exp.rows.map(r=>r.map(x=>`"${String(x??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`efe_employee_compliance_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();URL.revokeObjectURL(url);
  if(typeof showToast==='function')showToast(`✓ Downloaded EFE Compliance CSV (${exp.employeeRows.length} employees)`);
}

function getEfeComplianceExportData(){
  const {efes,efeNameKeys}=efeTertiaryContext();
  const t=model.tertiary||{activityLogs:[]};
  const from=$('dateFromFilter')?.value||'',to=$('dateToFilter')?.value||'';
  const zsm=$('tertiaryZsmFilter')?.value||$('zsmFilter')?.value||'all',manager=$('managerFilter')?.value||'all',empStatus=selectedEmpStatus();
  const searchStr=key($('searchFilter')?.value||'');

  const actLogs=(t.activityLogs||[]).filter(a=>(!from||a._date>=from)&&(!to||a._date<=to));
  const datesInScope=actLogs.map(a=>a._date).filter(Boolean).sort();
  const minDate=from||datesInScope[0]||'';
  const maxDate=to||datesInScope.at(-1)||'';
  const fmtPeriodDate=iso=>iso?formatDDMonYYYY(iso).replace(/-/g,' '):'—';
  const periodStr=(minDate||maxDate)?`${fmtPeriodDate(minDate)} – ${fmtPeriodDate(maxDate)}`:'All Dates';

  const logsByEfe=new Map();
  for(const a of actLogs){
    const pk=a._pk||canonicalEmployeeKey(a._name);
    if(!logsByEfe.has(pk))logsByEfe.set(pk,[]);
    logsByEfe.get(pk).push(a);
  }

  const efeOutletIds=new Set();
  for(const e of efes){
    const id1=String(val(e,'Outlet ID 1','OutletId')||'').trim();
    const id2=String(val(e,'Outlet ID 2')||'').trim();
    if(id1&&id1!=='0')efeOutletIds.add(id1);
    if(id2&&id2!=='0')efeOutletIds.add(id2);
  }
  const efeUserIds=new Set();
  for(const r of (state.performance||[])){
    const uc=(val(r,'Username','User_ID')||'').trim().toUpperCase();
    const uid=String(val(r,'User_id','User_ID')||'').trim();
    if(uc.startsWith('EFE')&&uid)efeUserIds.add(uid);
  }

  const mgrAuditOutlets=new Set();
  for(const r of (state.stockAudits||[])){
    const d=dateISO(val(r,'Date','For_Date'));
    if((from&&d<from)||(to&&d>to))continue;
    const uName=val(r,'User_Name','User Name','Employee Name');
    const uid=String(val(r,'User_Id','User_ID')||'').trim();
    if(efeUserIds.has(uid)||efeNameKeys.has(canonicalEmployeeKey(uName)))continue;
    const oid=String(val(r,'Outlet_Id','Outlet_ID','Outlet ID')||'').trim();
    const cat=val(r,'Outlet_Category','Category');
    if((oid&&efeOutletIds.has(oid))||/efe/i.test(cat||'')){
      if(oid)mgrAuditOutlets.add(oid);
    }
  }

  const filteredEfes=efes.filter(e=>{
    const name=val(e,'Name of the Employee','Employee','Name');
    if(!name)return false;
    const code=(val(e,'EFE Code','EFE_Code','Code')||'').trim();
    const sup=canonicalEmployeeName(val(e,'SUPERVISOR','Supervisor'))||val(e,'SUPERVISOR','Supervisor')||'';
    const asm=canonicalEmployeeName(val(e,'ASM / ASE','ASM / ZSM','ASM','ASM/ZSM'))||val(e,'ASM / ASE','ASM / ZSM','ASM','ASM/ZSM')||'';
    const zsmVal=canonicalZsmName(val(e,'RSM / ZSM','RSM_ZSM','ZSM'))||val(e,'RSM / ZSM','RSM_ZSM','ZSM')||'';
    const st=val(e,'Status')||'Active';
    if(zsm!=='all'&&canonicalEmployeeKey(zsmVal)!==canonicalEmployeeKey(zsm))return false;
    if(manager!=='all'&&canonicalEmployeeKey(sup)!==canonicalEmployeeKey(manager)&&canonicalEmployeeKey(asm)!==canonicalEmployeeKey(manager))return false;
    if(empStatus!=='all'){
      const isAct=st.toLowerCase()==='active';
      if(empStatus==='Active'&&!isAct)return false;
      if(empStatus==='Resigned'&&isAct)return false;
    }
    if(searchStr&&![code,name,val(e,'OUTLET NAME'),val(e,'CITY NAME'),sup,asm].some(x=>key(x).includes(searchStr)))return false;
    return true;
  }).sort((a,b)=>(val(a,'EFE Code','Code')||'').localeCompare(val(b,'EFE Code','Code')||''));

  let activeInMaster=0,withActivity=0,withoutActivity=0,withTertiarySales=0,withStockAudit=0,withAttendance=0,noAttButActive=0,totalSalesMrp=0;
  const employeeRows=[];
  for(const e of filteredEfes){
    const code=(val(e,'EFE Code','EFE_Code','Code')||'').trim();
    const name=val(e,'Name of the Employee','Employee','Name');
    const city=val(e,'CITY NAME','City')||'—';
    const sup=canonicalEmployeeName(val(e,'SUPERVISOR','Supervisor'))||val(e,'SUPERVISOR','Supervisor')||'—';
    const asm=canonicalEmployeeName(val(e,'ASM / ASE','ASM / ZSM','ASM','ASM/ZSM'))||val(e,'ASM / ASE','ASM / ZSM','ASM','ASM/ZSM')||'—';
    const masterStatus=val(e,'Status')||'Active';
    if(masterStatus.toLowerCase()==='active')activeInMaster++;
    const pk=canonicalEmployeeKey(name);
    const logs=logsByEfe.get(pk)||[];
    const attDays=logs.filter(x=>x._attendance).length;
    const hasAtt=attDays>0;
    const hasStock=logs.some(x=>x._stockAudit);
    const saleVal=Math.round(logs.reduce((s,x)=>s+(x._saleAmount||0),0));
    const hasSale=logs.some(x=>x._sale)||saleVal>0;
    const hasAny=hasAtt||hasStock||hasSale;
    if(hasAny)withActivity++;else withoutActivity++;
    if(hasSale){withTertiarySales++;totalSalesMrp+=saleVal}
    if(hasStock)withStockAudit++;
    if(hasAtt)withAttendance++;
    else if(hasSale||hasStock)noAttButActive++;
    const missing=[];
    if(!hasSale)missing.push('Tertiary sales');
    if(!hasStock)missing.push('Stock audit');
    if(!hasAtt)missing.push('Attendance');
    employeeRows.push([
      code,
      name,
      city,
      sup,
      asm,
      masterStatus,
      hasAny?'Yes':'No',
      hasSale?'Yes':'No',
      saleVal,
      hasStock?'Yes':'No',
      hasAtt?'Yes':'No',
      attDays,
      missing.length?missing.join(', '):'None'
    ]);
  }

  const attSummaryVal=noAttButActive>0?`${withAttendance} (${noAttButActive} ${noAttButActive===1?'has':'have'} system issue)`:String(withAttendance);
  const summaryRowsRaw=[
    ['EFE EMPLOYEE COMPLIANCE — SUMMARY','',''],
    [`Period: ${periodStr}`,'',''],
    ['','',''],
    ['Summary','Employees / Value',''],
    ['Total on-field employees',filteredEfes.length,''],
    ['Active in Bizom / employee master',activeInMaster,''],
    ['With activity',`${withActivity}(${withoutActivity} without any activity)`,''],
    ['With tertiary sales',withTertiarySales,''],
    ['Stock audited by EFE',withStockAudit,''],
    ['Attendance recorded',attSummaryVal,''],
    ['Tertiary sales value (MRP) with GST',totalSalesMrp,''],
    ['without gst',Math.round((totalSalesMrp/1.18)*100)/100,''],
    [`${mgrAuditOutlets.size} store audits done by : respective ASE / ASM / SO in bizom .`,'',''],
    ['EFE EMPLOYEE COMPLIANCE — EMPLOYEE-WISE','','','','','','','','','','','',''],
    [`Period: ${periodStr} | Missing Activities lists reports with no matching evidence.`,'','','','','','','','','','','','']
  ];
  const headers=['EFE Code','Employee Name','City','Supervisor','ASM / ZSM','Master Status','Bizom Active (Any Activity)','Tertiary Sales','Tertiary Sales Value (MRP)','Stock Audit Evidence','Attendance','Attendance Days','Missing Activities'];
  return {headers,employeeRows,summaryRowsRaw,rows:[...summaryRowsRaw,headers,...employeeRows],summary:{totalOnField:filteredEfes.length,activeInMaster,withActivity,withoutActivity,withTertiarySales,withStockAudit,withAttendance,noAttButActive,totalSalesMrp,withoutGst:totalSalesMrp/1.18,mgrAuditStores:mgrAuditOutlets.size,periodStr}};
}

function getEfeActivityExportData(){
  const actData=getFilteredEfeActivity('');
  const st=actData.stats;
  const headers=['Record Type','Date','EFE Code','Promoter Name','Duty Status','City','Store Counter','Supervisor','ASM / ZSM','Days / Total Done','Attendance','Attendance Count (Y/N)','Stock Audit','Stock Audit Count (Y/N)','Stock SKUs','Sale','Sale Count (Y/N)','Tertiary Sale (INR)','EOD','EOD Count (Y/N)','Done Count / Possible'];
  const summaryRows=actData.summary.map(p=>[
    'Promoter Summary',
    `${p._days} days`,
    p._code,
    p._name,
    p._status,
    p._city||'—',
    p._store||'—',
    p._supervisor||'—',
    p._asm||'—',
    `${p._days} days`,
    p._latestAtt?'Yes':'No',
    `${p._attYes} Yes / ${p._attNo} No`,
    p._latestStock?'Yes':'No',
    `${p._stockYes} Yes / ${p._stockNo} No`,
    p._stockSkus,
    p._latestSale?'Yes':'No',
    `${p._saleYes} Yes / ${p._saleNo} No`,
    Math.round(p._saleAmount),
    p._latestEod?'Yes':'No',
    `${p._eodYes} Yes / ${p._eodNo} No`,
    `${p._doneTotal} / ${p._possibleTotal} (${p._rate}%)`
  ]);
  const dailyRows=actData.logs.map(a=>[
    'Daily Yes/No Log',
    a._date,
    a._code,
    a._name,
    a._status,
    a._city||'—',
    a._store||'—',
    a._supervisorCanonical||'—',
    a._asmCanonical||'—',
    '1 day',
    a._attendance?'Yes':'No',
    a._attendance?'1 Yes / 0 No':'0 Yes / 1 No',
    a._stockAudit?'Yes':'No',
    a._stockAudit?'1 Yes / 0 No':'0 Yes / 1 No',
    a._stockSkus,
    a._sale?'Yes':'No',
    a._sale?'1 Yes / 0 No':'0 Yes / 1 No',
    Math.round(a._saleAmount),
    a._eod?'Yes':'No',
    a._eod?'1 Yes / 0 No':'0 Yes / 1 No',
    `${a._doneCount} / 4`
  ]);
  const tot=['TOTAL / KPI COUNT','','',`${st.efeCount} EFEs`,'','','','','',`${st.daysCount} EFE-days`,'Attendance',`${st.attYes} Yes / ${st.attNo} No`,'Stock Audit',`${st.stockYes} Yes / ${st.stockNo} No`,st.stockSkus,'Sale',`${st.saleYes} Yes / ${st.saleNo} No`,st.saleAmt,'EOD',`${st.eodYes} Yes / ${st.eodNo} No`,`${st.doneTotal} / ${st.possibleTotal}`];
  return {headers,rows:[tot,...summaryRows,[],...dailyRows]};
}

$('resetFilters').addEventListener('click',()=>{$('dateFromFilter').value='';$('dateToFilter').value='';clearZoneSelection();clearDesignationSelection();['zsmFilter','tertiaryZsmFilter','managerFilter','employeeFilter','complianceFilter'].forEach(id=>{if($(id))$(id).value='all'});if($('empStatusFilter'))$('empStatusFilter').value='Active';$('searchFilter').value='';$('employeeSearchFilter').value='';rerender()});
$('exportBtn').addEventListener('click',()=>{const f=filtered();let headers=[],rows=[];if(state.view==='travelRoute'&&typeof getTravelRouteExportData==='function'){const exp=getTravelRouteExportData();headers=exp.headers;rows=exp.rows}else if(state.view==='employeeRegister'){headers=['Employee / Promoter','Bizom Code / ID','Channel','Designation / Role','Zone','State & City','Beat / Store Counter','Supervisor / ASM','ZSM / Head','Status','Resignation Date','Resignation Reason','Exit Remarks','Activity in Reports'];const list=getMasterRosterList();rows=list.map(r=>[r.name,r.code,r.channel,r.designation,r.zone,r.location,r.storeOrBeat,r.supervisor,r.zsm,r.status,r.resignDate||'',r.resignReason||'',r.resignRemarks||'',r.activitySummary||''])}else if(state.view==='visits'){headers=['Date','Source row ID','User','Employee','Outlet ID','Outlet','Outlet Category','Newly Created','Start Call GPS','Start Call Dist (m)','Order Call GPS','Order Call Dist (m)','Order Geo Status','Verified Proximity (m)','Grade','Call Type','Physical Verification Verdict','Start Time','End Time','Duration','City','State','Order ID','Order Amount'];rows=f.visits.map(v=>[v._date,v._sourceId,v._user,v._name,v._outletId,v._outletName,v._outletCategory||'General',v._isNewOutlet?'Yes':'No',v._callCoord||'',v._startDist!==null?Math.round(v._startDist):'',v._orderCoord||'',v._orderDist!==null?Math.round(v._orderDist):'',v._orderGeoStatus||'',v._distance===null?'':Math.round(v._distance),v._grade,v._callType,v._callType==='Physical'?'Confirmed physical visit (≤100m)':(v._callType==='Telephonic'?'Telephonic call (>100m / remote)':'Unverified'),v._start,v._end,v['Time_Spent_hh:mm:ss'],v._city,v._state,v._orderId,v._orderAmount??''])}else if(['overview','employees'].includes(state.view)){headers=['Date','Zone','ZSM','Employee name','Employment Status','Attendance Time','First Call','Nearby unique outlets','Confirmed physical outlets','Order Amount (INR)','Total calls for day','Productive calls','Collection Amount (INR)','Collection Receipts','Overall rating','Daily score'];rows=f.daily.map(d=>[d._date,d._zone,d._zsm||'',`${d._name}${d._user?` (${d._user})`:''}${d._manager?` · ${d._manager}`:''}`,d._empStatus||'Active',d._attendanceTime,d._firstCall,d._visitCount,d._verifiedPhysicalCount,d._orderReportAmount||0,d._totalCalls??'',d._productive??'',d._collectionAmount||0,d._collectionCount||0,`${d._compliance}${d._exceptions.length?` · ${d._exceptions.join('; ')}`:''}`,ratingFor(d).label+(ratingFor(d).score===null?'':` (${ratingFor(d).score}%)`)])}else if(state.view==='stockAudits'){headers=['Date','Audit time','Zone','Employee','User ID','Outlet ID','Outlet','Outlet Category','Unique SKUs','Quantity available','Audit status','SKU details','Tester SKUs','Tester Qty','Tester Details'];rows=f.daily.flatMap(d=>{const req=(d._stockAuditOutlets||[]).map(({visit,audit})=>[d._date,audit?audit._time:visit._start,d._zone,d._name,d._user,visit._outletId,visit._outletName,visit._outletCategory||'General',audit?audit._skuCount:0,audit?audit._quantity:'',!state.loaded.stockAudits?'Missing':!audit?'Missing':audit._status,audit?audit._skuSummary:'',audit?audit._testerCount:0,audit?audit._testerQuantity:'',audit?audit._testerSummary:'']);const ext=(d._stockAuditNewOutlets||[]).map(({visit,audit})=>[d._date,audit?audit._time:visit._start,d._zone,d._name,d._user,visit._outletId,visit._outletName+' (NEW)',visit._outletCategory||'General',audit?audit._skuCount:0,audit?audit._quantity:'','Not required (New outlet)',audit?audit._skuSummary:'',audit?audit._testerCount:0,audit?audit._testerQuantity:'',audit?audit._testerSummary:'']);return [...req,...ext]})}else if(state.view==='orders'){headers=['Order date','Order ID','Employee','User ID','Zone','Outlet ID','Outlet','Order time','SKU lines','Quantity','Order amount','Order state','Fulfilment status','Call ID','Products'];rows=currentOrders(f.daily,key($('searchFilter').value)).map(o=>[o._date,o._id,o._name,o._user,o._zone,o._outletId,o._outlet,o._time,o._lines,o._qty,o._amount,o._state,o._fulfilled,o._callId,o._skus.join('; ')])}else if(state.view==='performance'){headers=['Rank','Employee','User ID','Employment Status','Zone','Designation','ZSM','Manager','Active Days','Total Days','Attendance Rate (%)','Avg Attendance Time','Avg First Call Time','Avg Last Call Time','Avg Working Window','Productive Calls (PC)','Total Calls (TC)','Productivity Strike Rate (%)','Avg PC / Active Day','New Outlets Onboarded','New Outlet Visits','Confirmed Physical Visits','Avg Physical Visits / Day','Secondary Orders (B2B)','Secondary Order Amount (INR)','Stock Audit Status','Valid Audit Outlets','Required Audit Outlets','Invalid Audit Outlets','Missing Audit Outlets','New Outlets Exempt','Tester SKUs Audited','Collections Recovered (INR)','Collection Receipts','Overall Status','Period Compliance Score (%)','On-Duty Compliance Score (%)'];const perfs=allPerformanceRecords(f.daily,f.visits,currentOrders(f.daily,key($('searchFilter').value)));rows=perfs.map((r,idx)=>[idx+1,r.name,r.user,r.empStatus||'Active',r.zone,r.designation,r.zsm||'',r.manager||'',r.activeDays,r.totalDays,r.attendanceRate,r.avgAtt,r.avgFirst,r.avgLast,r.avgWindow,r.totalPC,r.totalTC,`${r.prodRate}%`,r.avgPC,r.newOutletsCount,r.newOutletVisits,r.totalPhys,r.avgPhys,r.totalOrderCount,Math.round(r.totalOrderAmount),r.stockAuditStatus||'N/A',r.stockValidOutlets||0,r.stockReqOutlets||0,r.stockInvalidOutlets||0,r.stockMissingOutlets||0,r.stockNewExemptOutlets||0,r.testerAuditSkus||0,r.totalCol,r.colCount,r.ratingLabel,`${r.periodScore}%`,`${r.activeAvgScore}%`])}else if(state.view==='collections'){headers=['Date','Employee','User ID','Zone','ZSM','Outlet ID','Outlet','Outlet Category','Collection Amount','Bill No','Invoice ID','Bill Amount','Pending Amount','Discount Given','Payment Mode','Distributor','Beat'];rows=currentCollections(f.daily,key($('searchFilter').value)).map(c=>[c._date,c._name,c._userId||'',c._zone||'',c._zsm||'',c._outletId||'',c._outletName||'',c._outletCategory||'General',c._amount,c._billNo||'',c._invoiceId||'',c._billAmount||'',c._pending||'',c._discount||'',c._mode||'Cash',c._distributor||'',c._beat||''])}else if(state.view==='attendance'){headers=['Date','Employee','Zone','Attendance','Attendance time','Approx. attendance locality / coords','First call','First call location / city','Last call','Last call location / city','EOD time','EOD remarks','Approx. EOD locality / coords','EOD status'];rows=f.daily.map(d=>[d._date,`${d._name} (${d._user})`,d._zone,d._attendance,timeDisplay(d._attendanceTime),d._attendanceCity||d._attendanceLocation,d._firstCall?timeDisplay(d._firstCall):'',d._firstCallCity||d._firstCallLocation||'',d._lastCall?timeDisplay(d._lastCall):'',d._lastCallCity||d._lastCallLocation||'',timeDisplay(d._eod),d._eodComment,d._eodCity||d._eodLocation,d._eod?'Compliant':'Data issue'])}else if(state.view==='orderBook'){downloadOrderBookXlsx();return}else if(state.view==='tertiary'){if(state.tertTab==='activity'){downloadEfeComplianceXlsx();return}downloadTertiarySalesXlsx();return}else if(state.view==='rules'){headers=['Category','Parameter','Value','Unit / Target'];rows=[['Daily Scorecard Model','Attendance on-time points',POINT_RULES.attPoints||25,'points'],['Daily Scorecard Model','First-call on-time points',POINT_RULES.firstCallPoints||25,'points'],['Daily Scorecard Model','Productive call (≥1 order) points',POINT_RULES.prodPoints||25,'points'],['Daily Scorecard Model',`Valid stock audit (≥${RULES.stockAuditMinSkus||3} SKUs) points`,POINT_RULES.stockPoints||10,'points'],['Daily Scorecard Model','EOD report submitted points',POINT_RULES.eodPoints||10,'points'],['Daily Scorecard Model','Consistency / avg bonus points',POINT_RULES.bonusPoints||5,'points'],['Daily Rating Tiers','Excellent rating cutoff',RATING_RULES.excellent||100,'% (min '+(RATING_RULES.excellentProductiveTarget||2)+' PC)'],['Daily Rating Tiers','Good rating cutoff',RATING_RULES.good||75,'%'],['Daily Rating Tiers','Moderate rating cutoff',RATING_RULES.moderate||50,'% (below is Bad)'],['Performance Period Cutoffs','Absent attendance rate cutoff',PERIOD_RULES.absentAttendanceRate||25,'% attendance'],['Performance Period Cutoffs','Period Excellent cutoff',PERIOD_RULES.periodExcellent||70,'% period score'],['Performance Period Cutoffs','Period Good cutoff',PERIOD_RULES.periodGood||55,'% period score'],['Performance Period Cutoffs','Period Moderate cutoff',PERIOD_RULES.periodModerate||40,'% period score'],['Field Operating Targets & Proximity','Attendance target time',clockLabel(RULES.attendanceTarget||630),'target start'],['Field Operating Targets & Proximity','Attendance grace cutoff',clockLabel(RULES.attendanceGrace||635),'grace end'],['Field Operating Targets & Proximity','First call target time',clockLabel(RULES.firstCallTarget||660),'target first call'],['Field Operating Targets & Proximity','First call grace cutoff',clockLabel(RULES.graceEnd||690),'grace end'],['Field Operating Targets & Proximity','Daily physical visit target',RULES.visitTarget,'visits/day'],['Field Operating Targets & Proximity','Daily productive call target',RULES.productiveTarget,'orders/day'],['Field Operating Targets & Proximity','Min SKUs per stock audit',RULES.stockAuditMinSkus||3,'SKUs/outlet'],['Field Operating Targets & Proximity','Gold proximity radius',RULES.goldMax,'metres'],['Field Operating Targets & Proximity','Silver proximity radius',RULES.silverMax,'metres'],['Field Operating Targets & Proximity','Copper review radius',RULES.copperMax,'metres'],['Field Operating Targets & Proximity','Possible duplicate call window',RULES.duplicateMinutes,'minutes'],['Field Operating Targets & Proximity','Newly created outlet window',RULES.newOutletDays||30,'days']]}else{headers=['Date','Employee','Zone','Total calls reported','Productive reported','Non-productive reported','Telephonic reported','Distinct order IDs in visit log','Order IDs','Order-flagged call rows','Outlet-log amount','Performance-report value','Productivity rule'];rows=f.daily.map(d=>{const outletOrders=d._allVisits.filter(v=>v._orderFlag),ids=[...new Set(outletOrders.map(v=>v._orderId).filter(x=>x&&x!=='0'))],reportedAmt=d._raw?num(val(d._raw,'Order_Amount','Retailer Order Value','Order_fulfillment_value','Secondary Value','Ordervalue')||val(d._attendanceRaw,'Ordervalue')):null;return [d._date,`${d._name} (${d._user})`,d._zone,d._totalCalls??'',d._productive??'',d._nonproductive??'',d._telephonic??'',ids.length,ids.join(', '),outletOrders.length,d._orderAmount||'',reportedAmt??'',d._productive===null?'Not reported':d._productive>=RULES.productiveTarget?'Meets minimum':'Below minimum']})}const csv=[headers,...rows].map(r=>r.map(x=>`"${String(x??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`bizom_${state.view}_${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(url)});
function getGSheetHelper(){
  return (typeof FieldPulseGSheet!=='undefined'&&FieldPulseGSheet)||(typeof window!=='undefined'&&window.FieldPulseGSheet)||null;
}

function getDec26PayloadFromState(scope='all'){
  const gs=getGSheetHelper();
  if(!gs)return null;
  const from=scope==='filtered'?($('dateFromFilter')?.value||''):'';
  const to=scope==='filtered'?($('dateToFilter')?.value||''):'';
  return gs.buildDec26OrderReportPayload(state.orders||[],{fromDate:from,toDate:to,canonicalNameFn:canonicalEmployeeName});
}

async function maybeAutoSyncDec26Sheet(ordersRows){
  const gs=getGSheetHelper();
  if(!gs||!ordersRows||!ordersRows.length)return '';
  const cfg=gs.loadConfig();
  if(!cfg.autoSyncOnOrderUpload||!cfg.webAppUrl)return '';
  try{
    const payload=gs.buildDec26OrderReportPayload(ordersRows,{canonicalNameFn:canonicalEmployeeName});
    payload.spreadsheetId=gs.extractSpreadsheetId(cfg.sheetUrl)||cfg.spreadsheetId;
    payload.tabName=cfg.tabName||'Dec 26';
    const res=await gs.pushToGoogleSheet(cfg.webAppUrl,payload);
    return ` · Google Sheet '${payload.tabName}' updated (${res.updatedCells} cells)`;
  }catch(err){
    console.warn('Google Sheet auto-sync skipped/failed:',err);
    return ` · Google Sheet auto-sync error: ${err.message}`;
  }
}

function renderGsheetPreview(){
  const gs=getGSheetHelper();
  if(!gs)return;
  const scope=$('gsheetScopeSelect')?.value||'all';
  const payload=getDec26PayloadFromState(scope);
  if(!payload)return;
  const periodLbl=payload.activeDates.length?`${formatDDMonYYYY(payload.activeDates[0])} – ${formatDDMonYYYY(payload.activeDates.at(-1))}`:'No dates in cycle';
  if($('gsheetPreviewSummary')){
    $('gsheetPreviewSummary').innerHTML=[
      kpi('Cycle Dates Matched',String(payload.activeDates.length),periodLbl,'#16a34a','#f0fdf4'),
      kpi('Secondary Total (With GST)',`₹${payload.totalAmount.toLocaleString('en-IN')}`,`${payload.includedRows} non-rejected OrderReport lines`,'#2563eb','#eff6ff'),
      kpi('Taxable Value (Ex-GST)',`₹${payload.totalTaxable.toLocaleString('en-IN')}`,`Matches Dec 26 Region Summary`,'#7c3aed','#f5f3ff'),
      kpi('Employees & Cells',`${payload.employeeSummaries.length} Active`,`${payload.cellUpdates.length} date cells to write`,'#0284c7','#e0f2fe')
    ].join('');
  }
  const unmEl=$('gsheetUnmatchedAlert');
  if(unmEl){
    if(payload.unmatchedEmployees.length){
      unmEl.classList.remove('hidden');
      unmEl.innerHTML=`<strong>Note:</strong> ${payload.unmatchedEmployees.length} OrderReport user(s) did not match Dec 26 G2:G40: ${payload.unmatchedEmployees.map(u=>`${esc(u.name)} (₹${u.amount.toLocaleString('en-IN')})`).join(', ')}`;
    }else{
      unmEl.classList.add('hidden');
    }
  }
  const wkBar=$('gsheetWeekCopyBar');
  if(wkBar){
    wkBar.innerHTML='<span class="muted" style="font-size:12px;font-weight:600;">Manual Copy-Paste (without Apps Script):</span>'+Object.values(payload.weekTsvBlocks).map(w=>`<button type="button" class="pill-filter ${w.hasData?'active':''}" data-copy-gs-week="W${w.week}" title="Copy Week ${w.week} values (${w.dates}) for range ${w.range}">📋 Copy Week ${w.week} (${w.range})</button>`).join('');
  }
  if($('gsheetPreviewTable')){
    const dateHeads=payload.scopeDateCols.map(c=>esc(c.label));
    const rows=payload.employeeSummaries.map(emp=>{
      const dCells=payload.scopeDateCols.map(c=>{
        const v=Math.round(emp.valuesByIso[c.iso]||0);
        return v>0?`<b>₹${v.toLocaleString('en-IN')}</b>`:'<span class="muted">—</span>';
      });
      return `<tr><td><b>R${emp.row}</b></td><td><span class="subtle-tag">${esc(emp.zone)}</span></td><td><div class="strong-cell">${esc(emp.name)}</div><div class="muted cell-sub">${esc(emp.desig)}</div></td><td><b>${emp.activeDays}</b></td><td><span class="dist-pill order-pill"><b>₹${emp.totalAmount.toLocaleString('en-IN')}</b></span></td>${dCells.map(x=>`<td>${x}</td>`).join('')}</tr>`;
    });
    $('gsheetPreviewTable').innerHTML=table(['Row','Zone','Sheet Employee (G)','Days','Cycle Total',...dateHeads],rows);
  }
}

function openGsheetSyncDialog(){
  const gs=getGSheetHelper(),dialog=$('gsheetSyncDialog');
  if(!gs||!dialog)return;
  const cfg=gs.loadConfig();
  if($('gsheetUrlInput'))$('gsheetUrlInput').value=cfg.sheetUrl||gs.DEFAULT_CONFIG.sheetUrl;
  if($('gsheetOpenLink'))$('gsheetOpenLink').href=cfg.sheetUrl||gs.DEFAULT_CONFIG.sheetUrl;
  if($('gsheetTabInput'))$('gsheetTabInput').value=cfg.tabName||'Dec 26';
  if($('gsheetWebAppUrlInput'))$('gsheetWebAppUrlInput').value=cfg.webAppUrl||'';
  if($('gsheetAutoSyncChk'))$('gsheetAutoSyncChk').checked=cfg.autoSyncOnOrderUpload!==false;
  if($('gsheetScriptPreview'))$('gsheetScriptPreview').textContent=gs.APPS_SCRIPT_CODE;
  renderGsheetPreview();
  if(!dialog.open&&typeof dialog.showModal==='function')dialog.showModal();
}

const OB_COL_WIDTHS=[
  {cls:'col-a',key:'zone',label:'Zone',type:'text'},
  {cls:'col-b',key:'state',label:'State',type:'text'},
  {cls:'col-c',key:'city',label:'City',type:'text'},
  {cls:'col-d',key:'sr',label:'Sr No',type:'num'},
  {cls:'col-e',key:'status',label:'Status',type:'text'},
  {cls:'col-f',key:'desig',label:'Designation',type:'text',leftHdr:true},
  {cls:'col-g',key:'name',label:'Employee',type:'text'}
];

function ensureObFilterState(){
  if(!state.obFilters){
    state.obFilters={colFilters:{},sortKey:null,sortDir:'asc',activeDatesOnly:false,freezePanes:true};
  }
  return state.obFilters;
}

function obCellValueForKey(r,colKey){
  if(colKey==='zone')return r.zone||'';
  if(colKey==='state')return r.state||'';
  if(colKey==='city')return r.city||'';
  if(colKey==='sr')return Number(r.sr||0);
  if(colKey==='status')return r.status||'';
  if(colKey==='desig')return r.desig||'';
  if(colKey==='name')return r.name||'';
  if(colKey==='prod5')return Number(r.prod5||0);
  if(colKey==='total')return Math.round(r.total||0);
  if(colKey==='target')return Math.round(r.target||0);
  if(colKey==='pct')return Number((r.pct||0).toFixed(1));
  if(String(colKey).startsWith('week:'))return Math.round(r.weeks[Number(colKey.split(':')[1])]||0);
  if(String(colKey).startsWith('day:'))return Math.round(r.days[colKey.slice(4)]||0);
  return '';
}

function obDisplayValue(val,type){
  if(type==='pct')return `${Number(val||0).toFixed(1)}%`;
  if(type==='num'){
    const n=Math.round(Number(val||0));
    return n===0?'0 (Blank)':n.toLocaleString('en-IN');
  }
  return String(val==null||val===''?'(Blanks)':val);
}

function obZoneRowClass(zone,isSummary=false){
  const k=key(zone);
  if(k.includes('west'))return 'bg-west';
  if(k.includes('east'))return 'bg-east';
  if(k.includes('south'))return isSummary?'bg-south-sum':'bg-south-main';
  if(k.includes('north'))return 'bg-north';
  return '';
}

let obActivePopoverCol=null;
function closeObFilterPopover(){
  const pop=$('obCellFilterPopover');
  if(pop)pop.classList.add('hidden');
  obActivePopoverCol=null;
}

function openObFilterPopover(colKey,colLabel,colType,anchorBtn){
  const pop=$('obCellFilterPopover');
  if(!pop||!state.obLastRep)return;
  if(obActivePopoverCol===colKey&&!pop.classList.contains('hidden')){closeObFilterPopover();return}
  obActivePopoverCol=colKey;
  const fState=ensureObFilterState();
  const baseRows=state.obLastRep.baseFilteredRows||state.obLastRep.rows||[];
  const rawVals=baseRows.map(r=>obCellValueForKey(r,colKey));
  const uniqMap=new Map();
  rawVals.forEach(v=>{
    const token=String(v);
    if(!uniqMap.has(token))uniqMap.set(token,{token,raw:v,disp:obDisplayValue(v,colType)});
  });
  const items=[...uniqMap.values()].sort((a,b)=>{
    if(colType==='num'||colType==='pct')return Number(a.raw)-Number(b.raw);
    return String(a.disp).localeCompare(String(b.disp));
  });
  const activeSet=fState.colFilters[colKey]||null;

  if($('obFpTitle'))$('obFpTitle').textContent=`Filter: ${colLabel}`;
  const sortAsc=$('obFpSortAsc'),sortDesc=$('obFpSortDesc');
  if(sortAsc)sortAsc.classList.toggle('active',fState.sortKey===colKey&&fState.sortDir==='asc');
  if(sortDesc)sortDesc.classList.toggle('active',fState.sortKey===colKey&&fState.sortDir==='desc');
  const onlyNonZero=$('obFpOnlyNonZeroBtn');
  if(onlyNonZero)onlyNonZero.classList.toggle('hidden',!(colType==='num'||colType==='pct'));
  if($('obFpSearchInput'))$('obFpSearchInput').value='';

  const listEl=$('obFpValuesList');
  if(listEl){
    listEl.innerHTML=items.map(it=>{
      const checked=!activeSet||activeSet.has(it.token);
      return `<label data-fp-label="${esc(key(it.disp))}"><input type="checkbox" class="ob-fp-item-chk" value="${esc(it.token)}" ${checked?'checked':''} /><span>${esc(it.disp)}</span></label>`;
    }).join('');
  }
  if($('obFpSelectAllChk'))$('obFpSelectAllChk').checked=!activeSet;
  pop.dataset.colKey=colKey;
  pop.dataset.colType=colType;

  const rect=anchorBtn.getBoundingClientRect();
  const left=Math.max(8,Math.min(window.innerWidth-282,rect.left-120));
  const top=Math.max(8,Math.min(window.innerHeight-340,rect.bottom+4));
  pop.style.left=`${left}px`;
  pop.style.top=`${top}px`;
  pop.classList.remove('hidden');
  $('obFpSearchInput')?.focus();
}

function renderOrderBook(){
  const gs=getGSheetHelper();
  if(!gs||typeof gs.buildDec26ReplicaModel!=='function')return;
  const fState=ensureObFilterState();
  const from=$('dateFromFilter')?.value||'',to=$('dateToFilter')?.value||'';
  const zones=typeof selectedZones==='function'?selectedZones():[];
  const empStatus=selectedEmpStatus(),searchStr=key($('searchFilter')?.value||'');
  const rep=gs.buildDec26ReplicaModel(state.orders||[],{fromDate:from,toDate:to,canonicalNameFn:canonicalEmployeeName});
  const cfg=gs.loadConfig();
  if($('obOpenSheetLink'))$('obOpenSheetLink').href=cfg.sheetUrl||gs.DEFAULT_CONFIG.sheetUrl;

  if($('obFreezePanesChk'))$('obFreezePanesChk').checked=fState.freezePanes!==false;
  if($('obActiveDatesOnlyChk'))$('obActiveDatesOnlyChk').checked=Boolean(fState.activeDatesOnly);
  if($('orderBookSheetWrap'))$('orderBookSheetWrap').classList.toggle('ob-freeze-on',fState.freezePanes!==false);

  const activeSelling=rep.rows.filter(r=>r.total>0).length;
  const fmtInt=n=>Math.round(n||0).toLocaleString('en-IN');
  const fmtPct=p=>`${(Number(p)||0).toFixed(1)}%`;

  if($('orderBookKpis')){
    $('orderBookKpis').innerHTML=[
      kpi('Secondary Total (With GST)',`₹${fmtInt(rep.totals.total)}`,`${rep.payload.includedRows} non-rejected OrderReport lines`,'#16a34a','#f0fdf4'),
      kpi('Cycle Target',`₹${fmtInt(rep.totals.target)}`,`${fmtPct(rep.totals.pct)} achieved across 39 reps`,'#2563eb','#eff6ff'),
      kpi('Ex-GST Region Grand Total',`₹${fmtInt(rep.grandExGst.total)}`,`Target Ex-GST: ₹${fmtInt(rep.grandExGst.target)} (${fmtPct(rep.grandExGst.pct)})`,'#7c3aed','#f5f3ff'),
      kpi('Week 1 / Week 2',`W1 ₹${fmtInt(rep.totals.weeks[1])} · W2 ₹${fmtInt(rep.totals.weeks[2])}`,`${activeSelling} selling reps · ${rep.payload.activeDates.length} dates loaded`,'#0284c7','#e0f2fe')
    ].join('');
  }

  if($('obWeekCopyBar')){
    $('obWeekCopyBar').innerHTML='<span class="muted" style="font-size:12px;font-weight:700;">Copy Week for Dec 26:</span>'+Object.values(rep.payload.weekTsvBlocks).map(w=>`<button type="button" class="pill-filter ${w.hasData?'active':''}" data-copy-ob-week="W${w.week}" title="Copy Week ${w.week} (${w.dates}) for ${w.range}">📋 W${w.week} (${w.range})</button>`).join('');
  }
  const obUnm=$('obUnmatchedAlert');
  if(obUnm){
    if(rep.payload.unmatchedEmployees.length){
      obUnm.classList.remove('hidden');
      obUnm.innerHTML=`<strong>Unmatched OrderReport users:</strong> ${rep.payload.unmatchedEmployees.map(u=>`${esc(u.name)} (₹${fmtInt(u.amount)})`).join(', ')}`;
    }else obUnm.classList.add('hidden');
  }

  const dCols=gs.DEC26_DATE_COLUMNS;
  const activeDateSet=new Set(rep.payload.activeDates);
  const visCols=dCols
    .filter(d=>!fState.activeDatesOnly||activeDateSet.size===0||activeDateSet.has(d.iso))
    .map(dc=>({type:'day',iso:dc.iso,label:dc.label,key:`day:${dc.iso}`,cls:'col-dly',hdrType:'date'}));

  const baseFilteredRows=rep.rows.filter(r=>{
    if(zones.length&&!zones.some(z=>key(z)===key(r.zone)))return false;
    if(empStatus!=='all'){
      const act=r.status.toLowerCase()==='active';
      if(empStatus==='Active'&&!act)return false;
      if(empStatus==='Resigned'&&act)return false;
    }
    if(searchStr&&![r.zone,r.state,r.city,r.desig,r.name].some(x=>key(x).includes(searchStr)))return false;
    return true;
  });

  const activeColFilterEntries=Object.entries(fState.colFilters).filter(([,set])=>set&&set.size>0);
  let filteredRows=baseFilteredRows.filter(r=>{
    for(const [cKey,allowedSet] of activeColFilterEntries){
      const token=String(obCellValueForKey(r,cKey));
      if(!allowedSet.has(token))return false;
    }
    return true;
  });

  if(fState.sortKey){
    const sk=fState.sortKey,dir=fState.sortDir==='desc'?-1:1;
    const isNumSort=sk==='sr'||sk==='prod5'||sk==='total'||sk==='target'||sk==='pct'||sk.startsWith('week:')||sk.startsWith('day:');
    filteredRows=[...filteredRows].sort((a,b)=>{
      const va=obCellValueForKey(a,sk),vb=obCellValueForKey(b,sk);
      if(isNumSort)return (Number(va)-Number(vb))*dir;
      return String(va).localeCompare(String(vb))*dir;
    });
  }

  const filterBadgeCount=activeColFilterEntries.length+(fState.sortKey?1:0);
  if($('obClearFiltersBtn'))$('obClearFiltersBtn').classList.toggle('hidden',filterBadgeCount===0);
  if($('obActiveFilterCount'))$('obActiveFilterCount').textContent=String(filterBadgeCount);

  state.obLastRep={rep,baseFilteredRows,filteredRows};

  // Compute displayed Row 41 totals matching filtered rows when filters are active
  const dispTotals={days:{},weeks:{1:0,2:0,3:0,4:0,5:0},prod5:0,total:0,target:0};
  dCols.forEach(dc=>{dispTotals.days[dc.iso]=filteredRows.reduce((s,r)=>s+(r.days[dc.iso]||0),0)});
  for(let w=1;w<=5;w++)dispTotals.weeks[w]=filteredRows.reduce((s,r)=>s+(r.weeks[w]||0),0);
  dispTotals.prod5=filteredRows.reduce((s,r)=>s+(r.prod5||0),0);
  dispTotals.total=filteredRows.reduce((s,r)=>s+(r.total||0),0);
  dispTotals.target=filteredRows.reduce((s,r)=>s+(r.target||0),0);
  dispTotals.pct=dispTotals.target>0?(dispTotals.total/dispTotals.target)*100:0;

  const allCols=[
    ...OB_COL_WIDTHS.map((c,idx)=>({...c,freezeIdx:idx})),
    ...visCols,
    {cls:'col-as',key:'total',label:'Total',type:'num'},
    {cls:'col-at',key:'target',label:'Target',type:'num'},
    {cls:'col-au',key:'pct',label:'Completion %',type:'pct'}
  ];

  const colGroupHtml=`<colgroup>${allCols.map(c=>`<col class="${c.cls}" />`).join('')}</colgroup>`;
  const thHtml=allCols.map(col=>{
    const isDate=col.hdrType==='date';
    const isFiltered=Boolean(fState.colFilters[col.key]&&fState.colFilters[col.key].size>0);
    const isSorted=fState.sortKey===col.key;
    const clsList=[
      isDate?'date-hdr':'',
      col.leftHdr?'left-hdr':'',
      typeof col.freezeIdx==='number'?`freeze-col freeze-col-${col.freezeIdx}`:''
    ].filter(Boolean).join(' ');
    const arrow=isSorted?(fState.sortDir==='desc'?'↓':'↑'):'▾';
    return `<th class="${clsList}"><div class="th-inner"><span>${esc(col.label)}</span><button type="button" class="ob-filter-btn ${isFiltered||isSorted?'active':''}" data-ob-filter-col="${esc(col.key)}" data-ob-filter-label="${esc(col.label)}" data-ob-filter-type="${esc(col.type||'num')}" title="Filter / Sort ${esc(col.label)}">${arrow}</button></div></th>`;
  }).join('');

  const bodyRows=filteredRows.map(r=>{
    const rowCls=obZoneRowClass(r.zone,false);
    const isEast=key(r.zone).includes('east');
    const visCells=visCols.map(vc=>{
      const dv=Math.round(r.days[vc.iso]||0);
      return `<td class="r">${dv>0?dv.toLocaleString('en-IN'):''}</td>`;
    }).join('');
    return `<tr class="${rowCls}">
      <td class="c freeze-col freeze-col-0">${esc(r.zone)}</td>
      <td class="l freeze-col freeze-col-1">${esc(r.state)}</td>
      <td class="l freeze-col freeze-col-2">${esc(r.city)}</td>
      <td class="c freeze-col freeze-col-3">${r.sr}</td>
      <td class="l freeze-col freeze-col-4">${esc(r.status)}</td>
      <td class="l freeze-col freeze-col-5">${esc(r.desig)}</td>
      <td class="l freeze-col freeze-col-6">${esc(r.name)}</td>
      ${visCells}
      <td class="r b ${isEast?'bg-east-total':''}">${fmtInt(r.total)}</td>
      <td class="r">${fmtInt(r.target)}</td>
      <td class="r">${fmtPct(r.pct)}</td>
    </tr>`;
  });

  const totVisCells=visCols.map(vc=>{
    const dv=Math.round(dispTotals.days[vc.iso]||0);
    return `<td class="r">${dv>0?dv.toLocaleString('en-IN'):'0'}</td>`;
  }).join('');
  const totLbl=filteredRows.length===39?'Total':`Total (${filteredRows.length}/39)`;
  const totalRowHtml=`<tr class="main-total-row"><td colspan="7" class="c freeze-total-left">${esc(totLbl)}</td>${totVisCells}<td class="r">${fmtInt(dispTotals.total)}</td><td class="r">${fmtInt(dispTotals.target)}</td><td class="r">${fmtPct(dispTotals.pct)}</td></tr>`;

  if($('orderBookMainTable')){
    $('orderBookMainTable').innerHTML=`${colGroupHtml}<thead><tr>${thHtml}</tr></thead><tbody>${bodyRows.join('')}${totalRowHtml}</tbody>`;
  }
  if($('orderBookMainMeta'))$('orderBookMainMeta').textContent=`${filteredRows.length}/39 reps · ${rep.payload.activeDates.length} dates · ₹${fmtInt(dispTotals.total)}`;

  if($('orderBookRegionTable')){
    const regColGroup=`<colgroup><col class="col-reg" />${visCols.map(vc=>`<col class="${vc.cls}" />`).join('')}<col class="col-as" /><col class="col-at" /><col class="col-au" /></colgroup>`;
    const regTh=`<th class="freeze-sec-label">Region</th>${visCols.map(vc=>`<th class="${vc.hdrType==='date'?'date-hdr':''}">${esc(vc.label)}</th>`).join('')}<th>Total</th><th>Target</th><th>Completion %</th>`;
    const renderRegRow=(rr,isGrand=false)=>{
      const rowCls=isGrand?'grand-total-row':`${obZoneRowClass(rr.zone,true)} b`;
      const cCells=visCols.map(vc=>{
        const dv=Math.round(rr.days[vc.iso]||0);
        return `<td class="r">${dv>0?dv.toLocaleString('en-IN'):'0'}</td>`;
      }).join('');
      return `<tr class="${rowCls}"><td class="${isGrand?'gt-label':'c'} freeze-sec-label">${esc(rr.zone)}</td>${cCells}<td class="r">${fmtInt(rr.total)}</td><td class="r">${fmtInt(rr.target)}</td><td class="r">${fmtPct(rr.pct)}</td></tr>`;
    };
    $('orderBookRegionTable').innerHTML=`${regColGroup}<thead><tr>${regTh}</tr></thead><tbody>${rep.regionRows.map(rr=>renderRegRow(rr,false)).join('')}${renderRegRow(rep.grandExGst,true)}</tbody>`;
    if($('orderBookRegionMeta'))$('orderBookRegionMeta').textContent=`Ex-GST Grand Total: ₹${fmtInt(rep.grandExGst.total)} (${fmtPct(rep.grandExGst.pct)})`;
  }

  if($('orderBookStateTable')){
    const stColGroup=`<colgroup><col class="col-aw" /><col class="col-ax" /><col class="col-ay" /><col class="col-az" /><col class="col-ba" /><col class="col-bb" /></colgroup>`;
    const stItems=rep.stateSummary;
    const stRows=stItems.map((s,i)=>{
      const zCls=i<4?'bg-west':i<9?'bg-east':i<14?'bg-south-sum':'bg-north';
      let zCell='';
      if(i===0)zCell=`<td rowspan="4" class="zone-merged bg-west">West Zone</td>`;
      else if(i===4)zCell=`<td rowspan="5" class="zone-merged bg-east">East Zone</td>`;
      else if(i===9)zCell=`<td rowspan="5" class="zone-merged bg-south-sum">South Zone</td>`;
      else if(i===14)zCell=`<td rowspan="3" class="zone-merged bg-north">North Zone</td>`;

      let asmCell=`<td class="c">${esc(s.asm)}</td>`;
      if(i===4)asmCell=`<td rowspan="4" class="asm-merged">${esc(s.asm)}</td>`;
      else if(i>=5&&i<=7)asmCell='';

      const pctTxt=s.pct===null?'':s.pct.toFixed(2);
      return `<tr class="${zCls}">${zCell}${asmCell}<td class="l">${esc(s.state)}</td><td class="r b">${fmtInt(s.achieved)}</td><td class="r b">${fmtInt(s.target)}</td><td class="r">${pctTxt}</td></tr>`;
    });
    const totPctTxt=rep.statePctTotal===null?'':rep.statePctTotal.toFixed(2);
    stRows.push(`<tr><td colspan="3" class="c b bg-total-grey">Total</td><td class="r b bg-total-blue">${fmtInt(rep.stateTotal)}</td><td class="r b bg-total-blue">${fmtInt(rep.stateTargetTotal)}</td><td class="r bg-west">${totPctTxt}</td></tr>`);
    $('orderBookStateTable').innerHTML=`${stColGroup}<thead><tr><th>Zone</th><th>ASM / ASE</th><th>State</th><th>Achieved (Dec 26)</th><th>Target (Dec 26)</th><th>Completion %</th></tr></thead><tbody>${stRows.join('')}</tbody>`;
    if($('orderBookStateMeta'))$('orderBookStateMeta').textContent=`17 State Clusters · ₹${fmtInt(rep.stateTotal)}`;
  }
}

function buildOrderBookXlsxSheets(){
  const xlsx=getXlsxHelper(),gs=getGSheetHelper();
  const OB=xlsx?xlsx.OB_STYLES:{};
  const S=xlsx?xlsx.STYLES:{};
  const rep=gs.buildDec26ReplicaModel(state.orders||[],{canonicalNameFn:canonicalEmployeeName});
  const colLetter=xlsx?xlsx.colLetter:(idx=>{let n=idx+1,s='';while(n>0){const r=(n-1)%26;s=String.fromCharCode(65+r)+s;n=Math.floor((n-1)/26)}return s});
  const c=(v,s)=>({v,s});
  const f=(formula,v,s)=>({f:formula,v,s});

  // Exact column schedule without Week / Prod 5: A..G (cols 0..6), H..AL (31 daily dates), AM Total, AN Target, AO Completion %, AP spacer, AQ..AV Right Summary
  const colDefs=gs.DEC26_DATE_COLUMNS.map(dc=>({type:'day',iso:dc.iso,label:dc.label}));
  const firstDayLetter=colLetter(7);
  const lastDayLetter=colLetter(7+colDefs.length-1);
  const totalColIdx=7+colDefs.length;  // 38 -> AM
  const targetColIdx=totalColIdx+1;     // 39 -> AN
  const pctColIdx=totalColIdx+2;        // 40 -> AO
  const spacerColIdx=pctColIdx+1;       // 41 -> AP
  const rightStartIdx=spacerColIdx+1;   // 42 -> AQ (cols 42..47 AQ..AV)

  const zoneStylePack=zone=>{
    const k=key(zone);
    if(k.includes('east'))return {c:OB.EAST_C,l:OB.EAST_L,num:OB.EAST_R_NUM,tot:OB.EAST_TOTAL_BOLD,pct:OB.EAST_PCT,boldC:OB.EAST_BOLD_C,boldNum:OB.EAST_BOLD_NUM,boldPct:OB.EAST_BOLD_PCT};
    if(k.includes('north'))return {c:OB.NORTH_C,l:OB.NORTH_L,num:OB.NORTH_R_NUM,tot:OB.NORTH_R_BOLD,pct:OB.NORTH_PCT,boldC:OB.NORTH_BOLD_C,boldNum:OB.NORTH_BOLD_NUM,boldPct:OB.NORTH_BOLD_PCT};
    if(k.includes('west'))return {c:OB.WEST_C,l:OB.WEST_L,num:OB.WEST_R_NUM,tot:OB.WEST_R_BOLD,pct:OB.WEST_PCT,boldC:OB.WEST_BOLD_C,boldNum:OB.WEST_BOLD_NUM,boldPct:OB.WEST_BOLD_PCT};
    return {c:OB.SOUTH_C,l:OB.SOUTH_L,num:OB.SOUTH_R_NUM,tot:OB.SOUTH_R_BOLD,pct:OB.SOUTH_PCT,boldC:OB.SOUTH_SUM_BOLD_C,boldNum:OB.SOUTH_SUM_BOLD_NUM,boldPct:OB.SOUTH_SUM_BOLD_PCT};
  };

  // Pre-allocate 49 rows x 48 cols (A..AV)
  const grid=Array.from({length:49},()=>new Array(rightStartIdx+6).fill(undefined));

  // Row 1 (idx 0): Main Header + Right Summary Header
  const leftHeaders=['Zone','State','City','Sr No','Status','Designation','Employee'];
  leftHeaders.forEach((h,ci)=>{grid[0][ci]=c(h,ci===5?OB.HDR_NAVY_LEFT:OB.HDR_NAVY)});
  colDefs.forEach((cd,i)=>{grid[0][7+i]=c(cd.label,OB.HDR_DATE)});
  grid[0][totalColIdx]=c('Total',OB.HDR_NAVY);
  grid[0][targetColIdx]=c('Target',OB.HDR_NAVY);
  grid[0][pctColIdx]=c('Completion %',OB.HDR_NAVY);
  ['Zone','ASM / ASE','State','Achieved (Dec 26)','Target (Dec 26)','Completion %'].forEach((h,i)=>{
    grid[0][rightStartIdx+i]=c(h,OB.HDR_NAVY);
  });

  // Rows 2..40 (idx 1..39): All 39 Employee rows
  rep.rows.forEach((r,idx)=>{
    const rIdx=idx+1,rowNum=idx+2;
    const zp=zoneStylePack(r.zone);
    grid[rIdx][0]=c(r.zone,zp.c);
    grid[rIdx][1]=c(r.state,zp.l);
    grid[rIdx][2]=c(r.city,zp.l);
    grid[rIdx][3]=c(r.sr,zp.c);
    grid[rIdx][4]=c(r.status,zp.l);
    grid[rIdx][5]=c(r.desig,zp.l);
    grid[rIdx][6]=c(r.name,zp.l);
    colDefs.forEach((cd,i)=>{
      const ci=7+i;
      const dv=Math.round(r.days[cd.iso]||0);
      grid[rIdx][ci]=c(dv>0?dv:'',zp.num);
    });
    grid[rIdx][totalColIdx]=f(`SUM(${firstDayLetter}${rowNum}:${lastDayLetter}${rowNum})`,Math.round(r.total),zp.tot);
    grid[rIdx][targetColIdx]=c(r.target,zp.num);
    const pctFrac=r.target>0?Number((r.total/r.target).toFixed(6)):0;
    grid[rIdx][pctColIdx]=f(`IF(${colLetter(targetColIdx)}${rowNum}>0,${colLetter(totalColIdx)}${rowNum}/${colLetter(targetColIdx)}${rowNum},0)`,pctFrac,zp.pct);
  });

  // Row 41 (idx 40): Main Total Row (#D9D9D9, merged A41:G41)
  grid[40][0]=c('Total',OB.MAIN_TOT_LABEL);
  for(let ci=1;ci<=6;ci++)grid[40][ci]=c('',OB.MAIN_TOT_LABEL);
  for(let ci=7;ci<=targetColIdx;ci++){
    const L=colLetter(ci);
    let cached=0;
    if(ci<totalColIdx){
      const cd=colDefs[ci-7];
      cached=Math.round(rep.totals.days[cd.iso]||0);
    }else if(ci===totalColIdx)cached=Math.round(rep.totals.total);
    else if(ci===targetColIdx)cached=Math.round(rep.totals.target);
    grid[40][ci]=f(`SUM(${L}2:${L}40)`,cached,OB.MAIN_TOT_NUM);
  }
  grid[40][pctColIdx]=f(`IF(${colLetter(targetColIdx)}41>0,${colLetter(totalColIdx)}41/${colLetter(targetColIdx)}41,0)`,rep.totals.target>0?rep.totals.total/rep.totals.target:0,OB.MAIN_TOT_PCT);

  // Row 43 (idx 42): Secondary Sales Title under col G
  grid[42][6]=c('Secondary Sales',OB.SEC_TITLE);

  // Row 44 (idx 43): Secondary Sales Headers
  grid[43][0]=c('Region',OB.HDR_NAVY);
  for(let ci=1;ci<=6;ci++)grid[43][ci]=c('',OB.HDR_NAVY);
  colDefs.forEach((cd,i)=>{grid[43][7+i]=c(cd.label,OB.HDR_DATE)});
  grid[43][totalColIdx]=c('Total',OB.HDR_NAVY);
  grid[43][targetColIdx]=c('Target',OB.HDR_NAVY);
  grid[43][pctColIdx]=c('Completion %',OB.HDR_NAVY);

  // Rows 45..48 (idx 44..47): Region Ex-GST Summary Rows
  const rgGroups=gs.DEC26_REGION_GROUPS;
  rep.regionRows.forEach((rr,gi)=>{
    const rIdx=44+gi,rowNum=45+gi,rg=rgGroups[gi];
    const isSouth=key(rr.zone).includes('south');
    const lblStyle=isSouth?OB.SOUTH_SUM_BOLD_C:zoneStylePack(rr.zone).boldC;
    const numStyle=isSouth?OB.SOUTH_SUM_BOLD_NUM:zoneStylePack(rr.zone).boldNum;
    const pctStyle=isSouth?OB.SOUTH_SUM_BOLD_PCT:zoneStylePack(rr.zone).boldPct;
    grid[rIdx][0]=c(rr.zone,lblStyle);
    for(let ci=1;ci<=6;ci++)grid[rIdx][ci]=c('',lblStyle);
    colDefs.forEach((cd,i)=>{
      const ci=7+i,L=colLetter(ci);
      grid[rIdx][ci]=f(`SUM(${L}${rg.startRow}:${L}${rg.endRow})/1.18`,Math.round(rr.days[cd.iso]||0),numStyle);
    });
    const T=colLetter(totalColIdx),TG=colLetter(targetColIdx);
    grid[rIdx][totalColIdx]=f(`SUM(${firstDayLetter}${rowNum}:${lastDayLetter}${rowNum})`,Math.round(rr.total),numStyle);
    grid[rIdx][targetColIdx]=f(`SUM(${TG}${rg.startRow}:${TG}${rg.endRow})/1.18`,Math.round(rr.target),numStyle);
    grid[rIdx][pctColIdx]=f(`IF(${TG}${rowNum}>0,${T}${rowNum}/${TG}${rowNum},0)`,rr.target>0?rr.total/rr.target:0,pctStyle);
  });

  // Row 49 (idx 48): GRAND TOTAL (#1F3864 label, #D6DCE4 values)
  grid[48][0]=c('GRAND TOTAL',OB.GRAND_LABEL);
  for(let ci=1;ci<=6;ci++)grid[48][ci]=c('',OB.GRAND_LABEL);
  for(let ci=7;ci<=targetColIdx;ci++){
    const L=colLetter(ci);
    let cached=0;
    if(ci<totalColIdx){
      const cd=colDefs[ci-7];
      cached=Math.round(rep.grandExGst.days[cd.iso]||0);
    }else if(ci===totalColIdx)cached=Math.round(rep.grandExGst.total);
    else if(ci===targetColIdx)cached=Math.round(rep.grandExGst.target);
    grid[48][ci]=f(`SUM(${L}45:${L}48)`,cached,OB.GRAND_NUM);
  }
  grid[48][pctColIdx]=f(`IF(${colLetter(targetColIdx)}49>0,${colLetter(totalColIdx)}49/${colLetter(targetColIdx)}49,0)`,rep.grandExGst.target>0?rep.grandExGst.total/rep.grandExGst.target:0,OB.GRAND_PCT);

  // Right Summary Table AW2:BB19 (idx 1..18, cols 48..53)
  const AZ=colLetter(rightStartIdx+3),BA=colLetter(rightStartIdx+4),BB=colLetter(rightStartIdx+5),AW=colLetter(rightStartIdx),AX=colLetter(rightStartIdx+1),AY=colLetter(rightStartIdx+2);
  rep.stateSummary.forEach((s,i)=>{
    const rIdx=1+i,rowNum=2+i;
    const isWest=i<4,isEast=i>=4&&i<9,isSouth=i>=9&&i<14;
    const zMerged=isWest?OB.ZONE_MERGED_WEST:isEast?OB.ZONE_MERGED_EAST:isSouth?OB.ZONE_MERGED_SOUTH:OB.ZONE_MERGED_NORTH;
    const cStyle=isWest?OB.WEST_C:isEast?OB.EAST_C:isSouth?OB.SOUTH_SUM_C:OB.NORTH_C;
    const lStyle=isWest?OB.WEST_L:isEast?OB.EAST_L:isSouth?OB.SOUTH_SUM_L:OB.NORTH_L;
    const nBoldStyle=isWest?OB.WEST_R_BOLD:isEast?OB.EAST_BOLD_NUM:isSouth?OB.SOUTH_SUM_BOLD_NUM:OB.NORTH_R_BOLD;
    const pctNum2Style=isWest?OB.WEST_NUM2:isEast?OB.EAST_NUM2:isSouth?OB.SOUTH_SUM_NUM2:OB.NORTH_NUM2;

    const zVal=i===0?'West Zone':i===4?'East Zone':i===9?'South Zone':i===14?'North Zone':'';
    grid[rIdx][rightStartIdx]=c(zVal,zMerged);
    grid[rIdx][rightStartIdx+1]=c(i>=5&&i<=7?'':s.asm,i===4?OB.EAST_ASM_MERGED:cStyle);
    grid[rIdx][rightStartIdx+2]=c(s.state,lStyle);

    const sumRefs=s.rows.map(rn=>`${colLetter(totalColIdx)}${rn}`).join(',');
    const tgtRefs=s.rows.map(rn=>`${colLetter(targetColIdx)}${rn}`).join(',');
    grid[rIdx][rightStartIdx+3]=f(`SUM(${sumRefs})`,Math.round(s.achieved),nBoldStyle);
    grid[rIdx][rightStartIdx+4]=f(`SUM(${tgtRefs})`,Math.round(s.target),nBoldStyle);
    grid[rIdx][rightStartIdx+5]=s.target>0?f(`IF(${BA}${rowNum}>0,${AZ}${rowNum}/${BA}${rowNum}*100,"")`,Number(s.pct.toFixed(2)),pctNum2Style):c('',cStyle);
  });

  // Row 19 (idx 18): Right Summary Total
  grid[18][rightStartIdx]=c('Total',OB.RIGHT_TOT_LABEL);
  grid[18][rightStartIdx+1]=c('',OB.RIGHT_TOT_LABEL);
  grid[18][rightStartIdx+2]=c('',OB.RIGHT_TOT_LABEL);
  grid[18][rightStartIdx+3]=f(`SUM(${AZ}2:${AZ}18)`,Math.round(rep.stateTotal),OB.RIGHT_TOT_NUM);
  grid[18][rightStartIdx+4]=f(`SUM(${BA}2:${BA}18)`,Math.round(rep.stateTargetTotal),OB.RIGHT_TOT_NUM);
  grid[18][rightStartIdx+5]=f(`IF(${BA}19>0,${AZ}19/${BA}19*100,0)`,rep.statePctTotal!==null?Number(rep.statePctTotal.toFixed(2)):0,OB.RIGHT_TOT_PCT);

  const merges=[
    'A41:G41','A44:G44','A45:G45','A46:G46','A47:G47','A48:G48','A49:G49',
    `${AW}2:${AW}5`,`${AW}6:${AW}10`,`${AX}6:${AX}9`,`${AW}11:${AW}15`,`${AW}16:${AW}18`,`${AW}19:${AY}19`
  ];
  const colWidths=[
    11.75,13.25,15.88,5,8.63,9.5,17.38,
    ...colDefs.map(()=>8.8),
    13.25,10.5,13.5,
    15.25,
    10.5,15.5,31,14,13,14.63
  ];
  const rowHeights={0:30.75,42:18,43:20};

  // Tab 2: Quick State & Region Summary (also with freeze + AutoFilter)
  const sh2Rows=[
    [c('STATE / ASM & REGION SUMMARY (DEC 26)',S.BANNER_NAVY),...new Array(5).fill(c('',S.BANNER_NAVY))],
    ['Zone','ASM / ASE','State','Achieved (Dec 26)','Target (Dec 26)','Completion %'].map(h=>c(h,OB.HDR_NAVY)),
    ...rep.stateSummary.map(s=>{
      const k=key(s.zone+(s.asm||'')+s.state);
      const st=k.includes('west')||['Maharashtra (Mumbai)','Maha (Nashik/Pune/Nagpur/Aurangabad)','Sangli / Kolhapur','Gujarat'].includes(s.state)?OB.WEST_L:
        ['Madhya Pradesh','Chhattisgarh','Uttar Pradesh','Kolkata','Assam'].includes(s.state)?OB.EAST_L:
        ['Karnataka','Tamil Nadu','Andhra Pradesh','Kerala','Telangana'].includes(s.state)?OB.SOUTH_SUM_L:OB.NORTH_L;
      return [c(s.zone||'↳',st),c(s.asm,st),c(s.state,st),c(Math.round(s.achieved),OB.WEST_R_BOLD),c(Math.round(s.target),OB.WEST_R_NUM),c(s.pct!==null?Number(s.pct.toFixed(2)):'',st)];
    }),
    [c('Total',OB.RIGHT_TOT_LABEL),c('',OB.RIGHT_TOT_LABEL),c('',OB.RIGHT_TOT_LABEL),c(Math.round(rep.stateTotal),OB.RIGHT_TOT_NUM),c(Math.round(rep.stateTargetTotal),OB.RIGHT_TOT_NUM),c(rep.statePctTotal!==null?Number(rep.statePctTotal.toFixed(2)):0,OB.RIGHT_TOT_PCT)]
  ];

  return [
    {
      name:'Dec 26',
      rows:grid,
      merges,
      freezeRow:1,
      freezeCol:7,
      autoFilter:`A1:${colLetter(pctColIdx)}40`,
      colWidths,
      rowHeights,
      defaultRowHeight:15
    },
    {
      name:'State & Region Summary',
      rows:sh2Rows,
      merges:['A1:F1'],
      freezeRow:2,
      autoFilter:'A2:F19',
      colWidths:[14,20,34,18,16,15],
      rowHeights:{0:26,1:26}
    }
  ];
}

function downloadOrderBookXlsx(){
  const xlsx=getXlsxHelper(),gs=getGSheetHelper();
  if(!xlsx||!gs)return;
  const sheets=buildOrderBookXlsxSheets();
  const fname=`dec_26_order_book_${new Date().toISOString().slice(0,10)}.xlsx`;
  xlsx.downloadXlsx(fname,sheets);
  if(typeof showToast==='function')showToast(`✓ Downloaded Dec 26 Order Book (${fname}) with colors, freeze panes & AutoFilters!`);
}

function wireGsheetSyncDialog(){
  const gs=getGSheetHelper(),dialog=$('gsheetSyncDialog');
  if(!gs)return;
  $('openGsheetSyncBtn')?.addEventListener('click',()=>openGsheetSyncDialog());
  $('uploadGsheetSyncBtn')?.addEventListener('click',()=>openGsheetSyncDialog());
  $('obConfigureGsheetBtn')?.addEventListener('click',()=>openGsheetSyncDialog());
  $('obExportXlsxBtn')?.addEventListener('click',()=>downloadOrderBookXlsx());
  $('obFreezePanesChk')?.addEventListener('change',e=>{
    ensureObFilterState().freezePanes=Boolean(e.target.checked);
    renderOrderBook();
  });
  $('obActiveDatesOnlyChk')?.addEventListener('change',e=>{
    ensureObFilterState().activeDatesOnly=Boolean(e.target.checked);
    renderOrderBook();
  });
  $('obClearFiltersBtn')?.addEventListener('click',()=>{
    const fState=ensureObFilterState();
    fState.colFilters={};fState.sortKey=null;fState.sortDir='asc';
    closeObFilterPopover();
    renderOrderBook();
  });
  $('orderBookMainTable')?.addEventListener('click',e=>{
    const btn=e.target.closest('[data-ob-filter-col]');
    if(!btn)return;
    e.stopPropagation();
    openObFilterPopover(btn.dataset.obFilterCol,btn.dataset.obFilterLabel,btn.dataset.obFilterType,btn);
  });
  $('obFpCloseBtn')?.addEventListener('click',()=>closeObFilterPopover());
  $('obFpSearchInput')?.addEventListener('input',e=>{
    const q=key(e.target.value||'');
    $('obFpValuesList')?.querySelectorAll('label').forEach(lbl=>{
      const txt=lbl.dataset.fpLabel||'';
      lbl.style.display=!q||txt.includes(q)?'flex':'none';
    });
  });
  $('obFpSelectAllChk')?.addEventListener('change',e=>{
    const chk=Boolean(e.target.checked);
    $('obFpValuesList')?.querySelectorAll('input.ob-fp-item-chk').forEach(inp=>{
      if(inp.closest('label')?.style.display!=='none')inp.checked=chk;
    });
  });
  $('obFpOnlyNonZeroBtn')?.addEventListener('click',()=>{
    $('obFpValuesList')?.querySelectorAll('input.ob-fp-item-chk').forEach(inp=>{
      const v=Number(inp.value);
      inp.checked=Number.isFinite(v)&&v>0;
    });
    if($('obFpSelectAllChk'))$('obFpSelectAllChk').checked=false;
  });
  $('obFpSortAsc')?.addEventListener('click',()=>{
    const colKey=$('obCellFilterPopover')?.dataset.colKey;if(!colKey)return;
    const fState=ensureObFilterState();fState.sortKey=colKey;fState.sortDir='asc';
    closeObFilterPopover();renderOrderBook();
  });
  $('obFpSortDesc')?.addEventListener('click',()=>{
    const colKey=$('obCellFilterPopover')?.dataset.colKey;if(!colKey)return;
    const fState=ensureObFilterState();fState.sortKey=colKey;fState.sortDir='desc';
    closeObFilterPopover();renderOrderBook();
  });
  $('obFpClearColBtn')?.addEventListener('click',()=>{
    const colKey=$('obCellFilterPopover')?.dataset.colKey;if(!colKey)return;
    const fState=ensureObFilterState();
    delete fState.colFilters[colKey];
    if(fState.sortKey===colKey)fState.sortKey=null;
    closeObFilterPopover();renderOrderBook();
  });
  $('obFpApplyBtn')?.addEventListener('click',()=>{
    const pop=$('obCellFilterPopover'),colKey=pop?.dataset.colKey;if(!colKey)return;
    const chks=[...(pop.querySelectorAll('input.ob-fp-item-chk')||[])];
    const picked=chks.filter(x=>x.checked).map(x=>x.value);
    const fState=ensureObFilterState();
    if(picked.length===chks.length)delete fState.colFilters[colKey];
    else fState.colFilters[colKey]=new Set(picked);
    closeObFilterPopover();renderOrderBook();
  });
  document.addEventListener('click',e=>{
    const pop=$('obCellFilterPopover');
    if(!pop||pop.classList.contains('hidden'))return;
    if(pop.contains(e.target)||e.target.closest('[data-ob-filter-col]'))return;
    closeObFilterPopover();
  });
  $('obWeekCopyBar')?.addEventListener('click',async e=>{
    const b=e.target.closest('[data-copy-ob-week]');if(!b)return;
    const wk=b.dataset.copyObWeek;
    const payload=getDec26PayloadFromState('all');
    const blk=payload?.weekTsvBlocks?.[wk];if(!blk)return;
    try{await navigator.clipboard?.writeText(blk.tsv);if(typeof showToast==='function')showToast(`✓ Copied Week ${blk.week} grid! Click ${blk.range.split(':')[0]} in Dec 26 and paste.`);}catch(err){if(typeof alert==='function')alert(`Clipboard error: ${err.message}`)}
  });
  $('obPushGsheetNowBtn')?.addEventListener('click',async()=>{
    const cfg=gs.loadConfig();
    if(!cfg.webAppUrl){openGsheetSyncDialog();$('gsheetScriptSetupBox')?.classList.remove('hidden');$('gsheetWebAppUrlInput')?.focus();return}
    const btn=$('obPushGsheetNowBtn'),prev=btn.textContent;
    btn.disabled=true;btn.textContent='⏳ Writing to Dec 26…';
    try{
      const payload=getDec26PayloadFromState('all');
      payload.spreadsheetId=gs.extractSpreadsheetId(cfg.sheetUrl)||cfg.spreadsheetId;
      payload.tabName=cfg.tabName||'Dec 26';
      const res=await gs.pushToGoogleSheet(cfg.webAppUrl,payload);
      if($('obSyncStatusText'))$('obSyncStatusText').textContent=`✓ Wrote '${res.tab}' (${res.updatedCells} cells across ${res.dates} dates · ₹${payload.totalAmount.toLocaleString('en-IN')})`;
      if(typeof showToast==='function')showToast(`✓ Google Sheet '${res.tab}' updated (${res.updatedCells} cells)!`);
    }catch(err){
      if($('obSyncStatusText'))$('obSyncStatusText').textContent=`✗ ${err.message}`;
      if(typeof alert==='function')alert(`Could not write to Google Sheet: ${err.message}`);
    }finally{btn.disabled=false;btn.textContent=prev}
  });
  if(!dialog)return;
  $('openGsheetSyncBtn')?.addEventListener('click',()=>openGsheetSyncDialog());
  $('uploadGsheetSyncBtn')?.addEventListener('click',()=>openGsheetSyncDialog());
  $('gsheetSyncClose')?.addEventListener('click',()=>dialog.close());
  $('gsheetSyncCancelBtn')?.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
  $('gsheetScopeSelect')?.addEventListener('change',()=>renderGsheetPreview());
  $('toggleGsheetSetupBtn')?.addEventListener('click',()=>{$('gsheetScriptSetupBox')?.classList.toggle('hidden')});
  $('copyGsheetScriptBtn')?.addEventListener('click',async()=>{
    try{
      await navigator.clipboard?.writeText(gs.APPS_SCRIPT_CODE);
      if(typeof showToast==='function')showToast('✓ Copied Google Apps Script code! Paste into Sheet -> Extensions -> Apps Script.');
    }catch(_){
      $('gsheetScriptSetupBox')?.classList.remove('hidden');
    }
  });
  ['gsheetUrlInput','gsheetTabInput','gsheetWebAppUrlInput','gsheetAutoSyncChk'].forEach(id=>{
    $(id)?.addEventListener('change',()=>{
      const next=gs.saveConfig({
        sheetUrl:$('gsheetUrlInput')?.value.trim()||gs.DEFAULT_CONFIG.sheetUrl,
        spreadsheetId:gs.extractSpreadsheetId($('gsheetUrlInput')?.value),
        tabName:$('gsheetTabInput')?.value.trim()||'Dec 26',
        webAppUrl:$('gsheetWebAppUrlInput')?.value.trim()||'',
        autoSyncOnOrderUpload:Boolean($('gsheetAutoSyncChk')?.checked)
      });
      if($('gsheetOpenLink'))$('gsheetOpenLink').href=next.sheetUrl;
    });
  });
  $('gsheetWeekCopyBar')?.addEventListener('click',async e=>{
    const b=e.target.closest('[data-copy-gs-week]');
    if(!b)return;
    const wk=b.dataset.copyGsWeek;
    const payload=getDec26PayloadFromState($('gsheetScopeSelect')?.value||'all');
    const blk=payload?.weekTsvBlocks?.[wk];
    if(!blk)return;
    try{
      await navigator.clipboard?.writeText(blk.tsv);
      if(typeof showToast==='function')showToast(`✓ Copied Week ${blk.week} grid! Click cell ${blk.range.split(':')[0]} in Dec 26 and press Ctrl+V.`);
    }catch(err){
      if(typeof alert==='function')alert(`Clipboard unavailable: ${err.message}`);
    }
  });
  $('pushGsheetNowBtn')?.addEventListener('click',async()=>{
    const cfg=gs.saveConfig({
      sheetUrl:$('gsheetUrlInput')?.value.trim()||gs.DEFAULT_CONFIG.sheetUrl,
      spreadsheetId:gs.extractSpreadsheetId($('gsheetUrlInput')?.value),
      tabName:$('gsheetTabInput')?.value.trim()||'Dec 26',
      webAppUrl:$('gsheetWebAppUrlInput')?.value.trim()||'',
      autoSyncOnOrderUpload:Boolean($('gsheetAutoSyncChk')?.checked)
    });
    if(!cfg.webAppUrl){
      $('gsheetScriptSetupBox')?.classList.remove('hidden');
      if($('gsheetSyncStatusText'))$('gsheetSyncStatusText').textContent='Paste your Apps Script Web App URL above first (or use Copy Week TSV below).';
      $('gsheetWebAppUrlInput')?.focus();
      return;
    }
    const payload=getDec26PayloadFromState($('gsheetScopeSelect')?.value||'all');
    payload.spreadsheetId=cfg.spreadsheetId;
    payload.tabName=cfg.tabName;
    const btn=$('pushGsheetNowBtn');
    const prev=btn.textContent;
    btn.disabled=true;btn.textContent='⏳ Writing to Dec 26…';
    try{
      const res=await gs.pushToGoogleSheet(cfg.webAppUrl,payload);
      if($('gsheetSyncStatusText'))$('gsheetSyncStatusText').textContent=`✓ Updated '${res.tab}' (${res.updatedCells} daily cells across ${res.dates} dates · ₹${payload.totalAmount.toLocaleString('en-IN')}).`;
      if(typeof showToast==='function')showToast(`✓ Google Sheet '${res.tab}' updated cleanly (${res.updatedCells} cells)!`);
    }catch(err){
      if($('gsheetSyncStatusText'))$('gsheetSyncStatusText').textContent=`✗ Error: ${err.message}`;
      if(typeof alert==='function')alert(`Could not write to Google Sheet: ${err.message}`);
    }finally{
      btn.disabled=false;btn.textContent=prev;
    }
  });
}

loadRuleSettings();renderRuleConfig();wireEmployeeDetails();wireEmployeeRegister();wireSendPngDialog();wireUploadDataDialog();wireGsheetSyncDialog();loadBundled();

function getDatasetLatestDate(type,rows){
  if(!rows||!rows.length)return '';
  const meta=OPERATIONAL_REPORT_META[type];
  const dateFields=meta?meta.dateFields:['Date','For_Date'];
  let maxDate='';
  for(let i=0;i<rows.length;i++){
    const r=rows[i];
    for(const f of dateFields){
      const valDate=r[f];
      if(valDate){
        const d=dateISO(valDate);
        if(/^\d{4}-\d{2}-\d{2}$/.test(d)){
          if(!maxDate||d>maxDate)maxDate=d;
        }
      }
    }
  }
  return maxDate;
}

function auditDataFreshness(nowDate=new Date()){
  const today=isoLocalDate(nowDate);
  const yesterdayDate=new Date(nowDate.getFullYear(),nowDate.getMonth(),nowDate.getDate()-1);
  const yesterday=isoLocalDate(yesterdayDate);

  const reports={};
  let freshCount=0;
  let staleCount=0;
  const outdatedReports=[];

  for(const k of OPERATIONAL_REPORT_KEYS){
    const rows=state[k]||[];
    const isLoaded=!!(state.loaded[k]&&rows.length>0);
    const latestDate=isLoaded?getDatasetLatestDate(k,rows):'';

    let isFresh=false;
    let daysOld=null;
    let statusText='';
    let statusClass='stale';

    if(!isLoaded){
      statusText='Report not loaded';
      statusClass='missing';
      staleCount++;
      outdatedReports.push({key:k,name:OPERATIONAL_REPORT_META[k].name,file:OPERATIONAL_REPORT_META[k].file,reason:'Not loaded',latestDate:''});
    }else if(!latestDate){
      statusText='No valid dates found';
      statusClass='stale';
      staleCount++;
      outdatedReports.push({key:k,name:OPERATIONAL_REPORT_META[k].name,file:OPERATIONAL_REPORT_META[k].file,reason:'No dates found',latestDate:''});
    }else if(latestDate>=yesterday){
      isFresh=true;
      freshCount++;
      statusClass='fresh';
      statusText=latestDate>=today?`✓ Fresh · Today (${dateLabel(latestDate)})`:`✓ Fresh · Yesterday (${dateLabel(latestDate)})`;
    }else{
      const yParts=yesterday.split('-').map(Number);
      const lParts=latestDate.split('-').map(Number);
      const yTime=Date.UTC(yParts[0],yParts[1]-1,yParts[2]);
      const lTime=Date.UTC(lParts[0],lParts[1]-1,lParts[2]);
      daysOld=Math.max(1,Math.round((yTime-lTime)/(1000*60*60*24)));
      statusClass='stale';
      statusText=`⚠️ Old Data · ${dateLabel(latestDate)} (${daysOld}d older than yesterday)`;
      staleCount++;
      outdatedReports.push({key:k,name:OPERATIONAL_REPORT_META[k].name,file:OPERATIONAL_REPORT_META[k].file,latestDate,daysOld});
    }

    reports[k]={
      key:k,
      name:OPERATIONAL_REPORT_META[k].name,
      file:OPERATIONAL_REPORT_META[k].file,
      icon:OPERATIONAL_REPORT_META[k].icon,
      isLoaded,
      rowCount:rows.length,
      latestDate,
      isFresh,
      daysOld,
      statusText,
      statusClass
    };
  }

  const allFresh=freshCount===OPERATIONAL_REPORT_KEYS.length;
  return {today,yesterday,freshCount,staleCount,totalCount:OPERATIONAL_REPORT_KEYS.length,allFresh,outdatedReports,reports};
}

function updateFreshnessUI(audit=auditDataFreshness()){
  const badgeBtn=$('freshnessBadgeBtn');
  const badgeText=$('freshnessBadgeText');
  const banner=$('dataFreshnessBanner');
  const bannerTitle=$('freshnessBannerTitle');
  const bannerText=$('freshnessBannerText');

  if(badgeBtn&&badgeText){
    badgeBtn.classList.remove('hidden');
    if(audit.allFresh){
      badgeBtn.className='freshness-pill pill-fresh';
      badgeText.textContent='✓ All Data Fresh';
      badgeBtn.title='All 8 operational reports contain current records (as of yesterday)';
    }else{
      badgeBtn.className='freshness-pill pill-warning';
      badgeText.textContent=`⚠️ ${audit.staleCount} Old Reports`;
      badgeBtn.title=`Data Freshness Notice: ${audit.staleCount} reports contain data older than yesterday (${dateLabel(audit.yesterday)}). Click to review & upload fresh reports.`;
    }
  }

  let isBannerDismissed=false;
  try{isBannerDismissed=window.sessionStorage?.getItem('bizom_freshness_banner_dismissed')==='true'}catch(e){}

  if(banner){
    if(audit.staleCount>0&&!isBannerDismissed){
      banner.classList.remove('hidden','fresh');
      banner.classList.add('warn');
      if(bannerTitle)bannerTitle.textContent=`Data Freshness Notice: ${audit.staleCount} of 8 reports require updating`;
      if(bannerText){
        const names=audit.outdatedReports.map(o=>`${o.name} (${o.daysOld?`${o.daysOld}d old`:'missing'})`).join(', ');
        bannerText.textContent=`Reports contain activity prior to yesterday (${dateLabel(audit.yesterday)}): ${names}.`;
      }
    }else{
      banner.classList.add('hidden');
    }
  }

  if($('freshnessCutoffDate'))$('freshnessCutoffDate').textContent=dateLabel(audit.yesterday);
  if($('summaryCutoffDisplay'))$('summaryCutoffDisplay').textContent=`Yesterday (${dateLabel(audit.yesterday)})`;
  if($('summaryFreshCount'))$('summaryFreshCount').textContent=`${audit.freshCount} / 8 Fresh`;
  if($('summaryStaleCount'))$('summaryStaleCount').textContent=`${audit.staleCount} Outdated`;

  for(const k of OPERATIONAL_REPORT_KEYS){
    const r=audit.reports[k];
    if(!r)continue;
    const b=$(`badge-${k}`);
    if(b){
      b.className=`freshness-badge-tag ${r.statusClass}`;
      b.textContent=r.statusText;
    }
    const m=$(`meta-${k}`);
    if(m){
      const dbModeTag=(k==='master'||k==='orders')?'DB: Full Replace':'DB: Cumulative Upsert';
      m.textContent=r.isLoaded?`${r.rowCount.toLocaleString()} rows · Latest: ${r.latestDate?dateLabel(r.latestDate):'None'} · ${dbModeTag}`:`Not loaded · ${dbModeTag}`;
    }
    const card=document.querySelector?.(`.report-upload-card[data-card-type="${k}"]`);
    if(card){
      card.classList.remove('card-fresh','card-stale','card-staged');
      card.classList.add(`card-${r.statusClass}`);
    }
  }
}

const stagedUploadFiles=new Map();

async function autoMatchReportFile(file){
  const name=(file.name||'').toLowerCase();
  if(name.includes('outlet_time')||name.includes('time_spent'))return 'visits';
  if(name.includes('userperformance')||name.includes('user_performance'))return 'performance';
  if(name.includes('attendance'))return 'attendance';
  if(name.includes('outlet_master')||name.includes('master'))return 'master';
  if(name.includes('orderreport')||name.includes('order_report'))return 'orders';
  if(name.includes('stockatoutlet')||name.includes('stock_at_outlet')||name.includes('stockaudit'))return 'stockAudits';
  if(name.includes('collectionreport')||name.includes('collection_report')||name.includes('collection'))return 'collections';
  if(name.includes('teritary')||name.includes('tertiary'))return 'tertiarySales';
  if(name.includes('employee_details')||name.includes('employee details')||name.includes('employee_zone')||name.includes('employee zone'))return 'employeeDetails';
  if(name.includes('efe_employee')||name.includes('efe employee')||name.includes('in_store_promoter')||name.includes('promoter'))return 'efeEmployees';

  try{
    if(typeof file.slice==='function'){
      const sliceText=await file.slice(0,3000).text();
      const firstLine=sliceText.split(/[\r\n]+/)[0]||'';
      const h=firstLine.toLowerCase();
      if(h.includes('call_lat_long')||h.includes('time_spent'))return 'visits';
      if(h.includes('reporting_to_employee_name')||h.includes('total_distance_travel')||(h.includes('tc')&&h.includes('pc')&&!h.includes('fulfilled_status')))return 'performance';
      if(h.includes('for_date')&&(h.includes('attendance')||h.includes('attendance_status')))return 'attendance';
      if(h.includes('outlet_latitude')||h.includes('outlet_longitude')||(h.includes('outletid')&&h.includes('beat_name')))return 'master';
      if(h.includes('sku_placed')||h.includes('fulfilled_status')||h.includes('order_created_date'))return 'orders';
      if(h.includes('quantity_available')||h.includes('sku_id')||h.includes('sku_code'))return 'stockAudits';
      if(h.includes('collection_amount')||h.includes('payment_mode')||h.includes('bill_no'))return 'collections';
      if(h.includes('tertiary sales')||h.includes('tertiary id')||h.includes('name of sku'))return 'tertiarySales';
      if((h.includes('employee')&&h.includes('manager')&&h.includes('zone'))||h.includes('reporting to manager'))return 'employeeDetails';
      if(h.includes('efe code')||h.includes('efe_code')||h.includes('beauty promoter'))return 'efeEmployees';
    }
  }catch{}
  return null;
}

function handleStagedFile(type,file){
  stagedUploadFiles.set(type,file);
  const b=$(`badge-${type}`);
  if(b){
    b.className='freshness-badge-tag staged';
    const sz=file.size?(file.size/1024).toFixed(1)+' KB':'staged';
    b.textContent=`Staged: ${sz}`;
  }
  const m=$(`meta-${type}`);
  if(m){
    m.textContent=`Selected: "${file.name}" · Ready to load`;
  }
  const card=document.querySelector?.(`.report-upload-card[data-card-type="${type}"]`);
  if(card){
    card.classList.remove('card-fresh','card-stale');
    card.classList.add('card-staged');
  }
}

async function processBulkFiles(files){
  if(!files||!files.length)return;
  let matchedCount=0;
  const matchedNames=[];
  for(const file of Array.from(files)){
    const matchedType=await autoMatchReportFile(file);
    if(matchedType){
      handleStagedFile(matchedType,file);
      matchedCount++;
      matchedNames.push(`${OPERATIONAL_REPORT_META[matchedType].name}`);
    }
  }
  const feedback=$('bulkDropFeedback');
  if(feedback){
    feedback.classList.remove('hidden');
    if(matchedCount>0){
      feedback.className='dropzone-feedback success';
      feedback.textContent=`✓ Auto-matched ${matchedCount} report${matchedCount>1?'s':''}: ${matchedNames.join(', ')}. Click "Apply & Load Reports" below to integrate!`;
    }else{
      feedback.className='dropzone-feedback';
      feedback.textContent='Could not automatically match dropped files. Please select them using the individual report cards below.';
    }
  }
}

function wireUploadDataDialog(){
  const dialog=$('uploadDataDialog');
  if(!dialog)return;

  const openBtns=['openUploadBtn','freshnessBadgeBtn','bannerUploadBtn','openBizomSyncBtn'];
  openBtns.forEach(id=>{
    $(id)?.addEventListener('click',()=>{
      updateFreshnessUI();
      if(!dialog.open&&typeof dialog.showModal==='function')dialog.showModal();
      refreshPwLogSummary();
      if(id==='openBizomSyncBtn'){
        const box=$('bizomAutoSyncBox');
        if(box){
          box.scrollIntoView?.({behavior:'smooth',block:'start'});
          box.style.boxShadow='0 0 0 3px rgba(37,99,235,.35)';
          setTimeout(()=>{if(box)box.style.boxShadow='';},1800);
        }
        $('pwRunSyncBtn')?.focus();
      }
    });
  });

  $('uploadDataClose')?.addEventListener('click',()=>dialog.close());
  $('uploadDataCancel')?.addEventListener('click',()=>dialog.close());
  $('bannerDismissBtn')?.addEventListener('click',()=>{
    $('dataFreshnessBanner')?.classList.add('hidden');
    try{window.sessionStorage?.setItem('bizom_freshness_banner_dismissed','true')}catch(e){}
  });

  OPERATIONAL_REPORT_KEYS.forEach(key=>{
    $(`uploadFile_${key}`)?.addEventListener('change',e=>{
      const f=e.target.files?.[0];
      if(f)handleStagedFile(key,f);
    });
  });

  const dropZone=$('bulkDropZone');
  if(dropZone){
    ['dragenter','dragover'].forEach(eventName=>{
      dropZone.addEventListener(eventName,e=>{
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.add('dragover');
      });
    });
    ['dragleave','drop'].forEach(eventName=>{
      dropZone.addEventListener(eventName,e=>{
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('dragover');
      });
    });
    dropZone.addEventListener('drop',e=>{
      const dt=e.dataTransfer;
      if(dt&&dt.files)processBulkFiles(dt.files);
    });
    dropZone.addEventListener('click',e=>{
      if(e.target!==$('bulkReportFiles'))$('bulkReportFiles')?.click();
    });
  }

  $('bulkReportFiles')?.addEventListener('change',e=>{
    processBulkFiles(e.target.files);
  });

  $('applyUploadDataBtn')?.addEventListener('click',async()=>{
    let loadedCount=0;
    const errors=[];
    const filesToSync=[];
    const uploadedMap={};
    for(const k of OPERATIONAL_REPORT_KEYS){
      const staged=stagedUploadFiles.get(k);
      const input=$(`uploadFile_${k}`);
      const f=staged||(input&&input.files?.[0]);
      if(f){
        try{
          const text=await f.text();
          const rows=parseCSV(text,k);
          validateReport(k,rows);
          state[k]=rows;
          state.loaded[k]=true;
          uploadedMap[k]=rows;
          loadedCount++;
          const targetFilename=OPERATIONAL_REPORT_META[k]?.file || (FILES[k]?FILES[k].replace(/^data\//,''):(f.name||`${k}.csv`));
          filesToSync.push({filename:targetFilename,content:text,reportName:OPERATIONAL_REPORT_META[k]?.name||k});
        }catch(err){
          errors.push(`${OPERATIONAL_REPORT_META[k].name}: ${err.message}`);
        }
      }
    }

    if(errors.length){
      if(typeof alert==='function')alert(`Some reports could not be loaded:\n${errors.join('\n')}`);
      return;
    }

    if(loadedCount===0){
      if(typeof alert==='function')alert('Please select or drop at least one operational CSV report to load.');
      return;
    }

    const applyBtn=$('applyUploadDataBtn');
    const prevBtnTxt=applyBtn?applyBtn.textContent:'';
    if(applyBtn){applyBtn.disabled=true;applyBtn.textContent='⏳ Syncing to Supabase DB…'}
    let dbResults=[],dbErrors=[],syncRes={ok:false};
    try{
      const synced=await syncUploadedReportsToDbAndLocal(uploadedMap,filesToSync);
      dbResults=synced.dbResults;dbErrors=synced.dbErrors;syncRes=synced.localRes;
    }finally{
      if(applyBtn){applyBtn.disabled=false;applyBtn.textContent=prevBtnTxt}
    }

    if(dbErrors.length){
      if(typeof alert==='function')alert(`Supabase sync warning:\n${dbErrors.join('\n')}`);
    }

    const replacedNames=dbResults.filter(r=>r.mode==='replace').map(r=>r.reportKey);
    const upsertedNames=dbResults.filter(r=>r.mode==='upsert').map(r=>r.reportKey);
    let syncNote='';
    if(dbResults.length){
      syncNote=` · Supabase synced (${[replacedNames.length?`Replaced: ${replacedNames.join(', ')}`:'',upsertedNames.length?`Upserted: ${upsertedNames.join(', ')}`:''].filter(Boolean).join('; ')})`;
    }else if(syncRes.ok && syncRes.saved && syncRes.saved.length){
      syncNote=` and saved locally (${syncRes.saved.join(', ')})`;
    }

    stagedUploadFiles.clear();
    OPERATIONAL_REPORT_KEYS.forEach(k=>{
      const inp=$(`uploadFile_${k}`);
      if(inp)inp.value='';
    });
    if($('bulkReportFiles'))$('bulkReportFiles').value='';
    if($('bulkDropFeedback'))$('bulkDropFeedback').classList.add('hidden');

    buildRecords();
    _masterGeoCache=null;_masterGeoRef=null;_empDetailMapCache=null;coordCityCache.clear();state.rosterRevision=(state.rosterRevision||0)+1;
    renderAll();
    updateLoadedDataStatus(dbResults.length?'Supabase DB':'Local Data');
    updateFreshnessUI();
    const gsAutoNote=uploadedMap.orders?await maybeAutoSyncDec26Sheet(uploadedMap.orders):'';
    if(typeof dialog.close==='function')dialog.close();
    showToast(`✓ Loaded ${loadedCount} report${loadedCount>1?'s':''}${syncNote}${gsAutoNote}.`);
  });

  $('resetToBundledBtn')?.addEventListener('click',()=>{
    stagedUploadFiles.clear();
    loadBundled();
    if(typeof dialog.close==='function')dialog.close();
    showToast('✓ Reloaded operational reports from Supabase database.');
  });

  async function refreshPwLogSummary(){
    const el=$('pwLastLogSummary');
    if(!el||typeof fetch!=='function')return;
    try{
      const r=await fetch('/api/automation-logs',{cache:'no-store'});
      if(!r.ok)throw new Error(`HTTP ${r.status}`);
      const data=await r.json();
      if(!data||!data.reports){
        el.innerHTML='No Playwright sync run recorded yet. Choose From/To dates above and click <b>Run</b> or double-click <code>Sync Bizom Reports.bat</code>.';
        return;
      }
      const okCnt=data.okCount??data.reports.filter(x=>x.status==='ok').length;
      const totCnt=data.totalCount??data.reports.length;
      const pills=data.reports.map(rep=>{
        const color=rep.status==='ok'?'#15803d':rep.status==='dry-run'?'#1d4ed8':'#b91c1c';
        return `<span style="display:inline-block;margin:2px 4px 2px 0;padding:1px 6px;border-radius:4px;border:1px solid #cbd5e1;color:${color};font-weight:700;">[${esc(rep.id)}] ${esc(rep.name)}: ${esc(rep.status)}${rep.rows?` (${rep.rows} rows)`:''}</span>`;
      }).join('');
      el.innerHTML=`<div><b>Last Log (${esc(data.timestamp?new Date(data.timestamp).toLocaleString('en-IN'):'Dry-run')}):</b> ${okCnt}/${totCnt} reports · Dates: <b>${esc(data.fromDate||'—')} → ${esc(data.toDate||'—')}</b> · Zones: <b>${esc((data.zones||[]).join(', '))}</b></div><div style="margin-top:4px;">${pills}</div>`;
    }catch(_){
      el.innerHTML='Tip: Run dashboard via <code>Start Dashboard.bat</code> (or double-click <code>Sync Bizom Reports.bat</code>) for 1-click Playwright report downloads &amp; live logs.';
    }
  }

  const defDt=(()=>{const d=new Date(Date.now()-86400000);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`})();
  if($('pwFromDate')&&!$('pwFromDate').value)$('pwFromDate').value=defDt;
  if($('pwToDate')&&!$('pwToDate').value)$('pwToDate').value=defDt;
  refreshPwLogSummary();

  $('pwRunSyncBtn')?.addEventListener('click',async()=>{
    const fromDate=$('pwFromDate')?.value||defDt;
    const toDate=$('pwToDate')?.value||fromDate;
    const zones=[...document.querySelectorAll('.pw-zone-chk:checked')].map(c=>c.value);
    if(!zones.length){if(typeof alert==='function')alert('Select at least one Zone (East, North, South, West).');return}
    const confirmed=typeof confirm==='function'
      ? confirm(`Run Playwright Auto-Download for all 8 Bizom reports?\n\n• Dates: ${fromDate} to ${toDate} (Outlet Master 6999 uses Zone only)\n• Zones: ${zones.join(', ')}\n• Target: Save CSVs to data/ + Sync Supabase DB\n\nClick OK to open Chrome and start download.`)
      : true;
    if(!confirmed)return;
    const btn=$('pwRunSyncBtn'),prevTxt=btn.textContent;
    btn.disabled=true;btn.textContent='⏳ Downloading 8 Bizom Reports…';
    if($('pwLastLogSummary'))$('pwLastLogSummary').textContent=`⏳ Running Playwright for ${fromDate} → ${toDate} (${zones.join(', ')})… Check the Chrome window if Bizom asks to sign in.`;
    try{
      const resp=await fetch('/api/run-bizom-sync',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({fromDate,toDate,zones:zones.join(','),reports:'all'})
      });
      const res=await resp.json();
      await refreshPwLogSummary();
      if(res.ok){
        await loadBundled();
        if(typeof showToast==='function')showToast(`✓ Playwright downloaded & loaded ${res.summary?.okCount||8}/${res.summary?.totalCount||8} Bizom reports!`);
      }else{
        const errMsg=res.error||res.summary?.reports?.filter(x=>x.status==='error').map(x=>`${x.id}: ${x.error}`).join('; ')||'Check automation/logs for details';
        if(typeof alert==='function')alert(`Playwright sync finished with issues:\n${errMsg}`);
      }
    }catch(err){
      if(typeof alert==='function')alert(`Could not trigger local Playwright server (${err.message}).\n\nDouble-click "Sync Bizom Reports.bat" inside User Perfromance folder to run interactively with log recording.`);
    }finally{
      btn.disabled=false;btn.textContent=prevTxt;
    }
  });
}

function roundRect(ctx,x,y,w,h,r,fill,stroke){if(typeof r==='number')r={tl:r,tr:r,br:r,bl:r};ctx.beginPath();ctx.moveTo(x+r.tl,y);ctx.lineTo(x+w-r.tr,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r.tr);ctx.lineTo(x+w,y+h-r.br);ctx.quadraticCurveTo(x+w,y+h,x+w-r.br,y+h);ctx.lineTo(x+r.bl,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r.bl);ctx.lineTo(x,y+r.tl);ctx.quadraticCurveTo(x,y,x+r.tl,y);ctx.closePath();if(fill)ctx.fill();if(stroke)ctx.stroke()}
function showToast(msg){const el=$('toastNotification');if(!el)return;el.textContent=msg;el.classList.remove('hidden');el.classList.add('visible');clearTimeout(_toastTimer);_toastTimer=setTimeout(()=>{el.classList.remove('visible');setTimeout(()=>el.classList.add('hidden'),250)},2400)}
function formatShareText(d){const dateStr=dateLabel(d._date);const maxPts=(POINT_RULES.attPoints||25)+(POINT_RULES.firstCallPoints||25)+(POINT_RULES.prodPoints||25)+(POINT_RULES.stockPoints||10)+(POINT_RULES.eodPoints||10)+(POINT_RULES.bonusPoints||5);const scoreDisplay=d._ratingScore!==null?`${d._ratingScore}/${maxPts} pts`:`0/${maxPts} pts (Absent)`;return `📊 *DAILY COMPLIANCE SCORECARD* 📊\n*Employee:* ${d._name} (${d._user})\n*Date:* ${dateStr}\n*Zone:* ${d._zone||'—'}${d._zsm?` | *ZSM:* ${d._zsm}`:''}\n\n🏆 *Overall Rating:* ${d._compliance.toUpperCase()} (${scoreDisplay})\n\n📋 *Parameter Breakdown:*\n1️⃣ Attendance (${POINT_RULES.attPoints||25} pts): ${d._attPoints}/${POINT_RULES.attPoints||25} pts (${d._attPass?'PASS':'FAIL'}) - Marked: ${timeDisplay(d._attendanceTime)}\n2️⃣ First Call (${POINT_RULES.firstCallPoints||25} pts): ${d._firstCallPoints}/${POINT_RULES.firstCallPoints||25} pts (${d._firstCallPass?'PASS':'FAIL'}) - Call: ${d._firstCall?timeDisplay(d._firstCall):'No call'}\n3️⃣ Productive Calls (${POINT_RULES.prodPoints||25} pts): ${d._prodPoints}/${POINT_RULES.prodPoints||25} pts (${d._prodPass?'PASS':'FAIL'}) - ${d._productive??0} productive\n4️⃣ Stock Audit (${POINT_RULES.stockPoints||10} pts): ${d._stockPoints}/${POINT_RULES.stockPoints||10} pts (${d._stockPass?'PASS':'FAIL'}) - ${d._stockAuditValid}/${d._stockAuditRequired} valid audits\n5️⃣ EOD Report (${POINT_RULES.eodPoints||10} pts): ${d._eodPoints}/${POINT_RULES.eodPoints||10} pts (${d._eodPass?'PASS':'FAIL'}) - ${timeDisplay(d._eod)}\n⭐ Consistency Bonus (${POINT_RULES.bonusPoints||5} pts): ${d._avgBonus}/${POINT_RULES.bonusPoints||5} pts\n\n📍 *Field Metrics:*\n• Confirmed Physical Visits: ${d._verifiedPhysicalCount}/${RULES.visitTarget}\n• Order Amount (OrderReport): ${(d._orderReportAmount||0)>0||(d._orderReportCount||0)>0?`₹${(d._orderReportAmount||0).toLocaleString('en-IN',{maximumFractionDigits:2})} (${d._orderReportCount||0} order${(d._orderReportCount||0)===1?'':'s'})`:'—'}\n• Total Calls: ${d._totalCalls??0}\n${d._exceptions.length?`⚠️ *Exceptions:* ${d._exceptions.join('; ')}`:'✅ All operating rules met!'}\n\nGenerated via Field Pulse Bizom Workspace`}
function renderComplianceCardCanvas(canvas,d){const ctx=canvas.getContext('2d');canvas.width=1100;canvas.height=700;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1100,700);ctx.fillStyle='#2563eb';ctx.fillRect(0,0,1100,6);ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1.5;roundRect(ctx,18,18,1064,664,16,false,true);ctx.fillStyle='#2563eb';ctx.font='800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('FIELD PULSE  ·  SRA DAILY COMPLIANCE SCORECARD',48,54);ctx.fillStyle='#0f172a';ctx.font='800 28px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(d._name,48,88);ctx.fillStyle='#475569';ctx.font='500 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const metaText=`Date: ${dateLabel(d._date)}   |   User ID: ${d._user}   |   Zone: ${d._zone||'—'}${d._zsm?`   |   ZSM: ${d._zsm}`:''}${d._manager?`   |   Manager: ${d._manager}`:''}`;ctx.fillText(metaText,48,112);const badgeColors={'Excellent':'#059669','Good':'#2563eb','Moderate':'#d97706','Bad':'#dc2626','Absent':'#64748b'};const themeColor=badgeColors[d._compliance]||'#2563eb';ctx.fillStyle='#f8fafc';roundRect(ctx,835,36,215,86,12,true,false);ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1.5;roundRect(ctx,835,36,215,86,12,false,true);ctx.fillStyle='#64748b';ctx.font='700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('OVERALL SCORE',852,55);const maxPts=(POINT_RULES.attPoints||25)+(POINT_RULES.firstCallPoints||25)+(POINT_RULES.prodPoints||25)+(POINT_RULES.stockPoints||10)+(POINT_RULES.eodPoints||10)+(POINT_RULES.bonusPoints||5);const basePtsMax=maxPts-(POINT_RULES.bonusPoints||5);const scoreText=d._ratingScore!==null?`${d._ratingScore}/${maxPts}`:`0/${maxPts}`;ctx.fillStyle='#0f172a';ctx.font='800 27px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(scoreText,852,85);ctx.fillStyle=themeColor;ctx.font='800 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(d._compliance.toUpperCase(),852,106);const minSkus=Number(RULES.stockAuditMinSkus)||3;const stockLabel=d._stockAuditRule==='Not required'?'✓ NEW EXEMPT':d._stockPass?'✓ AUDITED':d._stockAuditRule==='Missing'?'✗ MISSING':'✗ INVALID';const stockLine1=d._stockAuditRule==='Not required'?`${d._stockAuditNewCount||0} new outlet(s) exempt`:`Valid: ${d._stockAuditValid} of ${d._stockAuditRequired||0} required`;const params=[{title:`ATTENDANCE (${POINT_RULES.attPoints||25} PTS)`,pts:`${d._attPoints}/${POINT_RULES.attPoints||25} pts`,status:d._attPass?'✓ ON TIME':'✗ LATE / MISS',pass:d._attPass,line1:`Marked: ${timeDisplay(d._attendanceTime)}`,line2:`Target: By ${clockLabel(RULES.attendanceGrace||635)}`},{title:`FIRST CALL (${POINT_RULES.firstCallPoints||25} PTS)`,pts:`${d._firstCallPoints}/${POINT_RULES.firstCallPoints||25} pts`,status:d._firstCallPass?'✓ ON TIME':'✗ LATE / NONE',pass:d._firstCallPass,line1:`Time: ${d._firstCall?timeDisplay(d._firstCall):'No call recorded'}`,line2:`Target: By ${clockLabel(RULES.graceEnd||690)}`},{title:`PRODUCTIVE CALLS (${POINT_RULES.prodPoints||25} PTS)`,pts:`${d._prodPoints}/${POINT_RULES.prodPoints||25} pts`,status:d._prodPass?'✓ ACHIEVED':'✗ ZERO ORDERS',pass:d._prodPass,line1:`Productive calls: ${d._productive??0}`,line2:`Target: ≥1 productive call`},{title:`STOCK AUDIT (${POINT_RULES.stockPoints||10} PTS)`,pts:`${d._stockPoints}/${POINT_RULES.stockPoints||10} pts`,status:stockLabel,pass:d._stockPass,line1:stockLine1,line2:`Target: ≥${minSkus} non-tester SKUs (existing outlets)`},{title:`EOD REPORT (${POINT_RULES.eodPoints||10} PTS)`,pts:`${d._eodPoints}/${POINT_RULES.eodPoints||10} pts`,status:d._eodPass?'✓ SUBMITTED':'✗ MISSING',pass:d._eodPass,line1:`Time: ${timeDisplay(d._eod)}`,line2:`Target: Timely EOD submission`},{title:`CONSISTENCY BONUS (${POINT_RULES.bonusPoints||5} PTS)`,pts:`${d._avgBonus}/${POINT_RULES.bonusPoints||5} pts`,status:`BASE: ${d._baseScore}/${basePtsMax}`,pass:d._avgBonus>=4,line1:`Bonus multiplier: ${d._avgBonus} pts`,line2:`Average of core 5 metrics`}];const colW=318,gapX=24,rowH=120,gapY=16;const startX=48,startY=140;params.forEach((p,i)=>{const col=i%3,row=Math.floor(i/3);const px=startX+col*(colW+gapX);const py=startY+row*(rowH+gapY);ctx.fillStyle='#ffffff';roundRect(ctx,px,py,colW,rowH,10,true,false);ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1;roundRect(ctx,px,py,colW,rowH,10,false,true);ctx.fillStyle='#475569';ctx.font='700 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(p.title,px+14,py+22);const tagColor=p.pass?'#059669':'#dc2626';ctx.fillStyle=tagColor;ctx.font='800 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const tagWidth=ctx.measureText(p.status).width;ctx.fillText(p.status,px+colW-14-tagWidth,py+22);ctx.fillStyle='#0f172a';ctx.font='800 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(p.pts,px+14,py+54);ctx.strokeStyle='#e2e8f0';ctx.beginPath();ctx.moveTo(px+14,py+66);ctx.lineTo(px+colW-14,py+66);ctx.stroke();ctx.fillStyle='#334155';ctx.font='600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(p.line1,px+14,py+86);ctx.fillStyle='#64748b';ctx.font='500 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(p.line2,px+14,py+104)});const myY=416,myH=78;ctx.fillStyle='#f8fafc';roundRect(ctx,48,myY,1002,myH,10,true,false);ctx.strokeStyle='#cbd5e1';roundRect(ctx,48,myY,1002,myH,10,false,true);const empOrders=allOrderRecords().filter(o=>o._date===d._date&&key(o._user)===key(d._user));const orderTotal=empOrders.reduce((s,o)=>s+o._amount,0);const repAmt=d._orderReportAmount??orderTotal??0;const repCnt=d._orderReportCount??empOrders.length;const metrics=[{label:'CONFIRMED PHYSICAL',val:`${d._verifiedPhysicalCount} / ${RULES.visitTarget} visits`,sub:`${d._visitRule}`},{label:'ORDER AMOUNT',val:(repAmt>0||repCnt>0)?`₹${repAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}`:'—',sub:`${repCnt} order${repCnt===1?'':'s'} · OrderReport`},{label:'TOTAL CALLS',val:`${d._totalCalls??0} calls`,sub:`${d._allVisits?d._allVisits.length:0} in visit log`},{label:'ORDERS BOOKED',val:`${empOrders.length} orders`,sub:`₹${orderTotal.toLocaleString('en-IN',{maximumFractionDigits:0})} value`}];const mColW=1002/4;metrics.forEach((m,idx)=>{const mx=48+idx*mColW;ctx.fillStyle='#64748b';ctx.font='700 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(m.label,mx+18,myY+23);ctx.fillStyle='#0f172a';ctx.font='800 16px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(m.val,mx+18,myY+47);ctx.fillStyle='#475569';ctx.font='500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(m.sub,mx+18,myY+65);if(idx<3){ctx.strokeStyle='#e2e8f0';ctx.beginPath();ctx.moveTo(mx+mColW,myY+14);ctx.lineTo(mx+mColW,myY+myH-14);ctx.stroke()}});const nyY=508,nyH=108;ctx.fillStyle='#f8fafc';roundRect(ctx,48,nyY,1002,nyH,10,true,false);ctx.strokeStyle='#cbd5e1';roundRect(ctx,48,nyY,1002,nyH,10,false,true);ctx.fillStyle='#1e293b';ctx.font='700 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('AUDIT FINDINGS & FIELD NOTES',66,nyY+26);if(d._exceptions&&d._exceptions.length){ctx.fillStyle='#b91c1c';ctx.font='600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const lines=[];let curLine='';for(const ex of d._exceptions){const testLine=curLine?`${curLine}   •   ${ex}`:`•  ${ex}`;if(ctx.measureText(testLine).width>940){lines.push(curLine);curLine=`•  ${ex}`}else curLine=testLine}if(curLine)lines.push(curLine);lines.slice(0,3).forEach((line,li)=>{ctx.fillText(line,66,nyY+52+li*22)})}else{ctx.fillStyle='#047857';ctx.font='600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('✓ Outstanding operational compliance. All attendance, visit proximity, productive calls, stock audit, and EOD rules met.',66,nyY+56)}ctx.fillStyle='#64748b';ctx.font='500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`Bizom Field Pulse Automated Compliance System · Confidential Internal Use Only`,48,646);const rightText=`Report Score: ${scoreText}`;const rw=ctx.measureText(rightText).width;ctx.fillText(rightText,1050-rw,646)}
function formatRegisterSnapshotText(daily){const empCount=new Set(daily.map(d=>key(d._user))).size;const compliant=daily.filter(d=>['Good','Excellent'].includes(d._compliance)).length;const pct=daily.length?Math.round(compliant/daily.length*100):0;const totalOrderAmt=daily.reduce((s,d)=>s+(d._orderReportAmount||0),0);const totalCalls=daily.reduce((s,d)=>s+(d._totalCalls||0),0);const totalPhysical=daily.reduce((s,d)=>s+(d._verifiedPhysicalCount||0),0);const totalCol=daily.reduce((s,d)=>s+(d._collectionAmount||0),0);const from=$('dateFromFilter').value||'Earliest';const to=$('dateToFilter').value||'Latest';const zsm=$('zsmFilter')?.value!=='all'?$('zsmFilter').value:'All ZSMs';const zones=selectedZones().join(', ')||'All zones';return `📊 *FIELD PULSE · COMPLIANCE REGISTER FULL SNAPSHOT* 📊\n📅 *Period:* ${from} to ${to}\n🗺️ *Scope:* Zones: ${zones} | ZSM: ${zsm}\n👥 *Coverage:* ${empCount} Employees | ${daily.length} Daily Records\n\n🏆 *Performance & Compliance:*\n• Good / Excellent: *${compliant} of ${daily.length}* (${pct}%)\n• Confirmed Physical Visits: *${totalPhysical}*\n• Order Amount (OrderReport): *₹${totalOrderAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}*\n• Total Collections: *₹${totalCol.toLocaleString('en-IN')}*\n• Total Calls Reported: *${totalCalls}*\n\n📸 *Attached:* Full high-resolution compliance register snapshot image.\n\nGenerated via Field Pulse Bizom Workspace`}
function renderRegisterSnapshotCanvas(canvas,sorted){const ctx=canvas.getContext('2d');const padX=28;canvas.width=1400;const headerH=150,thH=38,rowH=46,footerH=46;const totalRows=sorted.length;canvas.height=headerH+thH+totalRows*rowH+footerH;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1400,canvas.height);ctx.fillStyle='#2563eb';ctx.fillRect(0,0,1400,5);ctx.fillStyle='#2563eb';ctx.font='800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('BIZOM FIELD PULSE  ·  COMPLIANCE AUDIT WORKSPACE',padX,36);ctx.fillStyle='#0f172a';ctx.font='800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('Employee Compliance Register Snapshot',padX,68);const from=$('dateFromFilter').value||(sorted[0]?._date?dateLabel(sorted[0]._date):'Earliest');const to=$('dateToFilter').value||(sorted.at(-1)?._date?dateLabel(sorted.at(-1)._date):'Latest');const zsm=$('zsmFilter')?.value!=='all'?$('zsmFilter').value:'All ZSMs';const zones=selectedZones().join(', ')||'All zones';const empCount=new Set(sorted.map(d=>key(d._user))).size;const compliant=sorted.filter(d=>['Good','Excellent'].includes(d._compliance)).length;const pct=dailyPct(compliant,sorted.length);function dailyPct(c,n){return n?Math.round(c/n*100):0}const totalOrderAmt=sorted.reduce((s,d)=>s+(d._orderReportAmount||0),0);const totalCalls=sorted.reduce((s,d)=>s+(d._totalCalls||0),0);const totalPhysical=sorted.reduce((s,d)=>s+(d._verifiedPhysicalCount||0),0);const totalCol=sorted.reduce((s,d)=>s+(d._collectionAmount||0),0);ctx.fillStyle='#475569';ctx.font='500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`Period: ${from} to ${to}   |   Zones: ${zones}   |   ZSM: ${zsm}   |   Generated: ${new Date().toLocaleDateString('en-IN')}`,padX,92);const chips=[`Employees: ${empCount}`,`Records: ${sorted.length}`,`Good/Exc: ${compliant} (${pct}%)`,`Physical: ${totalPhysical}`,`Order Amt: ₹${totalOrderAmt.toLocaleString('en-IN',{maximumFractionDigits:2})}`,`Collected: ₹${totalCol.toLocaleString('en-IN')}`,`Calls: ${totalCalls}`];let chipX=padX;ctx.font='700 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';chips.forEach(c=>{const cw=ctx.measureText(c).width+20;ctx.fillStyle='#f8fafc';roundRect(ctx,chipX,108,cw,26,6,true,false);ctx.strokeStyle='#cbd5e1';roundRect(ctx,chipX,108,cw,26,6,false,true);ctx.fillStyle='#0f172a';ctx.fillText(c,chipX+10,125);chipX+=cw+10});const cols=[{label:'DATE',w:86,x:padX},{label:'ZONE',w:68,x:padX+86},{label:'EMPLOYEE',w:200,x:padX+154},{label:'ATTENDANCE',w:100,x:padX+354},{label:'FIRST CALL',w:100,x:padX+454},{label:'VISITS',w:116,x:padX+554},{label:'AMOUNT',w:90,x:padX+670},{label:'PRODUCTIVE',w:86,x:padX+760},{label:'COLLECTION',w:114,x:padX+846},{label:'STOCK AUDIT',w:130,x:padX+960},{label:'OVERALL RATING',w:254,x:padX+1090}];ctx.fillStyle='#f1f5f9';ctx.fillRect(0,150,1400,thH);ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,150);ctx.lineTo(1400,150);ctx.moveTo(0,150+thH);ctx.lineTo(1400,150+thH);ctx.stroke();ctx.fillStyle='#334155';ctx.font='800 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';cols.forEach(col=>{ctx.fillText(col.label,col.x+8,150+23)});sorted.forEach((d,idx)=>{const ry=188+idx*rowH;ctx.fillStyle=idx%2===0?'#ffffff':'#f8fafc';ctx.fillRect(0,ry,1400,rowH);ctx.strokeStyle='#e2e8f0';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,ry+rowH);ctx.lineTo(1400,ry+rowH);ctx.stroke();ctx.fillStyle='#1e293b';ctx.font='700 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(dateLabel(d._date),cols[0].x+8,ry+27);ctx.fillStyle='#f1f5f9';roundRect(ctx,cols[1].x+6,ry+13,56,20,5,true,false);ctx.strokeStyle='#e2e8f0';roundRect(ctx,cols[1].x+6,ry+13,56,20,5,false,true);ctx.fillStyle='#475569';ctx.font='700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(d._zone||'—',cols[1].x+14,ry+27);ctx.fillStyle='#0f172a';ctx.font='700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const empName=ctx.measureText(d._name).width>200?d._name.slice(0,22)+'…':d._name;ctx.fillText(empName,cols[2].x+8,ry+19);ctx.fillStyle='#64748b';ctx.font='500 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`${d._user}${d._zsm?' · '+d._zsm:''}`,cols[2].x+8,ry+34);ctx.fillStyle='#1e293b';ctx.font='600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(timeDisplay(d._attendanceTime),cols[3].x+8,ry+27);ctx.fillStyle='#1e293b';ctx.font='600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(d._firstCall?timeDisplay(d._firstCall):'—',cols[4].x+8,ry+27);ctx.fillStyle='#0f172a';ctx.font='800 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`${d._verifiedPhysicalCount}/6`,cols[5].x+8,ry+19);ctx.fillStyle='#64748b';ctx.font='400 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`${d._totalCalls??0} calls · ${d._verifiedPhysicalCount} phys`,cols[5].x+8,ry+34);ctx.fillStyle='#1e293b';ctx.font='600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText((d._orderReportAmount||0)>0||(d._orderReportCount||0)>0?`₹${(d._orderReportAmount||0).toLocaleString('en-IN',{maximumFractionDigits:2})}`:'—',cols[6].x+8,ry+27);ctx.fillStyle='#0f172a';ctx.font='800 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(d._productive===null?'—':String(d._productive),cols[7].x+8,ry+27);if(d._collectionAmount>0){ctx.fillStyle='#0f172a';ctx.font='800 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`₹${d._collectionAmount.toLocaleString('en-IN',{maximumFractionDigits:0})}`,cols[8].x+8,ry+19);ctx.fillStyle='#64748b';ctx.font='400 9px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(`${d._collectionCount} receipt${d._collectionCount===1?'':'s'}`,cols[8].x+8,ry+34)}else{ctx.fillStyle='#94a3b8';ctx.font='600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('—',cols[8].x+8,ry+27)}ctx.fillStyle='#0f172a';ctx.font='800 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const totalSA=(d._stockAuditRequired||0)>0?d._stockAuditRequired:(d._stockAuditValid+d._stockAuditInvalid);ctx.fillText(d._stockAuditRule==='Not required'?'Exempt':`${d._stockAuditValid}/${totalSA}`,cols[9].x+8,ry+19);const auditStatusText=d._stockAuditRule==='Not required'?`Not req (${d._stockAuditNewCount} new)`:!state.loaded.stockAudits||d._stockAuditRule==='Missing'?'Missing':d._stockAuditInvalid?`${d._stockAuditInvalid} invalid`:'Valid';ctx.fillStyle=auditStatusText==='Valid'?'#166534':auditStatusText.startsWith('Not req')?'#0369a1':auditStatusText==='Missing'?'#991b1b':'#b45309';ctx.font='700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(auditStatusText,cols[9].x+8,ry+34);const badgeColors={'Excellent':{bg:'#d1fae5',text:'#065f46',border:'#a7f3d0'},'Good':{bg:'#dbeafe',text:'#1e40af',border:'#bfdbfe'},'Moderate':{bg:'#fef3c7',text:'#92400e',border:'#fde68a'},'Bad':{bg:'#fee2e2',text:'#991b1b',border:'#fecaca'},'Absent':{bg:'#f1f5f9',text:'#475569',border:'#e2e8f0'}};const bColor=badgeColors[d._compliance]||badgeColors['Good'];const badgeText=`${d._compliance} · ${d._ratingScore!==null?d._ratingScore+'%':'0%'}`;ctx.font='800 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const bw=ctx.measureText(badgeText).width+14;ctx.fillStyle=bColor.bg;roundRect(ctx,cols[10].x+8,ry+13,bw,20,5,true,false);ctx.strokeStyle=bColor.border;roundRect(ctx,cols[10].x+8,ry+13,bw,20,5,false,true);ctx.fillStyle=bColor.text;ctx.fillText(badgeText,cols[10].x+15,ry+27);if(d._exceptions&&d._exceptions.length){let exX=cols[10].x+8+bw+6;d._exceptions.slice(0,2).forEach(ex=>{let short=ex;if(/Verified physical/i.test(ex))short='Visits < 6';else if(/phone call/i.test(ex))short='Phone calls';else if(/No productive/i.test(ex))short='No PC';else if(/First call after/i.test(ex))short='Late 1st call';else if(/Attendance after/i.test(ex))short='Late att';else if(/Stock audit/i.test(ex))short='Stock audit';else if(/EOD missing/i.test(ex))short='EOD miss';ctx.font='700 9px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';const ew=ctx.measureText(short).width+10;if(exX+ew<cols[10].x+cols[10].w){ctx.fillStyle='#fee2e2';roundRect(ctx,exX,ry+14,ew,18,4,true,false);ctx.strokeStyle='#fecaca';roundRect(ctx,exX,ry+14,ew,18,4,false,true);ctx.fillStyle='#991b1b';ctx.fillText(short,exX+5,ry+27);exX+=ew+4}});if(d._exceptions.length>2&&exX+24<cols[10].x+cols[10].w){ctx.fillStyle='#f1f5f9';roundRect(ctx,exX,ry+14,24,18,4,true,false);ctx.strokeStyle='#e2e8f0';roundRect(ctx,exX,ry+14,24,18,4,false,true);ctx.fillStyle='#475569';ctx.fillText(`+${d._exceptions.length-2}`,exX+4,ry+27)}}});const fy=188+totalRows*rowH;ctx.fillStyle='#f8fafc';ctx.fillRect(0,fy,1400,footerH);ctx.strokeStyle='#cbd5e1';ctx.beginPath();ctx.moveTo(0,fy);ctx.lineTo(1400,fy);ctx.stroke();ctx.fillStyle='#64748b';ctx.font='600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText('Bizom Field Pulse Automated Compliance System · Confidential Internal Audit Snapshot',padX,fy+27);const rightFoot=`Total ${sorted.length} Employee-Day Records`;const rfw=ctx.measureText(rightFoot).width;ctx.fillText(rightFoot,1400-padX-rfw,fy+27)}
function getTertiarySnapshotData(tab=state.tertTab||'managers'){
  const t=model.tertiary||{sales:[],promoters:[],outlets:[],byManager:new Map(),attendanceLogs:[],totalEfes:0,totalActiveEfes:0,totalSellingEfes:0,totalMarkedPunches:0,promotersWithAttendance:0,overallAttendanceRate:0};
  const from=$('dateFromFilter')?.value||'',to=$('dateToFilter')?.value||'',zsm=$('zsmFilter')?.value||'all',manager=$('managerFilter')?.value||'all',empStatus=selectedEmpStatus(),searchStr=key($('searchFilter')?.value||'');
  const filteredSales=(t.sales||[]).filter(s=>(!from||s._date>=from)&&(!to||s._date<=to)&&(!searchStr||[s._promoter,s._outletName,s._outletId,s._brand,s._sku,s._category].some(x=>key(x).includes(searchStr))));
  const curAmt=Math.round(filteredSales.reduce((sum,s)=>sum+s._amount,0)*100)/100,curQty=filteredSales.reduce((sum,s)=>sum+s._qty,0),curOutlets=new Set(filteredSales.map(s=>s._outletId).filter(Boolean)).size,sellingInScope=new Set(filteredSales.map(s=>s._promoterKey)).size;
  const mgrList=[...(t.byManager?.values()||[])].filter(m=>(zsm==='all'||zsmForEmployee(m.name)===zsm)&&(manager==='all'||m.name===manager||m.canonicalName===manager)&&(empStatus==='all'||employeeEmploymentStatus(m.name)===empStatus)&&(!searchStr||[m.name,m.canonicalName].some(x=>key(x).includes(searchStr)))).sort((a,b)=>b.amount-a.amount||b.sellingEfes-a.sellingEfes);
  const promoterList=(t.promoters||[]).filter(p=>(zsm==='all'||p._zsmCanonical===zsm||p._zsm===zsm)&&(manager==='all'||p._supervisorCanonical===manager||p._asmCanonical===manager)&&(empStatus==='all'||(empStatus==='Active'?p._status.toLowerCase()==='active':p._status.toLowerCase()!=='active'))&&(!searchStr||[p._name,p._code,p._store,p._outletId,p._city,p._supervisorCanonical,p._asmCanonical].some(x=>key(x).includes(searchStr)))).sort((a,b)=>b._amount-a._amount||b._qty-a._qty||a._name.localeCompare(b._name));
  const attLogs=(t.attendanceLogs||[]).filter(a=>(!from||a._date>=from)&&(!to||a._date<=to)&&(zsm==='all'||zsmForEmployee(a._supervisor)===zsm||zsmForEmployee(a._name)===zsm)&&(manager==='all'||a._supervisor===manager||canonicalEmployeeName(a._supervisor)===manager)&&(!searchStr||[a._code,a._name,a._beat,a._supervisor,a._type,a._status].some(x=>key(x).includes(searchStr)))).sort((a,b)=>b._date.localeCompare(a._date)||a._name.localeCompare(b._name));
  const outlets=(t.outlets||[]).filter(o=>!searchStr||[o._name,o._id,o._city,o._category,o._promoters].some(x=>key(x).includes(searchStr)));
  let title='Field Supervision & ASMs',cols=[],rows=[];
  if(tab==='activity'){
    const actData=getFilteredEfeActivity(searchStr),st=actData.stats;
    if((state.efeActivityMode||'summary')==='daily'){
      title='EFE Daily Activity (Yes / No Log)';
      cols=[{label:'DATE',w:95,x:28},{label:'CODE',w:90,x:123},{label:'PROMOTER',w:235,x:213},{label:'STORE / CITY',w:260,x:448},{label:'ATTENDANCE',w:125,x:708},{label:'STOCK AUDIT',w:135,x:833},{label:'SALE',w:155,x:968},{label:'EOD',w:125,x:1123},{label:'COUNT',w:124,x:1248}];
      rows=actData.logs.slice(0,45).map(a=>[dateLabel(a._date),a._code,a._name,`${a._store} (${a._city||'—'})`,a._attendance?'Yes':'No',a._stockAudit?`Yes (${a._stockSkus})`:'No',a._sale?`Yes (₹${Math.round(a._saleAmount).toLocaleString('en-IN')})`:'No',a._eod?'Yes':'No',`${a._doneCount}/4`]);
    }else{
      title='EFE Activity Compliance (Yes / No Counts)';
      cols=[{label:'#',w:48,x:28},{label:'CODE',w:90,x:76},{label:'PROMOTER',w:230,x:166},{label:'STORE',w:210,x:396},{label:'DAYS',w:65,x:606},{label:'ATTENDANCE',w:145,x:671},{label:'STOCK AUDIT',w:145,x:816},{label:'SALE',w:170,x:961},{label:'EOD',w:145,x:1131},{label:'DONE',w:96,x:1276}];
      rows=actData.summary.slice(0,45).map((p,i)=>[`#${i+1}`,p._code,p._name,p._store,String(p._days),`${p._attYes}Y / ${p._attNo}N`,`${p._stockYes}Y / ${p._stockNo}N`,`${p._saleYes}Y / ${p._saleNo}N${p._saleAmount>0?` (₹${Math.round(p._saleAmount).toLocaleString('en-IN')})`:''}`,`${p._eodYes}Y / ${p._eodNo}N`,`${p._doneTotal}/${p._possibleTotal}`]);
    }
    return {t,tab,title,from:from||'Earliest',to:to||'Latest',zsm,manager,curAmt:st.saleAmt,curQty:st.stockSkus,curOutlets:st.efeCount,sellingInScope:st.saleYes,filteredSales,mgrList,promoterList,attLogs,outlets,actStats:st,cols,rows};
  }else if(tab==='promoters'){
    title='In-Store Promoters (EFEs)';
    cols=[{label:'CODE',w:96,x:28},{label:'PROMOTER',w:260,x:124},{label:'STATUS',w:90,x:384},{label:'STORE COUNTER',w:270,x:474},{label:'SUPERVISOR',w:220,x:744},{label:'ATTENDANCE',w:120,x:964},{label:'UNITS',w:80,x:1084},{label:'TERTIARY MRP',w:208,x:1164}];
    rows=promoterList.slice(0,45).map(p=>[p._code,p._name,p._status,`${p._store} (${p._city||'—'})`,p._supervisorCanonical||'—',p._attTotalDays>0?`${p._attMarkedDays}/${p._attTotalDays} (${p._attRate}%)`:'No logs',String(p._qty),p._amount>0?`₹${Math.round(p._amount).toLocaleString('en-IN')}`:'—']);
  }else if(tab==='attendance'){
    title='Promoter Attendance Register';
    cols=[{label:'DATE',w:105,x:28},{label:'CODE',w:95,x:133},{label:'PROMOTER',w:250,x:228},{label:'STORE / BEAT',w:290,x:478},{label:'SUPERVISOR',w:230,x:768},{label:'STATUS',w:120,x:998},{label:'TYPE',w:130,x:1118},{label:'PUNCH IN',w:124,x:1248}];
    rows=attLogs.slice(0,45).map(a=>[dateLabel(a._date),a._code,a._name,a._beat||'—',a._supervisor||'—',a._isMarked?'Marked':'Not Marked',a._type||'—',a._time?timeDisplay(a._time):'—']);
  }else if(tab==='outlets'){
    title='Retail Counter Outlets';
    cols=[{label:'#',w:55,x:28},{label:'RETAIL COUNTER STORE',w:340,x:83},{label:'CATEGORY',w:160,x:423},{label:'CITY',w:150,x:583},{label:'EFEs',w:220,x:733},{label:'UNITS',w:100,x:953},{label:'REVENUE (MRP)',w:180,x:1053},{label:'TXNS',w:139,x:1233}];
    rows=outlets.slice(0,45).map((o,i)=>[`#${i+1}`,o._name,o._category,o._city,`${o._promotersCount} · ${o._promoters||'—'}`,String(o._qty),`₹${Math.round(o._amount).toLocaleString('en-IN')}`,String(o._txns)]);
  }else if(tab==='sales'){
    title='Tertiary Counter Sell-Out Log';
    cols=[{label:'DATE & TIME',w:170,x:28},{label:'PROMOTER',w:220,x:198},{label:'OUTLET COUNTER',w:280,x:418},{label:'BRAND',w:120,x:698},{label:'SKU PLACED',w:310,x:818},{label:'QTY',w:70,x:1128},{label:'MRP VALUE',w:174,x:1198}];
    rows=filteredSales.slice(0,45).map(s=>[s._dateTime,s._promoter,s._outletName,s._brand||'—',s._sku,String(s._qty),`₹${Math.round(s._amount).toLocaleString('en-IN')}`]);
  }else{
    cols=[{label:'#',w:55,x:28},{label:'MANAGER / SUPERVISOR',w:290,x:83},{label:'ZONE',w:95,x:373},{label:'EFEs (ACT/TOT)',w:145,x:468},{label:'SELLING',w:105,x:613},{label:'STRIKE RATE',w:125,x:718},{label:'COUNTERS',w:110,x:843},{label:'UNITS / TXNS',w:160,x:953},{label:'TERTIARY MRP',w:259,x:1113}];
    rows=mgrList.slice(0,45).map((m,i)=>{const strike=m.activeEfes>0?Math.round((m.sellingEfes/m.activeEfes)*100):0;return[`#${i+1}`,m.canonicalName,zoneForEmployee(m.name,'','')||'—',`${m.activeEfes}/${m.totalEfes}`,String(m.sellingEfes),`${strike}%`,String(m.outlets.size),`${m.qty} (${m.txns} txns)`,m.amount>0?`₹${Math.round(m.amount).toLocaleString('en-IN')}`:'—']});
  }
  return {t,tab,title,from:from||'Earliest',to:to||'Latest',zsm,manager,curAmt,curQty,curOutlets,sellingInScope,filteredSales,mgrList,promoterList,attLogs,outlets,cols,rows};
}
function formatTertiarySnapshotText(tModel,tab=state.tertTab||'managers'){
  const snap=getTertiarySnapshotData(tab);
  if(tab==='activity'&&snap.actStats){
    const s=snap.actStats;
    return `📊 *FIELD PULSE · EFE ACTIVITY SNAPSHOT* 📊\n📂 *View:* ${snap.title}\n📅 *Period:* ${snap.from} to ${snap.to}\n🗺️ *Scope:* ZSM: ${snap.zsm} | Manager: ${snap.manager}\n\n✅ *EFE Activity Compliance (${s.efeCount} EFEs · ${s.daysCount} logs):*\n• Attendance: *${s.attYes} Yes / ${s.attNo} No*\n• Stock Audit: *${s.stockYes} Yes / ${s.stockNo} No* (${s.stockSkus} SKUs)\n• Tertiary Sale: *${s.saleYes} Yes / ${s.saleNo} No* (₹${Math.round(s.saleAmt).toLocaleString('en-IN')})\n• EOD Submitted: *${s.eodYes} Yes / ${s.eodNo} No*\n• Total Done Count: *${s.doneTotal} / ${s.possibleTotal}* (${s.full4Days} days with all 4 Yes)\n\n📸 *Attached:* Full high-resolution EFE Activity snapshot image.\n\nGenerated via Field Pulse Bizom Workspace`;
  }
  return `📊 *FIELD PULSE · TERTIARY GT SNAPSHOT* 📊\n📂 *View:* ${snap.title}\n📅 *Period:* ${snap.from} to ${snap.to}\n🗺️ *Scope:* ZSM: ${snap.zsm} | Manager: ${snap.manager}\n\n🛍️ *Tertiary Sell-Out Summary:*\n• Tertiary Sales (MRP): *₹${Math.round(snap.curAmt).toLocaleString('en-IN')}*\n• Units Sold: *${snap.curQty.toLocaleString('en-IN')}* (${snap.filteredSales.length} txns)\n• Active In-Store Promoters: *${snap.t.totalActiveEfes} of ${snap.t.totalEfes}* (${snap.sellingInScope} selling)\n• Attendance Punches: *${snap.t.totalMarkedPunches||0}* (${snap.t.overallAttendanceRate||0}% duty)\n• Retail Counters with Sales: *${snap.curOutlets}*\n\n📸 *Attached:* Full high-resolution Tertiary GT snapshot image.\n\nGenerated via Field Pulse Bizom Workspace`;
}
function renderTertiarySnapshotCanvas(canvas,tab=state.tertTab||'managers'){
  const snap=getTertiarySnapshotData(tab),ctx=canvas.getContext('2d'),padX=28;
  canvas.width=1400;
  const headerH=150,thH=38,rowH=42,footerH=46,rows=snap.rows.length?snap.rows:[['—','No records match the current filters']];
  canvas.height=headerH+thH+rows.length*rowH+footerH;
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,1400,canvas.height);
  ctx.fillStyle='#7c3aed';ctx.fillRect(0,0,1400,5);
  ctx.fillStyle='#7c3aed';ctx.font='800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('BIZOM FIELD PULSE  ·  TERTIARY GT (IN-STORE RETAIL)',padX,36);
  ctx.fillStyle='#0f172a';ctx.font='800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`Tertiary GT Snapshot · ${snap.title}`,padX,68);
  ctx.fillStyle='#475569';ctx.font='500 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`Period: ${snap.from} to ${snap.to}   |   ZSM: ${snap.zsm}   |   Manager: ${snap.manager}   |   Generated: ${new Date().toLocaleDateString('en-IN')}`,padX,92);
  const chips=tab==='activity'&&snap.actStats
    ?[`Attendance: ${snap.actStats.attYes}Y / ${snap.actStats.attNo}N`,`Stock Audit: ${snap.actStats.stockYes}Y / ${snap.actStats.stockNo}N`,`Sale: ${snap.actStats.saleYes}Y / ${snap.actStats.saleNo}N (₹${Math.round(snap.actStats.saleAmt).toLocaleString('en-IN')})`,`EOD: ${snap.actStats.eodYes}Y / ${snap.actStats.eodNo}N`,`Activity Done: ${snap.actStats.doneTotal}/${snap.actStats.possibleTotal}`]
    :[`Tertiary Sales: ₹${Math.round(snap.curAmt).toLocaleString('en-IN')}`,`Units Sold: ${snap.curQty.toLocaleString('en-IN')}`,`Active EFEs: ${snap.t.totalActiveEfes}/${snap.t.totalEfes}`,`Selling EFEs: ${snap.sellingInScope}`,`Duty Punches: ${snap.t.totalMarkedPunches||0}`,`Counters: ${snap.curOutlets}`];
  let chipX=padX;ctx.font='700 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  chips.forEach(c=>{const cw=ctx.measureText(c).width+20;ctx.fillStyle='#faf5ff';roundRect(ctx,chipX,108,cw,26,6,true,false);ctx.strokeStyle='#ddd6fe';roundRect(ctx,chipX,108,cw,26,6,false,true);ctx.fillStyle='#5b21b6';ctx.fillText(c,chipX+10,125);chipX+=cw+10});
  ctx.fillStyle='#f1f5f9';ctx.fillRect(0,150,1400,thH);
  ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,150);ctx.lineTo(1400,150);ctx.moveTo(0,150+thH);ctx.lineTo(1400,150+thH);ctx.stroke();
  ctx.fillStyle='#334155';ctx.font='800 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  snap.cols.forEach(col=>ctx.fillText(col.label,col.x+8,150+23));
  rows.forEach((r,idx)=>{
    const ry=188+idx*rowH;
    ctx.fillStyle=idx%2===0?'#ffffff':'#f8fafc';ctx.fillRect(0,ry,1400,rowH);
    ctx.strokeStyle='#e2e8f0';ctx.beginPath();ctx.moveTo(0,ry+rowH);ctx.lineTo(1400,ry+rowH);ctx.stroke();
    snap.cols.forEach((col,ci)=>{
      const raw=String(r[ci]??'—');
      const maxChars=Math.max(6,Math.floor((col.w-16)/6.5));
      const txt=raw.length>maxChars?raw.slice(0,maxChars-1)+'…':raw;
      ctx.fillStyle=raw.startsWith('₹')?'#6d28d9':'#0f172a';
      ctx.font=raw.startsWith('₹')||ci<=1?'700 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif':'500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(txt,col.x+8,ry+25);
    });
  });
  const fy=188+rows.length*rowH;
  ctx.fillStyle='#f8fafc';ctx.fillRect(0,fy,1400,footerH);
  ctx.strokeStyle='#cbd5e1';ctx.beginPath();ctx.moveTo(0,fy);ctx.lineTo(1400,fy);ctx.stroke();
  ctx.fillStyle='#64748b';ctx.font='600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('Bizom Field Pulse · Tertiary GT (In-Store Promoters & Counter Sell-Out)',padX,fy+27);
  const rightFoot=`Showing ${snap.rows.length} row${snap.rows.length===1?'':'s'} · ${snap.title}`;
  ctx.fillText(rightFoot,1400-padX-ctx.measureText(rightFoot).width,fy+27);
}
function formatPerformanceSnapshotText(records,daily){
  const list=records||[];
  const from=typeof document!=='undefined'&&$('dateFromFilter')?$('dateFromFilter').value||'Earliest':'Earliest';
  const to=typeof document!=='undefined'&&$('dateToFilter')?$('dateToFilter').value||'Latest':'Latest';
  const totalSecAmt=list.reduce((s,r)=>s+(r.totalOrderAmount||0),0);
  const totalSecCnt=list.reduce((s,r)=>s+(r.totalOrderCount||0),0);
  const totalCol=list.reduce((s,r)=>s+(r.totalCol||0),0);
  const totalReq=list.reduce((s,r)=>s+(r.stockReqOutlets||0),0);
  const totalValid=list.reduce((s,r)=>s+(r.stockValidOutlets||0),0);
  const totalTester=list.reduce((s,r)=>s+(r.testerAuditSkus||0),0);
  const stockPct=totalReq?Math.round(totalValid/totalReq*100):0;
  const avgScore=list.length?Math.round(list.reduce((s,r)=>s+(r.periodScore||0),0)/list.length):0;
  const topLines=list.slice(0,10).map((r,i)=>`${i+1}. ${r.name} (${r.zone}) · ${r.periodScore}% · Sec: ₹${Math.round(r.totalOrderAmount||0).toLocaleString('en-IN')} · Stock Audit: ${r.stockReqOutlets?`${r.stockValidOutlets}/${r.stockReqOutlets}`:(r.stockNewExemptOutlets?`${r.stockNewExemptOutlets} new exempt`:'N/A')}`).join('\n');
  return `*SALES FORCE PERFORMANCE SNAPSHOT*\nPeriod: ${from} to ${to}\nTeam Ranked: ${list.length} employees · Avg Period Score: ${avgScore}%\nSecondary Orders: ₹${Math.round(totalSecAmt).toLocaleString('en-IN')} (${totalSecCnt} orders)\nStock Audit Compliance: ${stockPct}% (${totalValid}/${totalReq} valid outlets · ${totalTester} tester SKUs)\nCollections Recovered: ₹${Math.round(totalCol).toLocaleString('en-IN')}\n\n*Top Performers:*\n${topLines}`;
}
function renderPerformanceSnapshotCanvas(canvas,records,daily){
  const list=(records||[]).slice(0,45);
  const rowH=44,headerH=196,tableHeadH=40,footerH=46;
  const W=1400,H=Math.max(460,headerH+tableHeadH+Math.max(1,list.length)*rowH+footerH);
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');if(!ctx)return;
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  ctx.fillStyle='#2563eb';ctx.fillRect(0,0,W,6);
  const from=$('dateFromFilter')?.value||'Earliest',to=$('dateToFilter')?.value||'Latest';
  const zones=selectedZones().join(', ')||'All Zones';
  ctx.fillStyle='#2563eb';ctx.font='800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('BIZOM FIELD PULSE  ·  SECONDARY SALES FORCE PERFORMANCE',34,34);
  ctx.fillStyle='#0f172a';ctx.font='800 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('Sales Force Performance Snapshot',34,66);
  ctx.fillStyle='#475569';ctx.font='500 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`Secondary Compliance & Execution Ranking  ·  Period: ${from} to ${to}  ·  Zones: ${zones}  ·  Showing ${list.length} of ${(records||[]).length} employees`,34,90);
  const all=records||[];
  const totalSecAmt=all.reduce((s,r)=>s+(r.totalOrderAmount||0),0);
  const totalSecCnt=all.reduce((s,r)=>s+(r.totalOrderCount||0),0);
  const totalCol=all.reduce((s,r)=>s+(r.totalCol||0),0);
  const totalReq=all.reduce((s,r)=>s+(r.stockReqOutlets||0),0);
  const totalValid=all.reduce((s,r)=>s+(r.stockValidOutlets||0),0);
  const totalTester=all.reduce((s,r)=>s+(r.testerAuditSkus||0),0);
  const stockPct=totalReq?Math.round(totalValid/totalReq*100):0;
  const avgScore=all.length?Math.round(all.reduce((s,r)=>s+(r.periodScore||0),0)/all.length):0;
  const totalActive=all.reduce((s,r)=>s+(r.activeDays||0),0);
  const totalDays=all.reduce((s,r)=>s+(r.totalDays||0),0);
  const chips=[
    {label:'TEAM RANKED',val:`${all.length} Employees`,sub:`${totalActive}/${totalDays} active days`,accent:'#2563eb'},
    {label:'AVG PERIOD COMPLIANCE',val:`${avgScore}%`,sub:'Secondary Field Execution',accent:avgScore>=80?'#059669':avgScore>=50?'#d97706':'#dc2626'},
    {label:'SECONDARY ORDERS (B2B)',val:`₹${Math.round(totalSecAmt).toLocaleString('en-IN')}`,sub:`${totalSecCnt} confirmed orders`,accent:'#4f46e5'},
    {label:'STOCK AUDIT COMPLIANCE',val:`${stockPct}%`,sub:`${totalValid}/${totalReq} valid · ${totalTester} tester SKUs`,accent:stockPct>=80?'#059669':stockPct>=50?'#d97706':'#dc2626'},
    {label:'COLLECTIONS RECOVERED',val:`₹${Math.round(totalCol).toLocaleString('en-IN')}`,sub:'Verified period receipts',accent:'#0d9488'}
  ];
  const chipW=254,chipGap=15;
  chips.forEach((c,i)=>{
    const cx=34+i*(chipW+chipGap),cy=106;
    ctx.fillStyle='#f8fafc';roundRect(ctx,cx,cy,chipW,76,10,true,false);
    ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1;roundRect(ctx,cx,cy,chipW,76,10,false,true);
    ctx.fillStyle=c.accent;ctx.fillRect(cx,cy+10,4,56);
    ctx.fillStyle='#64748b';ctx.font='700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(c.label,cx+14,cy+23);
    ctx.fillStyle='#0f172a';ctx.font='800 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(c.val,cx+14,cy+48);
    ctx.fillStyle='#475569';ctx.font='500 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';ctx.fillText(c.sub,cx+14,cy+66);
  });
  const cols=[
    {label:'#',x:38,w:42},
    {label:'EMPLOYEE',x:80,w:235},
    {label:'ZONE',x:315,w:95},
    {label:'ACTIVE',x:410,w:90},
    {label:'PROD (PC/TC)',x:500,w:130},
    {label:'PHYS VISITS',x:630,w:115},
    {label:'SEC ORDERS',x:745,w:155},
    {label:'STOCK AUDIT',x:900,w:175},
    {label:'COLLECTIONS',x:1075,w:135},
    {label:'PERIOD RATING',x:1210,w:156}
  ];
  const ty=headerH;
  ctx.fillStyle='#f1f5f9';ctx.fillRect(0,ty,W,tableHeadH);
  ctx.strokeStyle='#cbd5e1';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(0,ty);ctx.lineTo(W,ty);ctx.moveTo(0,ty+tableHeadH);ctx.lineTo(W,ty+tableHeadH);ctx.stroke();
  ctx.fillStyle='#334155';ctx.font='800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  cols.forEach(col=>ctx.fillText(col.label,col.x,ty+24));
  if(!list.length){
    ctx.fillStyle='#64748b';ctx.font='600 15px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('No employee performance records match the active filters.',42,ty+tableHeadH+28);
  }else{
    list.forEach((r,idx)=>{
      const ry=ty+tableHeadH+idx*rowH;
      ctx.fillStyle=idx%2===0?'#ffffff':'#f8fafc';ctx.fillRect(0,ry,W,rowH);
      ctx.strokeStyle='#e2e8f0';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,ry+rowH);ctx.lineTo(W,ry+rowH);ctx.stroke();
      const stockMain=r.stockAuditStatus==='Not required'?'Not required':r.stockAuditStatus==='Missing'?'Missing':`${r.stockValidOutlets}/${r.stockReqOutlets||(r.stockValidOutlets+r.stockInvalidOutlets)}`;
      const stockSub=r.stockAuditStatus==='Not required'?`${r.stockNewExemptOutlets} new${r.testerAuditSkus?` · T:${r.testerAuditSkus}`:''}`:r.stockAuditStatus==='Missing'?`${r.stockMissingOutlets?`${r.stockMissingOutlets} miss`:'No audit'}${r.testerAuditSkus?` · T:${r.testerAuditSkus}`:''}`:`${r.stockInvalidOutlets?`${r.stockInvalidOutlets} inv`:'Valid'}${r.stockNewExemptOutlets?` · ${r.stockNewExemptOutlets} new`:''}${r.testerAuditSkus?` · T:${r.testerAuditSkus}`:''}`;
      const stockClr=r.stockAuditStatus==='Pass'?'#047857':r.stockAuditStatus==='Not required'?'#0369a1':r.stockAuditStatus==='Invalid'?'#dc2626':'#b45309';
      const pillStyles={'Excellent':{bg:'#d1fae5',text:'#065f46',border:'#a7f3d0'},'Good':{bg:'#dbeafe',text:'#1e40af',border:'#bfdbfe'},'Moderate':{bg:'#fef3c7',text:'#92400e',border:'#fde68a'},'Bad':{bg:'#fee2e2',text:'#991b1b',border:'#fecaca'},'Absent':{bg:'#f1f5f9',text:'#475569',border:'#e2e8f0'}};
      const pStyle=pillStyles[r.ratingLabel]||(r.periodScore>=80?pillStyles.Excellent:r.periodScore>=50?pillStyles.Moderate:pillStyles.Bad);
      ctx.font='700 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle='#64748b';ctx.fillText(`#${idx+1}`,cols[0].x,ry+27);
      ctx.fillStyle='#0f172a';ctx.font='700 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText((r.name||'').slice(0,26),cols[1].x,ry+20);
      ctx.fillStyle='#64748b';ctx.font='500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`${r.designation||''}${r.zsm?` · ${r.zsm}`:''}`.slice(0,32),cols[1].x,ry+35);
      ctx.fillStyle='#334155';ctx.font='600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText((r.zone||'').slice(0,12),cols[2].x,ry+27);
      ctx.fillText(`${r.activeDays}/${r.totalDays}d`,cols[3].x,ry+27);
      ctx.fillText(`${r.totalPC}/${r.totalTC} (${r.prodRate}%)`,cols[4].x,ry+27);
      ctx.fillText(`${r.totalPhys} (${r.avgPhys}/d)`,cols[5].x,ry+27);
      ctx.fillStyle='#1d4ed8';ctx.font='700 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`₹${Math.round(r.totalOrderAmount||0).toLocaleString('en-IN')}`,cols[6].x,ry+20);
      ctx.fillStyle='#64748b';ctx.font='500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`${r.totalOrderCount} order${r.totalOrderCount===1?'':'s'}`,cols[6].x,ry+35);
      ctx.fillStyle=stockClr;ctx.font='800 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(stockMain,cols[7].x,ry+20);
      ctx.fillStyle='#64748b';ctx.font='500 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(stockSub.slice(0,26),cols[7].x,ry+35);
      ctx.fillStyle=r.totalCol>0?'#047857':'#94a3b8';ctx.font='700 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(r.totalCol>0?`₹${Math.round(r.totalCol).toLocaleString('en-IN')}`:'—',cols[8].x,ry+27);
      const badgeTxt=`${r.periodScore}% · ${r.ratingLabel}`;
      ctx.font='800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      const bw=Math.min(cols[9].w-6,ctx.measureText(badgeTxt).width+16);
      ctx.fillStyle=pStyle.bg;roundRect(ctx,cols[9].x,ry+11,bw,22,6,true,false);
      ctx.strokeStyle=pStyle.border;roundRect(ctx,cols[9].x,ry+11,bw,22,6,false,true);
      ctx.fillStyle=pStyle.text;ctx.fillText(badgeTxt,cols[9].x+8,ry+26);
    });
  }
  const fy=ty+tableHeadH+Math.max(1,list.length)*rowH;
  ctx.fillStyle='#f8fafc';ctx.fillRect(0,fy,W,footerH);
  ctx.strokeStyle='#cbd5e1';ctx.beginPath();ctx.moveTo(0,fy);ctx.lineTo(W,fy);ctx.stroke();
  ctx.fillStyle='#64748b';ctx.font='600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`Generated ${new Date().toLocaleString('en-IN')}  ·  Bizom Field Pulse Secondary Sales Force Compliance`,34,fy+28);
  const rightFoot=`Total ${all.length} Field Reps Ranked`;
  ctx.fillText(rightFoot,W-34-ctx.measureText(rightFoot).width,fy+28);
}
function openPerformanceSnapshotDialog(){
  const f=filtered();
  const perfs=allPerformanceRecords(f.daily,f.visits,currentOrders(f.daily,key($('searchFilter').value)));
  currentSnapshotPerformance={records:perfs,daily:f.daily};currentSnapshotTertiary=null;currentSnapshotDaily=null;currentSendRecord=null;
  const canvas=$('sendPngCanvas'),img=$('sendPngPreviewImg'),dialog=$('sendPngDialog');
  const from=$('dateFromFilter').value||'Earliest',to=$('dateToFilter').value||'Latest';
  const totalSec=perfs.reduce((s,r)=>s+(r.totalOrderAmount||0),0);
  const totalValid=perfs.reduce((s,r)=>s+(r.stockValidOutlets||0),0);
  const totalReq=perfs.reduce((s,r)=>s+(r.stockReqOutlets||0),0);
  $('sendPngTitle').textContent='Send Sales Force Performance Snapshot as PNG';
  $('sendPngSubtitle').textContent=`${perfs.length} employees · Secondary: ₹${Math.round(totalSec).toLocaleString('en-IN')} · Stock Audit: ${totalValid}/${totalReq} valid · ${from} to ${to}`;
  renderPerformanceSnapshotCanvas(canvas,perfs,f.daily);
  try{img.src=canvas.toDataURL('image/png')}catch(e){console.warn('Canvas toDataURL failed',e)}
  if(!dialog.open)dialog.showModal();
}
function openTertiarySnapshotDialog(){
  const tab=state.tertTab||'managers',snap=getTertiarySnapshotData(tab);
  currentSnapshotTertiary=snap.t;currentSnapshotPerformance=null;currentSnapshotDaily=null;currentSendRecord=null;
  const canvas=$('sendPngCanvas'),img=$('sendPngPreviewImg'),dialog=$('sendPngDialog');
  $('sendPngTitle').textContent='Send Tertiary GT Snapshot as PNG';
  $('sendPngSubtitle').textContent=`${snap.title} · ₹${Math.round(snap.curAmt).toLocaleString('en-IN')} (${snap.curQty.toLocaleString('en-IN')} units) · ${snap.from} to ${snap.to}`;
  renderTertiarySnapshotCanvas(canvas,tab);
  try{img.src=canvas.toDataURL('image/png')}catch(e){console.warn('Canvas toDataURL failed',e)}
  if(!dialog.open)dialog.showModal();
}
function openRegisterSnapshotDialog(){const f=filtered();const sorted=[...f.daily].sort((a,b)=>a._date.localeCompare(b._date)||a._zone.localeCompare(b._zone)||a._name.localeCompare(b._name));currentSnapshotDaily=sorted;currentSnapshotPerformance=null;currentSnapshotTertiary=null;currentSendRecord=null;const canvas=$('sendPngCanvas'),img=$('sendPngPreviewImg'),dialog=$('sendPngDialog');const empCount=new Set(sorted.map(d=>key(d._user))).size;const from=$('dateFromFilter').value||'Earliest',to=$('dateToFilter').value||'Latest';$('sendPngTitle').textContent='Send Compliance Register Snapshot as PNG';$('sendPngSubtitle').textContent=`${sorted.length} records · ${empCount} employees · ${from} to ${to}`;renderRegisterSnapshotCanvas(canvas,sorted);try{img.src=canvas.toDataURL('image/png')}catch(e){console.warn('Canvas toDataURL failed',e)}if(!dialog.open)dialog.showModal()}
function openSendPngDialog(d){if(!d)return;currentSendRecord=d;currentSnapshotPerformance=null;currentSnapshotDaily=null;currentSnapshotTertiary=null;const canvas=$('sendPngCanvas'),img=$('sendPngPreviewImg'),dialog=$('sendPngDialog');$('sendPngTitle').textContent='Send Compliance Card as PNG';$('sendPngSubtitle').textContent=`${d._name} · ${dateLabel(d._date)} · ${d._compliance} (${d._ratingScore!==null?d._ratingScore+'/100 pts':'0/100 pts'})`;renderComplianceCardCanvas(canvas,d);try{img.src=canvas.toDataURL('image/png')}catch(e){console.warn('Canvas toDataURL failed',e)}if(!dialog.open)dialog.showModal()}
async function shareOrDownloadComplianceCard(mode){const canvas=$('sendPngCanvas');let fileName='',text='',shareTitle='';if(currentSnapshotPerformance){const from=$('dateFromFilter').value||'start',to=$('dateToFilter').value||'end';fileName=`Sales_Force_Performance_Snapshot_${from}_to_${to}.png`;text=formatPerformanceSnapshotText(currentSnapshotPerformance.records,currentSnapshotPerformance.daily);shareTitle='Sales Force Performance Snapshot'}else if(currentSnapshotTertiary){const from=$('dateFromFilter').value||'start',to=$('dateToFilter').value||'end';fileName=`Tertiary_GT_Snapshot_${state.tertTab||'managers'}_${from}_to_${to}.png`;text=formatTertiarySnapshotText(currentSnapshotTertiary,state.tertTab||'managers');shareTitle='Tertiary GT Snapshot'}else if(currentSnapshotDaily){const from=$('dateFromFilter').value||'start',to=$('dateToFilter').value||'end';fileName=`Compliance_Register_Snapshot_${from}_to_${to}.png`;text=formatRegisterSnapshotText(currentSnapshotDaily);shareTitle='Compliance Register Snapshot'}else if(currentSendRecord){fileName=`Compliance_${(currentSendRecord._name||'Employee').replace(/[^a-zA-Z0-9_-]/g,'_')}_${currentSendRecord._date}.png`;text=formatShareText(currentSendRecord);shareTitle=`Compliance Scorecard - ${currentSendRecord._name}`}else return;function triggerDownload(){const a=document.createElement('a');a.download=fileName;a.href=canvas.toDataURL('image/png');document.body.appendChild(a);a.click();document.body.removeChild(a)}if(mode==='download'){triggerDownload();showToast(`Snapshot image saved as ${fileName}`);return}if(navigator.canShare&&canvas.toBlob){try{const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(blob){const file=new File([blob],fileName,{type:'image/png'});if(navigator.canShare({files:[file]})){await navigator.share({title:shareTitle,text:text,files:[file]});showToast(`Snapshot shared successfully!`);return}}}catch(err){if(err.name!=='AbortError')console.warn('Web Share fallback',err);else return}}triggerDownload();if(mode==='whatsapp'){const waUrl='https://api.whatsapp.com/send?text='+encodeURIComponent(text);window.open(waUrl,'_blank');showToast(`Snapshot downloaded! Opening WhatsApp — attach ${fileName} to the chat.`)}else if(mode==='mail'){const subject=encodeURIComponent(currentSnapshotPerformance?`Sales Force Performance Snapshot - ${$('dateFromFilter').value||'Period'}`:currentSnapshotTertiary?`Tertiary GT Snapshot - ${$('dateFromFilter').value||'Period'}`:currentSnapshotDaily?`Daily Compliance Register Snapshot - ${$('dateFromFilter').value||'Period'}`:`Daily Compliance Scorecard - ${currentSendRecord._name} - ${dateLabel(currentSendRecord._date)}`);const body=encodeURIComponent(text+'\n\n(Full snapshot PNG image has been downloaded — attach it to this email)');window.location.href=`mailto:?subject=${subject}&body=${body}`;showToast(`Snapshot downloaded! Opening mail client — attach ${fileName} to your email.`)}}
function wireSendPngDialog(){const dialog=$('sendPngDialog');$('sendPngClose').addEventListener('click',()=>dialog.close());dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});$('sendWhatsAppBtn').addEventListener('click',()=>shareOrDownloadComplianceCard('whatsapp'));$('sendMailBtn').addEventListener('click',()=>shareOrDownloadComplianceCard('mail'));$('downloadPngOnlyBtn').addEventListener('click',()=>shareOrDownloadComplianceCard('download'))}
if(typeof module!=='undefined'&&module.exports){
  module.exports={
    parseCSV,val,num,dateISO,dateLabel,timeMinutes,timeDisplay,coord,haversine,
    distFor,minsDuration,key,employeeKey,employeeDetailMap,employeeDetailFor,
    isRosterEmployee,canonicalEmployeeName,canonicalEmployeeKey,zoneForEmployee,
    designationForEmployee,zsmForEmployee,employeeEmploymentStatus,canonicalZone,classifyCallType,grade,
    durationLabel,clockLabel,isNewlyCreatedOutlet,outletNameHtml,loadRuleSettings,
    saveRuleSettings,renderRules,badge,lookupMaster,enrichVisits,uniqueNearbyOutlets,
    stockAuditKey,isTesterSkuRow,isGiftsetSkuRow,evaluateStockAuditGroup,buildStockAudits,buildRecords,filtered,facetRows,isRejectedOrder,validOrderRows,allOrderRecords,allCollectionRecords,
    currentCollections,currentOrders,kpi,statusFrom,ratingFor,ratingBadge,stockAuditCell,
    compactExceptionsHtml,employeeRow,isZsmEmployee,allPerformanceRecords,buildTertiary,renderTertiary,
    CUSTOM_ROSTER_KEY,loadCustomRoster,saveCustomRoster,applyCustomRoster,auditRosterParity,getMasterRosterList,renderEmployeeRegister,wireEmployeeRegister,openEditModal,openResignModal,reactivateEmployee,
    validateReport,formatShareText,formatRegisterSnapshotText,formatPerformanceSnapshotText,formatTertiarySnapshotText,esc,
    OPERATIONAL_REPORT_KEYS,OPERATIONAL_REPORT_META,getDatasetLatestDate,auditDataFreshness,updateFreshnessUI,wireUploadDataDialog,autoMatchReportFile,getTertiaryExportData,getFilteredEfeActivity,getEfeActivityExportData,getEfeComplianceExportData,buildEfeComplianceXlsxSheets,buildTertiarySalesXlsxSheets,buildOrderBookXlsxSheets,formatDDMonYYYY,saveFilesToDataFolder,
    RULES,POINT_RULES,RATING_RULES,PERIOD_RULES,DEFAULT_RULES,DEFAULT_POINT_RULES,
    DEFAULT_RATING_RULES,DEFAULT_PERIOD_RULES,state,model
  };
}