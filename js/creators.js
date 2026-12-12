"use strict";

const discoverClient = window.supabase.createClient(
  "https://eskwphjtiogguhvtktmh.supabase.co",
  "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs",
  { auth: { persistSession: true, autoRefreshToken: true } }
);
const grid = document.getElementById("creatorGrid");
const statusLine = document.getElementById("status");
const searchBox = document.getElementById("creatorSearch");
let me = null;
let creators = [];
let followingIds = new Set();
let liveHostStatuses = new Map();

function makeButton(label, className, action) {
  const button = document.createElement("button");
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

function renderCreators() {
  const term = searchBox.value.trim().toLowerCase();
  const shown = creators.filter(person =>
    person.username.toLowerCase().includes(term) ||
    person.display_name.toLowerCase().includes(term)
  );
  grid.replaceChildren();
  if (!shown.length) {
    statusLine.textContent = "No creators match that search yet.";
    return;
  }
  statusLine.textContent = shown.length + " creator" + (shown.length === 1 ? "" : "s") + " found";
  shown.forEach(person => {
    const card = document.createElement("article");
    card.className = "creator";
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = (person.display_name || "J").charAt(0).toUpperCase();
    if (person.avatar_url) avatar.style.backgroundImage = "url('" + person.avatar_url.replace(/['()\\\\]/g, "") + "')";
    const name = document.createElement("h2");
    name.textContent = person.display_name;
    const liveStatus = document.createElement("div");
    const streamStatus = liveHostStatuses.get(person.user_id) || "offline";
    liveStatus.className = "creator-status" + (streamStatus === "live" ? " live" : streamStatus === "paused" ? " paused" : "");
    liveStatus.innerHTML = '<span class="status-dot"></span><span></span>';
    liveStatus.lastElementChild.textContent = streamStatus === "live" ? "LIVE NOW" : streamStatus === "paused" ? "PAUSED" : "OFFLINE";
    const handle = document.createElement("div");
    handle.className = "handle";
    handle.textContent = "@" + person.username;
    const bio = document.createElement("p");
    bio.className = "bio";
    bio.textContent = person.bio || "JU-LIVE creator";
    const actions = document.createElement("div");
    actions.className = "actions";
    const view = makeButton("View profile", "view", () => {
      window.location.href = "creator.html?username=" + encodeURIComponent(person.username);
    });
    actions.append(view);
    if (person.user_id !== me.id) {
      const message = makeButton("Message", "message", () => {
        window.location.href = "inbox.html?user=" + encodeURIComponent(person.user_id);
      });
      actions.append(message);
      const isFollowing = followingIds.has(person.user_id);
      const follow = makeButton(isFollowing ? "Following" : "Follow", "follow", async () => {
        follow.disabled = true;
        if (followingIds.has(person.user_id)) {
          const { error } = await discoverClient.schema("ju_live").from("follows")
            .delete().eq("follower_id", me.id).eq("followed_id", person.user_id);
          if (!error) followingIds.delete(person.user_id);
          else statusLine.textContent = "Could not unfollow: " + error.message;
        } else {
          const { error } = await discoverClient.schema("ju_live").from("follows")
            .insert({ follower_id: me.id, followed_id: person.user_id });
          if (!error) followingIds.add(person.user_id);
          else statusLine.textContent = "Could not follow: " + error.message;
        }
        renderCreators();
      });
      actions.append(follow);
    }
    card.append(avatar, liveStatus, name, handle, bio, actions);
    grid.append(card);
  });
}

async function startDiscovery() {
  const { data: auth, error: authError } = await discoverClient.auth.getUser();
  if (authError || !auth.user) {
    window.location.replace("account.html");
    return;
  }
  me = auth.user;
  const schema = discoverClient.schema("ju_live");
  const [people, follows, liveResult] = await Promise.all([
    schema.from("profiles").select("user_id,username,display_name,avatar_url,bio").order("display_name").limit(100),
    schema.from("follows").select("followed_id").eq("follower_id", me.id),
    discoverClient.functions.invoke("ju-live-token", { body: { action: "list" } })
  ]);
  if (people.error || follows.error) {
    statusLine.textContent = "Could not load creators: " + (people.error || follows.error).message;
    return;
  }
  creators = (people.data || []).filter(person => person.user_id !== me.id);
  followingIds = new Set((follows.data || []).map(row => row.followed_id));
  liveHostStatuses = new Map((liveResult.data?.streams || []).map(stream => [stream.host_id, stream.status]));
  renderCreators();
  window.setInterval(async () => {
    const { data } = await discoverClient.functions.invoke("ju-live-token", { body: { action: "list" } });
    liveHostStatuses = new Map((data?.streams || []).map(stream => [stream.host_id, stream.status]));
    renderCreators();
  }, 30000);
}

searchBox.addEventListener("input", renderCreators);
startDiscovery();