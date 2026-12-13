"use strict";

(function () {
  const endpoint = "ju-live-token";
  let room = null;
  let currentStreamId = null;
  let currentStreamData = null;
  let currentCreatorUserId = null;
  let localPreview = null;
  let localTracks = [];
  let cameraFacingMode = "user";
  let isHost = false;
  let isPaused = false;
  let liveStreams = [];
  let currentFeedIndex = -1;
  let touchStartY = 0;
  let feedSwitching = false;
  let chatChannel = null;
  let chatStreamId = null;
  let chatProfileCache = new Map();
  let reactionChannel = null;
  let reactionStreamId = null;
  let reactionCounts = new Map();
  let pendingReactions = new Map();
  let reactionFlushTimer = null;
  let reactionFlushInFlight = false;

  const $ = (id) => document.getElementById(id);
  const client = () => window.JULiveAuth && window.JULiveAuth.getClient();

  let notifyTimer = null;
  function notify(message) {
    const toast = $("toast");
    if (!toast) { console.info(message); return; }
    toast.textContent = String(message);
    toast.classList.add("show");
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  async function request(action, payload = {}) {
    const supabase = client();
    if (!supabase) throw new Error("Authentication is still loading. Refresh and try again.");
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) throw new Error("Sign in before using live streaming.");
    const { data, error } = await supabase.functions.invoke(endpoint, {
      body: { action, ...payload }
    });
    if (error || data?.error) {
      let details = data || {};
      if (error?.context?.json) {
        try { details = await error.context.json(); } catch (_) {}
      }
      const failure = new Error(details?.error || data?.error || error?.message || "Streaming request failed.");
      failure.code = details?.code || data?.code || null;
      failure.requiredGift = details?.requiredGift || data?.requiredGift || null;
      throw failure;
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }

  function showStudio() {
    const modal = $("liveStudioModal");
    if (modal) modal.hidden = false;
  }

  function closeStudio(keepTracks = false) {
    const modal = $("liveStudioModal");
    if (modal) modal.hidden = true;
    stopPreview(!keepTracks);
  }

  function stopPreview(stopTracks = true) {
    if (stopTracks) {
      localTracks.forEach(track => track.stop());
      localTracks = [];
      if (localPreview) localPreview.getTracks().forEach(track => track.stop());
    }
    localPreview = null;
    const video = $("studioPreview");
    if (video) video.srcObject = null;
  }

  async function openStudio() {
    try {
      const user = await window.JULiveAuth.getCurrentUser();
      if (!user) {
        window.location.href = "account.html";
        return;
      }
      showStudio();
      $("studioPreviewWrap").hidden = false;
      $("studioFlipCameraButton").hidden = false;
      await enableStudioMedia();
    } catch (error) {
      $("studioStatus").textContent = error.message || "Camera setup failed.";
      notify(error.message || "Camera setup failed.");
    }
  }


  async function enableStudioMedia() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access is unavailable. Open JU-LIVE in Chrome and allow camera access for this site.");
    }
    if (localTracks.length) stopPreview();
    cameraFacingMode = "user";
    const video = $("studioPreview");
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    $("studioStatus").textContent = "Opening your camera…";
    try {
      const videoTrack = await LivekitClient.createLocalVideoTrack({
        facingMode: { ideal: cameraFacingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      });
      localTracks = [videoTrack];
      try {
        const audioTrack = await LivekitClient.createLocalAudioTrack();
        localTracks.push(audioTrack);
      } catch (audioError) {
        $("studioStatus").textContent = "Camera ready. Microphone permission was not granted, so your live will start without sound.";
      }
      if (videoTrack.mediaStreamTrack.readyState !== "live") {
        throw new Error("The camera did not start. Check camera permission in Android Settings.");
      }
      localPreview = new MediaStream(localTracks.map(track => track.mediaStreamTrack));
      video.srcObject = localPreview;
      await video.play();
      if (localTracks.some(track => track.kind === "audio")) {
        $("studioStatus").textContent = "Camera and microphone are ready. You can now start your broadcast.";
      }
    } catch (error) {
      stopPreview();
      $("studioStatus").textContent = error.name === "NotAllowedError"
        ? "Camera permission was blocked. In Android Settings, allow Camera for Chrome, then reload JU-LIVE."
        : error.name === "NotFoundError"
          ? "No camera was found on this device."
          : error.name === "NotReadableError"
            ? "The camera is busy in another app. Close that app and try again."
            : error.message || "The camera could not be opened. Check browser permissions and try again.";
      throw error;
    }
  }
  function attachTrack(track, container) {
    if (!track || !container) return;
    const element = track.attach();
    if (element instanceof HTMLVideoElement) {
      element.autoplay = true;
      element.playsInline = true;
      element.className = "live-media";
    }
    container.appendChild(element);
  }


  function showStreamNotice(message, state) {
    const stage = document.querySelector("#live .video-stage");
    if (!stage) return;
    let notice = $("liveStreamNotice");
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "liveStreamNotice";
      notice.style.cssText = "position:absolute;inset:0;z-index:8;display:none;align-items:center;justify-content:center;padding:28px;text-align:center;background:rgba(5,5,8,.88);color:#fff;pointer-events:none;";
      const panel = document.createElement("div");
      panel.style.cssText = "max-width:340px;padding:28px 24px;border:1px solid rgba(255,255,255,.14);border-radius:20px;background:rgba(20,20,28,.96);box-shadow:0 18px 60px rgba(0,0,0,.4);";
      const heading = document.createElement("strong");
      heading.id = "liveStreamNoticeTitle";
      heading.style.cssText = "display:block;font-size:22px;margin-bottom:9px;";
      const detail = document.createElement("span");
      detail.id = "liveStreamNoticeDetail";
      detail.style.cssText = "display:block;color:#c7c7d1;font-size:14px;line-height:1.5;";
      panel.append(heading, detail);
      notice.appendChild(panel);
      stage.appendChild(notice);
    }
    $("liveStreamNoticeTitle").textContent = message;
    $("liveStreamNoticeDetail").textContent = state === "paused"
      ? "The video will return when the streamer resumes."
      : state === "ended" ? "This broadcast is over. You can return to Discover to watch another live." : state === "premium" ? "The streamer switched this broadcast to Premium. Send the required gift or receive an invitation to continue watching." : "";
    notice.style.display = "flex";
    notice.dataset.state = state;
    const badge = $("liveStatusBadge");
    if (badge) {
      badge.hidden = false;
      badge.textContent = state === "paused" ? "PAUSED" : state === "ended" ? "ENDED" : state === "premium" ? "PREMIUM" : "LIVE";
      badge.style.background = state === "live" ? "#e11d48" : "#52525b";
    }
  }

  function hideStreamNotice() {
    const notice = $("liveStreamNotice");
    if (notice) notice.style.display = "none";
    const badge = $("liveStatusBadge");
    if (badge) {
      badge.hidden = false;
      badge.textContent = "LIVE";
      badge.style.background = "#e11d48";
    }
  }


  async function activatePremiumLive() {
    if (!currentStreamId || !isHost) return;
    const button = $("goPremiumButton");
    if (button) button.disabled = true;
    try {
      let gifts = window.JULiveGifts?.getGifts?.() || [];
      if (!gifts.length) gifts = (await request("gift-catalog")).gifts || [];
      if (!gifts.length) throw new Error("No active gifts are available yet.");
      const choices = gifts.map((gift, index) =>
        (index + 1) + ". " + gift.name + " — " + Number(gift.coin_cost).toLocaleString() + " coins"
      ).join("\n");
      const answer = window.prompt("Choose the exact gift viewers must send to unlock Premium:\n\n" + choices + "\\n\\nEnter the gift number:");
      if (answer === null) return;
      const index = Number(answer) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= gifts.length) throw new Error("Choose a valid gift number.");
      const selectedGift = gifts[index];
      if (!window.confirm("Switch this same live to Premium? Viewers must send " + selectedGift.name + " (" + selectedGift.coin_cost + " coins) or receive your invitation. Everyone currently watching will be removed.")) return;
      const result = await request("set-premium", { streamId: currentStreamId, premiumGiftId: selectedGift.id });
      if (!result.success) throw new Error("Could not switch this live to Premium.");
      if (button) button.hidden = true;
      $("invitePremiumViewerButton").hidden = false;
      $("liveStatusBadge").textContent = "PREMIUM";
      $("liveStatusBadge").style.background = "#8b5cf6";
      notify("Premium Live is active. Required gift: " + selectedGift.name + ".");
      await loadLiveStreams();
    } catch (error) {
      notify(error.message || "Could not switch to Premium.");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function invitePremiumViewer() {
    if (!currentStreamId || !isHost) return;
    const username = window.prompt("Enter the viewer's JU-LIVE username:");
    if (!username || !username.trim()) return;
    const button = $("invitePremiumViewerButton");
    if (button) button.disabled = true;
    try {
      const result = await request("invite-premium", { streamId: currentStreamId, username: username.trim() });
      notify("Premium invitation access granted to @" + result.username + ".");
    } catch (error) {
      notify(error.message || "Could not invite this viewer.");
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function toggleLivePause() {
    if (!currentStreamId || !isHost) return;
    const button = $("pauseLiveButton");
    if (button) button.disabled = true;
    try {
      const nextAction = isPaused ? "resume" : "pause";
      await request(nextAction, { streamId: currentStreamId });
      isPaused = !isPaused;
      if (isPaused) {
        localTracks.forEach(track => { if (typeof track.mute === "function") track.mute(); });
        showStreamNotice("This live is paused", "paused");
        if (button) button.querySelector("span").textContent = "Resume live";
        notify("Your live is paused.");
      } else {
        localTracks.forEach(track => { if (typeof track.unmute === "function") track.unmute(); });
        hideStreamNotice();
        if (button) button.querySelector("span").textContent = "Pause live";
        notify("Your live has resumed.");
      }
    } catch (error) {
      notify(error.message || "Could not change live status.");
    } finally {
      if (button) button.disabled = false;
    }
  }

  function clearMedia() {
    const container = $("liveVideoContainer");
    if (container) {
      container.querySelectorAll("video,audio").forEach(el => el.remove());
    }
    const fallback = document.querySelector(".video-stage .stage-content");
    if (fallback) fallback.style.display = "none";
  }

  function bindRoomEvents(activeRoom) {
    activeRoom.on(LivekitClient.RoomEvent.TrackSubscribed, (track) => {
      attachTrack(track, $("liveVideoContainer"));
      const fallback = document.querySelector(".video-stage .stage-content");
      if (fallback) fallback.style.display = "none";
    });
    activeRoom.on(LivekitClient.RoomEvent.TrackUnsubscribed, (track) => {
      track.detach().forEach(el => el.remove());
    });
    activeRoom.on(LivekitClient.RoomEvent.Disconnected, () => {
      clearMedia();
    });
    activeRoom.on(LivekitClient.RoomEvent.ParticipantConnected, () => updateParticipantCount());
    activeRoom.on(LivekitClient.RoomEvent.ParticipantDisconnected, () => updateParticipantCount());
  }

  function updateParticipantCount() {
    if (!room) return;
    const count = room.remoteParticipants.size + (isHost ? 1 : 0);
    const target = $("streamViewers");
    if (target) target.textContent = count.toLocaleString();
  }

  async function startBroadcast() {
    const button = $("goLiveButton");
    const status = $("studioStatus");
    if (status) { status.hidden = true; status.textContent = ""; }
    if (button) {
      button.disabled = true;
      button.textContent = "Connecting…";
    }
    try {
      const titleField = $("studioTitle");
      if (!titleField || !status) {
        throw new Error("The live studio could not load correctly. Close it and open it again.");
      }
      const title = titleField.value.trim() || "Live stream";
      const description = "";
      if (!localTracks.length) {
        throw new Error("Enable your camera and microphone before starting your broadcast.");
      }
      const category = $("studioCategory")?.value || "General";
      const data = await request("create", { title, description, category });
      currentStreamId = data.streamId;
      currentStreamData = { id: currentStreamId };
      window.JULiveGifts?.setStream(currentStreamData);
      isHost = true;
      isPaused = false;
      $("liveControlsToggle").hidden = false;
      $("toggleCameraButton").hidden = false;
      $("toggleMicButton").hidden = false;
      $("liveFlipCameraButton").hidden = false;
      room = new LivekitClient.Room({ adaptiveStream: true, dynacast: true });
      bindRoomEvents(room);
      await room.connect(data.serverUrl, data.token);
      const container = $("liveVideoContainer");
      for (const track of localTracks) {
        const publication = await room.localParticipant.publishTrack(track);
        if (track.kind === "video" && publication.track) attachTrack(publication.track, container);
      }
      await request("activate", { streamId: currentStreamId });
      const fallback = document.querySelector(".video-stage .stage-content");
      if (fallback) fallback.style.display = "none";
      const supabase = client();
      const { data: authData } = await supabase.auth.getUser();
      const hostUser = authData?.user;
      currentCreatorUserId = hostUser?.id || null;
      const hostMessageButton = $("messageLiveCreatorButton");
      if (hostMessageButton) hostMessageButton.hidden = true;
      let hostProfile = null;
      if (hostUser) {
        const { data: profile } = await supabase.schema("ju_live").from("profiles")
          .select("display_name,username,avatar_url")
          .eq("user_id", hostUser.id).maybeSingle();
        hostProfile = profile;
      }
      setLiveCreator(hostProfile?.display_name || hostProfile?.username || "You", hostProfile?.avatar_url);
      $("streamTitle").textContent = title;
      $("streamViewers").textContent = "1";
      $("endLiveButton").hidden = false;
      $("pauseLiveButton").hidden = false;
      $("goPremiumButton").hidden = false;
      $("invitePremiumViewerButton").hidden = true;
      $("pauseLiveButton").querySelector("span").textContent = "Pause live";
      $("closeLiveViewerButton").hidden = true;
      $("liveStatusBadge").hidden = false;
      $("liveStatusBadge").textContent = "LIVE";
      closeStudio(true);
      window.switchPage("live");
      await openLiveChat(currentStreamId);
      notify("Your broadcast is now live.");
      await loadLiveStreams();
    } catch (error) {
      $("studioStatus").hidden = false;
      $("studioStatus").textContent = error.message || "Unable to start your broadcast.";
      notify(error.message || "Unable to start your broadcast.");
      if (room) { room.disconnect(); room = null; }
      stopPreview();
      if (currentStreamId) {
        try { await request("end", { streamId: currentStreamId }); } catch (_) {}
      }
      currentStreamId = null;
      isHost = false;
    } finally {
      button.disabled = false;
      button.textContent = "Go Live";
    }
  }

  window.JULiveStartBroadcast = startBroadcast;
  window.JULiveJoinStream = joinBroadcast;
  window.JULiveReconnect = async () => { if (currentStreamData) await joinBroadcast(currentStreamData); };

  async function endBroadcast() {
    if (!currentStreamId || !isHost) return;
    const button = $("endLiveButton");
    button.disabled = true;
    try {
      await request("end", { streamId: currentStreamId });
      if (room) room.disconnect();
      stopPreview();
      closeLiveChat();
      room = null;
      currentStreamId = null;
      currentCreatorUserId = null;
      isHost = false;
      isPaused = false;
      $("messageLiveCreatorButton").hidden = true;
      $("pauseLiveButton").hidden = true;
      $("goPremiumButton").hidden = true;
      $("invitePremiumViewerButton").hidden = true;
      clearMedia();
      button.hidden = true;
      $("liveControlsToggle").hidden = true;
      $("liveControlsMenu").hidden = true;
      $("liveStatusBadge").hidden = true;
      notify("Your broadcast has ended.");
      await loadLiveStreams();
      window.switchPage("discover");
    } catch (error) {
      notify(error.message || "Could not end the broadcast.");
    } finally {
      button.disabled = false;
    }
  }

  async function joinBroadcast(stream) {
    try {
      if (room) { room.disconnect(); room = null; }
      closeLiveChat();
      currentStreamId = stream.id;
      currentStreamData = stream;
      window.JULiveGifts?.setStream(stream);
      currentFeedIndex = liveStreams.findIndex(item => item.id === stream.id);
      isHost = false;
      isPaused = false;
      $("pauseLiveButton").hidden = true;
      $("liveControlsToggle").hidden = true;
      $("liveControlsMenu").hidden = true;
      hideStreamNotice();
      $("toggleCameraButton").hidden = true;
      $("toggleMicButton").hidden = true;
      $("liveFlipCameraButton").hidden = true;
      const data = await request("token", { streamId: stream.id, role: "viewer" });
      room = new LivekitClient.Room({ adaptiveStream: true, dynacast: true });
      bindRoomEvents(room);
      await room.connect(data.serverUrl, data.token);
      setLiveCreator(stream.host?.display_name || stream.host?.username || "Creator", stream.host?.avatar_url);
      currentCreatorUserId = stream.host_id || stream.host?.user_id || null;
      const messageCreatorButton = $("messageLiveCreatorButton");
      if (messageCreatorButton) messageCreatorButton.hidden = !currentCreatorUserId || currentCreatorUserId === (await client().auth.getUser()).data?.user?.id;
      $("streamTitle").textContent = stream.title;
      $("streamViewers").textContent = (room.remoteParticipants.size + 1).toLocaleString();
      $("endLiveButton").hidden = true;
      $("closeLiveViewerButton").hidden = false;
      $("liveStatusBadge").hidden = false;
      $("liveStatusBadge").textContent = "LIVE";
      $("liveStatusBadge").style.background = "#e11d48";
      const fallback = document.querySelector(".video-stage .stage-content");
      if (fallback) fallback.style.display = "none";
      room.remoteParticipants.forEach(participant => {
        participant.trackPublications.forEach(pub => {
          if (pub.isSubscribed && pub.track) attachTrack(pub.track, $("liveVideoContainer"));
        });
      });
      window.switchPage("live");
      if (stream.status === "paused") showStreamNotice("The streamer has paused this live.", "paused");
      else hideStreamNotice();
      await openLiveChat(stream.id);
      if (!room.remoteParticipants.size) notify("Connected. Waiting for the creator's video…");
    } catch (error) {
      if (error.code === "PREMIUM_REQUIRED") {
        currentStreamData = stream;
        showStreamNotice("Premium Live", "premium");
        window.JULiveGifts?.showPremiumUnlock(stream, error.requiredGift);
        return;
      }
      notify(error.message || "Could not join this broadcast.");
    }
  }

  async function loadLiveStreams() {
    const grid = $("liveGrid");
    if (!grid) return;
    try {
      const data = await request("list");
      const allLiveStreams = (data.streams || []).filter(stream => stream.status === "live");
      liveStreams = window.JULiveDiscovery?.filterStreams ? window.JULiveDiscovery.filterStreams(allLiveStreams) : allLiveStreams;
      grid.replaceChildren();
      if (!liveStreams.length) {
        const empty = document.createElement("div");
        empty.className = "live-empty";
        empty.textContent = "No creators are live right now. Start a broadcast and be the first.";
        grid.appendChild(empty);
        return;
      }
      liveStreams.forEach(stream => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "live-card live-card-button";
        card.innerHTML = '<div class="stream-cover live-cover"><span class="card-live">LIVE</span><span class="viewers">LIVE NOW</span></div><div class="card-info"><div class="creator"><div class="creator-avatar"></div><div><div class="creator-name"></div><div class="stream-title"></div></div></div></div>';
        const cardAvatar = card.querySelector(".creator-avatar");
        const cardName = stream.host?.display_name || stream.host?.username || "Creator";
        cardAvatar.textContent = cardName.charAt(0).toUpperCase();
        if (stream.host?.avatar_url) {
          cardAvatar.style.backgroundImage = "url('" + stream.host.avatar_url.replace(/['()\\\\]/g, "") + "')";
          cardAvatar.classList.add("has-image");
        }
        card.querySelector(".creator-name").textContent = cardName;
        card.querySelector(".stream-title").textContent = stream.title;
        const meta = document.createElement("div");
        meta.className = "discovery-stream-meta";
        if (stream.host?.country_code) {
          const names = window.JULiveDiscovery?.countryName || {};
          const tag = document.createElement("span");
          tag.textContent = (window.JULiveDiscovery?.countryFlag?.(stream.host.country_code) || "🌍") + " " + (names[stream.host.country_code] || stream.host.country_code);
          meta.appendChild(tag);
        }
        if (stream.category) { const tag=document.createElement("span"); tag.textContent=stream.category; meta.appendChild(tag); }
        if (meta.childElementCount) card.querySelector(".card-info").appendChild(meta);
        card.addEventListener("click", () => joinBroadcast(stream));
        grid.appendChild(card);
      });
    } catch (error) {
      grid.innerHTML = '<div class="live-empty">Sign in to discover and join live broadcasts.</div>';
    }
  }


  window.JULiveRefreshDiscover = loadLiveStreams;

  function renderChatMessage(row, displayName) {
    const chat = $("chatMessages");
    if (!chat) return;
    chat.querySelector(".chat-empty")?.remove();
    if (chat.querySelector('[data-message-id="' + row.id + '"]')) return;
    const item = document.createElement("div");
    item.className = "message";
    item.dataset.messageId = row.id;
    const username = document.createElement("b");
    username.textContent = (displayName || "Viewer") + ":";
    item.appendChild(username);
    item.appendChild(document.createTextNode(" " + row.message));
    chat.appendChild(item);
    while (chat.children.length > 45) chat.firstElementChild.remove();
    chat.scrollTop = chat.scrollHeight;
  }

  async function loadChatProfileNames(userIds) {
    const ids = [...new Set(userIds)].filter(id => id && !chatProfileCache.has(id));
    if (!ids.length) return;
    const { data, error } = await client().schema("ju_live").from("profiles")
      .select("user_id,display_name,username").in("user_id", ids);
    if (error) {
      ids.forEach(id => chatProfileCache.set(id, "Viewer"));
      return;
    }
    (data || []).forEach(profile => {
      chatProfileCache.set(profile.user_id, profile.display_name || profile.username || "Viewer");
    });
    ids.forEach(id => { if (!chatProfileCache.has(id)) chatProfileCache.set(id, "Viewer"); });
  }

  async function showChatMessage(row) {
    await loadChatProfileNames([row.user_id]);
    if (chatStreamId) renderChatMessage(row, chatProfileCache.get(row.user_id));
  }

  async function openLiveChat(streamId) {
    closeLiveChat();
    const supabase = client();
    if (!supabase || !streamId) return;
    chatStreamId = streamId;
    openLiveReactions(streamId);
    const chat = $("chatMessages");
    if (chat) chat.innerHTML = '<div class="chat-empty">Loading comments…</div>';
    const { data: rows, error } = await supabase.schema("ju_live").from("chat_messages")
      .select("id,stream_id,user_id,message,created_at")
      .eq("stream_id", streamId).order("created_at", { ascending: true }).limit(40);
    if (error) {
      if (chat) chat.innerHTML = '<div class="chat-empty">Live chat is temporarily unavailable.</div>';
      console.error("JU-LIVE chat history:", error.message);
      return;
    }
    await loadChatProfileNames((rows || []).map(row => row.user_id));
    if (chat) chat.replaceChildren();
    (rows || []).forEach(row => renderChatMessage(row, chatProfileCache.get(row.user_id)));
    if (chat && !chat.children.length) chat.innerHTML = '<div class="chat-empty">Be the first to comment.</div>';
    if (chat) chat.scrollTop = chat.scrollHeight;
    chatChannel = supabase.channel("ju-live-chat-" + streamId)
      .on("postgres_changes", {
        event: "INSERT", schema: "ju_live", table: "chat_messages",
        filter: "stream_id=eq." + streamId
      }, payload => {
        if (chatStreamId === streamId) showChatMessage(payload.new);
      })
      .subscribe(status => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") notify("Live chat connection interrupted. Reopen the stream to reconnect.");
      });
  }

  function closeLiveChat() {
    closeLiveReactions();
    const supabase = client();
    if (chatChannel && supabase) supabase.removeChannel(chatChannel);
    chatChannel = null;
    chatStreamId = null;
  }

  async function sendLiveComment() {
    const input = $("chatInput");
    const button = $("sendMessageButton");
    const message = input?.value.trim();
    if (!message) return;
    if (!chatStreamId || !currentStreamId || chatStreamId !== currentStreamId) return notify("Join a live stream before commenting.");
    const supabase = client();
    const { data: authData, error: userError } = await supabase.auth.getUser();
    const user = authData?.user;
    if (userError || !user) return notify("Sign in to send a comment.");
    if (message.length > 500) return notify("Comments can contain up to 500 characters.");
    if (button) button.disabled = true;
    const { error } = await supabase.schema("ju_live").from("chat_messages")
      .insert({ stream_id: chatStreamId, user_id: user.id, message });
    if (error) notify(error.message || "Your comment could not be sent.");
    else { input.value = ""; input.focus(); }
    if (button) button.disabled = false;
  }

  const reactionCountIds = { "❤️": "liveLikeCount" };

  function compactCount(value) {
    const count = Math.max(0, Number(value) || 0);
    if (count < 1000) return Math.floor(count).toLocaleString("en-US");
    let divisor = 1000;
    let suffix = "K";
    if (count >= 1000000) {
      divisor = 1000000;
      suffix = "M";
    }
    if (count >= 1000000000) {
      divisor = 1000000000;
      suffix = "B";
    }
    let scaled = count / divisor;
    if (Number(scaled.toFixed(1)) >= 1000 && suffix === "K") {
      scaled = count / 1000000;
      suffix = "M";
    } else if (Number(scaled.toFixed(1)) >= 1000 && suffix === "M") {
      scaled = count / 1000000000;
      suffix = "B";
    }
    return Number(scaled.toFixed(1)) + suffix;
  }

  function renderReactionCount(row) {
    if (!row || row.emoji !== "❤️") return;
    const count = Number(row.reaction_count || 0);
    reactionCounts.set("❤️", count);
    const target = $(reactionCountIds["❤️"]);
    if (target) target.textContent = compactCount(count);
  }

  function showFloatingReaction(x, y) {
    const stage = document.querySelector("#live .video-stage");
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const reaction = document.createElement("span");
    reaction.className = "floating-live-reaction";
    reaction.textContent = "❤️";
    reaction.style.setProperty("--reaction-x", ((Number.isFinite(x) ? x : rect.width - 58) + Math.random() * 7 - 3.5) + "px");
    reaction.style.setProperty("--reaction-y", ((Number.isFinite(y) ? y : rect.height - 150) + Math.random() * 8 - 4) + "px");
    reaction.style.setProperty("--reaction-drift", (Math.random() * 16 - 8).toFixed(1) + "px");
    reaction.style.setProperty("--reaction-size", (19 + Math.random() * 4) + "px");
    reaction.style.setProperty("--reaction-duration", (1.15 + Math.random() * 0.12).toFixed(2) + "s");
    stage.appendChild(reaction);
    reaction.addEventListener("animationend", () => reaction.remove(), { once: true });
  }

  function scheduleReactionFlush() {
    if (reactionFlushTimer) clearTimeout(reactionFlushTimer);
    reactionFlushTimer = setTimeout(flushReactionQueue, 280);
  }

  async function flushReactionQueue() {
    reactionFlushTimer = null;
    if (reactionFlushInFlight || !currentStreamId || !pendingReactions.size) return;
    reactionFlushInFlight = true;
    const streamId = currentStreamId;
    const batch = [...pendingReactions.entries()];
    pendingReactions.clear();
    try {
      for (const [emoji, total] of batch) {
        let remaining = total;
        while (remaining > 0) {
          const amount = Math.min(20, remaining);
          const data = await request("react", { streamId, emoji, amount });
          if (data?.reaction) renderReactionCount(data.reaction);
          remaining -= amount;
        }
      }
    } catch (error) {
      notify(error.message || "A reaction could not be counted.");
    } finally {
      reactionFlushInFlight = false;
      if (pendingReactions.size) scheduleReactionFlush();
    }
  }

  function queueHeart(x, y) {
    if (!currentStreamId) return;
    showFloatingReaction(x, y);
    pendingReactions.set("❤️", (pendingReactions.get("❤️") || 0) + 1);
    const optimistic = (reactionCounts.get("❤️") || 0) + 1;
    renderReactionCount({ emoji: "❤️", reaction_count: optimistic });
    scheduleReactionFlush();
  }

  async function openLiveReactions(streamId) {
    closeLiveReactions();
    const supabase = client();
    if (!supabase || !streamId) return;
    reactionStreamId = streamId;
    reactionCounts = new Map();
    renderReactionCount({ emoji: "❤️", reaction_count: 0 });
    const { data, error } = await supabase.schema("ju_live").from("stream_reaction_totals")
      .select("stream_id,emoji,reaction_count").eq("stream_id", streamId);
    if (error) {
      console.error("JU-LIVE reaction totals:", error.message);
    } else {
      (data || []).forEach(renderReactionCount);
    }
    reactionChannel = supabase.channel("ju-live-reactions-" + streamId)
      .on("postgres_changes", {
        event: "*", schema: "ju_live", table: "stream_reaction_totals",
        filter: "stream_id=eq." + streamId
      }, payload => {
        if (reactionStreamId === streamId) renderReactionCount(payload.new);
      })
      .subscribe();
  }

  function closeLiveReactions() {
    const supabase = client();
    if (reactionChannel && supabase) supabase.removeChannel(reactionChannel);
    reactionChannel = null;
    reactionStreamId = null;
    pendingReactions.clear();
    if (reactionFlushTimer) clearTimeout(reactionFlushTimer);
    reactionFlushTimer = null;
  }

  function setLiveCreator(name, avatarUrl) {
    const creatorName = name || "Creator";
    const nameTarget = $("streamCreator");
    const imageTarget = $("liveCreatorAvatarImage");
    const initialTarget = $("liveCreatorInitial");
    if (nameTarget) nameTarget.textContent = creatorName;
    if (initialTarget) initialTarget.textContent = creatorName.trim().charAt(0).toUpperCase() || "C";
    const validAvatar = typeof avatarUrl === "string" && /^https?:\/\//i.test(avatarUrl);
    if (imageTarget) {
      imageTarget.onerror = () => {
        imageTarget.hidden = true;
        imageTarget.removeAttribute("src");
        if (initialTarget) initialTarget.hidden = false;
      };
      if (validAvatar) {
        imageTarget.onload = () => {
          imageTarget.hidden = false;
          if (initialTarget) initialTarget.hidden = true;
        };
        if (initialTarget) initialTarget.hidden = true;
        imageTarget.hidden = false;
        imageTarget.src = avatarUrl;
      } else {
        imageTarget.hidden = true;
        imageTarget.removeAttribute("src");
        if (initialTarget) initialTarget.hidden = false;
      }
    }
  }

  function setMediaButton(buttonId, enabled) {
    const button = $(buttonId);
    if (button) button.classList.toggle("is-off", !enabled);
  }

  async function toggleCamera() {
    if (!room || !isHost) return;
    await room.localParticipant.setCameraEnabled(!room.localParticipant.isCameraEnabled);
    setMediaButton("toggleCameraButton", room.localParticipant.isCameraEnabled);
    const label = $("toggleCameraButton")?.querySelector("span");
    if (label) label.textContent = room.localParticipant.isCameraEnabled ? "Turn camera off" : "Turn camera on";
  }

  async function flipCamera() {
    const videoTrack = localTracks.find(track => track.kind === "video");
    if (!videoTrack || typeof videoTrack.restartTrack !== "function") { notify("Camera switching is not available on this device."); return; }
    const nextFacingMode = cameraFacingMode === "user" ? "environment" : "user";
    const studioButton = $("studioFlipCameraButton");
    const liveButton = $("liveFlipCameraButton");
    [studioButton, liveButton].filter(Boolean).forEach(button => { button.disabled = true; });
    try {
      await videoTrack.restartTrack({ facingMode: nextFacingMode, width: { ideal: 1280 }, height: { ideal: 720 } });
      cameraFacingMode = nextFacingMode;
      const preview = $("studioPreview");
      const previewWrap = $("studioPreviewWrap");
      if (preview && previewWrap && !previewWrap.hidden) {
        localPreview = new MediaStream(localTracks.map(track => track.mediaStreamTrack));
        preview.srcObject = localPreview;
        await preview.play();
      }
      notify(cameraFacingMode === "environment" ? "Rear camera selected." : "Front camera selected.");
    } catch (error) { notify(error.message || "Could not switch camera. Try again."); }
    finally { [studioButton, liveButton].filter(Boolean).forEach(button => { button.disabled = false; }); }
  }

  async function toggleMicrophone() {
    if (!room || !isHost) return;
    await room.localParticipant.setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled);
    setMediaButton("toggleMicButton", room.localParticipant.isMicrophoneEnabled);
    const label = $("toggleMicButton")?.querySelector("span");
    if (label) label.textContent = room.localParticipant.isMicrophoneEnabled ? "Mute" : "Unmute";
  }


  async function moveLiveFeed(direction) {
    if (isHost || feedSwitching || !liveStreams.length) return;
    let nextIndex = currentFeedIndex + direction;
    if (nextIndex < 0 || nextIndex >= liveStreams.length) {
      notify(direction > 0 ? "You are at the latest live stream." : "You are at the first live stream.");
      return;
    }
    feedSwitching = true;
    try {
      await joinBroadcast(liveStreams[nextIndex]);
    } finally {
      feedSwitching = false;
    }
  }

  function bindLiveFeedNavigation() {
    const page = $("live");
    if (!page || page.dataset.feedNavigationBound) return;
    page.dataset.feedNavigationBound = "true";
    page.addEventListener("touchstart", event => {
      if (event.target.closest(".chat-panel,button,input")) return;
      touchStartY = event.touches[0].clientY;
    }, { passive: true });
    page.addEventListener("touchend", event => {
      if (!touchStartY || event.target.closest(".chat-panel,button,input")) return;
      const delta = touchStartY - event.changedTouches[0].clientY;
      touchStartY = 0;
      if (Math.abs(delta) > 55) moveLiveFeed(delta > 0 ? 1 : -1);
    }, { passive: true });
    page.addEventListener("wheel", event => {
      if (event.target.closest(".chat-panel")) return;
      if (Math.abs(event.deltaY) > 45) moveLiveFeed(event.deltaY > 0 ? 1 : -1);
    }, { passive: true });
    document.addEventListener("keydown", event => {
      if (!$("live")?.classList.contains("active")) return;
      if (event.target.matches("input,textarea")) return;
      if (event.key === "ArrowDown") moveLiveFeed(1);
      if (event.key === "ArrowUp") moveLiveFeed(-1);
    });
  }


  async function monitorLiveStatus() {
    if (currentStreamId && !isHost) {
      try {
        const data = await request("list");
        const stream = (data.streams || []).find(item => item.id === currentStreamId);
        if (!stream || stream.status === "ended") {
          if (room) room.disconnect();
          room = null;
          closeLiveChat();
          closeLiveReactions();
          clearMedia();
          showStreamNotice("This live has ended.", "ended");
          notify("This live has ended.");
          currentStreamId = null;
          currentCreatorUserId = null;
          $("messageLiveCreatorButton").hidden = true;
          await loadLiveStreams();
          return;
        }
        if (stream.is_premium) {
          if (room) room.disconnect();
          room = null;
          closeLiveChat();
          closeLiveReactions();
          clearMedia();
          showStreamNotice("Premium Live", "premium");
          notify("This live is now Premium. An invitation is required to watch.");
          currentStreamId = null;
          currentCreatorUserId = null;
          await loadLiveStreams();
          return;
        }
        if (stream.status === "paused") {
          showStreamNotice("The streamer has paused this live.", "paused");
        } else {
          hideStreamNotice();
        }
      } catch (_) {}
    }
    if ($("discover")?.classList.contains("active")) await loadLiveStreams();
  }

  document.addEventListener("DOMContentLoaded", () => {
    bindLiveFeedNavigation();
    ["startStreamingButton", "startStreamingHeroButton"].forEach(id => {
      const startButton = $(id);
      if (startButton) {
        const replacement = startButton.cloneNode(true);
        startButton.replaceWith(replacement);
        replacement.addEventListener("click", openStudio);
      }
    });
    $("closeStudioButton")?.addEventListener("click", closeStudio);
    $("cancelStudioButton")?.addEventListener("click", closeStudio);
    $("endLiveButton")?.addEventListener("click", endBroadcast);
    const controlsToggle = $("liveControlsToggle");
    const controlsMenu = $("liveControlsMenu");
    controlsToggle?.addEventListener("click", () => {
      if (!controlsMenu) return;
      controlsMenu.hidden = !controlsMenu.hidden;
      controlsToggle.setAttribute("aria-expanded", String(!controlsMenu.hidden));
    });
    document.addEventListener("click", event => {
      if (!controlsMenu || controlsMenu.hidden || event.target.closest("#liveControlsMenu, #liveControlsToggle")) return;
      controlsMenu.hidden = true;
      controlsToggle?.setAttribute("aria-expanded", "false");
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && controlsMenu) {
        controlsMenu.hidden = true;
        controlsToggle?.setAttribute("aria-expanded", "false");
      }
    });
    $("pauseLiveButton")?.addEventListener("click", toggleLivePause);
    $("goPremiumButton")?.addEventListener("click", activatePremiumLive);
    $("invitePremiumViewerButton")?.addEventListener("click", invitePremiumViewer);
    $("messageLiveCreatorButton")?.addEventListener("click", () => {
      if (!currentCreatorUserId) return notify("Creator profile is unavailable.");
      window.location.href = "inbox.html?user=" + encodeURIComponent(currentCreatorUserId);
    });
    $("closeLiveViewerButton")?.addEventListener("click", () => { closeLiveChat(); if (room) room.disconnect(); room = null; currentStreamId = null; currentCreatorUserId = null; $("messageLiveCreatorButton").hidden = true; window.switchPage("discover"); });
    $("sendMessageButton")?.addEventListener("click", sendLiveComment);
    $("chatInput")?.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendLiveComment(); }
    });
    $("toggleCameraButton")?.addEventListener("click", () => toggleCamera().catch(e => notify(e.message)));
    $("studioFlipCameraButton")?.addEventListener("click", flipCamera);
    $("liveFlipCameraButton")?.addEventListener("click", flipCamera);
    $("toggleMicButton")?.addEventListener("click", () => toggleMicrophone().catch(e => notify(e.message)));
    $("goLiveButton")?.addEventListener("click", event => {
      event.preventDefault();
      startBroadcast();
    });
    window.JULiveReact = queueHeart;
    $("refreshLiveButton")?.addEventListener("click", loadLiveStreams);
    loadLiveStreams();
    window.setInterval(monitorLiveStatus, 15000);
  });
  window.JULiveChat = { send: sendLiveComment };
})();