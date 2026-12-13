"use strict";
const inboxClient = window.supabase.createClient(
  "https://eskwphjtiogguhvtktmh.supabase.co",
  "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs",
  { auth: { persistSession: true, autoRefreshToken: true } }
);
const $ = id => document.getElementById(id);
const shell = $("inboxShell");
const statusLine = $("inboxStatus");
let me = null;
let conversations = [];
let currentConversation = null;
let currentPerson = null;
let messageChannel = null;
let profilesById = new Map();
let lastReadByConversation = new Map();
let attachmentUploadInProgress = false;
let lastAttachmentSelectionKey = "";
let lastAttachmentSelectionAt = 0;
let attachmentPickerOpen = false;
let incomingCallChannel = null;
let activeCallChannel = null;
let activeCall = null;
let activeCallRoom = null;
let callLocalTracks = [];
let joiningCallId = null;
let callStatusPollTimer = null;
let callNoAnswerTimer = null;
let lastJoinErrorCallId = null;

let callToneContext = null, callToneTimer = null, callToneNodes = [], callToneActive = false;
function unlockCallAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return Promise.resolve(false);
  try {
    if (!callToneContext) callToneContext = new AudioContextClass();
    if (callToneContext.state === "suspended") return callToneContext.resume().then(() => callToneContext.state === "running").catch(() => false);
    return Promise.resolve(callToneContext.state === "running");
  } catch (_) { return Promise.resolve(false); }
}
function stopCallRingtone() {
  callToneActive = false;
  if (callToneTimer) { clearInterval(callToneTimer); callToneTimer = null; }
  callToneNodes.forEach(node => { try { node.stop(); } catch (_) {} });
  callToneNodes = [];
}
function playCallRingBurst() {
  if (!callToneActive || !callToneContext || callToneContext.state !== "running") return;
  const now = callToneContext.currentTime;
  const gain = callToneContext.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.18, now + 0.04);
  gain.gain.setValueAtTime(0.18, now + 0.62);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.78);
  gain.connect(callToneContext.destination);
  [440, 480].forEach(frequency => {
    const oscillator = callToneContext.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start(now);
    oscillator.stop(now + 0.82);
    callToneNodes.push(oscillator);
  });
  setTimeout(() => { callToneNodes = callToneNodes.filter(node => node.context !== callToneContext || node.state !== "finished"); }, 900);
}
function startCallRingtone() {
  stopCallRingtone();
  callToneActive = true;
  unlockCallAudio().then(ready => {
    if (!ready || !callToneActive) return;
    playCallRingBurst();
    if (!callToneTimer) callToneTimer = setInterval(playCallRingBurst, 1900);
  });
}
document.addEventListener("pointerdown", unlockCallAudio, {once:true,capture:true});
document.addEventListener("touchend", unlockCallAudio, {once:true,capture:true});
document.addEventListener("keydown", unlockCallAudio, {once:true,capture:true});

