"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  let gifts = [];
  let currentStreamId = null;
  let currentStream = null;
  let selectedGiftId = null;
  let channel = null;
  let seenGiftIds = new Set();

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
      icon.textContent = gift.symbol || "🎁";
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
    icon.textContent = gift.symbol || "🎁";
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
        if (gift && row.sender_id !== window.JULiveAuth?.getCurrentUserId?.()) {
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
