"use strict";

/*
 * JU LIVE Authentication
 * Step 1: Local account system
 *
 * NOTE:
 * This is the first frontend authentication layer.
 * Later we can connect it to a real backend/database provider.
 */

const JU_AUTH_KEY = "ju_live_users";
const JU_SESSION_KEY = "ju_live_session";

function getUsers() {
  try {
    return JSON.parse(localStorage.getItem(JU_AUTH_KEY)) || [];
  } catch (error) {
    return [];
  }
}

function saveUsers(users) {
  localStorage.setItem(JU_AUTH_KEY, JSON.stringify(users));
}

function createAccount(name, email, password) {
  name = String(name || "").trim();
  email = String(email || "").trim().toLowerCase();
  password = String(password || "");

  if (!name || !email || !password) {
    return {
      success: false,
      message: "Please complete all fields."
    };
  }

  if (password.length < 6) {
    return {
      success: false,
      message: "Password must contain at least 6 characters."
    };
  }

  const users = getUsers();

  if (users.some(user => user.email === email)) {
    return {
      success: false,
      message: "An account with this email already exists."
    };
  }

  const user = {
    id: "user_" + Date.now(),
    name,
    email,
    password,
    createdAt: new Date().toISOString(),
    ageVerified: false,
    premium: false
  };

  users.push(user);
  saveUsers(users);

  return {
    success: true,
    message: "Account created successfully.",
    user
  };
}

function login(email, password) {
  email = String(email || "").trim().toLowerCase();
  password = String(password || "");

  const users = getUsers();

  const user = users.find(
    account =>
      account.email === email &&
      account.password === password
  );

  if (!user) {
    return {
      success: false,
      message: "Incorrect email or password."
    };
  }

  localStorage.setItem(
    JU_SESSION_KEY,
    JSON.stringify({
      id: user.id,
      name: user.name,
      email: user.email,
      ageVerified: user.ageVerified,
      premium: user.premium
    })
  );

  return {
    success: true,
    message: "Login successful.",
    user
  };
}

function logout() {
  localStorage.removeItem(JU_SESSION_KEY);
}

function getCurrentUser() {
  try {
    return JSON.parse(
      localStorage.getItem(JU_SESSION_KEY)
    );
  } catch (error) {
    return null;
  }
}

function isLoggedIn() {
  return !!getCurrentUser();
}

function requireLogin() {
  if (!isLoggedIn()) {
    return false;
  }

  return true;
}

function setAgeVerified(value) {
  const user = getCurrentUser();

  if (!user) {
    return false;
  }

  const users = getUsers();

  const index = users.findIndex(
    account => account.id === user.id
  );

  if (index === -1) {
    return false;
  }

  users[index].ageVerified = Boolean(value);
  saveUsers(users);

  user.ageVerified = Boolean(value);

  localStorage.setItem(
    JU_SESSION_KEY,
    JSON.stringify(user)
  );

  return true;
}

function isAgeVerified() {
  const user = getCurrentUser();

  return !!(user && user.ageVerified);
}

function setPremiumStatus(value) {
  const user = getCurrentUser();

  if (!user) {
    return false;
  }

  const users = getUsers();

  const index = users.findIndex(
    account => account.id === user.id
  );

  if (index === -1) {
    return false;
  }

  users[index].premium = Boolean(value);
  saveUsers(users);

  user.premium = Boolean(value);

  localStorage.setItem(
    JU_SESSION_KEY,
    JSON.stringify(user)
  );

  return true;
}

function hasPremiumAccess() {
  const user = getCurrentUser();

  return !!(user && user.premium);
}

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
  hasPremiumAccess
};
