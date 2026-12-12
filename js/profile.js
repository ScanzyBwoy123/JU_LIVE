"use strict";

const profileClient = window.supabase.createClient(
  "https://eskwphjtiogguhvtktmh.supabase.co",
  "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs",
  { auth: { persistSession: true, autoRefreshToken: true } }
);

const profileForm = document.getElementById("profileForm");
const profileMessage = document.getElementById("profileMessage");
const saveProfileButton = document.getElementById("saveProfile");
let signedInUser = null;

function profileNotice(message, error = false) {
  profileMessage.textContent = message;
  profileMessage.style.color = error ? "#ff8aa8" : "#9fe3bd";
}

function safeText(value) {
  return String(value || "").trim();
}

function defaultUsername(user) {
  const base = safeText(user.email?.split("@")[0]).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 15) || "creator";
  return base + "_" + user.id.replace(/-/g, "").slice(0, 6);
}

async function loadProfile() {
  const { data: authData, error: authError } = await profileClient.auth.getUser();
  if (authError || !authData.user) {
    window.location.replace("account.html");
    return;
  }

  signedInUser = authData.user;
  const { data: existing, error } = await profileClient.schema("ju_live")
    .from("profiles").select("*").eq("user_id", signedInUser.id).maybeSingle();

  if (error) {
    profileNotice("Could not load your profile: " + error.message, true);
    return;
  }

  if (!existing) {
    const displayName = safeText(signedInUser.user_metadata?.full_name) || "JU-LIVE Creator";
    const { data: created, error: createError } = await profileClient.schema("ju_live")
      .from("profiles")
      .insert({
        user_id: signedInUser.id,
        username: defaultUsername(signedInUser),
        display_name: displayName
      }).select("*").single();

    if (createError) {
      profileNotice("Profile setup failed: " + createError.message, true);
      return;
    }
    fillProfile(created);
  } else {
    fillProfile(existing);
  }

  await loadFollowCounts();
}

function fillProfile(profile) {
  document.getElementById("username").value = profile.username || "";
  document.getElementById("displayName").value = profile.display_name || "";
  document.getElementById("avatarUrl").value = profile.avatar_url || "";
  document.getElementById("bio").value = profile.bio || "";
  document.getElementById("profileName").textContent = profile.display_name || "JU-LIVE Creator";
  document.getElementById("profileHandle").textContent = "@" + (profile.username || "");
  document.getElementById("profileBio").textContent = profile.bio || "Add a short bio to introduce yourself.";
  const avatar = document.getElementById("profileAvatar");
  avatar.textContent = (profile.display_name || "J").charAt(0).toUpperCase();
  if (profile.avatar_url) {
    avatar.style.backgroundImage = "url('" + profile.avatar_url.replace(/['()\\\\]/g, "") + "')";
    avatar.classList.add("has-image");
  } else {
    avatar.style.backgroundImage = "";
    avatar.classList.remove("has-image");
  }
}

async function loadFollowCounts() {
  const schema = profileClient.schema("ju_live");
  const [followers, following] = await Promise.all([
    schema.from("follows").select("follower_id", { count: "exact", head: true }).eq("followed_id", signedInUser.id),
    schema.from("follows").select("followed_id", { count: "exact", head: true }).eq("follower_id", signedInUser.id)
  ]);
  if (followers.error || following.error) {
    profileNotice("Profile loaded, but follower counts could not be retrieved.", true);
    return;
  }
  document.getElementById("followerCount").textContent = followers.count || 0;
  document.getElementById("followingCount").textContent = following.count || 0;
}

profileForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!signedInUser) return;
  const username = safeText(document.getElementById("username").value);
  const displayName = safeText(document.getElementById("displayName").value);
  const avatarUrl = safeText(document.getElementById("avatarUrl").value);
  const bio = safeText(document.getElementById("bio").value);

  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    profileNotice("Username must be 3–24 characters using letters, numbers or underscores.", true);
    return;
  }
  if (!displayName || displayName.length > 60 || bio.length > 300) {
    profileNotice("Check your display name and bio length.", true);
    return;
  }
  if (avatarUrl && !/^https:\/\//i.test(avatarUrl)) {
    profileNotice("Profile photo URL must start with https://", true);
    return;
  }

  saveProfileButton.disabled = true;
  profileNotice("Saving profile…");
  const { data, error } = await profileClient.schema("ju_live").from("profiles")
    .update({
      username,
      display_name: displayName,
      avatar_url: avatarUrl || null,
      bio,
      updated_at: new Date().toISOString()
    }).eq("user_id", signedInUser.id).select("*").single();
  saveProfileButton.disabled = false;

  if (error) {
    profileNotice(error.code === "23505" ? "That username is already taken. Choose another." : error.message, true);
    return;
  }
  fillProfile(data);
  profileNotice("Your profile has been updated.");
});

document.getElementById("logoutProfile").addEventListener("click", async () => {
  const { error } = await profileClient.auth.signOut();
  if (!error) window.location.replace("account.html");
  else profileNotice(error.message, true);
});

loadProfile();
