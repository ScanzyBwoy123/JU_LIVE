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
  const {data,error} = await schema.from("direct_conversations").select("*")
    .or("user_one_id.eq." + me.id + ",user_two_id.eq." + me.id)
    .order("last_message_at", {ascending:false}).limit(100);
  if (error) throw error;
  conversations = data || [];
  const ids = conversations.map(getOtherId);
  await loadProfiles(ids);
  if (!conversations.length) {
    $("conversationList").innerHTML = '<div class="empty-list">No private messages yet. Search for a person above to start a conversation.</div>';
    return;
  }
  const conversationIds = conversations.map(row => row.id);
  const [readResult,messageResult] = await Promise.all([
    schema.from("direct_message_reads").select("conversation_id,last_read_at")
      .eq("user_id",me.id).in("conversation_id",conversationIds),
    schema.from("direct_messages").select("conversation_id,sender_id,body,created_at")
      .in("conversation_id",conversationIds).order("created_at",{ascending:false}).limit(500)
  ]);
  if (readResult.error) throw readResult.error;
  if (messageResult.error) throw messageResult.error;
  lastReadByConversation = new Map((readResult.data || []).map(row => [row.conversation_id,row.last_read_at]));
  const latest = new Map();
  const unread = new Map();
  (messageResult.data || []).forEach(message => {
    if (!latest.has(message.conversation_id)) latest.set(message.conversation_id,message);
    const readAt = lastReadByConversation.get(message.conversation_id);
    if (message.sender_id !== me.id && (!readAt || new Date(message.created_at) > new Date(readAt))) {
      unread.set(message.conversation_id,(unread.get(message.conversation_id) || 0) + 1);
    }
  });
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
    preview.textContent = latestMessage ? (latestMessage.sender_id === me.id ? "You: " : "") + latestMessage.body : "Start a conversation";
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
function renderMessage(message) {
  const container = $("messages");
  if (container.querySelector('[data-message-id="'+message.id+'"]')) return;
  container.querySelector(".chat-empty")?.remove();
  const row = document.createElement("div");
  row.className = "message-row" + (message.sender_id === me.id ? " mine" : "");
  row.dataset.messageId = message.id;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = message.body;
  const time = document.createElement("div");
  time.className = "message-time";
  time.textContent = timeLabel(message.created_at);
  row.append(bubble,time);
  container.appendChild(row);
  container.scrollTop = container.scrollHeight;
}
async function markConversationRead() {
  if (!currentConversation) return;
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
    if (messageChannel) inboxClient.removeChannel(messageChannel);
    messageChannel = null;
    currentConversation = row;
    currentPerson = person || {display_name:"JU-LIVE user",username:"user"};
    const chatAvatar = avatarNode(currentPerson,"avatar");
    chatAvatar.id = "chatAvatar";
    $("chatAvatar").replaceWith(chatAvatar);
    $("chatName").textContent = currentPerson.display_name || currentPerson.username;
    $("chatHandle").textContent = "@" + (currentPerson.username || "");
    $("messageInput").disabled = false;
    $("sendMessage").disabled = false;
    $("messages").innerHTML = '<div class="chat-empty">Loading messages…</div>';
    shell.classList.add("chat-open");
    const {data,error} = await inboxClient.schema("ju_live").from("direct_messages")
      .select("id,conversation_id,sender_id,body,created_at")
      .eq("conversation_id",row.id).order("created_at",{ascending:true}).limit(100);
    if (error) throw error;
    $("messages").replaceChildren();
    (data || []).forEach(renderMessage);
    if (!$("messages").children.length) $("messages").innerHTML = '<div class="chat-empty">This is the beginning of your conversation. Send a message.</div>';
    await markConversationRead();
    messageChannel = inboxClient.channel("ju-live-direct-"+row.id)
      .on("postgres_changes",{event:"INSERT",schema:"ju_live",table:"direct_messages",filter:"conversation_id=eq."+row.id},async payload => {
        if (currentConversation?.id !== row.id) return;
        renderMessage(payload.new);
        if (payload.new.sender_id !== me.id) await markConversationRead();
        loadConversations().catch(error => setStatus(error.message,true));
      }).subscribe();
    await loadConversations();
    $("messageInput").focus();
  } catch (error) { setStatus(error.message || "Could not load messages.",true); }
}
$("messageForm").addEventListener("submit",async event => {
  event.preventDefault();
  const body = $("messageInput").value.trim();
  if (!body || !currentConversation || body.length > 2000) return;
  $("sendMessage").disabled = true;
  const {error} = await inboxClient.schema("ju_live").from("direct_messages")
    .insert({conversation_id:currentConversation.id,sender_id:me.id,body});
  $("sendMessage").disabled = false;
  if (error) { setStatus(error.message || "Message could not be sent.",true); return; }
  $("messageInput").value = "";
  $("messageInput").focus();
  setStatus("");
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
async function startInbox() {
  const {data,error} = await inboxClient.auth.getUser();
  if (error || !data.user) { window.location.replace("account.html"); return; }
  me = data.user;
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
    inboxClient.channel("ju-live-inbox-updates")
      .on("postgres_changes",{event:"INSERT",schema:"ju_live",table:"direct_messages"},payload => {
        if (currentConversation?.id === payload.new.conversation_id) renderMessage(payload.new);
        loadConversations().catch(error => setStatus(error.message,true));
      }).subscribe();
  } catch (error) { setStatus(error.message || "Inbox could not load.",true); }
}
startInbox();