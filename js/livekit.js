"use strict";

(function () {
  const endpoint = "ju-live-token";
  let room = null;
  let currentStreamId = null;
  let localPreview = null;
  let isHost = false;
  let liveStreams = [];
  let currentFeedIndex = -1;
  let touchStartY = 0;
  let feedSwitching = false;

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
    if (error) throw new Error(data?.error || error.message || "Streaming request failed.");
    if (data?.error) throw new Error(data.error);
    return data;
  }

  function showStudio() {
    const modal = $("liveStudioModal");
    if (modal) modal.hidden = false;
  }

  function closeStudio() {
    const modal = $("liveStudioModal");
    if (modal) modal.hidden = true;
    stopPreview();
  }

  function stopPreview() {
    if (localPreview) {
      localPreview.getTracks().forEach(track => track.stop());
      localPreview = null;
    }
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
      const video = $("studioPreview");
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires Safari or a modern browser on HTTPS.");
      }
      localPreview = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true
      });
      video.srcObject = localPreview;
      await video.play();
      $("studioStatus").textContent = "Camera and microphone are ready.";
    } catch (error) {
      $("studioStatus").textContent = error.message || "Camera setup failed.";
      notify(error.message || "Camera setup failed.");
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

  function clearMedia() {
    const container = $("liveVideoContainer");
    if (container) {
      container.querySelectorAll("video,audio").forEach(el => el.remove());
    }
    const fallback = document.querySelector(".video-stage .stage-content");
    if (fallback) fallback.style.display = "grid";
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
    const title = $("studioTitle").value.trim();
    const description = $("studioDescription").value.trim();
    if (!title) {
      $("studioStatus").textContent = "Enter a title before going live.";
      return;
    }
    const button = $("goLiveButton");
    button.disabled = true;
    button.textContent = "Connecting…";
    try {
      stopPreview();
      const data = await request("create", { title, description, category: "General" });
      currentStreamId = data.streamId;
      isHost = true;
      $("toggleCameraButton").hidden = false;
      $("toggleMicButton").hidden = false;
      room = new LivekitClient.Room({ adaptiveStream: true, dynacast: true });
      bindRoomEvents(room);
      await room.connect(data.serverUrl, data.token);
      await room.localParticipant.enableCameraAndMicrophone();
      const container = $("liveVideoContainer");
      room.localParticipant.videoTrackPublications.forEach(pub => {
        if (pub.track) attachTrack(pub.track, container);
      });
      const fallback = document.querySelector(".video-stage .stage-content");
      if (fallback) fallback.style.display = "none";
      $("streamCreator").textContent = "You";
      $("streamTitle").textContent = title;
      $("streamViewers").textContent = "1";
      $("endLiveButton").hidden = false;
      $("closeLiveViewerButton").hidden = true;
      $("liveStatusBadge").hidden = false;
      $("liveStatusBadge").textContent = "LIVE";
      closeStudio();
      window.switchPage("live");
      notify("Your broadcast is now live.");
      await loadLiveStreams();
    } catch (error) {
      $("studioStatus").textContent = error.message || "Unable to start your broadcast.";
      notify(error.message || "Unable to start your broadcast.");
      if (room) { room.disconnect(); room = null; }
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

  async function endBroadcast() {
    if (!currentStreamId || !isHost) return;
    const button = $("endLiveButton");
    button.disabled = true;
    try {
      await request("end", { streamId: currentStreamId });
      if (room) room.disconnect();
      room = null;
      currentStreamId = null;
      isHost = false;
      clearMedia();
      button.hidden = true;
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
      currentStreamId = stream.id;
      currentFeedIndex = liveStreams.findIndex(item => item.id === stream.id);
      isHost = false;
      $("toggleCameraButton").hidden = true;
      $("toggleMicButton").hidden = true;
      const data = await request("token", { streamId: stream.id, role: "viewer" });
      room = new LivekitClient.Room({ adaptiveStream: true, dynacast: true });
      bindRoomEvents(room);
      await room.connect(data.serverUrl, data.token);
      $("streamCreator").textContent = stream.host?.display_name || stream.host?.username || "Creator";
      $("streamTitle").textContent = stream.title;
      $("streamViewers").textContent = (room.remoteParticipants.size + 1).toLocaleString();
      $("endLiveButton").hidden = true;
      $("closeLiveViewerButton").hidden = false;
      $("liveStatusBadge").hidden = false;
      $("liveStatusBadge").textContent = "LIVE";
      const fallback = document.querySelector(".video-stage .stage-content");
      if (fallback) fallback.style.display = "grid";
      room.remoteParticipants.forEach(participant => {
        participant.trackPublications.forEach(pub => {
          if (pub.isSubscribed && pub.track) attachTrack(pub.track, $("liveVideoContainer"));
        });
      });
      window.switchPage("live");
      if (!room.remoteParticipants.size) notify("Connected. Waiting for the creator's video…");
    } catch (error) {
      notify(error.message || "Could not join this broadcast.");
    }
  }

  async function loadLiveStreams() {
    const grid = $("liveGrid");
    if (!grid) return;
    try {
      const data = await request("list");
      liveStreams = data.streams || [];
      grid.replaceChildren();
      if (!data.streams?.length) {
        const empty = document.createElement("div");
        empty.className = "live-empty";
        empty.textContent = "No creators are live right now. Start a broadcast and be the first.";
        grid.appendChild(empty);
        return;
      }
      data.streams.forEach(stream => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "live-card live-card-button";
        card.innerHTML = '<div class="stream-cover live-cover"><span class="card-live">LIVE</span><span class="viewers">LIVE NOW</span></div><div class="card-info"><div class="creator"><div class="creator-avatar"></div><div><div class="creator-name"></div><div class="stream-title"></div></div></div></div>';
        card.querySelector(".creator-avatar").textContent = (stream.host?.display_name || stream.host?.username || "C").charAt(0).toUpperCase();
        card.querySelector(".creator-name").textContent = stream.host?.display_name || stream.host?.username || "Creator";
        card.querySelector(".stream-title").textContent = stream.title;
        card.addEventListener("click", () => joinBroadcast(stream));
        grid.appendChild(card);
      });
    } catch (error) {
      grid.innerHTML = '<div class="live-empty">Sign in to discover and join live broadcasts.</div>';
    }
  }

  function setMediaButton(buttonId, enabled) {
    const button = $(buttonId);
    if (button) button.classList.toggle("is-off", !enabled);
  }

  async function toggleCamera() {
    if (!room || !isHost) return;
    const pub = await room.localParticipant.setCameraEnabled(!room.localParticipant.isCameraEnabled);
    setMediaButton("toggleCameraButton", room.localParticipant.isCameraEnabled);
  }

  async function toggleMicrophone() {
    if (!room || !isHost) return;
    await room.localParticipant.setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled);
    setMediaButton("toggleMicButton", room.localParticipant.isMicrophoneEnabled);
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
    $("goLiveButton")?.addEventListener("click", startBroadcast);
    $("endLiveButton")?.addEventListener("click", endBroadcast);
    $("closeLiveViewerButton")?.addEventListener("click", () => window.switchPage("discover"));
    $("toggleCameraButton")?.addEventListener("click", () => toggleCamera().catch(e => notify(e.message)));
    $("toggleMicButton")?.addEventListener("click", () => toggleMicrophone().catch(e => notify(e.message)));
    $("refreshLiveButton")?.addEventListener("click", loadLiveStreams);
    loadLiveStreams();
  });
})();