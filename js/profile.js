"use strict";

const profileClient = window.supabase.createClient(
  "https://eskwphjtiogguhvtktmh.supabase.co",
  "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs",
  { auth: { persistSession: true, autoRefreshToken: true } }
);

const profileForm = document.getElementById("profileForm");
const profileMessage = document.getElementById("profileMessage");
const saveProfileButton = document.getElementById("saveProfile");
const avatarFile = document.getElementById("avatarFile");
const uploadAvatarButton = document.getElementById("uploadAvatar");
let signedInUser = null;
let currentAvatarUrl = null;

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
  document.getElementById("bio").value = profile.bio || "";
  document.getElementById("countryCode").value = profile.country_code || "";
  currentAvatarUrl = profile.avatar_url || null;
  document.getElementById("profileName").textContent = profile.display_name || "JU-LIVE Creator";
  document.getElementById("profileHandle").textContent = "@" + (profile.username || "");
  document.getElementById("profileBio").textContent = profile.bio || "Add a short bio to introduce yourself.";
  showAvatar(currentAvatarUrl, profile.display_name);
}

function showAvatar(url, displayName) {
  const avatar = document.getElementById("profileAvatar");
  avatar.textContent = (displayName || "J").charAt(0).toUpperCase();
  if (url) {
    avatar.style.backgroundImage = "url('" + url.replace(/['()\\\\]/g, "") + "')";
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

uploadAvatarButton.addEventListener("click", () => avatarFile.click());

avatarFile.addEventListener("change", async () => {
  const file = avatarFile.files && avatarFile.files[0];
  if (!file || !signedInUser) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    profileNotice("Choose a JPG, PNG or WebP image.", true);
    return;
  }
  if (file.size > 3 * 1024 * 1024) {
    profileNotice("Photo must be 3 MB or smaller.", true);
    return;
  }

  uploadAvatarButton.disabled = true;
  profileNotice("Uploading your photo…");
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = signedInUser.id + "/" + Date.now() + "." + extension;
  const { error: uploadError } = await profileClient.storage
    .from("ju-live-avatars")
    .upload(path, file, { cacheControl: "3600", upsert: true, contentType: file.type });

  if (uploadError) {
    uploadAvatarButton.disabled = false;
    profileNotice("Photo upload failed: " + uploadError.message, true);
    return;
  }

  const { data: publicData } = profileClient.storage.from("ju-live-avatars").getPublicUrl(path);
  const photoUrl = publicData.publicUrl;
  const { error: updateError } = await profileClient.schema("ju_live").from("profiles")
    .update({ avatar_url: photoUrl, updated_at: new Date().toISOString() })
    .eq("user_id", signedInUser.id);

  uploadAvatarButton.disabled = false;
  if (updateError) {
    profileNotice("Photo uploaded, but profile could not be updated: " + updateError.message, true);
    return;
  }

  currentAvatarUrl = photoUrl;
  showAvatar(photoUrl, document.getElementById("displayName").value);
  avatarFile.value = "";
  profileNotice("Your profile photo has been updated.");
});

profileForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!signedInUser) return;
  const username = safeText(document.getElementById("username").value);
  const displayName = safeText(document.getElementById("displayName").value);
  const bio = safeText(document.getElementById("bio").value);
  const countryCode = safeText(document.getElementById("countryCode").value);

  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    profileNotice("Username must be 3–24 characters using letters, numbers or underscores.", true);
    return;
  }
  if (!displayName || displayName.length > 60 || bio.length > 300) {
    profileNotice("Check your display name and bio length.", true);
    return;
  }

  saveProfileButton.disabled = true;
  profileNotice("Saving profile…");
  const { data, error } = await profileClient.schema("ju_live").from("profiles")
    .update({
      username,
      display_name: displayName,
      avatar_url: currentAvatarUrl,
      bio,
      country_code: countryCode || null,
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