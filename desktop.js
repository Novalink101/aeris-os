const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const windows = {
  files: $("#filesWindow"), store: $("#storeWindow"), settings: $("#settingsWindow"),
  generic: $("#genericWindow")
};
const appInfo = {
  browser:["◎","Browser","AERIS Browser","A clean place to explore the web. Browser navigation will be connected in a later build."],
  calendar:["▦","Calendar","Your calendar","Your schedule and upcoming events will live here."],
  notes:["✎","Notes","A space for ideas","Capture thoughts, lists and quick notes in your workspace."],
  photos:["▧","Photos","Your photo library","A home for your images and visual memories."],
  music:["♫","Music","Your music","Your playlists and listening experience will live here."]
};
let z = 20;
function openApp(name){
  $("#launcher").classList.remove("open");
  $("#quickPanel").classList.remove("open");
  let win = windows[name];
  if(!win && appInfo[name]){
    const [icon,title,heading,description] = appInfo[name];
    $("#genericIcon").textContent=icon; $("#genericTitle").textContent=title;
    $("#genericSymbol").textContent=icon; $("#genericHeading").textContent=heading;
    $("#genericDescription").textContent=description; win=windows.generic;
  }
  if(name==="launcher"){ $("#launcher").classList.add("open"); return; }
  if(win){ win.classList.add("open"); win.style.zIndex=++z; win.dataset.app=name; }
}
$$("[data-open]").forEach(b=>b.addEventListener("click",()=>openApp(b.dataset.open)));
$$(".window").forEach(win=>{
  win.addEventListener("pointerdown",()=>win.style.zIndex=++z);
  $$("[data-close]",win).forEach(b=>b.addEventListener("click",()=>win.classList.remove("open","maximised")));
  $$("[data-minimise]",win).forEach(b=>b.addEventListener("click",()=>win.classList.remove("open")));
  $$("[data-maximise]",win).forEach(b=>b.addEventListener("click",()=>win.classList.toggle("maximised")));
});
$("#searchOpen").addEventListener("click",()=>openApp("launcher"));
$("#launcherClose").addEventListener("click",()=>$("#launcher").classList.remove("open"));
$("#quickOpen").addEventListener("click",()=>$("#quickPanel").classList.toggle("open"));
$("#quickClose").addEventListener("click",()=>$("#quickPanel").classList.remove("open"));
$("#appFilter").addEventListener("input",e=>{
  const q=e.target.value.toLowerCase();
  $$(".launcher-grid button").forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(q));
});
$("#transparencyToggle").addEventListener("click",e=>{
  e.currentTarget.classList.toggle("on");
  document.body.classList.toggle("solid-mode");
});
$("#prevTrack").addEventListener("click",()=>$("#musicStatus").textContent="Previous track · Demo player");
$("#nextTrack").addEventListener("click",()=>$("#musicStatus").textContent="Next track · Demo player");
function updateClock(){
  const d=new Date();
  $("#clock").textContent=d.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
  $("#dayNumber").textContent=d.getDate();
  $("#weekday").textContent=d.toLocaleDateString([], {weekday:"long"});
  $("#monthYear").textContent=d.toLocaleDateString([], {month:"long",year:"numeric"});
}
updateClock(); setInterval(updateClock,30000);
document.addEventListener("keydown",e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();openApp("launcher");$("#appFilter").focus();}
  if(e.key==="Escape"){$("#launcher").classList.remove("open");$("#quickPanel").classList.remove("open");}
});
