"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  let gifts = [];
  let currentStreamId = null;
  let currentStream = null;
  let selectedGiftId = null;
  let channel = null;
  let seenGiftIds = new Set();
  let currentUserId = null;

  const artwork = {
    petal: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M31 57c2-15 0-25-7-34" fill="none" stroke="#4ade80" stroke-width="4" stroke-linecap="round"/><path d="M28 43c-13-2-17-9-15-17 10 0 17 5 15 17Z" fill="#22c55e"/><path d="M35 31c-2-14 4-23 15-26 4 12-1 22-15 26Z" fill="#fb7185"/><path d="M35 31c-10-8-10-17-4-24 9 6 11 14 4 24Z" fill="#fda4af"/></svg>',
    pulse: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 54S8 40 8 23C8 10 24 7 32 20 40 7 56 10 56 23c0 17-24 31-24 31Z" fill="#fb7185"/><path d="M13 32h11l5-10 7 20 5-10h10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    spark: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="m32 3 7 20 20 9-20 8-7 21-8-21-20-8 20-9Z" fill="#facc15"/><path d="m49 4 3 8 8 3-8 3-3 8-3-8-8-3 8-3Z" fill="#93c5fd"/></svg>',
    flame: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M35 4c4 15-9 17-5 29 4-5 9-7 12-15 11 11 16 21 10 33-5 10-17 13-28 8C8 51 8 37 18 24c1 10 6 12 9 13C25 23 35 18 35 4Z" fill="#f97316"/><path d="M33 36c7 7 6 13 1 18-7 1-12-5-9-11 2-3 5-4 8-7Z" fill="#fde68a"/></svg>',
    crystal: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="m18 7 28 0 13 17-27 34L5 24Z" fill="#38bdf8"/><path d="M18 7 32 58 5 24ZM46 7 32 58 59 24Z" fill="#818cf8"/><path d="m18 7 28 0-14 17Z" fill="#e0f2fe"/><path d="M5 24h54" stroke="#fff" stroke-width="2" opacity=".7"/></svg>',
    crown: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="m7 17 14 12 11-21 11 21 14-12-5 34H12Z" fill="#fbbf24" stroke="#f59e0b" stroke-width="3" stroke-linejoin="round"/><path d="M13 44h38" stroke="#fff" stroke-width="3" opacity=".8"/><circle cx="7" cy="15" r="5" fill="#fb7185"/><circle cx="32" cy="7" r="5" fill="#60a5fa"/><circle cx="57" cy="15" r="5" fill="#c084fc"/></svg>',
    phoenix: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M31 54C12 50 5 36 7 19c8 8 14 8 21 7C18 17 19 9 25 4c3 11 10 14 13 19 7-6 12-9 18-8-2 15-8 30-25 39Z" fill="#f97316"/><path d="M31 54c-4-12-2-23 5-31 6 9 7 18-5 31Z" fill="#fde047"/><path d="M12 30c8 3 13 9 17 17M52 29c-8 3-12 9-16 17" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/></svg>',
    orbit: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M45 8C27 5 12 18 12 35c0 12 9 21 21 21 9 0 16-5 20-13-5 4-13 4-19 0-9-6-11-19-5-28 4-4 9-7 16-7Z" fill="#a78bfa"/><ellipse cx="33" cy="33" rx="29" ry="11" fill="none" stroke="#facc15" stroke-width="3" transform="rotate(-25 33 33)"/><circle cx="53" cy="16" r="4" fill="#fff"/></svg>',
    lion: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 40 9 51 8 53 20 61 29 55 39 55 51 42 53 32 61 22 53 9 51 9 39 3 29 11 20 13 8 24 9Z" fill="#f59e0b"/><circle cx="32" cy="32" r="18" fill="#fcd34d"/><path d="M21 27h5m12 0h5M27 39q5 5 10 0" stroke="#713f12" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M32 30 28 35h8Z" fill="#92400e"/></svg>',
    universe: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="25" fill="#312e81"/><path d="M9 35c11-23 35-24 46-7-9 21-32 29-46 7Z" fill="none" stroke="#c4b5fd" stroke-width="4"/><path d="M17 44c5-20 22-30 36-21" fill="none" stroke="#f0abfc" stroke-width="3"/><circle cx="25" cy="23" r="3" fill="#fff"/><circle cx="43" cy="42" r="2.5" fill="#facc15"/><circle cx="49" cy="15" r="2" fill="#fff"/></svg>'
  };

  function supabase() {
    return window.JULiveAuth && window.JULiveAuth.getClient();
  }

  function status(message) {
    const el = $("giftStatus");
    if (el) el.textContent = message || "";
  }

  async function invoke(action, payload = {}) {
    const client = supabase();
    if (!client) throw new Error("Sign in to use JU-LIVE gifts.");
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) throw new Error("Sign in to send gifts.");
    const { data, error } = await client.functions.invoke("ju-live-token", {
      body: { action, ...payload }
    });
    if (error || data?.error) {
      let details = data || {};
      if (error?.context?.json) {
        try { details = await error.context.json(); } catch (_) {}
      }
      throw new Error(details?.error || data?.error || error?.message || "Gift request failed.");
    }
    return data;
  }

  function updateBalance(balance, earned) {
    const value = Number(balance || 0).toLocaleString();
    ["walletCoins", "sideCoins", "giftCoins", "profileCoinCount"].forEach(id => {
      const el = $(id);
      if (el) el.textContent = value;
    });
    const earnedEl = $("earnedCoins");
    if (earnedEl && earned !== undefined) earnedEl.textContent = Number(earned || 0).toLocaleString();
  }

  async function loadWallet() {
    try {
      const { data: authData } = await supabase().auth.getUser();
      currentUserId = authData?.user?.id || null;
      const data = await invoke("wallet");
      updateBalance(data.wallet?.balance, data.wallet?.earned_balance);
    } catch (_) {
      updateBalance(0, 0);
    }
  }

  function renderGifts() {
    const grid = $("giftGrid");
    if (!grid) return;
    grid.replaceChildren();
    if (!gifts.length) {
      const empty = document.createElement("div");
      empty.className = "gift-loading";
      empty.textContent = "No gifts are available right now.";
      grid.appendChild(empty);
      return;
    }
    gifts.forEach(gift => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "gift" + (gift.id === selectedGiftId ? " selected" : "");
      button.dataset.giftId = gift.id;
      const icon = document.createElement("span");
      icon.className = "gift-emoji";
      icon.className = "gift-art";
      icon.innerHTML = artwork[gift.animation_key] || '<svg viewBox="0 0 64 64"><path d="M8 20h48v36H8z" fill="#8b5cf6"/><path d="M32 20v36M8 32h48" stroke="#fff" stroke-width="4"/></svg>';
      icon.setAttribute("aria-label", gift.name);
      const name = document.createElement("span");
      name.className = "gift-name";
      name.textContent = gift.name;
      const price = document.createElement("span");
      price.className = "gift-price";
      price.textContent = Number(gift.coin_cost).toLocaleString() + " 🪙";
      button.append(icon, name, price);
      button.addEventListener("click", () => sendGift(gift));
      grid.appendChild(button);
    });
  }

  function animateGift(gift, quantity = 1) {
    const stage = document.querySelector("#live .video-stage");
    if (!stage) return;
    let layer = stage.querySelector(".gift-send-overlay");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "gift-send-overlay";
      stage.appendChild(layer);
    }
    const burst = document.createElement("div");
    burst.className = "gift-send-burst";
    const icon = document.createElement("div");
    icon.className = "gift-art";
    icon.innerHTML = artwork[gift.animation_key] || '<svg viewBox="0 0 64 64"><path d="M8 20h48v36H8z" fill="#8b5cf6"/><path d="M32 20v36M8 32h48" stroke="#fff" stroke-width="4"/></svg>';
    const label = document.createElement("span");
    label.textContent = (quantity > 1 ? quantity + " × " : "") + gift.name;
    burst.append(icon, label);
    layer.appendChild(burst);
    window.setTimeout(() => burst.remove(), 2200);
  }

  async function sendGift(gift) {
    if (!currentStreamId) {
      status("Open a live broadcast before sending a gift.");
      return;
    }
    const quantityText = window.prompt("How many " + gift.name + " gifts? (1–20)", "1");
    if (quantityText === null) return;
    const quantity = Number(quantityText);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      status("Choose a quantity from 1 to 20.");
      return;
    }
    const button = $("giftGrid")?.querySelector('[data-gift-id="' + gift.id + '"]');
    if (button) button.disabled = true;
    status("Sending " + gift.name + "…");
    try {
      const data = await invoke("send-gift", {
        streamId: currentStreamId,
        giftId: gift.id,
        quantity,
        requestId: crypto.randomUUID()
      });
      const result = data.result || {};
      updateBalance(result.balance);
      status("Sent " + quantity + " × " + gift.name + " successfully.");
      animateGift(gift, quantity);
      await loadWallet();
      if (result.premium_unlocked) {
        status("Premium unlocked. Joining the live…");
        if (window.JULiveReconnect) await window.JULiveReconnect();
      }
    } catch (error) {
      status(error.message || "Could not send this gift.");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function subscribeGiftFeed(streamId) {
    if (channel) {
      await supabase()?.removeChannel(channel);
      channel = null;
    }
    const client = supabase();
    if (!client || !streamId) return;
    channel = client.channel("julive-gifts-" + streamId)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "ju_live",
        table: "gift_events",
        filter: "stream_id=eq." + streamId
      }, payload => {
        const row = payload.new || {};
        if (!row.id || seenGiftIds.has(row.id)) return;
        seenGiftIds.add(row.id);
        const gift = gifts.find(item => item.id === row.gift_id);
        if (gift && row.sender_id !== currentUserId) {
          animateGift(gift, Number(row.quantity || 1));
        }
      })
      .subscribe();
  }

  async function loadCatalog() {
    try {
      const data = await invoke("gift-catalog");
      gifts = data.gifts || [];
      renderGifts();
    } catch (error) {
      const grid = $("giftGrid");
      if (grid) grid.textContent = error.message || "Sign in to load gifts.";
    }
  }

  function setStream(stream) {
    currentStream = stream || null;
    currentStreamId = stream?.id || null;
    seenGiftIds.clear();
    if (currentStreamId) subscribeGiftFeed(currentStreamId);
  }

  function showPremiumUnlock(stream, requiredGift) {
    setStream(stream);
    const creator = $("streamCreator");
    const title = $("streamTitle");
    if (creator) creator.textContent = stream?.host?.display_name || stream?.host?.username || "Creator";
    if (title) title.textContent = stream?.title || "Premium Live";
    const panel = $("giftPanel");
    if (panel) panel.classList.add("open");
    const label = requiredGift?.name
      ? "This is Premium. Send " + requiredGift.name + " to unlock access, or ask the streamer for an invitation."
      : "This is Premium. Send the stream's required gift or ask the streamer for an invitation.";
    status(label);
    if (window.switchPage) window.switchPage("live");
    panel?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  window.JULiveGifts = {
    setStream,
    showPremiumUnlock,
    loadWallet,
    loadCatalog,
    getGifts: () => gifts
  };

  document.addEventListener("DOMContentLoaded", () => {
    loadCatalog();
    loadWallet();
    window.setInterval(() => {
      if (!gifts.length) loadCatalog();
      loadWallet();
    }, 30000);
  });
})();
