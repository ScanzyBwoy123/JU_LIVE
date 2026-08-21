<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">

  <title>JU-LIVE — Login</title>

  <style>
    :root {
      --bg: #08080d;
      --panel: #12121a;
      --text: #ffffff;
      --muted: #a0a0ae;
      --pink: #ff2d78;
      --purple: #7c3aed;
      --border: rgba(255,255,255,.09);
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background:
        radial-gradient(circle at 20% 20%, rgba(255,45,120,.18), transparent 30%),
        radial-gradient(circle at 80% 80%, rgba(124,58,237,.20), transparent 30%),
        var(--bg);
      color: var(--text);
      font-family: Arial, Helvetica, sans-serif;
    }

    .auth-card {
      width: 100%;
      max-width: 430px;
      padding: 32px;
      border-radius: 25px;
      background: rgba(18,18,26,.95);
      border: 1px solid var(--border);
      box-shadow: 0 25px 80px rgba(0,0,0,.45);
    }

    .logo {
      width: 58px;
      height: 58px;
      display: grid;
      place-items: center;
      margin: 0 auto 18px;
      border-radius: 18px;
      font-size: 27px;
      background: linear-gradient(135deg, var(--pink), var(--purple));
      box-shadow: 0 10px 35px rgba(255,45,120,.25);
    }

    h1 {
      text-align: center;
      font-size: 29px;
      margin-bottom: 8px;
    }

    .subtitle {
      text-align: center;
      color: var(--muted);
      line-height: 1.5;
      margin-bottom: 28px;
    }

    label {
      display: block;
      margin: 16px 0 7px;
      font-size: 13px;
      font-weight: bold;
    }

    input {
      width: 100%;
      padding: 14px;
      border-radius: 13px;
      border: 1px solid var(--border);
      outline: none;
      background: #09090e;
      color: white;
      font-size: 15px;
    }

    input:focus {
      border-color: var(--pink);
    }

    .login-btn {
      width: 100%;
      border: 0;
      padding: 15px;
      margin-top: 23px;
      border-radius: 14px;
      color: white;
      cursor: pointer;
      font-size: 15px;
      font-weight: 800;
      background: linear-gradient(135deg, var(--pink), var(--purple));
    }

    .message {
      min-height: 20px;
      margin-top: 14px;
      text-align: center;
      font-size: 13px;
      color: #ff7899;
    }

    .divider {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 25px 0;
      color: #666675;
      font-size: 12px;
    }

    .divider::before,
    .divider::after {
      content: "";
      flex: 1;
      height: 1px;
      background: var(--border);
    }

    .create-link {
      display: block;
      text-align: center;
      color: white;
      text-decoration: none;
      padding: 13px;
      border-radius: 13px;
      border: 1px solid var(--border);
      background: rgba(255,255,255,.04);
    }

    .create-link:hover {
      border-color: var(--pink);
    }

    .back {
      display: block;
      margin-top: 20px;
      text-align: center;
      color: var(--muted);
      text-decoration: none;
      font-size: 13px;
    }

    .back:hover {
      color: white;
    }

    .demo-note {
      margin-top: 22px;
      padding: 12px;
      border-radius: 12px;
      background: rgba(245,185,66,.08);
      border: 1px solid rgba(245,185,66,.15);
      color: #d6c58e;
      font-size: 11px;
      line-height: 1.5;
      text-align: center;
    }
  </style>
</head>

<body>

  <main class="auth-card">

    <div class="logo">🔴</div>

    <h1>Welcome to JU-LIVE</h1>

    <p class="subtitle">
      Sign in to watch live streams, send gifts,
      access premium rooms and manage your account.
    </p>

    <form id="loginForm">

      <label for="email">Email address</label>
      <input
        id="email"
        type="email"
        placeholder="you@example.com"
        autocomplete="email"
        required
      >

      <label for="password">Password</label>
      <input
        id="password"
        type="password"
        placeholder="Enter your password"
        autocomplete="current-password"
        required
      >

      <button class="login-btn" type="submit">
        🔐 Login
      </button>

    </form>

    <div class="message" id="message"></div>

    <div class="divider">OR</div>

    <a class="create-link" href="register.html">
      ✨ Create a JU-LIVE Account
    </a>

    <a class="back" href="index.html">
      ← Back to JU-LIVE
    </a>

    <div class="demo-note">
      Account authentication is being built in stages.
      This page is the login interface for the JU-LIVE authentication system.
    </div>

  </main>

  <script src="js/auth.js"></script>

  <script>
    const loginForm = document.getElementById("loginForm");
    const message = document.getElementById("message");

    loginForm.addEventListener("submit", function(event) {
      event.preventDefault();

      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;

      if (!email || !password) {
        message.textContent = "Please enter your email and password.";
        return;
      }

      /*
       * Temporary frontend login.
       *
       * Real password authentication will be connected
       * to the backend/auth provider in the next stages.
       */

      const user = {
        email: email,
        name: email.split("@")[0],
        loggedIn: true,
        loginAt: new Date().toISOString()
      };

      if (window.JULiveAuth) {
        JULiveAuth.saveCurrentUser(user);
      } else {
        localStorage.setItem("ju_live_auth", JSON.stringify(user));
      }

      message.style.color = "#22c55e";
      message.textContent = "Login successful. Opening JU-LIVE...";

      setTimeout(() => {
        window.location.href = "index.html";
      }, 800);
    });
  </script>

</body>
</html>c
