"use strict";
const $=id=>document.getElementById(id),native=typeof Android!=="undefined";
let points=[],active=false,accountLogged=false,coreRevision=-1,routeSeed=Math.floor(Math.random()*2147483647);
let mapRequested=false,preparingPlayback=false;
function notice(s){$("notice").textContent=s||"";$("notice").style.display=s?"block":"none";}
function call(name,...args){if(native)return Android[name](...args);notice("请安装应用后使用。");}
function bind(id,fn){$(id).onclick=()=>{try{fn();}catch(e){notice(e.message);}};}
function distance(a,b){const r=Math.PI/180,h=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742017.6*Math.asin(Math.sqrt(Math.min(1,h)));}
function referenceGait(kmh){
 if(!Number.isFinite(kmh)||kmh<=0)return null;
 // Van Oeveren 2019: strides/min -> steps/min (x2). Match native gait exactly.
 const speed=kmh/3.6,v=Math.max(1.64,Math.min(4.68,speed)),cadence=150.02+6.012*v;
 return {pace:3600/kmh,cadence,stride_cm:speed*60/cadence*100,supported:speed>=1.64&&speed<=4.68};
}
function routeLength(){let d=0;for(let i=1;i<points.length;i++)d+=distance(points[i-1],points[i]);if($("loop").checked&&points.length>1)d+=distance(points[points.length-1],points[0]);return d;}
function cfg(){const speed=Number($("speed").value),loop=$("loop").checked,laps=loop?Number($("laps").value):1;if(!Number.isFinite(speed)||speed<3.6||speed>20||!Number.isInteger(laps)||laps<1||laps>100)throw Error("速度须为 3.6～20 km/h，圈数须为 1～100 的整数");return{points,speed,laps,loop,city:$("city").value.trim(),sport:$("sport").value,seed:routeSeed};}
function requireRoute(){const c=cfg();if(points.length<2||routeLength()<1)throw Error("请先选择至少两个不同的途经点");return c;}
function info(){const loop=$("loop").checked,laps=loop?Number($("laps").value):1,d=routeLength()*laps,speed=Number($("speed").value);$("laps").disabled=!loop||active;$("length").textContent=Number.isFinite(d)?Math.round(d).toLocaleString():"—";$("duration").textContent=speed>0&&Number.isFinite(d)?(d/(speed/3.6)/60).toFixed(1):"—";$("routeHint").textContent=points.length?"已选 "+points.length+" 个途经点 · 在上方点位图继续编辑":"尚未选择路线";const gait=referenceGait(speed);$("gaitReference").textContent=gait?("配速 "+Math.floor(Math.round(gait.pace)/60)+":"+String(Math.round(gait.pace)%60).padStart(2,"0")+"/km · 群体参考步频 "+Math.round(gait.cadence)+" 步/分 · 步幅 "+Math.round(gait.stride_cm)+" 厘米"+(gait.supported?"":" · 超出研究速度范围，使用边界估计")):"请填写有效速度";drawAccountMap();}
function saveRoute(){if(points.length<2)return;try{call("save",JSON.stringify(cfg()));}catch(e){notice(e.message);}}
function loadPoints(p){try{if(active)throw Error("请先停止定位回放，再修改路线");if(!Array.isArray(p)||p.length<2||p.length>10000||p.some(q=>!Array.isArray(q)||q.length!==2||!q.every(Number.isFinite)||Math.abs(q[0])>85||Math.abs(q[1])>180))throw Error("路线坐标无效");points=p;routeSeed=Math.floor(Math.random()*2147483647);
let mapRequested=false;info();saveRoute();$("coreResult").textContent="路线已更新，请检查轨迹。";}catch(e){notice(e.message);}}
function coreCall(op,obj){call("core",op,JSON.stringify(obj));}
function formatResult(op,d){
  if(op==="playback")return "地形已获取，正在开始定位回放。未提交记录。";
  if(op==="preview"){
    const measure=(v,unit,digits=0)=>Number.isFinite(v)?v.toFixed(digits)+" "+unit:"未显示";
    const lines=["轨迹检查通过："+measure(d.distance_m,"米")+"，"+measure(Number.isFinite(d.duration_s)?d.duration_s/60:null,"分钟",1)+"。尚未提交。"];
    lines.push("轨迹平均步频 "+measure(d.cadence_spm,"步/分",1)+" · 步幅 "+measure(d.stride_cm,"厘米",1)+" · 步数 "+measure(d.steps,"步"));
    if(Number.isFinite(d.ascent_m))lines.push("地形累计爬升 "+measure(d.ascent_m,"米",1)+(d.terrain_source?" · "+d.terrain_source:""));
    return lines.join("\n");
  }
  if(op==="submit")return (d.message||"收到提交结果")+(d.record_id?"，记录编号："+d.record_id:"")+((d.obs_ok===false||d.detail_ok===false)?"。部分结果未确认，请核对运动记录。":"");
  return d.message||"操作完成";
}
$("comparison").ontoggle=async function(){
  if(!this.open||this.dataset.loaded)return;
  const host=$("comparisonRows");
  try{
    const res=await fetch("run-comparison.json");
    if(!res.ok)throw Error("unavailable");
    const rows=await res.json();
    const table=document.createElement("table");
    rows.forEach((row,i)=>{
      const tr=table.insertRow();
      row.forEach((value,j)=>{
        const cell=document.createElement(i===0||j===0?"th":"td");
        if(i===0||j===0)cell.scope=i===0?"col":"row";
        cell.textContent=value??"未显示";
        tr.appendChild(cell);
      });
    });
    host.replaceChildren(table);
    this.dataset.loaded="yes";
  }catch(e){host.textContent="无法读取内置对照数据。";}
};
function pollCore(){if(!native)return;try{const s=JSON.parse(call("coreState"));preparingPlayback=!!s.busy&&s.operation==="playback";for(const id of ["login","logout","corePreview","refreshMap"])$(id).disabled=s.busy;$("submitRoute").disabled=s.busy||!accountLogged;$("refreshMap").disabled=s.busy||!accountLogged;if(s.busy){if(s.operation==="logout")$("logoutResult").textContent="正在请求服务端退出…";if(s.operation==="login")$("loginResult").textContent="正在登录，请等待…";$("coreResult").textContent=({login:"正在登录…",preview:"正在检查轨迹并读取地形…",playback:"正在读取路线地形，成功后开始回放…",submit:"正在提交，请勿重复操作…",logout:"正在退出…",session:"正在读取登录状态…",mapData:"正在读取运动世界点位…"})[s.operation]||"正在处理…";return;}if(s.revision===coreRevision)return;coreRevision=s.revision;if(!s.result)return;const r=JSON.parse(s.result);if(!r.ok){if(s.operation==="login"&&String(r.error).includes("CAPTCHA_REQUIRED")){$("loginResult").textContent="请在手机上手动完成验证码。";call("captcha");return;}if(s.operation==="logout")$("logoutResult").textContent=r.error||"退出失败";if(s.operation==="login")$("loginResult").textContent=r.error||"登录失败";$("coreResult").textContent=r.error||"操作失败";if(s.operation==="mapData")$("mapStatus").textContent=r.error||"点位读取失败";return;}const d=r.data||{};if(s.operation==="logout"){$("logoutResult").textContent=d.message||"未返回退出确认";$("accountPanel").open=true;}if("logged_in" in d){accountLogged=d.logged_in;$("accountStatus").textContent=accountLogged?"运动世界 · "+(d.name||"已登录"):"运动世界 · 未登录";$("loginFields").hidden=accountLogged;$("logout").hidden=false;$("submitRoute").disabled=!accountLogged;$("refreshMap").disabled=!accountLogged;if(accountLogged){$("password").value="";$("loginResult").textContent="登录成功";$("accountPanel").open=false;}else{mapRequested=false;renderAccountMap(null);}}if(s.operation==="mapData"){renderAccountMap(d);$("coreResult").textContent="点位读取完成；未提交任何跑步记录。";return;}if(accountLogged&&!mapRequested){refreshMap();return;}if(s.operation!=="session")$("coreResult").textContent=formatResult(s.operation,d);else $("coreResult").textContent="先选路线，再检查轨迹。";}catch(e){$("coreResult").textContent="读取状态失败："+e.message;}}
function poll(){if(!native)return;try{const s=JSON.parse(call("status"));active=!!s.running||preparingPlayback;$("status").textContent=s.state||"未开始";$("progress").textContent=s.error||((s.metres||0).toFixed(1)+" 米"+(s.hasTerrain?" · 海拔 "+s.altitude.toFixed(1)+" 米 · 爬升 "+s.ascent.toFixed(1)+" 米":""));$("pause").textContent=s.paused?"继续":"暂停";$("pause").disabled=!s.running;$("start").disabled=active;$("stop").disabled=!s.running;for(const id of ["speed","loop"])$(id).disabled=active;$("laps").disabled=active||!$("loop").checked;}catch(e){notice(e.message);}}
function refreshMap(){if(!accountLogged)throw Error("请先登录运动世界");let location={};try{location=JSON.parse(call("mapLocation")||"{}");}catch(e){}mapRequested=true;$("mapStatus").textContent="正在读取运动世界点位…";coreCall("mapData",{...location,campus:Number($("campus").value)||0});}
bind("refreshMap",refreshMap);$("campus").onchange=()=>{try{refreshMap();}catch(e){notice(e.message);}};bind("locationPermission",()=>call("permission"));bind("undoPoint",()=>{if(active)throw Error("请先停止回放");points.pop();info();saveRoute();});bind("clearRoute",()=>{if(active)throw Error("请先停止回放");points=[];info();call("clearSavedRoute");});
bind("login",()=>{const username=$("username").value.trim(),password=$("password").value;if(!username||!password)throw Error("请填写账号和密码");$("loginResult").textContent="正在登录，请等待…";coreCall("login",{username,password});});bind("logout",()=>{$("logoutResult").textContent="正在检查登录会话…";coreCall("logout",{});});bind("corePreview",()=>coreCall("preview",requireRoute()));bind("submitRoute",()=>{if(!accountLogged){$("accountPanel").open=true;throw Error("请先登录运动世界");}const c=requireRoute();if(!c.city)throw Error("请填写路线所在城市");coreCall("submit",c);});
bind("start",()=>call("start",JSON.stringify(requireRoute())));bind("pause",()=>call("control","pause"));bind("stop",()=>call("control","stop"));bind("permission",()=>call("permission"));bind("setup",()=>call("setup"));for(const id of ["speed","laps","loop","city","sport"])$(id).onchange=()=>{info();saveRoute();};
if(native){try{const raw=call("saved");if(raw){const s=JSON.parse(raw);if(Array.isArray(s.points))points=s.points;$("speed").value=s.speed;$("laps").value=s.laps;$("loop").checked=!!s.loop;$("city").value=s.city||"";$("sport").value=s.sport||"campus";}}catch(e){notice("本机设置读取失败，请重新配置。");}coreCall("session",{});}info();poll();pollCore();setInterval(poll,1000);setInterval(pollCore,700);

function completeCaptcha(raw){try{const username=$("username").value.trim(),password=$("password").value;if(!username||!password)throw Error("请重新填写账号密码");$("loginResult").textContent="验证完成，正在登录…";coreCall("login",{username,password,captcha:JSON.parse(raw)});}catch(e){$("loginResult").textContent=e.message;}}
function captchaCancelled(){$("loginResult").textContent="验证已取消，尚未登录。";}

bind("mapCredits",()=>call("mapCredits"));

bind("openLiveMap",()=>{if(active)throw Error("请先停止定位回放");call("liveMap",JSON.stringify({points,loop:$("loop").checked,ring:campusRing(),checkpoints:accountMapData?.checkpoints||[]}));});
