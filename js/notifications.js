"use strict";

(function () {
  const $ = id => document.getElementById(id);
  let client = null;
  let userId = null;
  let channel = null;
  let rows = [];
  let profiles = new Map();
  let loading = false;

  function notify(message) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = String(message);
    toast.classList.add("show");
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function timeAgo(value) {
    const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
    if (seconds < 60) return "Just now";
    if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
    return Math.floor(seconds / 86400) + "d ago";
  }

  function updateBadge() {
    const badge = $("notificationCount");
    if (!badge) return;
    const count = rows.filter(row => !row.is_read).length;
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? "99+" : String(count);
    $("notificationButton")?.setAttribute("aria-label", count ? "Notifications, " + count + " unread" : "Notifications");
  }

  function render() {
    const list = $("notificationList");
    if (!list) return;
    list.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "notification-empty";
      empty.textContent = "You're all caught up. New activity will appear here.";
      list.append(empty);
      updateBadge();
      return;
    }

    rows.forEach(row => {
      const profile = profiles.get(row.actor_id) || {};
      const name = profile.display_name || profile.username || "A creator";
      const item = document.createElement("button");
      item.type = "button";
      item.className = "notification-item" + (row.is_read ? "" : " unread");
      item.setAttribute("aria-label", row.notification_type === "direct_message" ? "New message from " + name : name + " is live now");
      const avatar = document.createElement("span");
      avatar.className = "notification-avatar";
      avatar.textContent = name.charAt(0).toUpperCase();
      if (profile.avatar_url) {
        const img = document.createElement("img");
        img.alt = "";
        img.src = profile.avatar_url;
        img.style.cssText = "width:100%;height:100%;object-fit:cover";
        img.onerror = () => { img.remove(); };
        avatar.textContent = "";
        avatar.append(img);
      }
      const copy = document.createElement("span");
      copy.className = "notification-copy";
      const title = document.createElement("strong");
      title.textContent = row.notification_type === "stream_started" ? name + " is live now" : row.notification_type === "direct_message" ? "New message from " + name : row.notification_type === "missed_call" ? "Missed call from " + name : row.notification_type === "new_follower" ? name + " started following you" : row.notification_type === "gift_received" ? name + " sent you a gift" : "New activity from " + name;
      const time = document.createElement("span");
      time.textContent = timeAgo(row.created_at) + (row.notification_type === "stream_started" ? " · Tap to watch" : row.notification_type === "direct_message" ? " · Tap to reply" : "");
      copy.append(title, time);
      item.append(avatar, copy);
      if (!row.is_read) {
        const dot = document.createElement("span");
        dot.className = "notification-dot";
        item.append(dot);
      }
      item.addEventListener("click", () => openNotification(row));
      list.append(item);
    });
    updateBadge();
  }

  async function loadProfiles(actorIds) {
    const ids = [...new Set(actorIds.filter(Boolean))].filter(id => !profiles.has(id));
    if (!ids.length) return;
    const { data, error } = await client.schema("ju_live").from("profiles")
      .select("user_id,username,display_name,avatar_url").in("user_id", ids);
    if (error) throw error;
    (data || []).forEach(profile => profiles.set(profile.user_id, profile));
  }

  async function loadNotifications() {
    if (!client || !userId || loading) return;
    loading = true;
    try {
      const { data, error } = await client.schema("ju_live").from("notifications")
        .select("id,user_id,actor_id,notification_type,stream_id,conversation_id,is_read,created_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(40);
      if (error) throw error;
      rows = data || [];
      await loadProfiles(rows.map(row => row.actor_id));
      render();
    } catch (error) {
      notify(error.message || "Could not load notifications.");
    } finally {
      loading = false;
    }
  }

  async function markRead(row) {
    if (row.is_read) return;
    const { error } = await client.schema("ju_live").from("notifications")
      .update({ is_read: true }).eq("id", row.id).eq("user_id", userId);
    if (error) throw error;
    row.is_read = true;
    render();
  }

  async function openNotification(row) {
    try {
      await markRead(row);
      if ((row.notification_type === "direct_message" || row.notification_type === "missed_call") && row.conversation_id) {
        window.location.href = "inbox.html?conversation=" + encodeURIComponent(row.conversation_id);
        return;
      }
      if (row.notification_type !== "stream_started" || !row.stream_id) return;
      const { data: stream, error } = await client.schema("ju_live").from("streams")
        .select("id,host_id,title,description,category,status,started_at,livekit_room_name")
        .eq("id", row.stream_id).maybeSingle();
      if (error) throw error;
      if (!stream || !["live", "paused"].includes(stream.status)) {
        notify("This live stream has ended.");
        return;
      }
      await loadProfiles([stream.host_id]);
      if (typeof window.JULiveJoinStream !== "function") {
        notify("Live streaming is still loading. Try again in a moment.");
        return;
      }
      await window.JULiveJoinStream({ ...stream, host: profiles.get(stream.host_id) || null });
      $("notificationPanel").hidden = true;
      $("notificationButton")?.setAttribute("aria-expanded", "false");
    } catch (error) {
      notify(error.message || "Could not open this live stream.");
    }
  }

  async function markAllRead() {
    if (!client || !userId) return;
    const unread = rows.filter(row => !row.is_read);
    if (!unread.length) return;
    const { error } = await client.schema("ju_live").from("notifications")
      .update({ is_read: true }).eq("user_id", userId).eq("is_read", false);
    if (error) {
      notify(error.message || "Could not update notifications.");
      return;
    }
    rows.forEach(row => { row.is_read = true; });
    render();
  }

  function subscribe() {
    if (!client || !userId || channel) return;
    channel = client.channel("ju-live-notifications-" + userId)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "ju_live",
        table: "notifications",
        filter: "user_id=eq." + userId
      }, async payload => {
        const incoming = payload.new;
        if (rows.some(row => row.id === incoming.id)) return;
        rows.unshift(incoming);
        rows = rows.slice(0, 40);
        try { await loadProfiles([incoming.actor_id]); } catch (_) {}
        render();
        const profile = profiles.get(incoming.actor_id);
        notify(incoming.notification_type === "direct_message" ? "New message from " + (profile?.display_name || profile?.username || "a JU-LIVE user") : incoming.notification_type === "missed_call" ? "Missed call from " + (profile?.display_name || profile?.username || "a JU-LIVE user") : (profile?.display_name || profile?.username || "A creator") + " is live now.");
      })
      .subscribe();
  }

  async function initialize() {
    if (!window.JULiveAuth) return;
    try {
      client = window.JULiveAuth.getClient();
      const user = await window.JULiveAuth.getCurrentUser();
      if (!user) return;
      userId = user.id;
      subscribe();
      await loadNotifications();
    } catch (error) {
      console.warn("JU-LIVE notifications:", error);
    }
  }

  function toggle() {
    const panel = $("notificationPanel");
    const button = $("notificationButton");
    if (!panel || !button) return;
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) loadNotifications();
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("markAllNotificationsRead")?.addEventListener("click", markAllRead);
    document.addEventListener("click", event => {
      const panel = $("notificationPanel");
      if (panel && !panel.hidden && !event.target.closest(".notification-wrap")) {
        panel.hidden = true;
        $("notificationButton")?.setAttribute("aria-expanded", "false");
      }
    });
    initialize();
  });

  window.JULiveNotifications = { toggle, refresh: loadNotifications };
})();