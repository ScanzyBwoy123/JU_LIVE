// JU_LIVE authentication foundation

(function () {
  "use strict";

  const AUTH_KEY = "ju_live_auth";

  function getCurrentUser() {
    try {
      const saved = localStorage.getItem(AUTH_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (error) {
      console.error("Unable to read JU_LIVE auth state:", error);
      return null;
    }
  }

  function saveCurrentUser(user) {
    localStorage.setItem(AUTH_KEY, JSON.stringify(user));

    window.dispatchEvent(
      new CustomEvent("ju-live-auth-changed", {
        detail: user
      })
    );
  }

  function logout() {
    localStorage.removeItem(AUTH_KEY);

    window.dispatchEvent(
      new CustomEvent("ju-live-auth-changed", {
        detail: null
      })
    );
  }

  function isLoggedIn() {
    return !!getCurrentUser();
  }

  window.JULiveAuth = {
    getCurrentUser,
    saveCurrentUser,
    logout,
    isLoggedIn
  };
})();
