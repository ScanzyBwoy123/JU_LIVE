"use strict";

const JU_SUPABASE_URL = "https://eskwphjtiogguhvtktmh.supabase.co";
const JU_SUPABASE_KEY = "sb_publishable_3Au4wDDzZ8o7DCyax8eF-Q_lxT-kGJs";

let juSupabaseClient = null;
let juCurrentUser = null;

function juAuthMessage(message) {
  const target = document.getElementById("authMessage");
  if (target) target.textContent = message || "";
}

function juGetClient() {
  if (!window.supabase || !window.supabase.createClient) {
    throw new Error("Authentication service could not load. Refresh and try again.");
  }
  if (!juSupabaseClient) {
    juSupabaseClient = window.supabase.createClient(
      JU_SUPABASE_URL,
      JU_SUPABASE_KEY,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      }
    );
  }
  return juSupabaseClient;
}

async function createAccount(name, email, password) {
  name = String(name || "").trim();
  email = String(email || "").trim().toLowerCase();
  password = String(password || "");

  if (!name || !email || !password) {
    return { success: false, message: "Complete all fields." };
  }
  if (password.length < 8) {
    return { success: false, message: "Use a password with at least 8 characters." };
  }

  try {
    const { data, error } = await juGetClient().auth.signUp({
      email,
      password,
      options: {
        data: { full_name: name, app: "ju_live" },
        emailRedirectTo: window.location.origin + window.location.pathname.replace(/[^/]*$/, "index.html")
      }
    });
    if (error) throw error;

    if (data.session) {
      juCurrentUser = data.user;
      return { success: true, message: "Account created. You are signed in.", user: data.user };
    }
    return {
      success: true,
      message: "Account created. Check your email to confirm your address before signing in.",
      user: data.user,
      confirmationRequired: true
    };
  } catch (error) {
    return { success: false, message: error.message || "Could not create your account." };
  }
}

async function login(email, password) {
  email = String(email || "").trim().toLowerCase();
  password = String(password || "");
  if (!email || !password) return { success: false, message: "Enter your email and password." };

  try {
    const { data, error } = await juGetClient().auth.signInWithPassword({ email, password });
    if (error) throw error;
    juCurrentUser = data.user;
    return { success: true, message: "Signed in successfully.", user: data.user };
  } catch (error) {
    return { success: false, message: error.message || "Sign-in failed." };
  }
}

async function logout() {
  try {
    const { error } = await juGetClient().auth.signOut();
    if (error) throw error;
    juCurrentUser = null;
    return true;
  } catch (error) {
    juAuthMessage(error.message);
    return false;
  }
}

async function getCurrentUser() {
  try {
    const { data, error } = await juGetClient().auth.getUser();
    if (error) return null;
    juCurrentUser = data.user || null;
    return juCurrentUser;
  } catch (error) {
    return null;
  }
}

function isLoggedIn() {
  return Boolean(juCurrentUser);
}

async function requireLogin() {
  const user = await getCurrentUser();
  return Boolean(user);
}

function isAgeVerified() {
  return false;
}

function hasPremiumAccess() {
  return false;
}

function setAgeVerified() {
  return false;
}

function setPremiumStatus() {
  return false;
}

async function juRefreshAuthBar() {
  const user = await getCurrentUser();
  const userLabel = document.getElementById("authUser");
  const loginButton = document.getElementById("loginButton");
  const logoutButton = document.getElementById("logoutButton");

  if (userLabel) userLabel.textContent = user ? (user.user_metadata?.full_name || user.email) : "";

  const topAvatar = document.getElementById("topProfileAvatar");
  const topName = document.getElementById("topProfileName");
  if (topAvatar) {
    topAvatar.textContent = user ? (user.user_metadata?.full_name || user.email || "J").charAt(0).toUpperCase() : "S";
    topAvatar.style.backgroundImage = "";
    topAvatar.style.backgroundSize = "cover";
    topAvatar.style.backgroundPosition = "center";
    if (user) {
      const { data: profile } = await juGetClient().schema("ju_live").from("profiles")
        .select("display_name,avatar_url").eq("user_id", user.id).maybeSingle();
      if (profile) {
        if (topName) topName.textContent = profile.display_name || user.email;
        if (profile.avatar_url) {
          topAvatar.style.backgroundImage = "url(\"" + profile.avatar_url.replace(/[\"()\\\\]/g, "") + "\")";
          topAvatar.textContent = "";
        }
      } else if (topName) {
        topName.textContent = user.user_metadata?.full_name || user.email;
      }
    } else if (topName) {
      topName.textContent = "Scanzy";
    }
  }

  if (loginButton) loginButton.style.display = user ? "none" : "inline-flex";
  if (logoutButton) logoutButton.style.display = user ? "inline-flex" : "none";
}

document.addEventListener("DOMContentLoaded", async function () {
  juGetClient();
  await juRefreshAuthBar();

  const logoutButton = document.getElementById("logoutButton");
  if (logoutButton) {
    logoutButton.addEventListener("click", async function () {
      const ok = await logout();
      if (ok) {
        await juRefreshAuthBar();
        window.location.reload();
      }
    });
  }

  const form = document.getElementById("juAuthForm");
  if (form) {
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      const submit = form.querySelector('[type="submit"]');
      if (submit) submit.disabled = true;

      const mode = form.dataset.mode;
      const email = document.getElementById("juEmail")?.value;
      const password = document.getElementById("juPassword")?.value;
      let result;

      if (mode === "register") {
        result = await createAccount(
          document.getElementById("juName")?.value,
          email,
          password
        );
      } else {
        result = await login(email, password);
      }

      juAuthMessage(result.message);
      if (submit) submit.disabled = false;

      if (result.success && !result.confirmationRequired) {
        window.location.href = "index.html";
      }
    });
  }
});

window.JULiveAuth = {
  createAccount,
  login,
  logout,
  getCurrentUser,
  isLoggedIn,
  requireLogin,
  setAgeVerified,
  isAgeVerified,
  setPremiumStatus,
  hasPremiumAccess,
  getClient: juGetClient
};
