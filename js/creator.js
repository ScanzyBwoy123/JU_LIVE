"use strict";

const creatorClient = window.supabase.createClient(
  "https://eskwphjtiogguhvtktmh.supabase.co",
  "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs",
  { auth: { persistSession: true, autoRefreshToken: true } }
);
const status = document.getElementById("status");
const followButton = document.getElementById("followButton");
const messageButton = document.getElementById("messageButton");
let me = null;
let creator = null;
let isFollowing = false;

async function loadCreator() {
  const { data: auth, error: authError } = await creatorClient.auth.getUser();
  if (authError || !auth.user) {
    window.location.replace("account.html");
    return;
  }
  me = auth.user;
  const username = new URLSearchParams(window.location.search).get("username");
  if (!username) {
    status.textContent = "Creator not found.";
    return;
  }
  const schema = creatorClient.schema("ju_live");
  const { data, error } = await schema.from("profiles").select("*").eq("username", username).maybeSingle();
  if (error || !data) {
    status.textContent = error ? error.message : "Creator not found.";
    return;
  }
  creator = data;
  document.title = creator.display_name + " | JU-LIVE";
  document.getElementById("creatorName").textContent = creator.display_name;
  document.getElementById("creatorHandle").textContent = "@" + creator.username;
  document.getElementById("creatorBio").textContent = creator.bio || "JU-LIVE creator";
  const avatar = document.getElementById("creatorAvatar");
  avatar.textContent = (creator.display_name || "J").charAt(0).toUpperCase();
  if (creator.avatar_url) avatar.style.backgroundImage = "url('" + creator.avatar_url.replace(/['()\\\\]/g, "") + "')";
  const [followers, following] = await Promise.all([
    schema.from("follows").select("follower_id", { count: "exact", head: true }).eq("followed_id", creator.user_id),
    schema.from("follows").select("followed_id", { count: "exact", head: true }).eq("follower_id", creator.user_id)
  ]);
  document.getElementById("followers").textContent = followers.count || 0;
  document.getElementById("following").textContent = following.count || 0;
  if (creator.user_id === me.id) {
    followButton.hidden = true;
    messageButton.hidden = true;
    return;
  }
  messageButton.hidden = false;
  messageButton.addEventListener("click", () => {
    window.location.href = "inbox.html?user=" + encodeURIComponent(creator.user_id);
  });
  const { data: relation, error: relationError } = await schema.from("follows").select("follower_id")
    .eq("follower_id", me.id).eq("followed_id", creator.user_id).maybeSingle();
  if (relationError) {
    status.textContent = relationError.message;
    return;
  }
  isFollowing = !!relation;
  followButton.textContent = isFollowing ? "Following" : "Follow";
  followButton.hidden = false;
}

followButton.addEventListener("click", async () => {
  if (!creator || !me) return;
  followButton.disabled = true;
  const schema = creatorClient.schema("ju_live");
  const result = isFollowing
    ? await schema.from("follows").delete().eq("follower_id", me.id).eq("followed_id", creator.user_id)
    : await schema.from("follows").insert({ follower_id: me.id, followed_id: creator.user_id });
  followButton.disabled = false;
  if (result.error) {
    status.textContent = result.error.message;
    return;
  }
  isFollowing = !isFollowing;
  followButton.textContent = isFollowing ? "Following" : "Follow";
  const count = document.getElementById("followers");
  count.textContent = Math.max(0, Number(count.textContent) + (isFollowing ? 1 : -1));
});

loadCreator();