function setStatus(message, error = false) {
  statusLine.textContent = message || "";
  statusLine.style.color = error ? "#ff8aa8" : "#a4a4b5";
}
function avatarNode(profile, className = "avatar") {
  const node = document.createElement("div");
  node.className = className;
  node.textContent = (profile?.display_name || profile?.username || "J").charAt(0).toUpperCase();
  if (profile?.avatar_url && /^https?:\/\//i.test(profile.avatar_url)) {
    node.style.backgroundImage = 'url("' + profile.avatar_url.replace(/["()\\\\]/g, "") + '")';
  }
  return node;
}
function timeLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
  return date.toLocaleDateString([], {month:"short",day:"numeric"});
}
function getOtherId(row) {
  return row.user_one_id === me.id ? row.user_two_id : row.user_one_id;
}
async function loadProfiles(ids) {
  const missing = [...new Set(ids)].filter(id => id && !profilesById.has(id));
  if (!missing.length) return;
  const {data,error} = await inboxClient.schema("ju_live").from("profiles")
    .select("user_id,username,display_name,avatar_url").in("user_id", missing);
  if (error) throw error;
  (data || []).forEach(profile => profilesById.set(profile.user_id, profile));
}
async function loadConversations() {
  const schema = inboxClient.schema("ju_live");
  let latest = new Map();
  let unread = new Map();
  let offline = !navigator.onLine;
  if (offline) {
    const cached = await getCachedInbox();
    if (!cached) throw new Error("No saved inbox is available offline yet. Open your inbox once while online.");
    conversations = cached.conversations || [];
    (cached.profiles || []).forEach(profile => profilesById.set(profile.user_id,profile));
    latest = new Map(cached.latest || []);
    unread = new Map(cached.unread || []);
  } else {
    const {data,error} = await schema.from("direct_conversations").select("*")
      .or("user_one_id.eq." + me.id + ",user_two_id.eq." + me.id)
      .order("last_message_at", {ascending:false}).limit(100);
    if (error) {
      const cached = await getCachedInbox();
      if (!cached) throw error;
      offline = true;
      conversations = cached.conversations || [];
      (cached.profiles || []).forEach(profile => profilesById.set(profile.user_id,profile));
      latest = new Map(cached.latest || []);
      unread = new Map(cached.unread || []);
      setStatus("Showing saved inbox. Connect to the internet to sync new messages.");
    } else {
      conversations = data || [];
      await loadProfiles(conversations.map(getOtherId));
      if (conversations.length) {
        const conversationIds = conversations.map(row => row.id);
        const [readResult,messageResult] = await Promise.all([
          schema.from("direct_message_reads").select("conversation_id,last_read_at")
            .eq("user_id",me.id).in("conversation_id",conversationIds),
          schema.from("direct_messages").select("conversation_id,sender_id,body,attachment_mime,attachment_name,created_at")
            .in("conversation_id",conversationIds).order("created_at",{ascending:false}).limit(500)
        ]);
        if (readResult.error) throw readResult.error;
        if (messageResult.error) throw messageResult.error;
        lastReadByConversation = new Map((readResult.data || []).map(row => [row.conversation_id,row.last_read_at]));
        (messageResult.data || []).forEach(message => {
          if (!latest.has(message.conversation_id)) latest.set(message.conversation_id,message);
          const readAt = lastReadByConversation.get(message.conversation_id);
          if (message.sender_id !== me.id && (!readAt || new Date(message.created_at) > new Date(readAt))) {
            unread.set(message.conversation_id,(unread.get(message.conversation_id) || 0) + 1);
          }
        });
      }
      await saveCachedInbox(latest,unread);
    }
  }
  if (!conversations.length) {
    $("conversationList").innerHTML = '<div class="empty-list">No private messages yet. Search for a person above to start a conversation.</div>';
    return;
  }
  const list = $("conversationList");
  list.replaceChildren();
  conversations.forEach(row => {
    const person = profilesById.get(getOtherId(row)) || {display_name:"JU-LIVE user",username:"user"};
    const latestMessage = latest.get(row.id);
    const item = document.createElement("button");
    item.type = "button";
    item.className = "conversation-item" + (currentConversation?.id === row.id ? " active" : "");
    item.appendChild(avatarNode(person));
    const copy = document.createElement("span");
    copy.className = "conversation-copy";
    const name = document.createElement("strong");
    name.textContent = person.display_name || person.username;
    const preview = document.createElement("small");
    preview.textContent = latestMessage ? (latestMessage.sender_id === me.id ? "You: " : "") + (latestMessage.body || (latestMessage.attachment_mime?.startsWith("image/") ? "📷 Photo" : latestMessage.attachment_mime?.startsWith("video/") ? "🎬 Video" : "📎 Document")) : "Start a conversation";
    copy.append(name,preview);
    const meta = document.createElement("span");
    meta.className = "conversation-meta";
    const time = document.createElement("time");
    time.textContent = timeLabel(latestMessage?.created_at || row.last_message_at);
    meta.appendChild(time);
    const count = unread.get(row.id) || 0;
    if (count) {
      const badge = document.createElement("span");
      badge.className = "unread";
      badge.textContent = count > 99 ? "99+" : String(count);
      meta.appendChild(badge);
    }
    item.append(copy,meta);
    item.addEventListener("click",() => openConversation(row,person));
    list.appendChild(item);
  });
}
async function findPeople(term) {
  const results = $("userResults");
  results.replaceChildren();
  if (term.length < 2) return;
  const safe = term.replace(/[,%()]/g," ").trim();
  if (!safe) return;
  const {data,error} = await inboxClient.schema("ju_live").from("profiles")
    .select("user_id,username,display_name,avatar_url")
    .or("username.ilike.%"+safe+"%,display_name.ilike.%"+safe+"%")
    .neq("user_id",me.id).order("display_name").limit(12);
  if (error) { setStatus("Could not search users: " + error.message,true); return; }
  (data || []).forEach(person => {
    profilesById.set(person.user_id,person);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "person-result";
    button.appendChild(avatarNode(person));
    const copy = document.createElement("span");
    copy.className = "person-copy";
    const name = document.createElement("strong");
    name.textContent = person.display_name || person.username;
    const handle = document.createElement("small");
    handle.textContent = "@" + person.username;
    copy.append(name,handle);
    button.appendChild(copy);
    button.addEventListener("click",async () => {
      results.replaceChildren();
      $("peopleSearch").value = "";
      await startConversation(person.user_id,person);
    });
    results.appendChild(button);
  });
  if (!results.children.length) {
    const empty = document.createElement("div");
    empty.className = "empty-list";
    empty.textContent = "No matching users found.";
    results.appendChild(empty);
  }
}
async function startConversation(otherId, person) {
  if (!otherId || otherId === me.id) return;
  try {
    setStatus("Opening private conversation…");
    const schema = inboxClient.schema("ju_live");
    const filter = "and(user_one_id.eq."+me.id+",user_two_id.eq."+otherId+"),and(user_one_id.eq."+otherId+",user_two_id.eq."+me.id+")";
    let {data,error} = await schema.from("direct_conversations").select("*").or(filter).maybeSingle();
    if (error) throw error;
    if (!data) {
      const created = await schema.from("direct_conversations")
        .insert({user_one_id:me.id,user_two_id:otherId,created_by:me.id})
        .select("*").single();
      if (created.error && created.error.code !== "23505") throw created.error;
      if (created.data) data = created.data;
      else {
        const existing = await schema.from("direct_conversations").select("*").or(filter).single();
        if (existing.error) throw existing.error;
        data = existing.data;
      }
    }
    if (person) profilesById.set(otherId,person);
    else await loadProfiles([otherId]);
    await loadConversations();
    await openConversation(data,profilesById.get(otherId));
    setStatus("");
  } catch (error) { setStatus(error.message || "Could not open this conversation.",true); }
}
const messageCacheName = "ju-live-message-cache-v1";
let messageCacheDbPromise = null;
function openMessageCache() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("Offline message storage is unavailable."));
  if (!messageCacheDbPromise) {
    messageCacheDbPromise = new Promise((resolve,reject) => {
      const request = indexedDB.open(messageCacheName,2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("conversations")) db.createObjectStore("conversations",{keyPath:"cacheKey"});
        if (!db.objectStoreNames.contains("inbox")) db.createObjectStore("inbox",{keyPath:"userId"});
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open offline message storage."));
    });
  }
  return messageCacheDbPromise;
}
function messageCacheKey(conversationId) {
  return me.id + ":" + conversationId;
}
async function getCachedInbox() {
  const db = await openMessageCache();
  return new Promise((resolve,reject) => {
    const request = db.transaction("inbox","readonly").objectStore("inbox").get(me.id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}
async function saveCachedInbox(latest,unread) {
  if (!me) return;
  try {
    const db = await openMessageCache();
    const profiles = conversations.map(row => profilesById.get(getOtherId(row))).filter(Boolean);
    await new Promise((resolve,reject) => {
      const tx = db.transaction("inbox","readwrite");
      tx.objectStore("inbox").put({
        userId:me.id,
        conversations,
        profiles,
        latest:[...latest.entries()],
        unread:[...unread.entries()],
        savedAt:Date.now()
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (error) {
    console.warn("JU-LIVE offline inbox cache:",error);
  }
}
async function getCachedMessages(conversationId) {
  const db = await openMessageCache();
  return new Promise((resolve,reject) => {
    const request = db.transaction("conversations","readonly").objectStore("conversations").get(messageCacheKey(conversationId));
    request.onsuccess = () => resolve(request.result?.messages || []);
    request.onerror = () => reject(request.error);
  });
}
async function cacheMessages(conversationId,messages) {
  if (!me || !conversationId || !messages?.length) return;
  try {
    const db = await openMessageCache();
    await new Promise((resolve,reject) => {
      const tx = db.transaction("conversations","readwrite");
      const store = tx.objectStore("conversations");
      const key = messageCacheKey(conversationId);
      const request = store.get(key);
      request.onsuccess = () => {
        const existing = request.result?.messages || [];
        const byId = new Map(existing.map(item => [item.id,item]));
        messages.forEach(item => byId.set(item.id,item));
        const merged = [...byId.values()].sort((a,b) => new Date(a.created_at)-new Date(b.created_at)).slice(-500);
        store.put({cacheKey:key,messages:merged,updatedAt:Date.now()});
      };
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (error) {
    console.warn("JU-LIVE offline message cache:",error);
  }
}
async function renderMessage(message) {
  if (message?.conversation_id && message?.id) await cacheMessages(message.conversation_id,[message]);
  const container = $("messages");
  if (container.querySelector('[data-message-id="'+message.id+'"]')) return;
  container.querySelector(".chat-empty")?.remove();
  const row = document.createElement("div");
  row.className = "message-row" + (message.sender_id === me.id ? " mine" : "");
  row.dataset.messageId = message.id;
  if (message.body) {
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = message.body;
    row.appendChild(bubble);
  }
  if (message.attachment_path) {
    const attachment = document.createElement("div");
    attachment.className = "message-attachment";
    const signedResult = navigator.onLine
      ? await inboxClient.storage.from("ju-live-message-files").createSignedUrl(message.attachment_path,3600)
      : {data:null,error:new Error("Offline")};
    const {data,error} = signedResult;
    if (!navigator.onLine) {
      attachment.textContent = "Connect to the internet to open this attachment.";
    } else if (error || !data?.signedUrl) {
      attachment.textContent = "Attachment unavailable";
    } else if (message.attachment_mime?.startsWith("image/")) {
      const link = document.createElement("a");
      link.href = data.signedUrl;
      link.target = "_blank";
      link.rel = "noopener";
      const img = document.createElement("img");
      img.src = data.signedUrl;
      img.alt = message.attachment_name || "Shared image";
      img.loading = "lazy";
      img.onerror = () => {
        img.remove();
        link.textContent = "Image preview unavailable — Open image";
        link.className = "attachment-fallback";
      };
      link.appendChild(img);
      attachment.appendChild(link);
    } else if (message.attachment_mime?.startsWith("video/")) {
      const video = document.createElement("video");
      video.src = data.signedUrl;
      video.controls = true;
      video.preload = "metadata";
      video.playsInline = true;
      attachment.appendChild(video);
    } else {
      const card = document.createElement("div");
      card.className = "document-card";
      const icon = document.createElement("span");
      icon.className = "document-icon";
      icon.textContent = (message.attachment_name || "FILE").split(".").pop().slice(0,4).toUpperCase();
      const copy = document.createElement("span");
      copy.className = "document-copy";
      const name = document.createElement("strong");
      name.textContent = message.attachment_name || "Document";
      const size = document.createElement("small");
      size.textContent = formatBytes(message.attachment_size);
      copy.append(name,size);
      const download = document.createElement("a");
      download.href = data.signedUrl;
      download.target = "_blank";
      download.rel = "noopener";
      download.textContent = "Open";
      card.append(icon,copy,download);
      attachment.appendChild(card);
    }
    row.appendChild(attachment);
  }
  const time = document.createElement("div");
  time.className = "message-time";
  time.textContent = timeLabel(message.created_at);
  row.appendChild(time);
  container.appendChild(row);
  container.scrollTop = container.scrollHeight;
}
function formatBytes(bytes) {
  if (!bytes) return "File";
  return bytes < 1048576 ? Math.round(bytes/1024)+" KB" : (bytes/1048576).toFixed(1)+" MB";
}
async function prepareAttachment(file) {
  const originalType = file.type || "";
  if (!originalType.startsWith("image/") || file.size < 900*1024 || /gif|heic|heif/i.test(originalType)) {
    return {file,type:originalType || inferAttachmentType(file.name)};
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1,Math.round(bitmap.width*scale));
    canvas.height = Math.max(1,Math.round(bitmap.height*scale));
    canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close?.();
    const outputType = originalType === "image/png" ? "image/webp" : originalType === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise(resolve => canvas.toBlob(resolve,outputType,0.82));
    if (!blob || blob.size >= file.size) return {file,type:originalType};
    const extension = outputType === "image/webp" ? "webp" : "jpg";
    const name = file.name.replace(/\.[^.]+$/,"") + "." + extension;
    return {file:new File([blob],name,{type:outputType,lastModified:Date.now()}),type:outputType};
  } catch (_) {
    return {file,type:originalType};
  }
}
function inferAttachmentType(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  return ({jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",heic:"image/heic",heif:"image/heif",mp4:"video/mp4",webm:"video/webm",mov:"video/quicktime",pdf:"application/pdf",txt:"text/plain",doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",ppt:"application/vnd.ms-powerpoint",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",xls:"application/vnd.ms-excel",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})[ext] || "";
}
async function uploadAttachment(file) {
  if (!file || !currentConversation || !me || attachmentUploadInProgress) return;
  attachmentUploadInProgress = true;
  const progress = $("attachmentProgress");
  const toggle = $("attachToggle");
  progress.classList.add("show");
  toggle.disabled = true;
  let uploadedPath = null;
  try {
    progress.textContent = "Preparing " + file.name + "…";
    const prepared = await prepareAttachment(file);
    const uploadFile = prepared.file;
    const mime = prepared.type || inferAttachmentType(uploadFile.name);
    const allowedTypes = [
      "image/jpeg","image/png","image/gif","image/webp","image/heic","image/heif",
      "video/mp4","video/webm","video/quicktime","application/pdf","text/plain","application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation","application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ];
    if (!allowedTypes.includes(mime)) throw new Error("This file type is not supported. Choose a photo, video or supported document.");
    if (uploadFile.size > 25*1024*1024) throw new Error("Files must be 25 MB or smaller.");
    const {data:sessionData,error:sessionError} = await inboxClient.auth.getSession();
    if (sessionError || !sessionData?.session?.access_token) throw sessionError || new Error("Your session expired. Sign in again.");
    const safeName = uploadFile.name.replace(/[^a-zA-Z0-9._-]/g,"_").slice(-100) || "attachment";
    const path = currentConversation.id + "/" + me.id + "/" + Date.now() + "-" + safeName;
    progress.textContent = uploadFile !== file ? "Uploading optimised image…" : "Uploading " + file.name + "…";
    const {data:uploadData,error:uploadError} = await inboxClient.storage.from("ju-live-message-files").upload(path,uploadFile,{
      cacheControl:"3600",upsert:false,contentType:mime
    });
    if (uploadError) throw uploadError;
    uploadedPath = uploadData?.path || path;
    progress.textContent = "Sending attachment…";
    const {data:sentMessage,error:messageError} = await inboxClient.schema("ju_live").from("direct_messages").insert({
      conversation_id:currentConversation.id,sender_id:me.id,body:null,
      attachment_path:uploadedPath,attachment_name:uploadFile.name,attachment_mime:mime,attachment_size:uploadFile.size
    }).select("id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,created_at").single();
    if (messageError) throw messageError;
    setStatus("");
    await renderMessage(sentMessage);
    await loadConversations();
  } catch (error) {
    if (uploadedPath) await inboxClient.storage.from("ju-live-message-files").remove([uploadedPath]);
    setStatus(error.message || "Attachment could not be sent. Please try again.",true);
  } finally {
    progress.classList.remove("show");
    progress.textContent = "";
    toggle.disabled = false;
    attachmentUploadInProgress = false;
  }
}
async function markConversationRead() {
  if (!currentConversation || !navigator.onLine) return;
  const now = new Date().toISOString();
  const {error} = await inboxClient.schema("ju_live").from("direct_message_reads")
    .upsert({conversation_id:currentConversation.id,user_id:me.id,last_read_at:now},{onConflict:"conversation_id,user_id"});
  if (error) setStatus("Messages loaded, but read status could not update: " + error.message,true);
  else {
    lastReadByConversation.set(currentConversation.id,now);
    await inboxClient.schema("ju_live").from("notifications").update({is_read:true})
      .eq("user_id",me.id).eq("conversation_id",currentConversation.id)
      .eq("notification_type","direct_message").eq("is_read",false);
  }
}
async function openConversation(row,person) {
  try {
    if (messageChannel) {
      const oldChannel = messageChannel;
      messageChannel = null;
      await inboxClient.removeChannel(oldChannel);
    }
    currentConversation = row;
    currentPerson = person || {display_name:"JU-LIVE user",username:"user"};
    const chatAvatar = avatarNode(currentPerson,"avatar");
    chatAvatar.id = "chatAvatar";
    $("chatAvatar").replaceWith(chatAvatar);
    $("chatName").textContent = currentPerson.display_name || currentPerson.username;
    $("chatHandle").textContent = "@" + (currentPerson.username || "");
    $("chatCallActions").hidden = false;
    $("messageInput").disabled = false;
    $("sendMessage").disabled = false;
    $("messages").innerHTML = '<div class="chat-empty">Loading saved messages…</div>';
    shell.classList.add("chat-open");
    let cachedMessages = [];
    try { cachedMessages = await getCachedMessages(row.id); } catch (cacheError) { console.warn("Offline cache read failed:",cacheError); }
    if (currentConversation?.id !== row.id) return;
    $("messages").replaceChildren();
    for (const message of cachedMessages) await renderMessage(message);
    if (!$("messages").children.length) $("messages").innerHTML = '<div class="chat-empty">This is the beginning of your conversation. Send a message.</div>';
    if (navigator.onLine) {
      let messageQuery = inboxClient.schema("ju_live").from("direct_messages")
        .select("id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,created_at")
        .eq("conversation_id",row.id).order("created_at",{ascending:true}).limit(500);
      if (cachedMessages.length) {
        const newestCached = cachedMessages[cachedMessages.length - 1];
        messageQuery = messageQuery.gte("created_at",newestCached.created_at);
      }
      const {data,error} = await messageQuery;
      if (error) {
        if (!cachedMessages.length) throw error;
        setStatus("Showing saved messages. New messages will sync when you're online.");
      } else {
        await cacheMessages(row.id,data || []);
        if (currentConversation?.id !== row.id) return;
        for (const message of (data || [])) await renderMessage(message);
        if (!$("messages").children.length) $("messages").innerHTML = '<div class="chat-empty">This is the beginning of your conversation. Send a message.</div>';
        await markConversationRead();
      }
    } else if (!cachedMessages.length) {
      $("messages").innerHTML = '<div class="chat-empty">You are offline. Messages will appear here after this conversation has been loaded online once.</div>';
    }
    const conversationChannel = inboxClient.channel("ju-live-direct-"+row.id);
    conversationChannel.on("postgres_changes",{event:"INSERT",schema:"ju_live",table:"direct_messages",filter:"conversation_id=eq."+row.id},async payload => {
      if (currentConversation?.id !== row.id) return;
      await renderMessage(payload.new);
      if (payload.new.sender_id !== me.id) await markConversationRead();
      loadConversations().catch(error => setStatus(error.message,true));
    });
    messageChannel = conversationChannel;
    conversationChannel.subscribe();
    await loadConversations();
    $("messageInput").focus();
  } catch (error) {
    const message = error.message || "Could not load messages.";
    $("messages").replaceChildren();
    const notice = document.createElement("div");
    notice.className = "chat-empty";
    notice.textContent = "Could not load this conversation: " + message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "primary";
    retry.textContent = "Try again";
    retry.style.cssText = "min-height:42px;margin:14px auto 0;padding:0 18px";
    retry.addEventListener("click",() => openConversation(row,currentPerson));
    notice.appendChild(document.createElement("br"));
    notice.appendChild(retry);
    $("messages").appendChild(notice);
    setStatus(message,true);
  }
}
$("messageForm").addEventListener("submit",async event => {
  event.preventDefault();
  const body = $("messageInput").value.trim();
  if (!body || !currentConversation || body.length > 2000) return;
  $("sendMessage").disabled = true;
  const conversationId = currentConversation.id;
  const {data,error} = await inboxClient.schema("ju_live").from("direct_messages")
    .insert({conversation_id:conversationId,sender_id:me.id,body})
    .select("id,conversation_id,sender_id,body,attachment_path,attachment_name,attachment_mime,attachment_size,created_at").single();
  $("sendMessage").disabled = false;
  if (error) { setStatus(error.message || "Message could not be sent.",true); return; }
  await renderMessage(data);
  loadConversations().catch(loadError => setStatus(loadError.message,true));
  $("messageInput").value = "";
  $("messageInput").focus();
  setStatus("");
});
$("attachToggle").addEventListener("click",() => {
  const menu = $("attachMenu");
  const open = menu.classList.toggle("open");
  $("attachToggle").setAttribute("aria-expanded",String(open));
});
$("attachMenu").addEventListener("click",event => {
  const action = event.target.closest("[data-pick]")?.dataset.pick;
  if (!action) return;
  $("attachMenu").classList.remove("open");
  $("attachToggle").setAttribute("aria-expanded","false");
  if (attachmentUploadInProgress || attachmentPickerOpen) return;
  const picker = action === "gallery" ? $("galleryPicker") : $("documentPicker");
  attachmentPickerOpen = true;
  picker.click();
  window.setTimeout(() => { attachmentPickerOpen = false; }, 1200);
});
[ "galleryPicker","documentPicker" ].forEach(id => {
  $(id).addEventListener("change",async event => {
    const picker = event.currentTarget;
    const file = picker.files?.[0];
    picker.value = "";
    attachmentPickerOpen = false;
    if (!file || attachmentUploadInProgress) return;
    const selectionKey = [file.name,file.size,file.lastModified,file.type].join("|");
    const now = Date.now();
    if (selectionKey === lastAttachmentSelectionKey && now - lastAttachmentSelectionAt < 12000) return;
    lastAttachmentSelectionKey = selectionKey;
    lastAttachmentSelectionAt = now;
    await uploadAttachment(file);
  });
});
document.addEventListener("click",event => {
  if (!event.target.closest(".composer-tools")) {
    $("attachMenu").classList.remove("open");
    $("attachToggle").setAttribute("aria-expanded","false");
  }
});
$("messageInput").addEventListener("keydown",event => {
  if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); $("messageForm").requestSubmit(); }
});
$("backToInbox").addEventListener("click",() => shell.classList.remove("chat-open"));
let searchTimer = null;
$("peopleSearch").addEventListener("input",() => {
  clearTimeout(searchTimer);
  const term = $("peopleSearch").value.trim();
  searchTimer = setTimeout(() => findPeople(term),250);
});

function showCallOverlay(title,subtitle,buttons=[]) {
  $("callTitle").textContent = title;
  $("callSubtitle").textContent = subtitle || "";
  $("callActionButtons").replaceChildren();
  buttons.forEach(({label,className,action}) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className || "";
    button.textContent = label;
    button.addEventListener("click",action);
    $("callActionButtons").appendChild(button);
  });
  document.body.classList.add("call-active");
  $("callOverlay").classList.add("show");
}
function hideCallOverlay() {
  $("callOverlay").classList.remove("show");
  document.body.classList.remove("call-active");
  $("callMedia").classList.remove("outgoing-preview");
  $("callMedia").replaceChildren();
  const placeholder = document.createElement("div");
  placeholder.id = "callMediaPlaceholder";
  placeholder.style.cssText = "color:#b7b7c8;font-size:14px";
  placeholder.textContent = "Waiting for the other person…";
  $("callMedia").appendChild(placeholder);
  $("callActionButtons").replaceChildren();
}
async function callRequest(payload) {
  const {data,error} = await inboxClient.functions.invoke("ju-live-token",{body:payload});
  if (error) {
    let detail = data?.error || "";
    const response = error.context;
    if (!detail && response && typeof response.clone === "function") {
      try {
        const body = await response.clone().json();
        detail = body?.error || body?.message || "";
      } catch (_) {
        try { detail = (await response.clone().text()).slice(0,500); } catch (_) {}
      }
    }
    const status = response?.status ? " (HTTP "+response.status+")" : "";
    throw new Error((error.message || "Call request failed.")+status+(detail ? ": "+detail : ""));
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
function handleCallStatusUpdate(updated) {
  if (!updated || activeCall?.id !== updated.id) return;
  activeCall = updated;
  if (updated.status !== "ringing") stopCallRingtone();
  if (updated.status === "accepted" && lastJoinErrorCallId !== updated.id) joinCall(updated).catch(showCallError);
  else if (["rejected","ended","missed"].includes(updated.status)) {
    if (lastJoinErrorCallId === updated.id) {
      // Keep the diagnostic visible after the backend ends a failed connection.
      if (callStatusPollTimer) { clearInterval(callStatusPollTimer); callStatusPollTimer = null; }
      if (activeCallChannel) { inboxClient.removeChannel(activeCallChannel); activeCallChannel = null; }
      return;
    }
    const message = updated.status === "rejected" ? "The call was declined." : updated.status === "missed" ? "The call was missed." : "The call has ended.";
    cleanupCall(message);
  }
}
function watchActiveCall(callId) {
  if (activeCallChannel) inboxClient.removeChannel(activeCallChannel);
  if (callStatusPollTimer) clearInterval(callStatusPollTimer);
  activeCallChannel = inboxClient.channel("ju-live-call-"+callId)
    .on("postgres_changes",{event:"UPDATE",schema:"ju_live",table:"call_sessions",filter:"id=eq."+callId},payload => {
      handleCallStatusUpdate(payload.new);
    }).subscribe(status => {
      if (status === "SUBSCRIBED") {
        inboxClient.schema("ju_live").from("call_sessions").select("*").eq("id",callId).maybeSingle()
          .then(({data,error}) => { if (!error && data) handleCallStatusUpdate(data); });
      }
    });
  callStatusPollTimer = setInterval(async () => {
    if (activeCall?.id !== callId) return;
    const {data,error} = await inboxClient.schema("ju_live").from("call_sessions")
      .select("*").eq("id",callId).maybeSingle();
    if (!error && data) handleCallStatusUpdate(data);
  },2000);
}
async function prepareCallMedia(callType) {
  if (!window.LivekitClient) throw new Error("The calling service has not loaded. Refresh the inbox.");
  callLocalTracks.forEach(track => { try { track.stop(); } catch (_) {} });
  callLocalTracks = [];
  try {
    const audioTrack = await LivekitClient.createLocalAudioTrack({
      echoCancellation:true, noiseSuppression:true, autoGainControl:true
    });
    callLocalTracks.push(audioTrack);
    if (callType === "video") {
      const videoTrack = await LivekitClient.createLocalVideoTrack({
        facingMode:"user",
        resolution:{width:640,height:480}
      });
      callLocalTracks.push(videoTrack);
    }
  } catch (error) {
    callLocalTracks.forEach(track => { try { track.stop(); } catch (_) {} });
    callLocalTracks = [];
    throw error;
  }
}
async function showCallError(error) {
  stopCallRingtone();
  const message = error?.message || "Check camera, microphone and internet permissions, then try again.";
  lastJoinErrorCallId = activeCall?.id || null;
  if (activeCallRoom) {
    try { activeCallRoom.removeAllListeners(); activeCallRoom.disconnect(); } catch (_) {}
    activeCallRoom = null;
  }
  callLocalTracks.forEach(track => { try { track.stop(); } catch (_) {} });
  callLocalTracks = [];
  joiningCallId = null;
  setStatus(message,true);
  const actions = [];
  if (activeCall && !["ended","rejected","missed"].includes(activeCall.status)) actions.push({
    label:"Retry connection",
    className:"accept-call",
    action:() => {
      lastJoinErrorCallId = null;
      if (activeCall?.status === "ringing") acceptIncomingCall().catch(showCallError);
      else joinCall(activeCall).catch(showCallError);
    }
  });
  actions.push({
    label:"Close",
    className:"end-call",
    action:() => {
      if (activeCall && !["ended","rejected","missed"].includes(activeCall.status)) endCall();
      else cleanupCall("");
    }
  });
  showCallOverlay("Call connection failed",message,actions);
}
function attachOutgoingSelfPreview() {
  const videoTrack = callLocalTracks.find(track => track.kind === "video");
  if (!videoTrack) return;
  const media = $("callMedia");
  media.classList.add("outgoing-preview");
  media.querySelectorAll("video.call-local-video").forEach(video => video.remove());
  const preview = videoTrack.attach();
  preview.className = "call-local-video";
  preview.muted = true;
  preview.autoplay = true;
  preview.playsInline = true;
  preview.setAttribute("playsinline","");
  media.appendChild(preview);
  $("callMediaPlaceholder")?.remove();
  preview.play().catch(() => {});
}
async function startCall(callType) {
  if (!currentConversation || activeCall) return;
  lastJoinErrorCallId = null;
  startCallRingtone();
  showCallOverlay(callType === "video" ? "Video calling…" : "Audio calling…",
    "Calling "+(currentPerson?.display_name || currentPerson?.username || "your contact")+".",[]);
  try {
    if (callType === "video") {
      try {
        await prepareCallMedia("video");
        attachOutgoingSelfPreview();
      } catch (cameraError) {
        setStatus("Camera preview unavailable: "+(cameraError?.message || "check camera permission"),true);
      }
    }
    const data = await callRequest({action:"start-call",conversationId:currentConversation.id,callType});
    activeCall = data.call;
    showCallOverlay(callType === "video" ? "Video calling…" : "Audio calling…",
      "Calling "+(currentPerson?.display_name || currentPerson?.username || "your contact")+".",[
        {label:"End call",className:"end-call",action:endCall}
      ]);
    watchActiveCall(activeCall.id);
    if (callNoAnswerTimer) clearTimeout(callNoAnswerTimer);
    callNoAnswerTimer = setTimeout(async () => {
      if (activeCall?.id !== data.call.id) return;
      const {data:latestCall} = await inboxClient.schema("ju_live").from("call_sessions")
        .select("status").eq("id",data.call.id).maybeSingle();
      if (latestCall?.status !== "ringing") return;
      try { await callRequest({action:"respond-call",callId:data.call.id,decision:"missed"}); } catch (_) {}
      cleanupCall("No answer. Call recorded as missed.");
    },30000);
  } catch (error) { await showCallError(error); }
}
async function acceptIncomingCall() {
  if (!activeCall || activeCall.status !== "ringing") return;
  lastJoinErrorCallId = null;
  const incoming = activeCall;
  let stage = "requesting camera and microphone access";
  showCallOverlay("Preparing call…","Allow JU-LIVE to use your camera and microphone.",[]);
  try {
    await prepareCallMedia(incoming.call_type);
    stage = "sending the answer to the other phone";
    await callRequest({action:"respond-call",callId:incoming.id,decision:"accept"});
    activeCall = {...incoming,status:"accepted"};
    stage = "joining the LiveKit call room";
    await joinCall(activeCall);
  } catch (error) {
    const detail = error?.message || "Unknown error";
    await showCallError(new Error(detail.includes(": ") ? detail : stage+": "+detail));
  }
}
async function declineIncomingCall() {
  if (!activeCall) return;
  try { await callRequest({action:"respond-call",callId:activeCall.id,decision:"reject"}); }
  catch (error) { setStatus(error.message || "Could not decline the call.",true); }
  cleanupCall("Call declined.");
}
async function joinCall(call) {
  if (!call || joiningCallId === call.id || activeCallRoom) return;
  joiningCallId = call.id;
  let stage = "checking the calling service";
  try {
    if (!window.LivekitClient) throw new Error("The calling service has not loaded. Refresh the inbox.");
    if (!callLocalTracks.some(track => track.kind === "audio")) {
      stage = "requesting microphone and camera access";
      await prepareCallMedia(call.call_type);
    }
    stage = "requesting the secure call connection";
    const data = await callRequest({action:"call-token",callId:call.id});
    if (!data?.serverUrl || !data?.token) throw new Error("The server did not return a valid LiveKit connection token.");
    const room = new LivekitClient.Room({adaptiveStream:true,dynacast:true});
    activeCallRoom = room;
    room.on(LivekitClient.RoomEvent.TrackSubscribed,(track) => {
      const element = track.attach();
      if (element instanceof HTMLVideoElement) {
        element.autoplay = true;
        element.playsInline = true;
        element.setAttribute("playsinline","");
        element.className = "call-remote-video";
        $("callMedia").classList.remove("outgoing-preview");
      } else if (element instanceof HTMLAudioElement) {
        element.autoplay = true;
        element.setAttribute("playsinline","");
      }
      $("callMedia").appendChild(element);
      $("callMediaPlaceholder")?.remove();
      if (element instanceof HTMLVideoElement) element.play().catch(() => {});
    });
    room.on(LivekitClient.RoomEvent.TrackUnsubscribed,(track) => {
      track.detach().forEach(element => element.remove());
    });
    room.on(LivekitClient.RoomEvent.Disconnected,() => {
      if (activeCallRoom === room) cleanupCall("Call disconnected.");
    });
    stage = "connecting to the LiveKit room";
    await room.prepareConnection(data.serverUrl,data.token);
    await room.connect(data.serverUrl,data.token);
    stage = "publishing your microphone and camera";
    for (const track of callLocalTracks) await room.localParticipant.publishTrack(track);
    const localVideoTrack = callLocalTracks.find(track => track.kind === "video");
    if (localVideoTrack) {
      let localVideo = $("callMedia").querySelector("video.call-local-video");
      if (!localVideo) {
        localVideo = localVideoTrack.attach();
        localVideo.className = "call-local-video";
        localVideo.muted = true;
        localVideo.autoplay = true;
        localVideo.playsInline = true;
        localVideo.setAttribute("playsinline","");
        $("callMedia").appendChild(localVideo);
      }
      $("callMediaPlaceholder")?.remove();
      localVideo.play().catch(() => {});
    }
    const name = currentPerson?.display_name || currentPerson?.username || "JU-LIVE user";
    $("callTitle").textContent = call.call_type === "video" ? "Video call" : "Audio call";
    $("callSubtitle").textContent = "Connected with "+name;
    $("callActionButtons").replaceChildren();
    const makeCallIconButton = (label,svg,className="") => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "call-icon-button " + className;
      button.setAttribute("aria-label",label);
      button.title = label;
      button.innerHTML = svg;
      button.style.cssText = "width:42px;height:42px;min-width:42px;padding:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;gap:0;font-size:0;line-height:1";
      button.querySelector("svg").style.cssText = "width:19px;height:19px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round";
      return button;
    };
    const mute = makeCallIconButton("Mute microphone",'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4m-4 0h8"/></svg>');
    mute.addEventListener("click",async () => {
      const track = callLocalTracks.find(item => item.kind === "audio");
      if (!track) return;
      if (track.isMuted) {
        await track.unmute();
        mute.setAttribute("aria-label","Mute microphone");
        mute.title = "Mute microphone";
        mute.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4m-4 0h8"/></svg>';
      } else {
        await track.mute();
        mute.setAttribute("aria-label","Unmute microphone");
        mute.title = "Unmute microphone";
        mute.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9v2a3 3 0 0 0 5.1 2.1M15 9V5a3 3 0 0 0-5.8-1M5 10v1a7 7 0 0 0 11.9 5M19 10v1a7 7 0 0 1-.7 3M12 18v4m-4 0h8M3 3l18 18"/></svg>';
      }
    });
    $("callActionButtons").appendChild(mute);
    if (call.call_type === "video") {
      const camera = makeCallIconButton("Turn camera off",'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>');
      camera.addEventListener("click",async () => {
        const track = callLocalTracks.find(item => item.kind === "video");
        if (!track) return;
        if (track.isMuted) {
          await track.unmute();
          camera.setAttribute("aria-label","Turn camera off");
          camera.title = "Turn camera off";
        } else {
          await track.mute();
          camera.setAttribute("aria-label","Turn camera on");
          camera.title = "Turn camera on";
        }
      });
      $("callActionButtons").appendChild(camera);

      const flip = makeCallIconButton("Switch to back camera",'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7h-3l-2-2H9L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Z"/><circle cx="12" cy="13" r="3"/><path d="M5 3 2 6l3 3M2 6h6"/></svg>');
      let useBackCamera = false;
      flip.addEventListener("click",async () => {
        const track = callLocalTracks.find(item => item.kind === "video");
        if (!track) return;
        flip.disabled = true;
        try {
          const nextFacingMode = useBackCamera ? "user" : "environment";
          await track.restartTrack({facingMode:nextFacingMode,width:{ideal:640},height:{ideal:480}});
          useBackCamera = !useBackCamera;
          flip.setAttribute("aria-label",useBackCamera ? "Switch to front camera" : "Switch to back camera");
          flip.title = useBackCamera ? "Switch to front camera" : "Switch to back camera";
        } catch (error) {
          setStatus("Could not switch camera: " + (error?.message || "camera unavailable"),true);
        } finally { flip.disabled = false; }
      });
      $("callActionButtons").appendChild(flip);
    }
    const end = makeCallIconButton("End call",'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14c4-4 12-4 16 0l-2 4-4-1-1-3h-2l-1 3-4 1-2-4Z"/></svg>',"end-call");
    end.addEventListener("click",endCall);
    $("callActionButtons").appendChild(end);
  } catch (error) {
    if (activeCallRoom) {
      try { activeCallRoom.removeAllListeners(); activeCallRoom.disconnect(); } catch (_) {}
      activeCallRoom = null;
    }
    callLocalTracks.forEach(track => { try { track.stop(); } catch (_) {} });
    callLocalTracks = [];
    throw new Error(stage + ": " + (error?.message || "unknown connection error"));
  } finally { joiningCallId = null; }
}
async function endCall() {
  if (!activeCall) { cleanupCall(""); return; }
  const callId = activeCall.id;
  try { await callRequest({action:"respond-call",callId,decision:"end"}); }
  catch (error) { setStatus(error.message || "Could not end the call cleanly.",true); }
  cleanupCall("Call ended.");
}
function cleanupCall(message) {
  stopCallRingtone();
  if (callNoAnswerTimer) { clearTimeout(callNoAnswerTimer); callNoAnswerTimer = null; }
  if (activeCallRoom) {
    try { activeCallRoom.removeAllListeners(); activeCallRoom.disconnect(); } catch (_) {}
    activeCallRoom = null;
  }
  callLocalTracks.forEach(track => { try { track.stop(); } catch (_) {} });
  callLocalTracks = [];
  activeCall = null;
  joiningCallId = null;
  lastJoinErrorCallId = null;
  if (callStatusPollTimer) { clearInterval(callStatusPollTimer); callStatusPollTimer = null; }
  if (activeCallChannel) { inboxClient.removeChannel(activeCallChannel); activeCallChannel = null; }
  hideCallOverlay();
  if (message) setStatus(message);
}
async function showIncomingCall(row) {
  if (!row || activeCall || row.status !== "ringing") return;
  activeCall = row;
  startCallRingtone();
  try { await loadProfiles([row.caller_id]); } catch (_) {}
  const caller = profilesById.get(row.caller_id);
  const callerName = caller?.display_name || caller?.username || "JU-LIVE user";
  showCallOverlay(row.call_type === "video" ? "Incoming video call" : "Incoming audio call","Call from "+callerName+".", [
    {label:"Decline",className:"decline-call",action:declineIncomingCall},
    {label:"Accept",className:"accept-call",action:acceptIncomingCall}
  ]);
  watchActiveCall(row.id);
}
async function checkPendingIncomingCall() {
  if (!me || activeCall || !navigator.onLine) return;
  try { await callRequest({action:"sync-missed-calls"}); } catch (_) {}
  const cutoff = new Date(Date.now()-30000).toISOString();
  const {data,error} = await inboxClient.schema("ju_live").from("call_sessions")
    .select("*").eq("callee_id",me.id).eq("status","ringing")
    .gte("created_at",cutoff).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if (!error && data) await showIncomingCall(data);
}
function listenForIncomingCalls() {
  if (incomingCallChannel) inboxClient.removeChannel(incomingCallChannel);
  incomingCallChannel = inboxClient.channel("ju-live-incoming-calls-"+me.id)
    .on("postgres_changes",{event:"INSERT",schema:"ju_live",table:"call_sessions",filter:"callee_id=eq."+me.id},payload => showIncomingCall(payload.new))
    .subscribe();
  checkPendingIncomingCall();
  window.addEventListener("online",checkPendingIncomingCall);
  document.addEventListener("visibilitychange",() => { if (!document.hidden) checkPendingIncomingCall(); });
}
$("audioCallButton").addEventListener("click",() => startCall("audio"));
$("videoCallButton").addEventListener("click",() => startCall("video"));

async function startInbox() {
  try { await window.JULiveCalls?.ready; } catch (_) {}
  const {data,error} = await inboxClient.auth.getSession();
  if (error || !data.session?.user) { window.location.replace("account.html"); return; }
  me = data.session.user;
  listenForIncomingCalls();
  try {
    await loadConversations();
    const params = new URLSearchParams(location.search);
    const targetId = params.get("user");
    const conversationId = params.get("conversation");
    if (targetId) await startConversation(targetId);
    else if (conversationId) {
      const row = conversations.find(item => item.id === conversationId);
      if (row) await openConversation(row,profilesById.get(getOtherId(row)));
    }
    if (navigator.onLine) {
      inboxClient.channel("ju-live-inbox-updates")
        .on("postgres_changes",{event:"INSERT",schema:"ju_live",table:"direct_messages"},payload => {
          if (currentConversation?.id === payload.new.conversation_id) renderMessage(payload.new);
          loadConversations().catch(error => setStatus(error.message,true));
        }).subscribe();
    }
  } catch (error) {
    const message = error.message || "Inbox could not load.";
    const list = $("conversationList");
    list.replaceChildren();
    const notice = document.createElement("div");
    notice.className = "empty-list";
    notice.textContent = "Your conversations could not be loaded: " + message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "primary";
    retry.textContent = "Retry loading inbox";
    retry.style.cssText = "min-height:40px;margin-top:14px;padding:0 14px";
    retry.addEventListener("click",() => startInbox());
    notice.appendChild(document.createElement("br"));
    notice.appendChild(retry);
    list.appendChild(notice);
    setStatus(message,true);
  }
}
startInbox();