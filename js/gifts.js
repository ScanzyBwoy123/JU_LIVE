"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  const fallbackGifts = [
    { id: "dced8ef7-6f23-4e5d-ab43-8f769091b9ad", name: "Rose", coin_cost: 10, symbol: "🌹", animation_key: "petal" },
    { id: "79bb1406-eb40-4648-92ab-4d561a78f165", name: "Heartbeat", coin_cost: 25, symbol: "💗", animation_key: "pulse" },
    { id: "e7e02222-1e11-452a-9ff1-5267839eddff", name: "Starlight", coin_cost: 50, symbol: "✨", animation_key: "spark" },
    { id: "147d9814-5223-4695-b079-ddf8a37e857b", name: "Flame", coin_cost: 100, symbol: "🔥", animation_key: "flame" },
    { id: "c85bcefe-c73c-419f-97a5-1b372aefe3a6", name: "Crystal", coin_cost: 250, symbol: "💎", animation_key: "crystal" },
    { id: "8e1c3eee-f4c4-40a5-a657-eaba087aaa9e", name: "Crown", coin_cost: 500, symbol: "👑", animation_key: "crown" },
    { id: "a12cd0cb-06fc-4a78-baa7-b60c69c2d7a0", name: "Phoenix", coin_cost: 1000, symbol: "🪽", animation_key: "phoenix" },
    { id: "5a13f071-4e0e-4494-b493-a5aa0add25af", name: "Celestial", coin_cost: 2500, symbol: "🌙", animation_key: "orbit" },
    { id: "244c6d42-3f3e-455d-a30e-36a3491f306d", name: "Royal Lion", coin_cost: 5000, symbol: "🦁", animation_key: "lion" },
    { id: "826a0810-d4fa-4ef4-8a6f-1c29c1c525e9", name: "Universe", coin_cost: 10000, symbol: "🌌", animation_key: "universe" }
  ];
  let gifts = fallbackGifts.slice();
  let currentStreamId = null;
  let currentStream = null;
  let selectedGiftId = null;
  let channel = null;
  let seenGiftIds = new Set();
  let currentUserId = null;
  let requiredGiftId = null;
  let selectedQuantity = 1;
  let premiumPickerResolve = null;
  let premiumSessionId = null;
  let premiumSessionTimer = null;
  let premiumRenewTimer = null;
  let premiumPeriodEndsAt = null;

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
      button.className = "gift" + (gift.id === selectedGiftId ? " selected" : "") + (gift.id === requiredGiftId ? " required" : "");
      button.dataset.giftId = gift.id;
      button.dataset.animation = gift.animation_key || "gift";
      button.dataset.tier = Number(gift.coin_cost) >= 2500 ? "elite" : Number(gift.coin_cost) >= 250 ? "premium" : "classic";
      const icon = document.createElement("span");
      icon.className = "gift-art";
      icon.innerHTML = artwork[gift.animation_key] || '<span class="gift-fallback">'+(gift.symbol || "🎁")+'</span>';
      icon.setAttribute("aria-label", gift.name);
      const name = document.createElement("span");
      name.className = "gift-name";
      name.textContent = gift.name;
      const price = document.createElement("span");
      price.className = "gift-price";
      price.textContent = Number(gift.coin_cost).toLocaleString() + " coins";
      button.append(icon, name, price);
      if (gift.id === requiredGiftId) {
        const tag = document.createElement("span");
        tag.className = "gift-required-tag";
        tag.textContent = "UNLOCK GIFT";
        button.appendChild(tag);
      }
      button.addEventListener("click", () => {
        selectedGiftId = gift.id;
        renderGifts();
        updateGiftSelection();
      });
      grid.appendChild(button);
    });
  }

  function addGiftTrayStyles() {
    if ($("juGiftTrayStyles")) return;
    const style = document.createElement("style");
    style.id = "juGiftTrayStyles";
    style.textContent = `
      .gift-grid{display:flex;flex-flow:row nowrap;gap:10px;overflow-x:auto;overflow-y:hidden;padding:4px 2px 12px;scroll-snap-type:x mandatory;scrollbar-width:thin;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain;touch-action:pan-x pan-y}.gift-grid>.gift{flex:0 0 112px;width:112px;min-width:112px;scroll-snap-align:start}.gift-grid::-webkit-scrollbar{height:5px}.gift-grid::-webkit-scrollbar-thumb{background:rgba(196,181,253,.55);border-radius:99px}
      .gift{position:relative;isolation:isolate;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:132px;padding:12px 8px;border:1px solid rgba(255,255,255,.13);border-radius:18px;background:radial-gradient(circle at 50% 15%,rgba(255,255,255,.12),transparent 48%),linear-gradient(155deg,#24213c,#11111d 72%);color:#fff;cursor:pointer;transition:transform .2s,border-color .2s,box-shadow .2s}
      .gift:before{content:"";position:absolute;inset:0;z-index:-1;opacity:.22;background:linear-gradient(135deg,transparent 35%,rgba(255,255,255,.18),transparent 65%);transform:translateX(-120%);transition:transform .55s}
      .gift:hover:before,.gift.selected:before{transform:translateX(120%)}.gift:hover{transform:translateY(-3px)}
      .gift[data-tier="premium"]{background:radial-gradient(circle at 50% 12%,rgba(56,189,248,.22),transparent 50%),linear-gradient(155deg,#202d48,#11111d 72%)}
      .gift[data-tier="elite"]{background:radial-gradient(circle at 50% 12%,rgba(250,204,21,.25),transparent 50%),linear-gradient(155deg,#49301c,#17111b 72%);border-color:rgba(250,204,21,.28)}
      .gift.selected{border-color:#a78bfa;box-shadow:0 0 0 2px rgba(167,139,250,.22)}
      .gift.required{border-color:#fbbf24}
      .gift-art{position:relative;display:grid;place-items:center;width:64px;height:64px;border-radius:20px;background:radial-gradient(circle at 35% 22%,rgba(255,255,255,.2),transparent 55%),linear-gradient(145deg,rgba(255,255,255,.09),rgba(255,255,255,.015));font-size:43px;filter:drop-shadow(0 8px 12px rgba(0,0,0,.3));transition:transform .22s}
      .gift:hover .gift-art,.gift.selected .gift-art{transform:translateY(-3px) scale(1.08)}
      .gift-art svg{width:58px;height:58px;filter:drop-shadow(0 5px 9px rgba(0,0,0,.35));overflow:visible}
      .gift[data-tier="elite"] .gift-art{background:radial-gradient(circle,rgba(250,204,21,.2),rgba(250,204,21,.025) 70%)}
      .gift-name{font-weight:800;font-size:13px;letter-spacing:.01em}.gift-price{font-size:11px;color:#d5c9ff;font-weight:700}
      .gift[data-tier="elite"] .gift-price{color:#fcd34d}.gift[data-tier="premium"] .gift-price{color:#7dd3fc}
      .gift-required-tag{font-size:9px;font-weight:800;color:#fbbf24;letter-spacing:.08em}
      .gift-controls{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding:10px;border-radius:14px;background:#171728}
      .gift-quantity{display:flex;align-items:center;gap:12px}.gift-quantity button{width:34px;height:34px;border:0;border-radius:10px;background:#30304a;color:#fff;font-size:20px}
      .gift-send-button,.premium-gift-confirm{border:0;border-radius:12px;padding:11px 16px;background:#8b5cf6;color:white;font-weight:800}
      .gift-picker-backdrop{position:fixed;inset:0;z-index:10050;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.76)}
      .gift-picker{width:min(560px,100%);max-height:85vh;overflow:auto;border:1px solid #34344b;border-radius:22px;background:#10101c;color:#fff;padding:18px;box-shadow:0 25px 80px #0009}
      .gift-picker-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
      .gift-picker-head h3{margin:0;font-size:18px}.gift-picker-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
      .gift-picker-card{display:flex;flex-direction:column;align-items:center;gap:7px;padding:14px 5px;border:1px solid #34344b;border-radius:17px;background:radial-gradient(circle at 50% 10%,rgba(255,255,255,.1),transparent 55%),#1a1a2b;color:#fff}
      .gift-picker-card[data-tier="elite"]{border-color:rgba(250,204,21,.32);background:linear-gradient(145deg,#49301c,#1a1724)}
      .gift-picker-card .gift-art{width:62px;height:62px;border-radius:18px}
      .gift-picker-card.selected{border-color:#a78bfa;background:#292044}
      .gift-picker-card .gift-art{height:58px}.gift-picker-card strong{font-size:12px}.gift-picker-card small{color:#c4b5fd;font-size:10px}
      .gift-picker-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}.gift-picker-actions button{padding:11px 16px;border:0;border-radius:12px}
      @media(max-width:420px){.gift-picker-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    `;
    document.head.appendChild(style);
  }

  function updateGiftSelection() {
    const controls = $("giftControls");
    const gift = gifts.find(item => item.id === selectedGiftId);
    if (!controls || !gift) return;
    const total = Number(gift.coin_cost) * selectedQuantity;
    const totalEl = $("giftTotal");
    if (totalEl) totalEl.textContent = total.toLocaleString() + " coins";
    const send = $("sendSelectedGift");
    if (send) send.textContent = "Send gift";
  }

  function clearPremiumSessionTimers() {
    if (premiumSessionTimer) window.clearInterval(premiumSessionTimer);
    if (premiumRenewTimer) window.clearTimeout(premiumRenewTimer);
    premiumSessionTimer = null; premiumRenewTimer = null;
  }
  function updatePremiumMinuteLabel() {
    const label = $("premiumMinuteStatus");
    if (!label || !premiumPeriodEndsAt) return;
    const seconds = Math.max(0, Math.ceil((new Date(premiumPeriodEndsAt).getTime() - Date.now()) / 1000));
    label.textContent = "Premium access active · " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") + " remaining";
  }
  function stopPremiumMinuteSession(message) {
    clearPremiumSessionTimers();
    const sessionId = premiumSessionId; premiumSessionId = null; premiumPeriodEndsAt = null;
    if (sessionId) invoke("premium-session-stop", { sessionId }).catch(() => {});
    const label = $("premiumMinuteStatus"); if (label) label.textContent = message || "Premium minute access is stopped.";
  }
  async function renewPremiumMinuteSession() {
    if (!premiumSessionId) return;
    try {
      const data = await invoke("premium-session-renew", { sessionId: premiumSessionId });
      if (!data.active) {
        stopPremiumMinuteSession(data.reason === "insufficient_funds" ? "Not enough coins to continue. Premium access ended." : "This Premium live has ended.");
        if (window.JULiveDisconnect) await window.JULiveDisconnect();
        showPremiumUnlock(currentStream, null); return;
      }
      premiumPeriodEndsAt = data.period_ends_at; updatePremiumMinuteLabel();
      const renewIn = Math.max(1000, new Date(premiumPeriodEndsAt).getTime() - Date.now() - 5000);
      premiumRenewTimer = window.setTimeout(renewPremiumMinuteSession, renewIn);
    } catch (error) {
      stopPremiumMinuteSession("Unable to renew Premium access.");
      if (window.JULiveDisconnect) await window.JULiveDisconnect();
      status(error.message || "Premium renewal failed.");
    }
  }
  async function startPremiumMinuteSession() {
    const button = $("premiumMinuteButton"); const label = $("premiumMinuteStatus");
    if (!currentStreamId || !button) return; button.disabled = true;
    if (label) label.textContent = "Starting Premium access…";
    try {
      const data = await invoke("premium-session-start", { streamId: currentStreamId });
      if (data.permanentAccess) { if (window.JULiveReconnect) await window.JULiveReconnect(); return; }
      premiumSessionId = data.session_id; premiumPeriodEndsAt = data.period_ends_at; clearPremiumSessionTimers();
      updatePremiumMinuteLabel(); premiumSessionTimer = window.setInterval(updatePremiumMinuteLabel, 1000);
      premiumRenewTimer = window.setTimeout(renewPremiumMinuteSession, 55000);
      status("99 coins charged. You have one minute of Premium access.");
      if (window.JULiveReconnect) await window.JULiveReconnect();
    } catch (error) {
      if (label) label.textContent = error.message || "Could not start Premium access.";
      status(error.message || "Could not start Premium access.");
    } finally { button.disabled = false; }
  }
  function ensurePremiumMinuteControls() {
    const panel = $("giftPanel"); if (!panel || $("premiumMinuteControls")) return;
    const wrap = document.createElement("div"); wrap.id = "premiumMinuteControls";
    wrap.style.cssText = "margin-top:12px;padding:14px;border:1px solid rgba(250,204,21,.35);border-radius:14px;background:linear-gradient(135deg,rgba(120,75,20,.22),rgba(20,20,35,.95));";
    const heading = document.createElement("strong"); heading.textContent = "⏱ Watch Premium · 99 coins / minute";
    const detail = document.createElement("p"); detail.textContent = "One minute is charged before entry. Another 99 coins is charged to continue."; detail.style.cssText = "font-size:12px;opacity:.8;margin:6px 0 10px;";
    const button = document.createElement("button"); button.type = "button"; button.id = "premiumMinuteButton"; button.className = "gift-send-button"; button.textContent = "Pay 99 coins & Watch"; button.addEventListener("click", startPremiumMinuteSession);
    const label = document.createElement("p"); label.id = "premiumMinuteStatus"; label.setAttribute("aria-live", "polite"); label.style.cssText = "font-size:12px;margin:8px 0 0;";
    wrap.append(heading, detail, button, label); panel.appendChild(wrap);
  }

  function ensureGiftControls() {
    const panel = $("giftPanel");
    if (!panel) return;
    let controls = $("giftControls");
    if (!controls) {
      controls = document.createElement("div");
      controls.className = "gift-controls";
      controls.id = "giftControls";
      controls.innerHTML = '<div class="gift-quantity"><button type="button" id="giftQtyMinus" aria-label="Decrease quantity">−</button><strong id="giftQtyValue">1</strong><button type="button" id="giftQtyPlus" aria-label="Increase quantity">+</button></div><div><small id="giftTotal">0 coins</small><br><button class="gift-send-button" id="sendSelectedGift" type="button">Send gift</button></div>';
      $("giftStatus")?.before(controls);
    }
    if (!controls.dataset.bound) {
      controls.dataset.bound = "true";
      $("giftQtyMinus")?.addEventListener("click", () => { selectedQuantity=Math.max(1,selectedQuantity-1);$("giftQtyValue").textContent=selectedQuantity;updateGiftSelection(); });
      $("giftQtyPlus")?.addEventListener("click", () => { selectedQuantity=Math.min(20,selectedQuantity+1);$("giftQtyValue").textContent=selectedQuantity;updateGiftSelection(); });
      $("sendSelectedGift")?.addEventListener("click", () => {
        const gift=gifts.find(item=>item.id===selectedGiftId);
        if(gift)sendGift(gift,selectedQuantity);
      });
    }
    updateGiftSelection();
  }

  function choosePremiumGift(catalog) {
    addGiftTrayStyles();
    const available = catalog?.length ? catalog : gifts;
    if (!available.length) return Promise.resolve(null);
    return new Promise(resolve => {
      premiumPickerResolve = resolve;
      const backdrop=document.createElement("div");
      backdrop.className="gift-picker-backdrop";
      backdrop.id="premiumGiftPicker";
      const modal=document.createElement("div");
      modal.className="gift-picker";
      const head=document.createElement("div");
      head.className="gift-picker-head";
      const title=document.createElement("h3");
      title.textContent="Choose Premium unlock gift";
      const close=document.createElement("button");
      close.type="button";close.textContent="✕";close.setAttribute("aria-label","Close");
      close.addEventListener("click",()=>finish(null));
      head.append(title,close);
      const grid=document.createElement("div");
      grid.className="gift-picker-grid";
      let selected=null;
      available.forEach(gift=>{
        const card=document.createElement("button");
        card.type="button";card.className="gift-picker-card";card.dataset.tier=Number(gift.coin_cost)>=2500?"elite":Number(gift.coin_cost)>=250?"premium":"classic";
        const art=document.createElement("span");art.className="gift-art";
        art.innerHTML=artwork[gift.animation_key]||'<span>'+(gift.symbol||"🎁")+'</span>';
        const name=document.createElement("strong");name.textContent=gift.name;
        const price=document.createElement("small");price.textContent=Number(gift.coin_cost).toLocaleString()+" coins";
        card.append(art,name,price);
        card.addEventListener("click",()=>{
          selected=gift;
          grid.querySelectorAll(".gift-picker-card").forEach(item=>item.classList.remove("selected"));
          card.classList.add("selected");
          confirm.disabled=false;
        });
        grid.appendChild(card);
      });
      const actions=document.createElement("div");actions.className="gift-picker-actions";
      const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel";cancel.addEventListener("click",()=>finish(null));
      const confirm=document.createElement("button");confirm.type="button";confirm.className="premium-gift-confirm";confirm.textContent="Set required gift";confirm.disabled=true;
      confirm.addEventListener("click",()=>finish(selected));
      actions.append(cancel,confirm);modal.append(head,grid,actions);backdrop.appendChild(modal);
      backdrop.addEventListener("click",event=>{if(event.target===backdrop)finish(null);});
      document.body.appendChild(backdrop);
      function finish(value){backdrop.remove();premiumPickerResolve=null;resolve(value);}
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

  async function sendGift(gift, quantity = selectedQuantity) {
    if (!currentStreamId) {
      status("Open a live broadcast before sending a gift.");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      status("Choose a quantity from 1 to 20.");
      return;
    }
    const button = $("sendSelectedGift");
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
    if (!gifts.length) gifts = fallbackGifts.slice();
    renderGifts();
    try {
      const data = await invoke("gift-catalog");
      if (Array.isArray(data.gifts) && data.gifts.length) gifts = data.gifts;
      else if (!gifts.length) gifts = fallbackGifts.slice();
      if (!selectedGiftId && gifts.length) selectedGiftId = gifts[0].id;
      renderGifts();
    } catch (error) {
      if (!gifts.length) gifts = fallbackGifts.slice();
      renderGifts();
      status("Showing the gift catalogue. Sign in to send gifts.");
    }
  }

  function setStream(stream) {
    const nextStreamId = stream?.id || null;
    const giftButton = $("giftButton");
    if (giftButton) { giftButton.hidden = false; giftButton.setAttribute("aria-label", "Open live gifts"); giftButton.title = "Send a gift"; }
    const premiumControls = $("premiumMinuteControls");
    if (premiumControls) premiumControls.hidden = true;
    if (nextStreamId !== currentStreamId) {
      requiredGiftId = null;
      selectedGiftId = null;
      selectedQuantity = 1;
    }
    currentStream = stream || null;
    currentStreamId = nextStreamId;
    seenGiftIds.clear();
    if (currentStreamId) subscribeGiftFeed(currentStreamId);
  }

  function showPremiumUnlock(stream, requiredGift) {
    setStream(stream);
    const creator = $("streamCreator");
    const title = $("streamTitle");
    if (creator) creator.textContent = stream?.host?.display_name || stream?.host?.username || "Creator";
    if (title) title.textContent = stream?.title || "Premium Live";
    requiredGiftId = requiredGift?.id || null;
    selectedGiftId = requiredGiftId || gifts[0]?.id || null;
    selectedQuantity = 1;
    const panel = $("giftPanel");
    if (panel) panel.classList.add("open");
    ensureGiftControls();
    ensurePremiumMinuteControls();
    const premiumControls = $("premiumMinuteControls");
    if (premiumControls) premiumControls.hidden = false;
    renderGifts();
    const label = requiredGift?.name
      ? "This is Premium. Send " + requiredGift.name + " to unlock access, ask for an invitation, or pay 99 coins per minute."
      : "This is Premium. Send the required gift, ask for an invitation, or pay 99 coins per minute.";
    status(label);
    if (window.switchPage) window.switchPage("live");
    panel?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  window.JULiveGifts = {
    setStream,
    showPremiumUnlock,
    stopPremiumMinuteSession,
    loadWallet,
    loadCatalog,
    getGifts: () => gifts,
    choosePremiumGift
  };

  document.addEventListener("DOMContentLoaded", () => {
    addGiftTrayStyles();
    ensureGiftControls();
    loadCatalog();
    loadWallet();
    window.setInterval(() => {
      if (!gifts.length) loadCatalog();
      loadWallet();
    }, 30000);
  });
})();
