"use strict";
(function () {
  const URL = "https://eskwphjtiogguhvtktmh.supabase.co";
  const KEY = "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs";
  const client = window.supabase.createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true}});
  const $ = id => document.getElementById(id);
  const inboxPage = Boolean($("inboxShell"));
  let me = null, presence = null, callChannel = null, statusChannel = null, pollTimer = null;
  let activeCall = null, room = null, tracks = [], busy = false;
  const overlay = $("globalCallOverlay");

  let callToneContext = null, callToneTimer = null, callToneNodes = [];
  function unlockCallAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      if (!callToneContext) callToneContext = new AudioContextClass();
      if (callToneContext.state === "suspended") callToneContext.resume().catch(() => {});
    } catch (_) {}
  }
  function stopCallRingtone() {
    if (callToneTimer) { clearInterval(callToneTimer); callToneTimer = null; }
    callToneNodes.forEach(node => { try { node.stop(); } catch (_) {} });
    callToneNodes = [];
  }
  function playCallRingBurst() {
    if (!callToneContext || callToneContext.state !== "running") return;
    const now = callToneContext.currentTime;
    const gain = callToneContext.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.035);
    gain.gain.setValueAtTime(0.055, now + 0.48);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    gain.connect(callToneContext.destination);
    [440, 480].forEach(frequency => {
      const oscillator = callToneContext.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      oscillator.connect(gain);
      oscillator.start(now);
      oscillator.stop(now + 0.66);
      callToneNodes.push(oscillator);
    });
    setTimeout(() => { callToneNodes = callToneNodes.filter(node => node.context !== callToneContext || node.state !== "finished"); }, 700);
  }
  function startCallRingtone() {
    stopCallRingtone();
    unlockCallAudio();
    if (!callToneContext || callToneContext.state !== "running") return;
    playCallRingBurst();
    callToneTimer = setInterval(playCallRingBurst, 1800);
  }
  document.addEventListener("pointerdown", unlockCallAudio, {once:true,capture:true});
  document.addEventListener("touchend", unlockCallAudio, {once:true,capture:true});
  document.addEventListener("keydown", unlockCallAudio, {once:true,capture:true});
  function notify(message) {
    const toast=$("toast");
    if(toast){toast.textContent=message;toast.classList.add("show");setTimeout(()=>toast.classList.remove("show"),3200);}
  }
  async function request(body) {
    const {data,error}=await client.functions.invoke("ju-live-token",{body});
    if(error){
      let detail=data?.error||"";
      try{const response=error.context;if(!detail&&response?.clone){const payload=await response.clone().json();detail=payload.error||payload.message||"";}}catch(_){}
      throw new Error(detail||error.message||"Call request failed.");
    }
    if(data?.error)throw new Error(data.error);
    return data;
  }
  function show(title,subtitle,buttons=[]) {
    if(!overlay)return;
    $("globalCallTitle").textContent=title;
    $("globalCallSubtitle").textContent=subtitle||"";
    const actions=$("globalCallActions");actions.replaceChildren();
    buttons.forEach(({label,cls,run})=>{const b=document.createElement("button");b.type="button";b.className=cls||"";b.textContent=label;b.addEventListener("click",run);actions.append(b);});
    overlay.classList.add("show");
  }
  function clearMedia(){
    if(room){try{room.removeAllListeners();room.disconnect();}catch(_){}room=null;}
    tracks.forEach(t=>{try{t.stop();}catch(_){}});tracks=[];
    const media=$("globalCallMedia");if(media){media.replaceChildren();const p=document.createElement("div");p.className="global-call-wait";p.textContent="Connecting securely…";media.append(p);}
  }
  function close(message){
    stopCallRingtone();
    clearMedia();activeCall=null;busy=false;
    if(pollTimer){clearInterval(pollTimer);pollTimer=null;}
    if(statusChannel){client.removeChannel(statusChannel);statusChannel=null;}
    overlay?.classList.remove("show");
    if(message)notify(message);
  }
  async function profileName(id){
    const {data}=await client.schema("ju_live").from("profiles").select("display_name,username").eq("user_id",id).maybeSingle();
    return data?.display_name||data?.username||"JU-LIVE user";
  }
  async function prepare(type){
    if(!window.LivekitClient)throw new Error("Calling service is still loading. Refresh JU-LIVE.");
    tracks.forEach(t=>{try{t.stop();}catch(_){}});tracks=[];
    const audio=await LivekitClient.createLocalAudioTrack({echoCancellation:true,noiseSuppression:true,autoGainControl:true});
    tracks.push(audio);
    if(type==="video")tracks.push(await LivekitClient.createLocalVideoTrack({facingMode:"user",resolution:{width:640,height:480}}));
  }
  async function connect(call){
    if(busy)return;stopCallRingtone();busy=true;
    try{
      if(!tracks.some(t=>t.kind==="audio"))await prepare(call.call_type);
      const data=await request({action:"call-token",callId:call.id});
      const r=new LivekitClient.Room({adaptiveStream:true,dynacast:true});room=r;
      r.on(LivekitClient.RoomEvent.TrackSubscribed,track=>{
        const el=track.attach();el.autoplay=true;
        if(el instanceof HTMLVideoElement){el.playsInline=true;el.className="global-call-remote";}
        $("globalCallMedia").append(el);$("globalCallMedia").querySelector(".global-call-wait")?.remove();el.play?.().catch(()=>{});
      });
      r.on(LivekitClient.RoomEvent.TrackUnsubscribed,track=>track.detach().forEach(el=>el.remove()));
      r.on(LivekitClient.RoomEvent.Disconnected,()=>{if(room===r)close("Call disconnected.");});
      await r.prepareConnection(data.serverUrl,data.token);
      await r.connect(data.serverUrl,data.token);
      for(const track of tracks)await r.localParticipant.publishTrack(track);
      const video=tracks.find(t=>t.kind==="video");
      if(video){const el=video.attach();el.className="global-call-local";el.muted=true;el.playsInline=true;$("globalCallMedia").append(el);el.play().catch(()=>{});}
      $("globalCallTitle").textContent=call.call_type==="video"?"Video call":"Audio call";
      $("globalCallSubtitle").textContent="Connected";
      const actions=$("globalCallActions");actions.replaceChildren();
      const add=(label,fn,cls="")=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.className=cls;b.addEventListener("click",fn);actions.append(b);return b;};
      add("Mute",async()=>{const t=tracks.find(x=>x.kind==="audio");if(!t)return;if(t.isMuted){await t.unmute();}else{await t.mute();}});
      if(video){
        add("Camera",async()=>{const t=tracks.find(x=>x.kind==="video");if(t.isMuted)await t.unmute();else await t.mute();});
        let useBackCamera=false;
        const flipButton=add("Flip camera",async()=>{
          const t=tracks.find(x=>x.kind==="video");if(!t)return;
          flipButton.disabled=true;
          try{
            await t.restartTrack({facingMode:useBackCamera?"user":"environment",width:{ideal:640},height:{ideal:480}});
            useBackCamera=!useBackCamera;
            flipButton.textContent=useBackCamera?"Flip to front":"Flip camera";
          }catch(error){notify("Could not switch camera: "+(error?.message||"Camera unavailable."));}
          finally{flipButton.disabled=false;}
        });
      }
      add("End call",end,"end");
    }catch(error){clearMedia();show("Call connection failed",error.message,[{label:"Close",cls:"end",run:()=>close("")}]);}
    finally{busy=false;}
  }
  async function accept(){
    if(!activeCall||activeCall.status!=="ringing")return;
    stopCallRingtone();
    const call=activeCall;
    show("Joining call…","Preparing your microphone and camera.",[]);
    try{
      await prepare(call.call_type);
      await request({action:"respond-call",callId:call.id,decision:"accept"});
      activeCall={...call,status:"accepted"};
      await connect(activeCall);
    }catch(error){busy=false;show("Could not join call",error.message,[{label:"Close",cls:"end",run:()=>end()}]);}
  }
  async function decline(){
    if(!activeCall)return;
    const id=activeCall.id;
    try{await request({action:"respond-call",callId:id,decision:"reject"});}catch(error){notify(error.message);}
    close("Call declined.");
  }
  async function end(){
    if(!activeCall){close("");return;}
    const id=activeCall.id;
    try{await request({action:"respond-call",callId:id,decision:"end"});}catch(error){notify(error.message);}
    close("Call ended.");
  }
  function watch(call){
    if(statusChannel)client.removeChannel(statusChannel);
    statusChannel=client.channel("ju-live-app-call-"+call.id).on("postgres_changes",{event:"UPDATE",schema:"ju_live",table:"call_sessions",filter:"id=eq."+call.id},payload=>{
      const updated=payload.new;
      if(updated.status==="accepted"&&activeCall?.status==="ringing"){activeCall=updated;connect(updated);}
      if(["rejected","missed","ended"].includes(updated.status))close(updated.status==="rejected"?"Call declined.":updated.status==="missed"?"No answer.":"Call ended.");
    }).subscribe();
    pollTimer=setInterval(async()=>{
      if(!activeCall)return;
      const {data}=await client.schema("ju_live").from("call_sessions").select("*").eq("id",call.id).maybeSingle();
      if(data&&["rejected","missed","ended"].includes(data.status))close(data.status==="rejected"?"Call declined.":data.status==="missed"?"No answer.":"Call ended.");
      else if(data?.status==="accepted"&&activeCall.status==="ringing"){activeCall=data;connect(data);}
    },2500);
  }
  async function receive(row){
    if(activeCall||row.status!=="ringing")return;
    activeCall=row;
    startCallRingtone();
    let name="JU-LIVE user";try{name=await profileName(row.caller_id);}catch(_){}
    show(row.call_type==="video"?"Incoming video call":"Incoming audio call","Call from "+name,[
      {label:"Decline",cls:"decline",run:decline},{label:"Accept",cls:"accept",run:accept}
    ]);
    watch(row);
  }
  async function syncPendingCalls(){
    if(!me||!navigator.onLine||activeCall)return;
    try{
      await request({action:"sync-missed-calls"});
      const cutoff=new Date(Date.now()-30000).toISOString();
      const {data}=await client.schema("ju_live").from("call_sessions").select("*")
        .eq("callee_id",me.id).eq("status","ringing").gte("created_at",cutoff)
        .order("created_at",{ascending:false}).limit(1).maybeSingle();
      if(data)await receive(data);
    }catch(error){console.warn("JU-LIVE pending calls:",error);}
  }
  async function init(){
    const {data,error}=await client.auth.getSession();
    if(error||!data.session?.user)return;
    me=data.session.user;
    presence=client.channel("ju-live-presence",{config:{presence:{key:me.id}}});
    try {
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(new Error("Call presence could not connect.")),8000);
        presence.subscribe(async status=>{
          if(status==="SUBSCRIBED"){
            try{await presence.track({user_id:me.id,online:true,last_seen:new Date().toISOString()});clearTimeout(timeout);resolve();}
            catch(error){clearTimeout(timeout);reject(error);}
          }else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"){clearTimeout(timeout);reject(new Error("Call presence is unavailable."));}
        });
      });
    } catch(error) { console.warn("JU-LIVE presence temporarily unavailable:",error); }
    if(!inboxPage){
      callChannel=client.channel("ju-live-app-incoming-"+me.id)
        .on("postgres_changes",{event:"INSERT",schema:"ju_live",table:"call_sessions",filter:"callee_id=eq."+me.id},payload=>receive(payload.new))
        .subscribe();
      await syncPendingCalls();
      window.addEventListener("online",syncPendingCalls);
      document.addEventListener("visibilitychange",()=>{if(!document.hidden)syncPendingCalls();});
    }
  }
  const ready=init();
  window.JULiveCalls={
    ready,
    isOnline(userId){
      if(!presence)return false;
      const state=presence.presenceState();
      return Boolean(state[userId]?.length);
    }
  };
  window.addEventListener("beforeunload",()=>{if(presence)presence.untrack();});
  ready.catch(error=>console.warn("JU-LIVE calls:",error));
})();